/**
 * @file src/app/api/broker/deal-card/ai-copy/route.ts
 * @description 딜카드 한 줄 제목(<=22자) + 장점 3줄 및 예비 후보(총 6~8개) LLM 생성 API — TaskFlow TF8.
 *
 * 파이프라인 (응답 형태는 하위 호환: { ok, result: { headline?, points?, pointCandidates? }, warnings? } + source):
 *  1. buildDealCardCopyPrompt — 역할/단계/근거/6대 소구축/출력계약/few-shot/자체검증 프롬프트 (FactBook = 중개사 입력만)
 *  2. callLLM(json_object) → safeParseAIResponse(DealCardCopyLLMOutputSchema) — 실패 시 핀포인트 교정 재시도 1회
 *  3. 결정적 후처리: 근거 없는 숫자 제거 → 블라인드 정리 → 칩 중복 제거 → 22자 어절 경계 교정
 *  4. 엄격 검증(DealCardCopyStrictOutputSchema) — 위반/누락 줄은 입력 기반 결정적 문구로 보충 (최소 6개 후보 보장)
 */
import { NextRequest, NextResponse } from 'next/server';
import { callLLM, LLMMockNotAllowedError } from '@/ai/llm-client';
import { getModel } from '@/ai/model-selector';
import { isDeterministicLLMMode } from '@/ai/llm-determinism';
import { safeParseAIResponse } from '@/ai/utils/ai-response-parser';
import {
  buildDealCardCopyPrompt,
  buildDealCardCopyRepairPrompt,
  isDisqualifiedDealCardStrength,
  rewriteDealCardBlindPlaceholders,
  type DealCardCopyMode,
} from '@/ai/prompts/broker-deal-card';
import {
  DealCardCopyLLMOutputSchema,
  DealCardCopyStrictOutputSchema,
  type DealCardCopyLLMOutput,
} from '@/ai/schemas/broker-deal-card';
import { requireBroker } from '@/lib/auth-guard';
import {
  cleanBlindPoints,
  stripSubjectiveNumericSpin,
  validateBlindPoints,
} from '@/lib/deal-card/blind-guard';
import { parseKoreanPriceKrw } from '@/lib/deal-card/price-band';
import { enrichDealCardPublicFacts } from '@/lib/deal-card/public-fact-enricher';
import { getMarketDefaults } from '@/domain/ontology/market-data-provider';
import { getCapRateBenchmark } from '@/domain/ontology/market-defaults';
import {
  DEAL_CARD_POINT_AXES,
  dealCardAiCopyRequestSchema,
  type DealCardAiCopyResponse,
  type DealCardPointAxis,
  type DealCardPointCandidate,
} from '@/lib/deal-card/ai-copy-schema';
import {
  DEAL_CARD_HEADLINE_MAX,
  DEAL_CARD_LINE_MAX,
  GENERIC_POINT_FALLBACKS,
  deriveDealCardHeadline,
  isCompleteDealCardLine,
  pickFreshDealCardHeadline,
  repairDealCardLine,
  repairDealCardPoints,
  stripChipRepetition,
  stripUngroundedNumbers,
} from '@/lib/deal-card/copy-limits';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import { POSTURE_LABELS } from '@/lib/ux/lexicon';
import { humanizeSeniorBrokerTone } from '@/domain/building/mobile-im/broker-sales-tone-lexicon';
import { createModuleLogger } from '@/lib/logger';
import {
  buildAiUnavailable503Response,
  enforceBrokerAiQuota,
  isLLMMockNotAllowedError,
} from '@/lib/ai-quota-guard';
import { toApiError } from '@/lib/api-error';

const log = createModuleLogger('deal-card-ai-copy');

export const maxDuration = 60;

const WARN_NUMBERS = '입력 정보에 없는 숫자는 자동으로 제외했어요.';
const WARN_FALLBACK = 'AI 연결이 원활하지 않아 입력하신 내용으로 추천 문구를 채웠어요. 확인 후 고쳐 주세요.';
const WARN_REPAIRED = `${DEAL_CARD_LINE_MAX}자를 넘거나 끝맺음이 어색한 문구는 자동으로 다듬었어요.`;

const AXIS_SET = new Set<string>(DEAL_CARD_POINT_AXES);

function normalizePointAxis(raw: unknown, fallbackIdx: number): DealCardPointAxis {
  if (typeof raw === 'string' && AXIS_SET.has(raw.trim())) {
    return raw.trim() as DealCardPointAxis;
  }
  return DEAL_CARD_POINT_AXES[fallbackIdx % DEAL_CARD_POINT_AXES.length];
}

function inferAxisFromText(text: string, fallbackIdx: number): DealCardPointAxis {
  if (/수익률|월세|임대수익|평균\s*상회|수지/.test(text)) return 'yield';
  if (/만실|임차|입주|명도|카페|은행|병원|의원|약국|프랜차이즈|세입자/.test(text)) return 'tenant';
  if (/역\s*도보|역세권|상권|배후|접근성|유동/.test(text)) return 'location';
  if (/코너|각지|대로변|접면|가시성|간판|m\s|양면/.test(text)) return 'scarcity';
  if (/신축|준공|리모델링|올수리|승강기|주차|층고|테라스|자주식/.test(text)) return 'building';
  if (/사옥|용적률|증축|토지|평당|개발|전환|활용/.test(text)) return 'value';
  return DEAL_CARD_POINT_AXES[fallbackIdx % DEAL_CARD_POINT_AXES.length];
}

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

function requiredFieldViolations(mode: DealCardCopyMode, out: DealCardCopyLLMOutput): string[] {
  const v: string[] = [];
  if ((mode === 'headline' || mode === 'both') && !out.headline?.trim()) v.push('headline 누락');
  if ((mode === 'points' || mode === 'both') && (!out.points || out.points.length < 3)) v.push('points 3개 누락');
  return v;
}

async function requestCopy(
  systemPrompt: string,
  userPrompt: string,
  mode: DealCardCopyMode,
): Promise<DealCardCopyLLMOutput | null> {
  const temperature = isDeterministicLLMMode() ? 0 : mode === 'headline' ? 0.7 : 0.4;
  let prompt = userPrompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const llmResult = await callLLM(
      {
        systemPrompt,
        userPrompt: prompt,
        model: getModel('terra'),
        temperature,
        maxTokens: 1024,
        responseFormat: 'json_object',
      },
      { allowMock: false },
    );
    if ((llmResult as { isMock?: boolean }).isMock) return null;
    const content = typeof llmResult.content === 'string' ? llmResult.content.trim() : '';
    if (!content) return null;
    const parsed = safeParseAIResponse(content, DealCardCopyLLMOutputSchema);
    const violations = parsed.success ? requiredFieldViolations(mode, parsed.data) : [parsed.error];
    if (parsed.success && violations.length === 0) return parsed.data;
    log.warn(`[deal-card/ai-copy] 출력 계약 위반 (attempt ${attempt + 1}): ${violations.join(' / ')}`);
    prompt = `${userPrompt}\n\n${buildDealCardCopyRepairPrompt(content, violations)}`;
  }
  return null;
}

export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail(400, 'BAD_REQUEST', '요청 형식이 올바르지 않습니다.');
  }

  const parsed = dealCardAiCopyRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(400, 'BAD_REQUEST', parsed.error.issues[0]?.message ?? '입력 정보를 확인해 주세요.');
  }

  const quotaErr = await enforceBrokerAiQuota(req, auth.user?.id ?? '', 'deal_card_ai_copy');
  if (quotaErr) return quotaErr;

  try {
    const input = parsed.data;
    const defaults = await getMarketDefaults().catch(() => null);

    // 지번·도로명이 비공개 조회 문자열로 전달된 경우 공공데이터(건축물대장·토지·공시지가·역세권) 실시간 보강
    const inferredAskKrw = input.priceBand ? parseKoreanPriceKrw(input.priceBand) ?? undefined : undefined;
    const publicEnrichment = input.privateAddressQuery
      ? await enrichDealCardPublicFacts({
          addressQuery: input.privateAddressQuery,
          askingPriceKrw: inferredAskKrw,
          hintUse: input.use,
          timeoutMs: 4500,
        }).catch(() => null)
      : null;

    const effectiveRegion =
      input.region?.trim() || publicEnrichment?.facts.regionDongLabel || '';
    const effectiveUse =
      input.use?.trim() || publicEnrichment?.facts.mainUseLabel || '';

    const regionText = String(effectiveRegion || '');
    const sigunguBench =
      defaults?.capRateBenchmarks
        ? Object.entries(defaults.capRateBenchmarks).find(([k]) => regionText.includes(k))?.[1]
        : getCapRateBenchmark(regionText);

    const mergedRawFacts = {
      ...(publicEnrichment?.facts
        ? {
            ...(publicEnrichment.facts.zoning ? { zoning: publicEnrichment.facts.zoning } : {}),
            ...(publicEnrichment.facts.landPyeong ? { landPyeong: publicEnrichment.facts.landPyeong } : {}),
            ...(publicEnrichment.facts.gfaPyeong ? { gfaPyeong: publicEnrichment.facts.gfaPyeong } : {}),
            ...(publicEnrichment.facts.completionYear
              ? { completionYear: publicEnrichment.facts.completionYear }
              : {}),
            ...(publicEnrichment.facts.hasElevator ? { hasElevator: true } : {}),
            ...(publicEnrichment.facts.parkingCount
              ? { parkingCount: publicEnrichment.facts.parkingCount }
              : {}),
            ...(publicEnrichment.facts.parkingType
              ? { parkingType: publicEnrichment.facts.parkingType }
              : {}),
            ...(publicEnrichment.facts.subwayWalkMinutes
              ? { subwayWalkMinutes: publicEnrichment.facts.subwayWalkMinutes }
              : {}),
            ...(publicEnrichment.facts.stationCountNearby
              ? { stationCountNearby: publicEnrichment.facts.stationCountNearby }
              : {}),
            ...(publicEnrichment.facts.roadContact
              ? { roadContact: publicEnrichment.facts.roadContact }
              : {}),
            ...(publicEnrichment.facts.landShape ? { landShape: publicEnrichment.facts.landShape } : {}),
            ...(publicEnrichment.facts.officialLandCoveragePct
              ? { officialLandCoveragePct: publicEnrichment.facts.officialLandCoveragePct }
              : {}),
          }
        : {}),
      ...(input.facts ?? {}),
    };

    const hasCompetitiveYield =
      typeof mergedRawFacts.yieldPct === 'number' &&
      mergedRawFacts.yieldPct >= 3.5 &&
      sigunguBench !== undefined &&
      Number.isFinite(sigunguBench) &&
      mergedRawFacts.yieldPct > sigunguBench;

    const sanitizedFacts =
      Object.keys(mergedRawFacts).length > 0 || hasCompetitiveYield
        ? {
            ...mergedRawFacts,
            ...(hasCompetitiveYield ? { regionalBenchmarkYieldPct: sigunguBench } : {}),
            ...(mergedRawFacts.memoSummary
              ? {
                  memoSummary:
                    rewriteDealCardBlindPlaceholders(
                      cleanBlindPoints([mergedRawFacts.memoSummary])[0]?.trim() || '',
                    ),
                }
              : {}),
          }
        : undefined;
    const postureInfo = POSTURE_LABELS[input.posture];
    const avoidList = Array.from(
      new Set(
        [input.currentHeadline, ...(input.avoidHeadlines || [])]
          .map((s) => String(s ?? '').trim())
          .filter(Boolean),
      ),
    );
    const avoidPointsList = Array.from(
      new Set((input.avoidPoints || []).map((s) => String(s ?? '').trim()).filter(Boolean)),
    );
    const prompt = buildDealCardCopyPrompt({
      mode: input.mode,
      postureTitle: postureInfo.title,
      postureSubtitle: postureInfo.subtitle,
      region: effectiveRegion,
      use: effectiveUse,
      area: input.area,
      priceBand: input.priceBand,
      currentHeadline: input.currentHeadline,
      avoidHeadlines: avoidList,
      currentPoints: input.currentPoints,
      avoidPoints: avoidPointsList,
      candidateCount: input.candidateCount,
      facts: sanitizedFacts,
    });

    const warnings = new Set<string>();
    let source: 'llm' | 'fallback' = 'llm';

    let llmOut: DealCardCopyLLMOutput | null = null;
    try {
      llmOut = await requestCopy(prompt.systemPrompt, prompt.userPrompt, input.mode);
    } catch (error: unknown) {
      if (error instanceof LLMMockNotAllowedError || isLLMMockNotAllowedError(error)) {
        log.warn('[deal-card/ai-copy] Mock 응답 거부:', error instanceof Error ? error.message : error);
      } else {
        log.error('[deal-card/ai-copy] LLM Error:', error);
      }
      llmOut = null;
    }
    if (!llmOut) {
      source = 'fallback';
      warnings.add(WARN_FALLBACK);
    }

    /** 결정적 후처리: 근거 → 블라인드 → 비장점/미검증 스펙 차단 → (제목) 칩 중복 → 22자 교정 → 엄격 검증 */
    const finalizeLine = (rawLine: string | undefined, isHeadline: boolean): string => {
      const text = String(rawLine ?? '').trim();
      if (!text) return '';
      const { cleaned, stripped } = stripUngroundedNumbers(text, prompt.factContext);
      if (stripped.length > 0) warnings.add(WARN_NUMBERS);
      let line = humanizeSeniorBrokerTone(
        rewriteDealCardBlindPlaceholders(cleanBlindPoints([cleaned || ''])[0] || ''),
      );
      line = stripSubjectiveNumericSpin(line)
        .replace(/시세\s*대비\s*급매/g, '합리적 매입 조건')
        .replace(/급매로\s*나온\s*/g, '')
        .replace(/급매\s*(?=근생|빌딩|사옥|오피스|상가|매물|꼬마)/g, '')
        .replace(/\s+급매$/g, ' 매입 협의')
        .replace(/\s+,/g, ',')
        .replace(/\s+/g, ' ')
        .trim();
      if (isHeadline) line = stripChipRepetition(line, { region: effectiveRegion, use: effectiveUse });
      const lineBudget = isHeadline ? DEAL_CARD_HEADLINE_MAX : DEAL_CARD_LINE_MAX;
      const repaired = repairDealCardLine(line, { max: lineBudget });
      if (repaired !== line.trim()) warnings.add(WARN_REPAIRED);
      const blind = validateBlindPoints([repaired]);
      const safe = rewriteDealCardBlindPlaceholders(
        blind.isValid ? repaired : repairDealCardLine(blind.cleanedPoints[0] || '', { max: lineBudget }),
      );
      if (!isCompleteDealCardLine(safe, lineBudget)) return '';
      if (!isHeadline && isDisqualifiedDealCardStrength(safe, prompt.factContext)) {
        return '';
      }
      return safe;
    };

    const currentRepaired = repairDealCardPoints(
      (input.currentPoints || [])
        .map((p) => stripUngroundedNumbers(p, prompt.factContext).cleaned)
        .filter((p) => !isDisqualifiedDealCardStrength(p, prompt.factContext)),
    );
    const result: DealCardAiCopyResponse['result'] = {};

    if (input.mode === 'points' || input.mode === 'both') {
      const targetCandidateCount = Math.min(8, Math.max(6, input.candidateCount ?? 6));
      const usedKeys = new Set<string>();
      const candidatePool: Array<{ text: string; axis: DealCardPointAxis; preferredRec: boolean }> = [];

      const pushCandidate = (rawText: string | undefined, rawAxis: unknown, preferredRec: boolean) => {
        const finalized = finalizeLine(rawText, false);
        if (!finalized) return;
        const key = finalized.replace(/\s+/g, '');
        if (usedKeys.has(key)) return;
        usedKeys.add(key);
        const idx = candidatePool.length;
        const axis = rawAxis && AXIS_SET.has(String(rawAxis).trim())
          ? normalizePointAxis(rawAxis, idx)
          : inferAxisFromText(finalized, idx);
        candidatePool.push({ text: finalized, axis, preferredRec });
      };

      // 1. LLM pointCandidates & points & alternativePoints 순차 수집
      for (const item of llmOut?.pointCandidates ?? []) {
        pushCandidate(item.text, item.axis, Boolean(item.recommended));
      }
      for (let i = 0; i < (llmOut?.points?.length ?? 0); i++) {
        pushCandidate(llmOut?.points?.[i], undefined, true);
      }
      for (const alt of llmOut?.alternativePoints ?? []) {
        pushCandidate(alt, undefined, false);
      }

      // 2. 공공데이터 실조회 검증 후보 + FactBook 기반 결정적 후보 보충
      for (const pubCand of publicEnrichment?.verifiedCandidates ?? []) {
        pushCandidate(pubCand.text, pubCand.axis, candidatePool.length < 3);
      }

      const f = sanitizedFacts;
      const factDerivedRaw: Array<{ text: string; axis: DealCardPointAxis }> = [];
      if (f && 'yieldPct' in f && typeof f.yieldPct === 'number' && f.yieldPct >= 3.5) {
        const bench =
          'regionalBenchmarkYieldPct' in f && typeof f.regionalBenchmarkYieldPct === 'number'
            ? f.regionalBenchmarkYieldPct
            : undefined;
        factDerivedRaw.push({
          text:
            bench && f.yieldPct > bench
              ? `연 ${f.yieldPct}% 권역 평균 상회`
              : `연 ${f.yieldPct}% 임대수익 확보`,
          axis: 'yield',
        });
      }
      if (f && 'occupancyStatus' in f && typeof f.occupancyStatus === 'string') {
        factDerivedRaw.push({ text: `${f.occupancyStatus} 안정 운영`, axis: 'tenant' });
      }
      if (f && 'anchorCategory' in f && typeof f.anchorCategory === 'string') {
        factDerivedRaw.push({ text: `1층 ${f.anchorCategory} 입점`, axis: 'tenant' });
      }
      if (f && 'subwayWalkMinutes' in f && typeof f.subwayWalkMinutes === 'number') {
        factDerivedRaw.push({
          text:
            f.subwayWalkMinutes <= 4
              ? `역 도보 ${f.subwayWalkMinutes}분 초역세권`
              : `역 도보 ${f.subwayWalkMinutes}분 역세권`,
          axis: 'location',
        });
      }
      if (f?.roadContact) {
        factDerivedRaw.push({ text: `${f.roadContact} 가시성 우수`, axis: 'scarcity' });
      }
      if (f && 'parkingCount' in f && typeof f.parkingCount === 'number' && f.parkingCount >= 2) {
        const pType = 'parkingType' in f && f.parkingType ? `${f.parkingType} ` : '';
        factDerivedRaw.push({ text: `${pType}주차 ${f.parkingCount}대 확보`, axis: 'building' });
      }
      if (f && 'hasElevator' in f && f.hasElevator) {
        factDerivedRaw.push({ text: '승강기 보유·층간 이동 편리', axis: 'building' });
      }
      if (f && 'remodelingYear' in f && typeof f.remodelingYear === 'number') {
        factDerivedRaw.push({ text: `${f.remodelingYear}년 올리모델링 완료`, axis: 'building' });
      } else if (f?.completionYear && new Date().getFullYear() - f.completionYear <= 10) {
        factDerivedRaw.push({ text: `${f.completionYear}년 준공 컨디션 양호`, axis: 'building' });
      }
      if (f && 'farPotential' in f && typeof f.farPotential === 'string') {
        factDerivedRaw.push({ text: `${f.farPotential}·개발 여력`, axis: 'value' });
      }
      if (f && 'zoning' in f && typeof f.zoning === 'string') {
        const shortZ = f.zoning.replace(/^제/, '').replace(/지역$/, '');
        factDerivedRaw.push({ text: `${shortZ} 토지 활용 유리`, axis: 'value' });
      }

      // 미검증 물리 스펙(통창·석재·승강기·주차)을 허위로 채우지 않는 포스처별 안전 현장 문구만 후보 보충에 사용
      const safePostureFallbacks: Record<string, Array<{ text: string; axis: DealCardPointAxis }>> = {
        income: [
          { text: '배후 상권 임차 수요 탄탄', axis: 'location' },
          { text: '공실 부담 적은 근생 입지', axis: 'tenant' },
          { text: '안정적 월세 현금흐름 구조', axis: 'yield' },
          { text: '상권 동선 접면 가시성 확보', axis: 'scarcity' },
          { text: '중장기 토지 자산가치 탄탄', axis: 'value' },
          { text: '다층 근생·업종 구성 유리', axis: 'building' },
        ],
        owner_occupied: [
          { text: '단독 사옥 활용 적합한 구조', axis: 'value' },
          { text: '임직원 출퇴근·방문 동선 편리', axis: 'location' },
          { text: '입주 시기·명도 조건 협의 가능', axis: 'tenant' },
          { text: '사옥 간판 노출 가시성 우수', axis: 'scarcity' },
          { text: '사옥 사용·임대수익 병행 가능', axis: 'yield' },
          { text: '층별 독립 업무공간 구획 유리', axis: 'building' },
        ],
        value_add: [
          { text: '신축·리모델링 가치개선 유망', axis: 'value' },
          { text: '업종 재구성·임대료 개선 여지', axis: 'yield' },
          { text: '배후 업무·상업 수요 탄탄', axis: 'location' },
          { text: '전면 가시성 살린 외관 개선 유리', axis: 'scarcity' },
          { text: '명도 및 사업 일정 협의 가능', axis: 'tenant' },
          { text: '토지 활용도 높은 알짜 필지', axis: 'building' },
        ],
      };

      const postureSafeList = safePostureFallbacks[input.posture] ?? safePostureFallbacks.income;

      for (const item of [...factDerivedRaw, ...postureSafeList]) {
        if (candidatePool.length >= targetCandidateCount) break;
        pushCandidate(item.text, item.axis, false);
      }

      for (const fallbackText of [...currentRepaired, ...GENERIC_POINT_FALLBACKS]) {
        if (candidatePool.length >= targetCandidateCount) break;
        pushCandidate(fallbackText, undefined, false);
      }

      // 3. 상위 3개 추천 선정 (서로 다른 축 우선)
      const pickedIndices: number[] = [];
      const pickedAxes = new Set<DealCardPointAxis>();

      // Pass 1: recommended 플래그 + 축 비중복
      candidatePool.forEach((c, idx) => {
        if (pickedIndices.length >= 3) return;
        if (c.preferredRec && !pickedAxes.has(c.axis)) {
          pickedIndices.push(idx);
          pickedAxes.add(c.axis);
        }
      });
      // Pass 2: 축 비중복 보충
      candidatePool.forEach((c, idx) => {
        if (pickedIndices.length >= 3) return;
        if (!pickedIndices.includes(idx) && !pickedAxes.has(c.axis)) {
          pickedIndices.push(idx);
          pickedAxes.add(c.axis);
        }
      });
      // Pass 3: 남은 후보 순서대로 3개 채움
      candidatePool.forEach((_c, idx) => {
        if (pickedIndices.length >= 3) return;
        if (!pickedIndices.includes(idx)) {
          pickedIndices.push(idx);
        }
      });

      const pickedSet = new Set(pickedIndices);
      const recommendedList = pickedIndices.map((idx) => candidatePool[idx]);
      const reserveList = candidatePool.filter((_c, idx) => !pickedSet.has(idx));

      const pts = recommendedList.map((c) => c.text);
      while (pts.length < 3) {
        pts.push(GENERIC_POINT_FALLBACKS[pts.length] ?? '접근성 좋은 입지');
      }
      result.points = [pts[0], pts[1], pts[2]];
      result.pointCandidates = [
        ...recommendedList.map((c): DealCardPointCandidate => ({
          text: c.text,
          axis: c.axis,
          recommended: true,
        })),
        ...reserveList.slice(0, 5).map((c): DealCardPointCandidate => ({
          text: c.text,
          axis: c.axis,
          recommended: false,
        })),
      ];
    }

    if (input.mode === 'headline' || input.mode === 'both') {
      const finalized = finalizeLine(llmOut?.headline, true);
      const isRepeated =
        input.mode === 'headline' &&
        Boolean(finalized) &&
        avoidList.some((a) => a.replace(/\s+/g, '') === finalized.replace(/\s+/g, ''));
      const headline =
        finalized && !isRepeated
          ? finalized
          : pickFreshDealCardHeadline(
              {
                posture: input.posture,
                points: result.points ?? currentRepaired,
                headline: input.currentHeadline,
                region: effectiveRegion,
                use: effectiveUse,
              },
              avoidList,
            );
      result.headline = headline;
    }

    // 최종 계약 검증 (방어적) — 통과 못 하면 결정적 문구로 교체
    const strict = DealCardCopyStrictOutputSchema.safeParse(result);
    if (!strict.success) {
      log.warn('[deal-card/ai-copy] strict 검증 실패 → 결정적 대체:', strict.error.issues[0]?.message);
      if (result.points) result.points = repairDealCardPoints(result.points, { fillEmpty: true });
      if (result.headline !== undefined) {
        result.headline =
          avoidList.length > 0
            ? pickFreshDealCardHeadline(
                {
                  posture: input.posture,
                  points: result.points ?? currentRepaired,
                  headline: input.currentHeadline,
                  region: effectiveRegion,
                  use: effectiveUse,
                },
                avoidList,
              )
            : deriveDealCardHeadline({
                posture: input.posture,
                points: result.points ?? currentRepaired,
                region: effectiveRegion,
                use: effectiveUse,
              });
      }
    }

    const body: DealCardAiCopyResponse = {
      ok: true,
      result,
      source,
      ...(publicEnrichment?.matched
        ? {
            enrichedMeta: {
              matched: true,
              sourceBadges: publicEnrichment.sourceBadges,
              ...(publicEnrichment.facts.regionDongLabel
                ? { regionDongLabel: publicEnrichment.facts.regionDongLabel }
                : {}),
              ...(publicEnrichment.facts.mainUseLabel
                ? { mainUseLabel: publicEnrichment.facts.mainUseLabel }
                : {}),
              ...(publicEnrichment.facts.landPyeong
                ? { landPyeong: publicEnrichment.facts.landPyeong }
                : {}),
              ...(publicEnrichment.facts.gfaPyeong
                ? { gfaPyeong: publicEnrichment.facts.gfaPyeong }
                : {}),
            },
          }
        : {}),
      ...(warnings.size > 0 ? { warnings: [...warnings] } : {}),
    };
    return NextResponse.json(body);
  } catch (outerErr: unknown) {
    if (isLLMMockNotAllowedError(outerErr)) {
      return buildAiUnavailable503Response();
    }
    return toApiError(outerErr);
  }
}
