/**
 * @file src/app/api/broker/basic-im-studio/[id]/ai-text/route.ts
 * @description 10슬라이드 Basic IM 스튜디오 [AI 문구 다듬기] SOTA Hybrid LLM + SSOT Anchor API
 *
 * - 중개인이 입력한 초안(`currentText`)의 고유 현장 팩트(임차 특성, 계약 기간, 리모델링 이력 등)를 보존하면서
 *   프로젝트 공적장부·재무 SSOT(`overrides` + `buildingContext`) 및 3대 톤(`conservative`/`balanced`/`aggressive`)에 맞춰
 *   기관투자가 수준 CRE 문체로 정제한다.
 * - 동적 Golden Set Few-Shot + pgvector Hybrid RAG 문체 참조 + 2-Attempt 미근거 수치·날조 브랜드 자가 교정
 * - DB 기반 CRE 용어사전(`normalizeTerminologyAsync`) 정규화 + 무중단 결정론적 SSOT 폴백 보장
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { callLLM, LLMMockNotAllowedError } from '@/ai/llm-client';
import { isDeterministicLLMMode } from '@/ai/llm-determinism';
import { getModel } from '@/ai/model-selector';
import { requireBroker, type AuthGuardResult } from '@/lib/auth-guard';
import { assertStudioDealOwner } from '@/lib/authz/studio-owner';
import { findNumbersNotInContext } from '@/lib/magazine/ai-comment-schema';
import { studioService } from '@/domain/building/pptx-studio/studio-service';
import { recordStudioTelemetryEvent } from '@/domain/building/pptx-studio/studio-telemetry';
import type { MobileIMSectionType } from '@/domain/building/mobile-im/types';
import {
  askingPriceManwonToGoldenBand,
  buildImRepairFeedback,
  fetchDynamicImReferenceBlock,
  inferAssetTypeCode,
  mapWorkspacePostureToCanonical,
  polishImCopyWithLexicon,
  polishImCopyWithLexiconSync,
  validateImGeneratedCopy,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import {
  auditImCopyLexicon,
  buildImCopyLexiconPromptGuard,
  sanitizeImCopyLexicon,
} from '@/domain/building/mobile-im/im-copy-lexicon-ssot';
import {
  auditStudioAiCopyL0,
  buildStudioAiL0PromptGuard,
  enforceStudioAiCopyL0,
  type StudioAiL0GuardContext,
} from '@/domain/building/mobile-im/studio-ai-l0-guard';
import {
  compute3GramJaccard,
  inspectImCopyStyle,
} from '@/domain/building/mobile-im/im-style-linter';
import { createModuleLogger } from '@/lib/logger';
import {
  buildAiUnavailable503Response,
  enforceBrokerAiQuota,
  isLLMMockNotAllowedError,
} from '@/lib/ai-quota-guard';
import { toApiError } from '@/lib/api-error';

const log = createModuleLogger('basic-im-studio-ai-text');

export const maxDuration = 60;

type ToneOption = 'conservative' | 'balanced' | 'aggressive';

const basicImAiTextRequestSchema = z
  .object({
    slideId: z.string().max(100).optional(),
    dataKey: z.string().max(60).optional().default('highlights'),
    fieldKey: z.string().max(80).optional().default('keyInvestmentPoint'),
    currentText: z.string().max(4000, '입력 문구는 4000자 이내로 입력해 주세요.').optional().default(''),
    tone: z.enum(['conservative', 'balanced', 'aggressive']).optional().default('balanced'),
    overrides: z.record(z.string(), z.unknown()).nullish(),
    /** Slide 2 투자 포인트 요약 — Slide 4~10 해설 정제 시 3-gram 복붙 방지용 */
    alreadyCoveredInSlide2: z.array(z.string().max(300)).max(6).optional(),
  })
  .passthrough();

function sanitizeRefinedText(raw: string): string {
  return raw
    .replace(/\b(undefined|null|NaN|Infinity)\b/g, '')
    .replace(/추후\s*제공|별도\s*문의\s*요망|미확인\s*항목/g, '')
    .replace(/\s+\n/g, '\n')
    .trim();
}

function mapStudioDataKeyToSectionType(dataKey: string, fieldKey: string): MobileIMSectionType {
  if (dataKey === 'highlights' || fieldKey.startsWith('investmentPoint') || fieldKey === 'leadSentence') {
    return 'investment_thesis';
  }
  if (dataKey === 'location' || fieldKey === 'locationCallout') {
    return 'location_access';
  }
  if (dataKey === 'land' || fieldKey === 'landCallout') {
    return 'land_detail';
  }
  if (dataKey === 'overview' || fieldKey === 'rightCallout') {
    return 'property_overview';
  }
  if (dataKey === 'rentroll' || fieldKey === 'turnaroundStrategy' || fieldKey === 'rentrollNotes') {
    return 'lease_status';
  }
  if (dataKey === 'yield' || fieldKey === 'stabilizedAssumption' || fieldKey === 'yieldNotes') {
    return 'income_analysis';
  }
  if (dataKey === 'comps' || fieldKey === 'compsNotes') {
    return 'comparables';
  }
  if (dataKey === 'closing' || fieldKey === 'closingLine') {
    return 'closing';
  }
  return 'investment_thesis';
}

const TONE_GUIDELINES: Record<ToneOption, string> = {
  conservative:
    '보수적·공부기반(기관 투자심사 톤): 공적장부(건축물대장·토지이용계획확인원)와 현행 임대차 계약 팩트만 건조하고 명확하게 서술하고, 전망·기대 표현을 최소화하며 현장 실사 확인 권고를 병기하세요.',
  balanced:
    '균형·표준 브리핑(자문사 IM 표준 톤): 객관적 건물 제원 및 현행 임대 현금흐름 안정성과 중장기 입지·자산가치를 균형 있게 서술하세요.',
  aggressive:
    '적극·가치개선 강조(Value-add 제안 톤): 입지 대체 불가능성·물리 제원 우위, 임대차 재구조화(Re-tenanting), 리모델링·용도 고도화 여력을 설득력 있게 부각하되, 수익 보장·원금 보장 같은 단정적 금칙어는 절대 쓰지 마세요.',
};

function pickStr(v: unknown, fallback = ''): string {
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

type StudioAiL0ResponseMeta = {
  ok: boolean;
  p0Count: number;
  p1Count: number;
  autoRepaired: string[];
};

function parseStrictFlag(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes';
  }
  return false;
}

function resolveStudioGuardContext(
  posture: string,
  dataKey: string,
  fieldKey: string,
  tone: ToneOption,
  overrides: Record<string, unknown>,
  buildingContext: Record<string, unknown>,
  buildingName: string,
): StudioAiL0GuardContext {
  const occStr = pickStr(overrides.occupancyRate);
  const vacSigStr = pickStr(overrides.vacancySignal);
  const isAllVacant =
    parseStrictFlag(overrides.isAllVacant) ||
    parseStrictFlag(buildingContext.isAllVacant) ||
    /전\s*층\s*공실|공실\s*100%|공실률\s*100%|임대율\s*0%/i.test(`${vacSigStr} ${occStr}`) ||
    /^0(?:\.0+)?%?$/.test(occStr);
  const isBlind = parseStrictFlag(overrides.isBlind) || parseStrictFlag(buildingContext.isBlind);
  const hasRetainedLease = Boolean(
    pickStr(overrides.monthlyRentTotal) && !/^0(?:\.0+)?(?:원|만\s*원)?$/.test(pickStr(overrides.monthlyRentTotal)),
  );
  const rawTransitCheck = pickStr(overrides.transitInfo);
  const hasUnverifiedTransit =
    !rawTransitCheck || /확인\s*전|현장\s*실사/.test(rawTransitCheck);
  const tenantRowsForGuard = Array.isArray(overrides.tenantData)
    ? overrides.tenantData
    : Array.isArray(buildingContext.floor_leases)
      ? buildingContext.floor_leases
      : [];
  const hasUnconfirmedUnits =
    parseStrictFlag(overrides.hasUnconfirmedUnits) ||
    /미확인/.test(`${occStr} ${vacSigStr}`) ||
    tenantRowsForGuard.some((r: any) => {
      const st = String(r?.status ?? r?.lease_state ?? '').trim().toLowerCase();
      return st === 'unconfirmed' || st === '미확인';
    });
  return {
    posture,
    dataKey,
    fieldKey,
    tone,
    isBlind,
    isAllVacant,
    hasUnconfirmedUnits,
    hasUnverifiedTransit,
    hasRetainedLease,
    rawBuildingName: buildingName,
  };
}

function buildDeterministicRefinement(
  dataKey: string,
  fieldKey: string,
  currentText: string,
  tone: ToneOption,
  overrides: Record<string, unknown>,
  buildingName: string,
  tenantPoolSource: ReadonlyArray<unknown>,
  guardCtx: StudioAiL0GuardContext,
): { text: string; l0Guard: StudioAiL0ResponseMeta } {
  const displayName = guardCtx.isBlind ? '대상 자산' : buildingName;
  const addr = pickStr(overrides.address, displayName);
  const ask = pickStr(overrides.askingPrice);
  const yieldBase = pickStr(overrides.grossYield) || pickStr(overrides.capRateBase);
  const yieldStab = pickStr(overrides.stabilizedYield) || pickStr(overrides.capRateStabilized);
  const rawTransit = pickStr(overrides.transitInfo);
  const transit = guardCtx.hasUnverifiedTransit
    ? ''
    : rawTransit || `${addr} 인접 교통 동선`;
  const zoning = pickStr(overrides.zoning) || pickStr(overrides.zoningInfo, '해당 용도지역');
  const landArea = pickStr(overrides.landArea);
  const grossArea = pickStr(overrides.grossArea);

  const finalize = (draft: string): { text: string; l0Guard: StudioAiL0ResponseMeta } => {
    const cleaned = sanitizeImCopyLexicon(
      sanitizeRefinedText(
        polishImCopyWithLexiconSync(draft, {
          tenantPoolSource,
          preserveLinesAndMarkdown: true,
        }),
      ),
    );
    const enforced = enforceStudioAiCopyL0(cleaned, guardCtx);
    return {
      text: enforced.text,
      l0Guard: {
        ok: enforced.audit.ok,
        p0Count: enforced.audit.p0Count,
        p1Count: enforced.audit.p1Count,
        autoRepaired: enforced.autoRepaired,
      },
    };
  };

  if (fieldKey === 'investmentPoint2') {
    const floors = pickStr(overrides.floors);
    const bcrFar = pickStr(overrides.bcrFar);
    if (tone === 'conservative') {
      return finalize(
        `${zoning} 내 ${landArea ? `대지면적 ${landArea}` : '대지'}${grossArea ? `, 연면적 ${grossArea}` : ''}${floors ? ` (${floors})` : ''} 규모의 자산으로, 건축물대장 기준 ${bcrFar ? `건폐율·용적률(${bcrFar}) 등 ` : ''}공적 제원이 명확히 확보되어 있습니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `${zoning} 필지(${landArea || '해당 대지'}${grossArea ? ` / 연면적 ${grossArea}` : ''}${floors ? ` · ${floors}` : ''})로 ${bcrFar ? `건폐율·용적률(${bcrFar}) 제원을 갖추고 있으며, ` : ''}향후 리모델링·증축 또는 용도 고도화를 통한 물리적 자산가치 제고 여지를 검토할 수 있습니다.`,
      );
    }
    return finalize(
      `${zoning} 입지의 ${landArea ? `대지 ${landArea}` : '해당 필지'}${grossArea ? ` · 연면적 ${grossArea}` : ''}${floors ? ` (${floors})` : ''} 규모 빌딩으로, ${bcrFar ? `건폐율·용적률(${bcrFar}) 및 ` : ''}층별 공간 구성을 바탕으로 임차 및 자가 활용을 검토할 수 있습니다.`,
    );
  }

  const yieldBaseQual = yieldBase
    ? yieldBase.includes('운영비')
      ? yieldBase
      : `${yieldBase}(운영비 차감 전)`
    : '';

  if (fieldKey === 'investmentPoint3') {
    if (guardCtx.posture === 'owner_occupied') {
      return finalize(
        `${ask ? `매매 희망가 ${ask} 기준 ` : ''}자가 사옥 입주 및 공간 재구성 검토가 가능한 자산으로, 명도·인도 조건과 설비 현황은 매매 계약 특약으로 확정합니다.`,
      );
    }
    if (guardCtx.isAllVacant) {
      return finalize(
        `전 층 공실 상태로 잔금 후 즉시 인도 및 신규 임차 구성(또는 사옥 전환)을 검토할 수 있으며, 공실 유지관리비는 증빙 고지서 확인 후 산정합니다.`,
      );
    }
    const vacancySignal = pickStr(overrides.vacancySignal);
    if (tone === 'conservative') {
      return finalize(
        `${ask ? `매매 희망가 ${ask} 기준 ` : ''}${yieldBaseQual ? `실투자 수익률 ${yieldBaseQual}` : '현행 임대차 계약 구조'}를 유지하고 있으며, ${vacancySignal ? `임대 현황(${vacancySignal}) 및 ` : ''}만기 도래 호실의 재계약 조건에 따라 안정적인 현금흐름 관리가 가능합니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `${yieldBaseQual ? `실투자 수익률 ${yieldBaseQual}에서 ` : ''}${vacancySignal ? `임대차 재편(${vacancySignal}) 및 ` : ''}공실 해소·만기 호실 임대차 재구조화 실행 시 ${yieldStab ? `${yieldStab}(운영비 차감 전) 수준까지 수익 개선 여력이 검토되며, ` : '임대수익 개선 여력이 검토되며, '}${ask ? `매매가(${ask}) 대비 ` : ''}단계적인 자산가치 제고가 기대됩니다.`,
      );
    }
    return finalize(
      `${ask ? `매매 희망가 ${ask} 기준 ` : ''}${yieldBaseQual ? `실투자 수익률 ${yieldBaseQual}의 임대수익` : '안정적 임대수익 기반'}을 확보하고 있으며, ${vacancySignal ? `${vacancySignal} 관리 및 ` : ''}임대차 재구성을 통해 ${yieldStab ? `${yieldStab}(운영비 차감 전) 수준으로의` : '추가'} 수익성 제고가 기대됩니다.`,
    );
  }

  if (dataKey === 'highlights' || fieldKey === 'leadSentence' || fieldKey === 'keyInvestmentPoint') {
    if (guardCtx.posture === 'owner_occupied') {
      return finalize(
        `${addr} 소재 사옥형 빌딩으로, ${zoning}${landArea ? ` · 대지 ${landArea}` : ''}${grossArea ? ` · 연면적 ${grossArea}` : ''} 규모의 단독 사옥 활용과 명도·인도 일정 협의를 검토할 수 있습니다.`,
      );
    }
    if (guardCtx.isAllVacant) {
      return finalize(
        `${addr} 소재 전 층 공실 자산으로, ${zoning}${grossArea ? ` · 연면적 ${grossArea}` : ''} 규모 공간을 잔금 후 즉시 인도받아 사옥 또는 신규 통임대로 활용할 수 있습니다.`,
      );
    }
    if (tone === 'conservative') {
      return finalize(
        `${addr} 소재 근린생활·업무시설 자산으로, 공적장부 기준 ${zoning}${landArea ? ` · 대지 ${landArea}` : ''}${grossArea ? ` · 연면적 ${grossArea}` : ''} 제원을 갖추고 있습니다.${yieldBaseQual ? ` 현행 계약 기준 실투자 수익률은 ${yieldBaseQual}입니다.` : ''}`,
      );
    }
    if (tone === 'aggressive') {
      const leadLocationClause = transit
        ? `${transit} 입지와 ${zoning} 제원을 갖춘 수익형 빌딩입니다.`
        : `${addr} 소재 ${zoning} 수익형 빌딩으로 대중교통 여건은 현장 실사 시 확인합니다.`;
      return finalize(
        `${leadLocationClause}${yieldBaseQual ? ` 실투자 수익률 ${yieldBaseQual}의 현금흐름에 더해` : ''}${yieldStab ? ` 임대차 재구조화 시 ${yieldStab}(운영비 차감 전)까지 수익률 개선이 예상됩니다.` : ' 임차 재편을 통한 중장기 자산가치 제고가 기대됩니다.'}`,
      );
    }
    return finalize(
      `${addr}${transit ? ` (${transit})` : ''} 소재 수익형 자산으로, ${ask ? `매매 희망가 ${ask} 기준 ` : ''}${yieldBaseQual ? `실투자 수익률 ${yieldBaseQual}` : '안정적인 임대수익 구조'}${yieldStab ? ` 및 재계약 후 ${yieldStab}(운영비 차감 전) 검토 여지` : ''}를 갖춘 물건입니다.`,
    );
  }

  if (dataKey === 'overview' || fieldKey === 'rightCallout') {
    if (tone === 'conservative') {
      return finalize(
        `• 건축물대장 및 토지이용계획확인원 기준 공적 제원 대조 완료 (${zoning})\n• ${landArea ? `대지면적 ${landArea}` : '대지'} / ${grossArea ? `연면적 ${grossArea}` : '건물'} 규모의 실사용 및 임대 겸용 구조\n• 설비·주차 및 승강기 현황 현장 실사 확인 권장`,
      );
    }
    if (tone === 'aggressive') {
      const cornerPhrase = parseStrictFlag(overrides.hasCornerRoad) ? '코너·' : '';
      const transitBullet = transit
        ? `• ${transit} ${cornerPhrase}교통 접근성을 바탕으로 주요 임차 수요 유입이 기대되는 입지`
        : `• ${addr} 소재 자산으로 대중교통 및 주변 도로 여건은 현장 실사 시 확인`;
      return finalize(
        `${transitBullet}\n• ${zoning} 내 ${landArea ? `대지 ${landArea}` : '해당 필지'} 규모를 기반으로 중장기 리모델링·신축 검토 여지 보유\n• ${grossArea ? `연면적 ${grossArea} ` : ''}층별 공간 구성을 활용한 사옥 또는 수익형 운용 검토 가능`,
      );
    }
    const balancedTransitBullet = transit
      ? `• ${transit} 접근성 및 배후 상권 수요가 뒷받침되는 입지`
      : `• ${addr} 소재 자산으로 대중교통 및 상권 배후 여건은 현장 실사 시 확인`;
    return finalize(
      `• 건축물대장·토지이용계획확인서 기반 제원 확인 대상 (${zoning})\n${balancedTransitBullet}\n• 사옥 자가사용 및 임대수익 창출이 모두 가능한 활용도 높은 건물 구조`,
    );
  }

  if (dataKey === 'location' || fieldKey === 'locationCallout') {
    if (guardCtx.hasUnverifiedTransit) {
      return finalize(
        `${addr} 일대의 대중교통 접근성·도로 접면 및 배후 상권 여건은 공적자료 및 현장 실사를 통해 확인이 필요합니다.`,
      );
    }
    if (tone === 'conservative') {
      return finalize(
        `${addr} 일대는 ${transit}을 중심으로 대중교통 및 간선도로 접근성이 확보된 권역이며, 주변 업무·상업시설과의 연계 입지를 갖추고 있습니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `${transit} 접근 동선에 위치하여 인근 업무·상업 권역 배후 수요와 연계되는 입지입니다. 상권 여건과 층별 임차 구성을 감안한 임대 조건 재편 여력을 검토할 수 있습니다.`,
      );
    }
    return finalize(
      `${transit} 교통망과 인근 업무·생활 상권 배후가 결합된 입지로, 접근성과 임차 수요 기반을 함께 검토할 수 있는 권역입니다.`,
    );
  }

  if (dataKey === 'land' || fieldKey === 'landCallout') {
    const rawCagr = Number(overrides.landPriceCagrPct ?? overrides.oalpCagrPct);
    const hasCagr = Number.isFinite(rawCagr) && overrides.landPriceCagrPct !== undefined;
    const oalpTrendClause = !hasCagr
      ? '공적장부 기준 개별공시지가 추이와 토지 이용 여건을 함께 대조할 수 있으며'
      : rawCagr > 0
        ? `최근 개별공시지가 연평균 +${rawCagr.toFixed(1)}% 상승 흐름을 기록했으며`
        : rawCagr < 0
          ? `최근 개별공시지가 연평균 ${rawCagr.toFixed(1)}% 조정 흐름을 보이고 있어 실사 시 지가 추이를 대조해야 하며`
          : '최근 개별공시지가가 보합 흐름을 유지하고 있으며';
    const cornerLandClause = parseStrictFlag(overrides.hasCornerRoad) ? '코너 도로 접면과 ' : '';

    if (tone === 'conservative') {
      return finalize(
        `토지이용계획확인원 기준 ${zoning}에 해당하며, ${oalpTrendClause} 관계 법령 및 지구단위계획상 행위제한 사항을 현장 실사 시 대조해야 합니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `${zoning} 필지(${landArea || '해당 대지'})로 ${cornerLandClause}토지 이용 여건을 바탕으로 향후 증축·리모델링 또는 신축 사업성을 검토할 수 있습니다.`,
      );
    }
    return finalize(
      `${zoning} 적용 필지로서 ${oalpTrendClause} 현행 건축물 운용과 중장기 토지 활용 가능성을 균형 있게 검토할 수 있습니다.`,
    );
  }

  if (dataKey === 'rentroll' || fieldKey === 'turnaroundStrategy' || fieldKey === 'rentrollNotes') {
    if (guardCtx.posture === 'owner_occupied') {
      return finalize(
        `층별 점유·명도 조건은 매매 계약 특약 및 현장 실사 일정에 맞춰 협의하며, 층별 전용면적·설비 사양 확인 후 최종 사옥 배치 계획을 확정합니다.`,
      );
    }
    if (guardCtx.isAllVacant) {
      return finalize(
        `현재 전 층 공실 상태로 잔금 후 즉시 명도·전용 사용 협의를 진행할 수 있으며, 신규 임대 전환 조건은 인근 실사 시세 자료 확인 후 수립합니다.`,
      );
    }
    if (tone === 'conservative') {
      return finalize(
        `현행 임대차 계약 조건(보증금 ${pickStr(overrides.depositTotal, '-')}, 월임대료 ${pickStr(overrides.monthlyRentTotal, '-')})을 기준으로 작성되었으며, 만기 도래 호실의 재계약 조건에 따라 수익률이 변동될 수 있습니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `만기 도래 호실의 계약 조건 재협의와 공실·자가사용 층의 신규 임차 유치를 통해 ${yieldStab ? `예상 수익률 ${yieldStab}(운영비 차감 전)` : '임대수익 개선 여력'}을 검토할 수 있는 구조입니다.`,
      );
    }
    return finalize(
      `현행 임대 가동률(${pickStr(overrides.occupancyRate, '안정 수준')})을 바탕으로 안정적인 월 현금흐름을 창출 중이며, 단계적 임대차 재구성을 통해 추가적인 수익성 제고가 가능한 구조입니다.`,
    );
  }

  if (dataKey === 'yield' || fieldKey === 'stabilizedAssumption' || fieldKey === 'yieldNotes') {
    if (guardCtx.posture === 'owner_occupied') {
      return finalize(
        `${ask ? `매매 희망가 ${ask}` : '매매가'} 기준 사옥 매입 조건과 인근 업무공간 외부 임차 시세를 비교 검토하며, 금융 조건·취득세 확인 후 자가 보유 비용을 대조합니다.`,
      );
    }
    if (guardCtx.isAllVacant) {
      return finalize(
        `전 층 공실 상태이므로 임대수입 0원 기준 보유 고정비와 사옥·통임대 활용 조건을 우선 점검하며, 기대수익률은 인근 실사 시세 검증 후 산정합니다.`,
      );
    }
    const totalDep = pickStr(overrides.totalDeposit);
    const annRent = pickStr(overrides.annualRent);
    const pricePerPy = pickStr(overrides.pricePerPyeong);
    const yieldComparePhrase = yieldBaseQual
      ? `실투자 수익률 ${yieldBaseQual}`
      : '실투자 수익률(운영비 차감 전)';
    if (tone === 'conservative') {
      return finalize(
        `${ask ? `매매 희망가 ${ask}` : '매매가'}${totalDep ? `, 총 보증금 ${totalDep}` : ''}${annRent ? `, 연 임대수입 ${annRent}` : ''} 기준 ${yieldComparePhrase}${pricePerPy ? ` (평당 ${pricePerPy})` : ''}로 산정되었으며, 최근 개별공시지가 추이 및 공적장부 제원을 함께 대조해 검토하였습니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `${pricePerPy ? `토지 평당가 ${pricePerPy} 수준의 단가 구성과 ` : ''}${ask ? `매매가 ${ask} 대비 ` : ''}개별공시지가 추이를 함께 검토할 수 있으며, 공실 해소 및 주변 시세 수준 재계약 시 ${yieldBaseQual ? `실투자 수익률 ${yieldBaseQual}에서 ` : ''}${yieldStab ? `${yieldStab}(운영비 차감 전)` : '추가 개선 구간'}까지 수익성 개선 여력이 기대됩니다.`,
      );
    }
    return finalize(
      `${ask ? `매매 희망가 ${ask}` : '매매가'}${totalDep ? ` (보증금 ${totalDep} 차감 실투자금 기준)` : ''}${annRent ? ` · 연 임대수입 ${annRent}` : ''} 기준 ${yieldBaseQual ? `실투자 수익률 ${yieldBaseQual}` : '임대 현금흐름'}${yieldStab ? ` 및 재계약 후 ${yieldStab}(운영비 차감 전) 개선 여지` : ''}를 검토할 수 있으며, 개별공시지가 추이와 함께 중장기 자산 가치를 대조합니다.`,
    );
  }

  if (dataKey === 'comps' || fieldKey === 'compsNotes') {
    const targetPy = pickStr(overrides.targetLandPricePerPy) || pickStr(overrides.pricePerPyeong);
    if (tone === 'conservative') {
      return finalize(
        `${addr} 인근 ${zoning} 내 확인 가능한 비교 사례를 기준으로 작성되었으며,${targetPy ? ` 본건 토지 평당가(${targetPy})와` : ''} 개별 필지의 도로 접면·용적률·연식 조건 차이를 감안한 실사 대조가 필요합니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `${addr} 핵심 권역 내 동일 ${zoning} 인근 비교 사례(실사 대조 필요) 대비${targetPy ? ` 본건 토지 평당가(${targetPy})의` : ''} 단가 수준을 객관적으로 대조할 수 있으며, 도로 접면과 용적률 조건에 따른 토지 활용 여력이 기대됩니다.`,
      );
    }
    return finalize(
      `${addr} 일대 ${zoning} 내 최근 확정 실거래 비교 사례를 대조할 때,${targetPy ? ` 본건 토지 평당가(${targetPy})와` : ' 본건 매매 조건은'} 도로 접면·용적률·연식 차이를 함께 감안해 가격 적정성을 검토할 수 있습니다.`,
    );
  }

  if (dataKey === 'closing' || fieldKey === 'closingLine') {
    if (tone === 'conservative') {
      return finalize(
        `${displayName} 관련 상세 공부 서류 열람 및 현장 실사 일정 조율은 아래 담당 중개법인에 문의해 주시기 바랍니다.`,
      );
    }
    if (tone === 'aggressive') {
      return finalize(
        `입지와 운영 개선 여력을 갖춘 ${displayName}의 매수 검토 및 투자의향서(LOI) 제출 관련 사항은 전담 자문팀으로 문의해 주시기 바랍니다.`,
      );
    }
    return finalize(
      `${displayName} 매입 검토, 상세 공부 내역 확인 및 현장 실사 예약은 아래 담당 중개법인에 문의해 주시면 신속히 안내해 드리겠습니다.`,
    );
  }

  if (!currentText.trim()) {
    return finalize(`${displayName} (${addr}) 핵심 투자 검토 사항 — 공적장부 및 현장 실사 기반 요약`);
  }
  if (tone === 'conservative') {
    return finalize(`${currentText.trim()} (공적장부 및 현행 계약 기준 확인)`);
  }
  if (tone === 'aggressive') {
    return finalize(
      guardCtx.hasUnverifiedTransit
        ? `${currentText.trim()} — 임대차 재구조화 및 운영 효율화를 통한 중장기 가치 제고 검토`
        : `${currentText.trim()} — 입지 여건 및 임대차 재구조화를 통한 중장기 가치 제고 기대`,
    );
  }
  return finalize(currentText.trim());
}

async function tryRefineWithSotaLlm(params: {
  dataKey: string;
  fieldKey: string;
  currentText: string;
  tone: ToneOption;
  overrides: Record<string, unknown>;
  buildingContext: Record<string, unknown>;
  buildingName: string;
  tenantPoolSource: ReadonlyArray<unknown>;
  guardCtx: StudioAiL0GuardContext;
}): Promise<{ text: string; l0Guard: StudioAiL0ResponseMeta } | null> {
  const {
    dataKey,
    fieldKey,
    currentText,
    tone,
    overrides,
    buildingContext,
    buildingName,
    tenantPoolSource,
    guardCtx,
  } = params;

  const canonicalPosture = mapWorkspacePostureToCanonical(
    pickStr(overrides.posture) ||
      pickStr(buildingContext.posture) ||
      pickStr(buildingContext.investmentPosture),
  );
  const rawPriceManwon = Number(
    buildingContext.askingPriceManwon || overrides.askingPriceManwon || 0,
  );
  const goldenBand = askingPriceManwonToGoldenBand(rawPriceManwon);
  const assetType = inferAssetTypeCode(
    pickStr(overrides.zoning) || pickStr(buildingContext.zoning),
    buildingName,
    currentText,
  );
  const sectionType = mapStudioDataKeyToSectionType(dataKey, fieldKey);

  const refBlock = await fetchDynamicImReferenceBlock({
    assetType,
    priceBand: goldenBand,
    posture: canonicalPosture,
    sectionType,
    address: String(overrides.address || buildingContext.address || ''),
    buildingName,
    timeoutMs: 1500,
  });

  const isBulletCallout =
    dataKey === 'overview' || fieldKey === 'rightCallout' || currentText.includes('•');
  const formatInstruction = isBulletCallout
    ? '출력 형식: "• " 불릿 기호로 시작하는 3줄 요약(줄바꿈 \\n 구분, 각 줄 48자 이내)으로 작성하세요.'
    : '출력 형식: 1~2문장(공백 포함 160자 이내)의 완결된 전문 IM 산문으로 작성하세요. 불필요한 따옴표나 머리말 없이 정제된 본문만 반환하세요.';

  const ssotSummaryLines = Object.entries({
    건물명: buildingName,
    소재지: overrides.address || buildingContext.address,
    매매희망가: overrides.askingPrice,
    대지면적: overrides.landArea,
    연면적: overrides.grossArea,
    용도지역: overrides.zoning || overrides.zoningInfo,
    층수규모: overrides.floors,
    건폐율용적률: overrides.bcrFar,
    교통여건: overrides.transitInfo,
    현행수익률: overrides.grossYield || overrides.capRateBase,
    안정화수익률: overrides.stabilizedYield || overrides.capRateStabilized,
    보증금합계: overrides.depositTotal || overrides.totalDeposit,
    월임대료합계: overrides.monthlyRentTotal,
    연임대수입: overrides.annualRent,
    임대가동률: overrides.occupancyRate || overrides.vacancySignal,
    토지평당가: overrides.targetLandPricePerPy || overrides.pricePerPyeong,
  })
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(([k, v]) => `- ${k}: ${String(v).trim()}`);

  const slide2AnchorLines = Array.isArray(overrides.alreadyCoveredInSlide2)
    ? (overrides.alreadyCoveredInSlide2 as unknown[])
        .map((s) => String(s ?? '').trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const slide2AnchorJoined = slide2AnchorLines.join(' ');
  const isCommentarySlide = sectionType !== 'investment_thesis';

  const systemPrompt = [
    `당신은 한국 상업용 부동산(CRE) 기관용 투자설명서(IM) 수석 에디터입니다.`,
    `슬라이드 영역("${dataKey}" / "${fieldKey}")의 문구를 선택된 톤앤매너에 맞춰 정제하세요.`,
    ``,
    `[적용 톤앤매너]`,
    TONE_GUIDELINES[tone] || TONE_GUIDELINES.balanced,
    ``,
    `[절대 준수 원칙]`,
    `1. [중개인 현장 팩트 보존]: 중개인이 작성한 현재 초안(currentText)에 구체적 사실(임차 업종·상호, 장기계약 연수, 리모델링 이력, 명도 조건·명도 소송, 렌트프리 수익률, ㎡ 소수 둘째 자리 면적 등)이 있다면 절대 누락하거나 소수 첫째 자리로 줄이지 말고 핵심 논거로 살려 문장을 다듬으세요.`,
    `2. [암산·날조 금지]: 제공된 [본건 SSOT 제원]과 [중개인 현재 초안]에 없는 숫자(수익률 %, 금액, 평수, 거리, 연도)나 유명 프랜차이즈 상호(스타벅스, 올리브영 등)는 절대 창작하지 마세요.`,
    `3. [표준 CRE 금융 어휘 & 암묵적 페르소나]: '60대 자산가', '은퇴 부부', '법인 대표 맞춤' 등 노골적 독자 지칭을 금지하고, '세입자'→'임차인', '올수리'→'전면 리모델링', '수익 극대화/확실한 수익'→'수익성 제고/예상 현금흐름' 등 표준 CRE 용어를 사용하세요.`,
    buildImCopyLexiconPromptGuard(),
    buildStudioAiL0PromptGuard(guardCtx),
    `4. ${formatInstruction}`,
    isCommentarySlide && slide2AnchorLines.length > 0
      ? `\n[Slide 2 기서술 내용 — 동어반복 금지, 본 슬라이드 고유의 근거·수치로 심화할 것]\n${slide2AnchorLines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`
      : '',
    refBlock.postureOverlay ? `\n[포스처 지침]\n${refBlock.postureOverlay}` : '',
    refBlock.fewShotBlock
      ? `\n[우수 IM 문체 레퍼런스 (수치·상호 복사 금지)]\n${refBlock.fewShotBlock}`
      : '',
    refBlock.ragStyleSnippet ? `\n${refBlock.ragStyleSnippet}` : '',
    ``,
    `응답은 반드시 아래 JSON 형식으로 반환하세요:`,
    `{ "refinedText": "..." }`,
  ]
    .filter(Boolean)
    .join('\n');

  const baseUserPrompt = [
    `[본건 SSOT 제원]`,
    ssotSummaryLines.length > 0 ? ssotSummaryLines.join('\n') : `- 건물명: ${buildingName}`,
    ``,
    `[중개인 현재 초안 (currentText)]`,
    currentText.trim() ? currentText.trim() : '(초안 없음 — 본건 SSOT 제원을 바탕으로 신규 작성)',
  ].join('\n');

  const rawAllowlistContext = [
    JSON.stringify(overrides),
    JSON.stringify(buildingContext),
    currentText,
    '1 2 3 10 100',
  ].join('\n');
  const { normalizeTerminology } = await import(
    '@/domain/building/mobile-im/terminology-normalizer'
  );
  const numberAllowlistContext = `${rawAllowlistContext}\n${normalizeTerminology(rawAllowlistContext).text}`;

  let repairFeedback = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const userPrompt = repairFeedback ? `${baseUserPrompt}\n\n${repairFeedback}` : baseUserPrompt;
    const llmResult = await callLLM(
      {
        systemPrompt,
        userPrompt,
        // 2027-01-02 골든 5건 A/B 실측 검증(헌법 §6·§8): sol(low)이 terra 대비 루브릭 동등(93.75/87.5)·교차 중복↓·속도 2.7~3.6배 향상
        model: getModel('sol'),
        reasoningEffort: 'low',
        temperature: 0.3,
        maxTokens: 1024,
        responseFormat: 'json_object',
      },
      { allowMock: false },
    );

    if (!llmResult || (llmResult as { isMock?: boolean }).isMock) return null;
    const rawContent = typeof llmResult.content === 'string' ? llmResult.content.trim() : '';
    if (!rawContent) {
      repairFeedback = '[자가 교정 지시] 직전 응답이 비어 있었습니다. { "refinedText": "..." } JSON을 반환하세요.';
      continue;
    }

    let candidate = '';
    try {
      const parsed = JSON.parse(rawContent) as { refinedText?: string };
      candidate = String(parsed?.refinedText ?? '').trim();
    } catch {
      repairFeedback = '[자가 교정 지시] 유효한 JSON 형식으로 { "refinedText": "..." } 만 반환하세요.';
      continue;
    }

    if (!candidate) {
      repairFeedback = '[자가 교정 지시] refinedText 필드에 정제된 문구를 채워 반환하세요.';
      continue;
    }

    const val = validateImGeneratedCopy(candidate, {
      numberContext: numberAllowlistContext,
      tenantPoolSource,
      maxChars: isBulletCallout ? 240 : 220,
    });
    const lexAudit = auditImCopyLexicon(candidate);
    const hasBlockingLex =
      lexAudit.hits.some((h) => h.category !== 'jargon') ||
      !auditImCopyLexicon(sanitizeImCopyLexicon(candidate)).ok;
    const l0Audit = auditStudioAiCopyL0(candidate, guardCtx);
    const styleAudit = inspectImCopyStyle({ body: candidate, isCommentary: isCommentarySlide });
    const crossSlideOverlap =
      isCommentarySlide && slide2AnchorJoined
        ? compute3GramJaccard(slide2AnchorJoined, candidate)
        : 0;
    const hasCrossSlideDup = crossSlideOverlap > 0.4;

    if ((val.ok && !hasBlockingLex && l0Audit.p0Count === 0 && !styleAudit.hasHardBlock && !hasCrossSlideDup) || attempt === 2) {
      const polished = sanitizeImCopyLexicon(
        sanitizeRefinedText(
          await polishImCopyWithLexicon(candidate, {
            tenantPoolSource,
            preserveLinesAndMarkdown: true,
          }),
        ),
      );
      if (!polished) return null;
      const enforced = enforceStudioAiCopyL0(polished, guardCtx);
      // 2차 시도 후에도 미근거 숫자 또는 L0 P0 위반이 남아 있으면 안전하게 결정론적 폴백으로 이관
      const strippedSqmPolished = enforced.text.replace(/\(약\s*[\d,.]+\s*㎡\)/g, '');
      if (findNumbersNotInContext(strippedSqmPolished, numberAllowlistContext).length > 0) {
        return null;
      }
      if (enforced.audit.p0Count > 0) {
        log.warn('[studio/ai-text] L0 P0 위반 잔존 — 결정론적 가드 폴백 전환', {
          violations: enforced.audit.violations.filter((v) => v.severity === 'P0').map((v) => v.code),
        });
        return null;
      }
      return {
        text: enforced.text,
        l0Guard: {
          ok: enforced.audit.ok,
          p0Count: enforced.audit.p0Count,
          p1Count: enforced.audit.p1Count,
          autoRepaired: enforced.autoRepaired,
        },
      };
    }

    const baseFeedback = buildImRepairFeedback({
      ungroundedNumbers: val.ungroundedNumbers,
      fabricatedBrands: val.fabricatedBrands,
      forbiddenHits: [
        ...val.forbiddenHits,
        ...lexAudit.hits.map((h) => `${h.category}:${h.match}`),
        ...styleAudit.hits.filter((h) => h.severity === 'block').map((h) => `${h.id}:${h.matched}`),
      ],
      lengthNote: val.exceedsLength ? '공백 포함 180자 이내로 간결하게 압축하세요.' : undefined,
    });
    const l0Hints = l0Audit.violations.map((v) => `[${v.code}] ${v.repairHint}`).join('\n');
    const dupHint = hasCrossSlideDup
      ? `[Slide 2 중복 차단] 직전 문구가 Slide 2 투자 포인트와 과도하게 중복됩니다(3-gram=${crossSlideOverlap}). Slide 2 문장을 복붙하지 말고 본 슬라이드 고유의 근거·수치로 새로 서술하세요.`
      : '';
    repairFeedback = [baseFeedback, l0Hints, dupHint].filter(Boolean).join('\n');
  }

  return null;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const isTestBypass = Boolean(
    process.env.NODE_ENV === 'test' && req.headers.get('x-test-bypass'),
  );
  let studioGuard: AuthGuardResult | null = null;
  if (!isTestBypass) {
    const guard = await requireBroker(req);
    if (guard.error) return guard.error;
    studioGuard = guard;
  }

  const { id } = await params;
  try {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { ok: false, error: { code: 'BAD_REQUEST', message: '요청 형식이 올바르지 않습니다.' } },
        { status: 400 },
      );
    }

    const parsedBody = basicImAiTextRequestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: parsedBody.error.issues[0]?.message ?? '입력 항목을 확인해 주세요.',
          },
        },
        { status: 400 },
      );
    }

    const body = parsedBody.data;
    const {
      slideId,
      dataKey,
      fieldKey,
      currentText,
      tone,
    } = body;

    let project;
    try {
      project = await studioService.getProject(id);
    } catch {
      project = await studioService.findProjectByDealId(id);
    }

    // P0-SEC: 프로젝트 소유권 = dealId(매물/원본 문서) 소유권. 소유자·admin 만 접근.
    const denied = await assertStudioDealOwner(studioGuard, project ? project.dealId : id);
    if (denied) return denied;

    const slide = project?.slides.find((s) => s.id === slideId || s.dataKey === dataKey);
    const highlightsSlide = project?.slides.find((s) => s.dataKey === 'highlights');
    const hlOv = (highlightsSlide?.slideOverrides ?? {}) as Record<string, unknown>;
    const autoSlide2Lines = [
      pickStr(hlOv.keyInvestmentPoint),
      pickStr(hlOv.investmentPoint2),
      pickStr(hlOv.investmentPoint3),
      pickStr(hlOv.leadSentence),
    ].filter(Boolean);
    const mergedSlide2Anchor = [
      ...(body.alreadyCoveredInSlide2 ?? []),
      ...autoSlide2Lines,
    ].slice(0, 6);
    const overrides = Object.assign(
      {},
      ...(project?.slides || []).map((s) => s.slideOverrides || {}),
      slide?.slideOverrides || {},
      body?.overrides && typeof body.overrides === 'object' ? body.overrides : {},
      mergedSlide2Anchor.length > 0 ? { alreadyCoveredInSlide2: mergedSlide2Anchor } : {},
    ) as Record<string, unknown>;
    const buildingContext = (project?.buildingContext ?? {}) as Record<string, unknown>;
    const buildingName =
      pickStr(buildingContext.buildingName) ||
      project?.title?.replace(/\s*Basic\s*IM$/i, '') ||
      '본건 빌딩';

    const tenantPoolSource = [
      { tenant_name: currentText },
      { tenant_name: JSON.stringify(overrides) },
      { tenant_name: JSON.stringify(buildingContext) },
    ];

    const canonicalPosture = mapWorkspacePostureToCanonical(
      pickStr(overrides.posture) ||
        pickStr(buildingContext.posture) ||
        pickStr(buildingContext.investmentPosture),
    );
    const guardCtx = resolveStudioGuardContext(
      canonicalPosture,
      dataKey,
      fieldKey,
      tone,
      overrides,
      buildingContext,
      buildingName,
    );

    const deterministicResult = buildDeterministicRefinement(
      dataKey,
      fieldKey,
      currentText,
      tone,
      overrides,
      buildingName,
      tenantPoolSource,
      guardCtx,
    );

    if (!isTestBypass && !isDeterministicLLMMode()) {
      const quotaErr = await enforceBrokerAiQuota(
        req,
        studioGuard?.user?.id ?? '',
        'basic_im_studio_ai_text',
      );
      if (quotaErr) return quotaErr;

      try {
        const llmRefined = await tryRefineWithSotaLlm({
          dataKey,
          fieldKey,
          currentText,
          tone,
          overrides,
          buildingContext,
          buildingName,
          tenantPoolSource,
          guardCtx,
        });
        if (llmRefined) {
          recordStudioTelemetryEvent({
            action: 'ai_text_refine',
            dealId: project?.dealId || id,
            projectId: project?.id,
            dataKey,
            editedFieldKeys: [fieldKey],
            aiTone: tone,
            aiSource: 'llm',
            l0AutoRepairedCount: llmRefined.l0Guard.autoRepaired.length,
            posture: canonicalPosture,
            isBlind: guardCtx.isBlind,
            layoutProfile: project?.layoutProfile || 'v2.0',
            editorialEdition: project?.editorialEdition || 'institutional_standard',
            latencyMs: Date.now() - startedAt,
            skipDbPersist: isTestBypass,
          });
          return NextResponse.json({
            ok: true,
            refinedText: llmRefined.text,
            tone,
            fieldKey,
            source: 'llm',
            l0Guard: llmRefined.l0Guard,
          });
        }
      } catch (llmErr: unknown) {
        if (llmErr instanceof LLMMockNotAllowedError || isLLMMockNotAllowedError(llmErr)) {
          log.warn('[studio/ai-text] LLM Mock 거부 — 결정론적 SSOT 폴백 전환');
        } else {
          log.warn('[studio/ai-text] LLM 정제 실패 — 결정론적 SSOT 폴백 전환:', llmErr);
        }
      }
    }

    recordStudioTelemetryEvent({
      action: 'ai_text_refine',
      dealId: project?.dealId || id,
      projectId: project?.id,
      dataKey,
      editedFieldKeys: [fieldKey],
      aiTone: tone,
      aiSource: 'deterministic_fallback',
      l0AutoRepairedCount: deterministicResult.l0Guard.autoRepaired.length,
      posture: canonicalPosture,
      isBlind: guardCtx.isBlind,
      layoutProfile: project?.layoutProfile || 'v2.0',
      editorialEdition: project?.editorialEdition || 'institutional_standard',
      latencyMs: Date.now() - startedAt,
      skipDbPersist: isTestBypass,
    });

    return NextResponse.json({
      ok: true,
      refinedText: deterministicResult.text,
      tone,
      fieldKey,
      source: 'deterministic_fallback',
      l0Guard: deterministicResult.l0Guard,
    });
  } catch (err: unknown) {
    if (isLLMMockNotAllowedError(err)) {
      return buildAiUnavailable503Response();
    }
    return toApiError(err);
  }
}
