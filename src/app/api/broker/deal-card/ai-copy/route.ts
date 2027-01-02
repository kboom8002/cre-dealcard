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
import { evaluateEditorialCraftHardBlocks } from '@/domain/editorial';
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
  validateBlindPoints,
} from '@/lib/deal-card/blind-guard';
import {
  finalizeDealCardCopyLine,
  isPointRedundantWithHeadline,
} from '@/lib/deal-card/ai-copy-finalize';
import { parseKoreanPriceKrw } from '@/lib/deal-card/price-band';
import {
  bandPublicSpecClauseForBlindCard,
  ensureMemoLeaseConstraintsInPoints,
} from '@/lib/deal-card/memo-pairing';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import {
  bandExactAreaTokensInPublicPoint,
  reconcileDealCardHeadlineWithUse,
} from '@/lib/deal-card/readiness';
import {
  extractPrivateEntitiesWithLlm,
  hasAnyExtractedPrivateEntity,
  mergePrivateEntities,
  type ExtractedPrivateEntities,
} from '@/lib/deal-card/private-entity-extractor';
import {
  extractDealCardMemoAuditWithLlm,
  type DealCardMemoAuditLlm,
  type LlmMemoStructuredFacts,
} from '@/lib/deal-card/llm-memo-facts-extractor';
import {
  formatSellerHandoverBenefitLine,
  hasExplicitNegativeEvictionInMemo,
  hasSellerResponsibleHandoverInMemo,
  isCompletionYearNewBuildOnlyMemo,
} from '@/lib/deal-card/llm-memo-facts-reconciler';
import { buildDealCardFactBook } from '@/domain/deal-card/fact-frame';
import { rerankDealCardCombo } from '@/domain/deal-card/combo-reranker';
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
  pickFreshDealCardHeadline,
  repairDealCardLine,
  repairDealCardPoints,
  stripUngroundedNumbers,
} from '@/lib/deal-card/copy-limits';
import { POSTURE_LABELS } from '@/lib/ux/lexicon';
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
  if (/수익률|월세|임대수익|평균\s*상회|수지|매입\s*단가|가격\s*경쟁력/.test(text)) return 'yield';
  if (/만실|임차|입주|명도|카페|은행|병원|의원|약국|프랜차이즈|세입자|전세|무상임대/.test(text)) return 'tenant';
  if (/(?<![지권영광전내이무검방면번통])역|역\s*도보|역세권|상권|배후|접근성|유동|출퇴근/.test(text)) return 'location';
  if (/코너|각지|대로변|접면|가시성|간판|m\s|양면|정방형|공원/.test(text)) return 'scarcity';
  if (/신축(?!\s*검토|\s*부지)|준공|리모델링|올수리|승강기|주차|층고|테라스|자주식/.test(text)) return 'building';
  if (/사옥|용적률|증축|토지|평당|개발|전환|활용|신축/.test(text)) return 'value';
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
  factContext: string,
): Promise<DealCardCopyLLMOutput | null> {
  const temperature = isDeterministicLLMMode() ? 0 : mode === 'headline' ? 0.55 : 0.4;
  let prompt = userPrompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    // 2026-12-31 실매물 10건 벤치마크(안 B): sol(low) 평균 4.45s / p90 4.69s / <8s 10/10
    // (terra: 평균 8.61s / p90 9.88s / <8s 3/10 대비 약 2배 빠름, 품질 동등 이상)
    const llmResult = await callLLM(
      {
        systemPrompt,
        userPrompt: prompt,
        model: getModel('sol'),
        reasoningEffort: 'low',
        temperature,
        maxTokens: 900,
        responseFormat: 'json_object',
      },
      { allowMock: false, timeoutMs: attempt === 0 ? 15_000 : 9_000 },
    );
    if ((llmResult as { isMock?: boolean }).isMock) return null;
    const content = typeof llmResult.content === 'string' ? llmResult.content.trim() : '';
    if (!content) return null;
    const parsed = safeParseAIResponse(content, DealCardCopyLLMOutputSchema);
    const violations = parsed.success ? requiredFieldViolations(mode, parsed.data) : [parsed.error];
    if (parsed.success && violations.length === 0) {
      const craftCheck = evaluateEditorialCraftHardBlocks({
        kind: 'dealcard',
        factContext,
        headline: parsed.data.headline ?? '',
        points: parsed.data.points ?? [],
      });
      if (craftCheck.passed) {
        return parsed.data;
      }
      for (const d of craftCheck.defects) {
        violations.push(`${d.reason} ("${d.quote}")`);
      }
    }
    log.warn(`[deal-card/ai-copy] 출력/Craft 계약 위반 (attempt ${attempt + 1}): ${violations.join(' / ')}`);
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
    const startedAt = Date.now();
    const input = parsed.data;
    const defaults = await getMarketDefaults().catch(() => null);

    // 지번·도로명이 비공개 조회 문자열로 전달된 경우 공공데이터(건축물대장·토지·공시지가·역세권) 실시간 보강.
    // 단일 필지·비도로명 단독·면적 정합성 검증(ledgerTrusted=true) 통과 시에만
    // 메모에 없는 객관적 사실(provenance: 'public')을 FactBook과 Top-3 생성에 함께 활용한다.
    // ledgerTrusted=false 인 경우 D2 정직성 원칙에 따라 공공데이터 속성을 FactBook/Top-3에서 100% 격리한다.
    const inferredAskKrw = input.priceBand ? parseKoreanPriceKrw(input.priceBand) ?? undefined : undefined;
    const isMultiParcel = /(?:외\s*(?:[1-9]\d*|한|두|세)\s*필지|다필지|(?:[2-9]|[1-9]\d+)\s*필지)/.test(
      `${input.privateAddressQuery ?? ''} ${input.facts?.memoSummary ?? ''}`,
    );
    const isRoadOnly =
      /(?:로|길)\s*\d+(?:-\d+)?/.test(input.privateAddressQuery ?? '') &&
      !/[가-힣0-9]동(?:\d+가)?\s*\d+/.test(input.privateAddressQuery ?? '');
    const rawAuditMemo = (input.privateMemoForEntityAudit || '').trim();
    let preAudit: DealCardMemoAuditLlm | null = null;
    const isInitialMemoAudit = Boolean(input.isInitialGeneration && rawAuditMemo.length >= 12);
    const [publicEnrichment, initialAuditRes] = await Promise.all([
      input.privateAddressQuery
        ? enrichDealCardPublicFacts({
            addressQuery: input.privateAddressQuery,
            askingPriceKrw: inferredAskKrw,
            hintUse: input.use,
            timeoutMs: 3000,
            memoLandPyeong: input.facts?.landPyeong,
            memoGfaPyeong: input.facts?.gfaPyeong,
            isMultiParcel,
            isRoadOnly,
          }).catch(() => null)
        : Promise.resolve(null),
      isInitialMemoAudit ? extractDealCardMemoAuditWithLlm(rawAuditMemo) : Promise.resolve(null),
    ]);
    preAudit = initialAuditRes;
    const llmFacts: LlmMemoStructuredFacts | null = preAudit?.facts ?? null;

    const effectiveRegion =
      input.region?.trim() || publicEnrichment?.facts.regionDongLabel || '';
    let effectiveUse = input.use?.trim() || '';
    let effectivePosture = input.posture;
    const isGenericInputUse =
      !effectiveUse ||
      /^(?:임대수익형\s*건물|임대형\s*빌딩|개발·리모델링\s*건물|사옥용\s*건물|상업용\s*빌딩)$/.test(
        effectiveUse,
      );
    if (
      llmFacts?.posture === 'value_add' &&
      !isCompletionYearNewBuildOnlyMemo(rawAuditMemo) &&
      (llmFacts.constraints.demolitionPlanned ||
        llmFacts.constraints.demolitionUnconfirmed ||
        /(?:신축[·\s/]*개발|신축\s*(?:용\s*)?부지|철거|재건축|개발\s*(?:용|부지)|나대지)/.test(rawAuditMemo))
    ) {
      effectivePosture = 'value_add';
      effectiveUse = '신축·개발 부지';
    } else if (
      llmFacts?.use &&
      llmFacts.use.trim().length >= 2 &&
      !(llmFacts.use.includes('메디컬') && !/메디컬\s*빌딩|의원.*과반/.test(rawAuditMemo)) &&
      !(/신축·?개발|신축부지|개발부지/.test(llmFacts.use) && effectivePosture !== 'value_add')
    ) {
      effectiveUse = llmFacts.use.trim();
    } else if (
      isGenericInputUse &&
      effectivePosture !== 'value_add' &&
      publicEnrichment?.ledgerTrusted &&
      publicEnrichment.facts.mainUseLabel
    ) {
      effectiveUse = publicEnrichment.facts.mainUseLabel;
    }

    const regionText = String(effectiveRegion || '');
    const sigunguBench =
      defaults?.capRateBenchmarks
        ? Object.entries(defaults.capRateBenchmarks).find(([k]) => regionText.includes(k))?.[1]
        : getCapRateBenchmark(regionText);

    const mergedRawFacts = { ...(input.facts ?? {}) };
    if (llmFacts) {
      if (llmFacts.landAreaPyeong && llmFacts.landAreaPyeong > 0 && !mergedRawFacts.landPyeong) {
        mergedRawFacts.landPyeong = Math.round(llmFacts.landAreaPyeong * 10) / 10;
      }
      if (llmFacts.gfaPyeong && llmFacts.gfaPyeong > 0 && !mergedRawFacts.gfaPyeong) {
        mergedRawFacts.gfaPyeong = Math.round(llmFacts.gfaPyeong * 10) / 10;
      }
      if (
        llmFacts.explicitTotalMonthlyRentManwon &&
        llmFacts.explicitTotalMonthlyRentManwon > 0 &&
        !mergedRawFacts.totalMonthlyRentManwon
      ) {
        mergedRawFacts.totalMonthlyRentManwon = llmFacts.explicitTotalMonthlyRentManwon;
      }
      if (
        llmFacts.explicitTotalDepositManwon &&
        llmFacts.explicitTotalDepositManwon > 0 &&
        /(?:(?:총|합계|합산)\s*[:：]?\s*(?:임대\s*)?보증금|보증금\s*(?:총액|총합|합계|합산|총|합(?=\s*[:：\d약(])))/.test(
          rawAuditMemo,
        )
      ) {
        mergedRawFacts.estimatedDepositManwon = llmFacts.explicitTotalDepositManwon;
      }
      const constraintNotes: string[] = [];
      if (llmFacts.constraints.evictionUnagreed && hasExplicitNegativeEvictionInMemo(rawAuditMemo)) {
        constraintNotes.push('전층 명도 미합의');
      } else if (hasSellerResponsibleHandoverInMemo(rawAuditMemo)) {
        constraintNotes.push(formatSellerHandoverBenefitLine(rawAuditMemo));
      }
      if (llmFacts.constraints.demolitionPlanned) constraintNotes.push('기존 건물 철거 예정');
      if (llmFacts.constraints.demolitionUnconfirmed) constraintNotes.push('명도·철거 일정 미확정');
      if (llmFacts.constraints.buyerEvictionBurden) constraintNotes.push('명도 매수인 부담');
      if (llmFacts.constraints.tenantSuccessionNote) {
        constraintNotes.push(llmFacts.constraints.tenantSuccessionNote);
      }
      if (constraintNotes.length > 0 && !mergedRawFacts.memoSummary?.includes(constraintNotes[0])) {
        mergedRawFacts.memoSummary = [mergedRawFacts.memoSummary, constraintNotes.join(' · ')]
          .filter(Boolean)
          .join(' / ')
          .slice(0, 1550);
      }
    }
    const verifiedPublicFacts: Record<string, string | number | boolean | undefined> = {};
    if (publicEnrichment?.matched && publicEnrichment.ledgerTrusted === true) {
      const pf = publicEnrichment.facts;
      const hasMemoStationMention = /(?:[가-힣0-9]{2,6}역|지하철|역세권|도보\s*\d+\s*분)/.test(
        `${rawAuditMemo} ${mergedRawFacts.stationName ?? ''} ${mergedRawFacts.memoSummary ?? ''}`,
      );
      if (
        pf.subwayWalkMinutes !== undefined &&
        mergedRawFacts.subwayWalkMinutes === undefined &&
        hasMemoStationMention
      ) {
        verifiedPublicFacts.subwayWalkMinutes = pf.subwayWalkMinutes;
      }
      if (pf.stationCountNearby !== undefined && mergedRawFacts.stationCountNearby === undefined) {
        verifiedPublicFacts.stationCountNearby = pf.stationCountNearby;
      }
      if (pf.roadContact && !mergedRawFacts.roadContact) {
        verifiedPublicFacts.roadContact = pf.roadContact;
      }
      if (pf.zoning && !mergedRawFacts.zoning) {
        verifiedPublicFacts.zoning = pf.zoning;
      }
      if (pf.landShape && !mergedRawFacts.landShape) {
        verifiedPublicFacts.landShape = pf.landShape;
      }
      if (pf.hasElevator === true && mergedRawFacts.hasElevator === undefined) {
        verifiedPublicFacts.hasElevator = true;
      }
      if (pf.parkingCount !== undefined && mergedRawFacts.parkingCount === undefined) {
        verifiedPublicFacts.parkingCount = pf.parkingCount;
      }
      if (pf.parkingType && !mergedRawFacts.parkingType) {
        verifiedPublicFacts.parkingType = pf.parkingType;
      }
      if (pf.completionYear !== undefined && mergedRawFacts.completionYear === undefined) {
        verifiedPublicFacts.completionYear = pf.completionYear;
      }
      if (
        pf.officialLandCoveragePct !== undefined &&
        pf.officialLandCoveragePct >= 55 &&
        mergedRawFacts.officialLandCoveragePct === undefined
      ) {
        verifiedPublicFacts.officialLandCoveragePct = pf.officialLandCoveragePct;
      }
    }
    const hasVerifiedPublicFacts = Object.keys(verifiedPublicFacts).length > 0;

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
    const postureInfo = POSTURE_LABELS[effectivePosture];
    const effectiveCurrentHeadline = input.isInitialGeneration ? '' : input.currentHeadline;
    const effectiveCurrentPoints = input.isInitialGeneration ? [] : input.currentPoints;
    const avoidList = Array.from(
      new Set(
        [effectiveCurrentHeadline, ...(input.avoidHeadlines || [])]
          .map((s) => String(s ?? '').trim())
          .filter(Boolean),
      ),
    );
    const avoidPointsList = Array.from(
      new Set((input.avoidPoints || []).map((s) => String(s ?? '').trim()).filter(Boolean)),
    );
    const promptBase = {
      mode: input.mode,
      postureTitle: postureInfo.title,
      postureSubtitle: postureInfo.subtitle,
      region: effectiveRegion,
      use: effectiveUse,
      area: input.area,
      priceBand: input.priceBand,
      currentHeadline: effectiveCurrentHeadline,
      avoidHeadlines: avoidList,
      currentPoints: effectiveCurrentPoints,
      avoidPoints: avoidPointsList,
      candidateCount: input.candidateCount,
      isInitialGeneration: input.isInitialGeneration,
      facts: sanitizedFacts,
    };
    const memoOnlyFactContext = hasVerifiedPublicFacts
      ? buildDealCardCopyPrompt(promptBase).factContext
      : '';
    const prompt = buildDealCardCopyPrompt({
      ...promptBase,
      ...(hasVerifiedPublicFacts ? { verifiedPublicFacts } : {}),
    });

    const warnings = new Set<string>();
    let source: 'llm' | 'fallback' = 'llm';

    let llmOut: DealCardCopyLLMOutput | null = null;
    let llmExtractedEntities: Partial<ExtractedPrivateEntities> | null = preAudit?.entities ?? null;
    try {
      // Pillar 1: Always run dedicated security entity extractor in parallel with requestCopy
      // (0ms added wall-clock latency) and union with preAudit.entities so colloquial tenants
      // never slip through when the 25-field audit call omits or times out.
      const [copyRes, entityRes] = await Promise.all([
        requestCopy(prompt.systemPrompt, prompt.userPrompt, input.mode, prompt.factContext),
        rawAuditMemo.length >= 12
          ? extractPrivateEntitiesWithLlm(rawAuditMemo)
          : Promise.resolve(null),
      ]);
      llmOut = copyRes;
      if (entityRes) {
        if (!llmExtractedEntities) {
          llmExtractedEntities = entityRes;
        } else {
          llmExtractedEntities = {
            tenants: [...(llmExtractedEntities.tenants ?? []), ...(entityRes.tenants ?? [])],
            buildingNames: [
              ...(llmExtractedEntities.buildingNames ?? []),
              ...(entityRes.buildingNames ?? []),
            ],
            addresses: [...(llmExtractedEntities.addresses ?? []), ...(entityRes.addresses ?? [])],
            ownerContacts: [
              ...(llmExtractedEntities.ownerContacts ?? []),
              ...(entityRes.ownerContacts ?? []),
            ],
            owners: [...(llmExtractedEntities.owners ?? []), ...(entityRes.owners ?? [])],
            roadNames: [...(llmExtractedEntities.roadNames ?? []), ...(entityRes.roadNames ?? [])],
            exactAmounts: [
              ...(llmExtractedEntities.exactAmounts ?? []),
              ...(entityRes.exactAmounts ?? []),
            ],
          };
        }
      }
    } catch (error: unknown) {
      if (error instanceof LLMMockNotAllowedError || isLLMMockNotAllowedError(error)) {
        log.warn('[deal-card/ai-copy] Mock 응답 거부:', error instanceof Error ? error.message : error);
      } else {
        log.error('[deal-card/ai-copy] LLM Error:', error);
      }
      llmOut = null;
    }
    const mergedExtractedEntities = rawAuditMemo
      ? mergePrivateEntities(rawAuditMemo, llmExtractedEntities)
      : null;
    if (!llmOut) {
      source = 'fallback';
      warnings.add(WARN_FALLBACK);
    }

    /** 결정적 후처리 SSOT (`src/lib/deal-card/ai-copy-finalize.ts`) */
    const isDevSiteAsset =
      input.posture === 'value_add' && /신축부지|개발부지/.test(`${effectiveUse} ${prompt.factContext}`);
    const finalizeLine = (rawLine: string | undefined, isHeadline: boolean): string => {
      const finalized = finalizeDealCardCopyLine(rawLine, {
        isHeadline,
        region: effectiveRegion,
        use: effectiveUse,
        factContext: prompt.factContext,
        posture: input.posture,
        isDevSite: isDevSiteAsset,
      });
      if (finalized.strippedNumbers.length > 0) warnings.add(WARN_NUMBERS);
      if (finalized.wasRepaired) warnings.add(WARN_REPAIRED);
      return finalized.line;
    };

    const currentRepaired = repairDealCardPoints(
      (input.currentPoints || [])
        .map((p) => stripUngroundedNumbers(p, prompt.factContext).cleaned)
        .filter((p) => !isDisqualifiedDealCardStrength(p, prompt.factContext)),
    );
    const result: DealCardAiCopyResponse['result'] = {};

    // Wave 1~2 통합 FactBook 동결: 지명/임차 분리 · 7대 서브포스처 · 고위험 추정치 검증 · Tier-3 dealNote 산출
    const factBookMemoText = rawAuditMemo || String(input.facts?.memoSummary || '');
    const factBook = buildDealCardFactBook({
      posture: effectivePosture,
      region: effectiveRegion,
      use: effectiveUse,
      priceBand: input.priceBand,
      askingPriceKrw: inferredAskKrw,
      memoText: factBookMemoText,
      yieldPct:
        sanitizedFacts && 'yieldPct' in sanitizedFacts && typeof sanitizedFacts.yieldPct === 'number'
          ? sanitizedFacts.yieldPct
          : undefined,
      verifiedPublicFacts: hasVerifiedPublicFacts
        ? {
            approvalYear:
              typeof verifiedPublicFacts.completionYear === 'number'
                ? verifiedPublicFacts.completionYear
                : undefined,
            parkingCount:
              typeof verifiedPublicFacts.parkingCount === 'number'
                ? verifiedPublicFacts.parkingCount
                : undefined,
            parkingType:
              verifiedPublicFacts.parkingType === '자주식' || verifiedPublicFacts.parkingType === '기계식'
                ? verifiedPublicFacts.parkingType
                : undefined,
            hasElevator:
              typeof verifiedPublicFacts.hasElevator === 'boolean'
                ? verifiedPublicFacts.hasElevator
                : undefined,
            subwayWalkMinutes:
              typeof verifiedPublicFacts.subwayWalkMinutes === 'number'
                ? verifiedPublicFacts.subwayWalkMinutes
                : undefined,
            stationCountNearby:
              typeof verifiedPublicFacts.stationCountNearby === 'number'
                ? verifiedPublicFacts.stationCountNearby
                : undefined,
            roadContact:
              typeof verifiedPublicFacts.roadContact === 'string'
                ? verifiedPublicFacts.roadContact
                : undefined,
            zoning:
              typeof verifiedPublicFacts.zoning === 'string'
                ? verifiedPublicFacts.zoning
                : undefined,
            officialLandCoveragePct:
              typeof verifiedPublicFacts.officialLandCoveragePct === 'number'
                ? verifiedPublicFacts.officialLandCoveragePct
                : undefined,
          }
        : undefined,
    });

    if (factBook.dealNote) {
      result.dealNote = factBook.dealNote.text;
      result.dealNoteCode = factBook.dealNote.code;
    }

    let rerankedHeadlineChoice = '';

    if (input.mode === 'points' || input.mode === 'both') {
      const targetCandidateCount = Math.min(9, Math.max(6, input.candidateCount ?? 8));
      const usedKeys = new Set<string>();
      const candidatePool: Array<{
        text: string;
        axis: DealCardPointAxis;
        preferredRec: boolean;
        source: 'llm' | 'memo' | 'public' | 'fallback';
      }> = [];

      const pushCandidate = (
        rawText: string | undefined,
        rawAxis: unknown,
        preferredRec: boolean,
        candSource: 'llm' | 'memo' | 'public' | 'fallback' = 'llm',
      ) => {
        const finalized = finalizeLine(rawText, false);
        if (!finalized) return;
        const key = finalized.replace(/[\s·,()]+/g, '');
        if (usedKeys.has(key)) return;
        usedKeys.add(key);
        const idx = candidatePool.length;
        const axis = rawAxis && AXIS_SET.has(String(rawAxis).trim())
          ? normalizePointAxis(rawAxis, idx)
          : inferAxisFromText(finalized, idx);
        candidatePool.push({ text: finalized, axis, preferredRec, source: candSource });
      };

      // 1. LLM pointCandidates & points & alternativePoints 순차 수집
      for (const item of llmOut?.pointCandidates ?? []) {
        pushCandidate(item.text, item.axis, Boolean(item.recommended), 'llm');
      }
      for (let i = 0; i < (llmOut?.points?.length ?? 0); i++) {
        pushCandidate(llmOut?.points?.[i], undefined, true, 'llm');
      }
      for (const alt of llmOut?.alternativePoints ?? []) {
        pushCandidate(alt, undefined, false, 'llm');
      }

      // 2. FactBook(중개인 메모 근거) 기반 결정적 후보 보충
      // 공공데이터 후보는 Top-3 기본 노출/제목에 절대 섞지 않고 아래에서 예비 교체 칩(recommended=false)으로만 붙인다.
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
        const occ = f.occupancyStatus.trim();
        const isUnstableOrConstraint =
          input.posture === 'value_add' ||
          /명도|미합의|미완료|미정|협의|공실|입주\s*불가|전세\s*승계/.test(occ);
        factDerivedRaw.push({
          text: isUnstableOrConstraint ? occ : `${occ} 안정 운영`,
          axis: 'tenant',
        });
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

      const memoSummaryRaw = String(input.facts?.memoSummary || '');
      const hasRetainedOrPendingHandover =
        /(?:임차\s*중|전세\s*승계|명도\s*(?:미합의|미완료|안\s*끝|협의|미정)|전체\s*입주\s*불가|부분\s*공실|잔금\s*(?:시|때)\s*명도)/.test(
          memoSummaryRaw,
        );

      // Extract concrete memo physical/location strengths (층고, 승강기, 주차, 도로 폭, 용도지역, 코너)
      // ahead of generic fillers (Claude T1-03 & T1-05 R9)
      if (memoSummaryRaw) {
        const rawStrengthSrc = rawAuditMemo || memoSummaryRaw;
        const ceilingM = rawStrengthSrc.match(/층고\s*(\d(?:\.\d)?)\s*m/i);
        if (ceilingM) {
          factDerivedRaw.push({
            text: `층고 ${ceilingM[1]}m, 개방형 업무공간 활용`,
            axis: 'building',
          });
        }
        const roadWideM = rawStrengthSrc.match(/(?:전면\s*)?(\d{1,2})\s*m\s*(?:대로|도로|접면)|도로\s*(\d{1,2})\s*m/i);
        if (roadWideM) {
          const w = parseInt(roadWideM[1] || roadWideM[2] || '0', 10);
          if (w >= 20) {
            factDerivedRaw.push({ text: `${w}m 대로 접면, 전면 가시성 우수`, axis: 'scarcity' });
          } else if (w >= 8) {
            factDerivedRaw.push({ text: `${w}m 도로 접면, 차량 진출입 양호`, axis: 'scarcity' });
          }
        }
        const zoneM = rawStrengthSrc.match(/(?:제)?([123]종\s*(?:일반|전용)?주거|준주거|일반상업|근린상업|준공업)\s*지역?/);
        if (zoneM && input.posture === 'value_add') {
          const zLabel = zoneM[1].replace(/\s+/g, '');
          factDerivedRaw.push({
            text: `${/^[123]종/.test(zLabel) ? `제${zLabel}` : zLabel}지역 개발 여력`,
            axis: 'value',
          });
        }
      }

      // Extract explicit posture-specific constraints from memo BEFORE neutral fallback fillers
      if (memoSummaryRaw) {
        if (input.posture === 'value_add') {
          const sellerHandoverSource = rawAuditMemo || memoSummaryRaw;
          const hasPositiveSellerHandover = hasSellerResponsibleHandoverInMemo(sellerHandoverSource);
          if (hasPositiveSellerHandover) {
            factDerivedRaw.push({
              text: formatSellerHandoverBenefitLine(sellerHandoverSource),
              axis: 'tenant',
            });
          }
          const devConstraintChecks: Array<[RegExp, string, DealCardPointAxis]> = [
            [/명도[^\n,.]{0,24}소송|소송\s*중|명도\s*소송/, '명도 미해결·일부 소송 진행 중', 'tenant'],
            [/명도\s*매수[인자]\s*(?:책임|부담)|매수[인자]\s*명도\s*(?:책임|부담)|매수[인자](?:이|가)\s*(?:해야|부담|책임)/, '명도 미협의·매수인 부담', 'tenant'],
            ...(hasPositiveSellerHandover
              ? []
              : ([
                  [/명도\s*(?:아직\s*안\s*끝|미완료|미합의|미협의|미확정|협의\s*안\s*됨|미정|일정\s*미정|협의\s*필요)/, '명도 협의 필요', 'tenant'],
                ] as Array<[RegExp, string, DealCardPointAxis]>)),
            [/건축심의(?:가|는|도)?\s*접수\s*전/, '건축심의 접수 전·인허가 미확정', 'value'],
            [/건축허가(?:가|는|도)?\s*(?:아직\s*)?(?:안\s*받|미취득|미승인|전|없)/, '건축허가 미취득·인허가 확인', 'value'],
            [/토지거래허가(?:구역)?\s*(?:확인|대상|필요)/, '토지거래허가 대상 여부 확인', 'value'],
            [/제소전화해\s*미체결/, '제소전화해 미체결·확인 필요', 'tenant'],
            [/인허가(?:가|는|도)?\s*(?:아직\s*)?(?:미확정|미정|확인\s*필요)/, '신축 인허가 미확정·조건 확인', 'value'],
            [/철거비\s*매수자\s*부담/, '철거비 매수자 부담', 'value'],
            [/(?:(\d+\s*층|지하)\s*(?:은|는|이|가)?\s*공실)/, '공실 포함·현황 확인 필요', 'tenant'],
            [/전세\s*(?:승계|\d)/, '전세 계약 승계 확인', 'tenant'],
            [/도로\s*(\d{1,2})\s*m/i, '전면 도로 폭 확인', 'location'],
          ];
          for (const [re, label, axis] of devConstraintChecks) {
            const cm = memoSummaryRaw.match(re);
            if (!cm) continue;
            if (label === '공실 포함·현황 확인 필요' && cm[1]) {
              factDerivedRaw.push({ text: `${cm[1].trim()} 공실·현황 확인 필요`, axis });
            } else if (label === '전면 도로 폭 확인' && cm[1]) {
              factDerivedRaw.push({ text: `전면 도로 ${cm[1]}m 접면`, axis });
            } else {
              factDerivedRaw.push({ text: label, axis });
            }
          }
        } else if (input.posture === 'owner_occupied') {
          if (/전\s*층\s*명도\s*(?:시기\s*)?(?:협의\s*중\s*)?(?:미합의|합의\s*전|미확정)|잔금\s*(?:시|때)\s*전\s*층\s*명도\s*미확정|잔금일\s*전체\s*입주\s*불가|전\s*층\s*사용\s*미확정|명도\s*시기\s*(?:협의\s*중\s*)?미확정/.test(memoSummaryRaw)) {
            factDerivedRaw.push({
              text: /미확정/.test(memoSummaryRaw)
                ? '전층 명도 미확정·입주일 협의'
                : '전층 명도 미합의·입주 협의',
              axis: 'tenant',
            });
          }
          const succMatch = memoSummaryRaw.match(/(\d+\s*층)[^\n,.]{0,20}(20\d{2})\s*년[^\n,.]{0,12}승계/);
          if (succMatch) {
            factDerivedRaw.push({ text: `${succMatch[1].replace(/\s+/g, '')} ${succMatch[2]}년까지 임차 승계`, axis: 'tenant' });
          }
          const immVacant = memoSummaryRaw.match(/(\d+\s*층)\s*(?:은|는|이|가)?\s*공실\s*(?:즉시\s*입주)?/);
          if (immVacant) {
            factDerivedRaw.push({ text: `${immVacant[1].trim()} 공실·직접 입주 협의`, axis: 'tenant' });
          }
          const partEvict = memoSummaryRaw.match(/(\d+\s*[~-]\s*\d+\s*층)\s*잔금\s*(?:시|때)\s*명도/);
          if (partEvict) {
            factDerivedRaw.push({ text: `${partEvict[1].replace(/\s+/g, '')} 잔금 시 명도`, axis: 'tenant' });
          }
          const jeonseSucc = memoSummaryRaw.match(/(\d+\s*층)\s*전세\s*승계/);
          if (jeonseSucc) {
            factDerivedRaw.push({ text: `${jeonseSucc[1].trim()} 전세 승계 조건`, axis: 'tenant' });
          }
        }
      }

      // Claude T1-06 (R10): Surface grounded station walk ('걸어서 N분' included) + completion year ahead of abstract fillers
      if (mergedRawFacts.stationName && mergedRawFacts.subwayWalkMinutes) {
        const compYrPart = mergedRawFacts.completionYear
          ? `, ${mergedRawFacts.completionYear}년 준공`
          : '';
        factDerivedRaw.push({
          text: `${mergedRawFacts.stationName} 도보 ${mergedRawFacts.subwayWalkMinutes}분${compYrPart}`,
          axis: 'location',
        });
      } else if (mergedRawFacts.completionYear) {
        factDerivedRaw.push({
          text: `${mergedRawFacts.completionYear}년 준공 건물 컨디션`,
          axis: 'building',
        });
      }

      // 미검증 물리 스펙(통창·석재·승강기·주차·근생·간판·안정적 현금흐름)을 허위로 채우지 않는 중립 문구만 후보 보충에 사용
      const safePostureFallbacks: Record<string, Array<{ text: string; axis: DealCardPointAxis }>> = {
        income: [
          { text: '임대차 현황·조건 확인 가능', axis: 'location' },
          { text: '매입·임대 조건 현장 확인', axis: 'tenant' },
          { text: '입지·상권 여건 확인 가능', axis: 'location' },
          { text: '다층 수익형 활용 검토', axis: 'building' },
          { text: '층별 임대 구성 확인 가능', axis: 'yield' },
          { text: '현장 실사·임대차 검토 가능', axis: 'value' },
        ],
        owner_occupied: hasRetainedOrPendingHandover
          ? [
              { text: '부분 입주·명도 일정 확인 필요', axis: 'tenant' },
              { text: '임대차 승계·입주 시기 협의', axis: 'value' },
              { text: '임직원 출퇴근·방문 동선', axis: 'location' },
              { text: '사옥·임대 병행 활용 검토', axis: 'yield' },
              { text: '층별 독립 업무공간 구획', axis: 'building' },
              { text: '자가 사용 목적 검토 적합', axis: 'scarcity' },
            ]
          : [
              { text: '단독 사옥 활용 검토 가능', axis: 'value' },
              { text: '임직원 출퇴근·방문 동선', axis: 'location' },
              { text: '입주 시기·명도 조건 협의', axis: 'tenant' },
              { text: '사옥·임대 병행 활용 검토', axis: 'yield' },
              { text: '층별 독립 업무공간 구획', axis: 'building' },
              { text: '자가 사용 목적 검토 적합', axis: 'scarcity' },
            ],
        value_add: [
          { text: '명도·인허가·철거 조건 확인', axis: 'tenant' },
          { text: '신축·리모델링 사업성 검토', axis: 'value' },
          { text: '도로·대지 조건 현장 확인', axis: 'location' },
          { text: '외관·공간 개선 활용 검토', axis: 'scarcity' },
          { text: '명도·사업 일정 조건 협의', axis: 'yield' },
          { text: '중장기 토지 활용 검토', axis: 'building' },
        ],
      };

      const postureSafeList = safePostureFallbacks[input.posture] ?? safePostureFallbacks.income;

      for (const item of factDerivedRaw) {
        if (candidatePool.length >= targetCandidateCount) break;
        pushCandidate(item.text, item.axis, false, 'memo');
      }
      for (const item of postureSafeList) {
        if (candidatePool.length >= targetCandidateCount) break;
        pushCandidate(item.text, item.axis, false, 'fallback');
      }

      for (const fallbackText of [...currentRepaired, ...GENERIC_POINT_FALLBACKS]) {
        if (candidatePool.length >= targetCandidateCount) break;
        pushCandidate(fallbackText, undefined, false, 'fallback');
      }

      // 3. Wave 2 1+3 조합 단위 결정론 리랭커 실행 (제목 후보 1~3안 × 장점 후보 풀 전수 최적화)
      const headlineCandidatesForRerank: string[] = [];
      if (input.mode === 'both') {
        const rawHeads = [llmOut?.headline, ...(llmOut?.headlines ?? [])];
        for (const rh of rawHeads) {
          const fh = finalizeLine(rh, true);
          if (fh && !headlineCandidatesForRerank.includes(fh)) {
            headlineCandidatesForRerank.push(fh);
          }
        }
      }
      if (headlineCandidatesForRerank.length === 0 && input.currentHeadline) {
        headlineCandidatesForRerank.push(input.currentHeadline);
      }

      const reranked = rerankDealCardCombo({
        headlineCandidates: headlineCandidatesForRerank,
        candidatePool,
        factBook,
        memoText: factBookMemoText,
        chips: {
          region: effectiveRegion,
          use: effectiveUse,
          area: input.area,
          priceBand: input.priceBand,
        },
        injectedFewShotPhrases: prompt.injectedFewShotPhrases,
        isRedundantWithHeadline: isPointRedundantWithHeadline,
      });

      rerankedHeadlineChoice = reranked.selectedHeadline;
      const recommendedList = reranked.recommendedList;
      const reserveList = reranked.reserveList;
      const allowedSlotsMap = new Map(
        reranked.scoredReserves.map((r) => [r.candidate.text, r.allowedSlots]),
      );

      const pts = recommendedList.map((c) => c.text);
      while (pts.length < 3) {
        pts.push(GENERIC_POINT_FALLBACKS[pts.length] ?? '입지·상권 여건 확인 가능');
      }
      // Hybrid-Replace: 명도 소송·명시적 미합의·위반건축물·허가 미취득 등 순수 법적 Tier-3는
      // result.dealNote로 분리하므로 장점 3줄을 방어 문구로 덮어쓰지 않는다.
      // 단, 2건 이상 Tier-3 법적 조건이 동시에 감지되어 extra_tier3_*로 밀린 경우 2번째 중대 조건이
      // 완전 증발하지 않도록 3번 슬롯에 간결하게 보존한다 (Wave 11.5 Seam Closure).
      const isPureLegalDealNote =
        factBook.dealNote !== null &&
        factBook.dealNote.code !== 'rent_free' &&
        factBook.dealNote.code !== 'jeonse_mixed';
      const extraTier3Notices = factBook.editorNotices.filter((n) =>
        n.code.startsWith('extra_tier3_'),
      );
      if (isPureLegalDealNote) {
        // Wave 12A (T1-09/T1-05 R8): Keep pure legal eviction in dealNote, while STILL preserving
        // posture-critical financial/zoning/vacancy constraints (monthly rent, deposit/jeonse, zoning/road).
        const nextPts: [string, string, string] = ensureMemoLeaseConstraintsInPoints(
          factBookMemoText,
          [pts[0], pts[1], pts[2]],
          { posture: effectivePosture, skipEvictionConstraint: true },
        );
        const extraLegalNotice = extraTier3Notices.find(
          (n) =>
            n.code !== 'extra_tier3_rent_free' && n.code !== 'extra_tier3_jeonse_mixed',
        );
        if (extraLegalNotice) {
          const secondaryLineMap: Record<string, string> = {
            extra_tier3_permit_pending: '신축 인허가 미확정·조건 확인',
            extra_tier3_illegal_building: '대장상 위반건축물 현황 확인',
            extra_tier3_eviction_unagreed: '전층 명도 합의 전·일정 확인',
            extra_tier3_eviction_lawsuit: '일부 층 명도 소송 진행 확인',
          };
          const secondaryCopy = secondaryLineMap[extraLegalNotice.code];
          const joinedPts = nextPts.join(' ');
          const alreadyCovered =
            (extraLegalNotice.code === 'extra_tier3_permit_pending' && /허가|인허가|건축심의/.test(joinedPts)) ||
            (extraLegalNotice.code === 'extra_tier3_illegal_building' && /위반/.test(joinedPts)) ||
            (extraLegalNotice.code === 'extra_tier3_eviction_unagreed' && /명도/.test(joinedPts)) ||
            (extraLegalNotice.code === 'extra_tier3_eviction_lawsuit' && /소송/.test(joinedPts));
          if (secondaryCopy && !alreadyCovered) {
            nextPts[2] = secondaryCopy;
          }
          // Hybrid-Replace Slot Lock (ChatGPT T1-07 & Claude T1-03 R9):
          // Keep 2nd Tier-3 legal notice strictly at index 2 (3번 포인트) so indices 0 & 1 remain positive strengths!
          const isTier3SlotLine = (s: string) =>
            /인허가\s*(?:미확정|미정|확인)|건축\s*허가\s*(?:미취득|취득\s*전)|건축심의|위반건축물|명도\s*소송|전층\s*명도\s*(?:합의\s*전|협의\s*전|미합의)/.test(s);
          const tier3Idx = nextPts.findIndex((p) => isTier3SlotLine(p));
          if (tier3Idx === 0 || tier3Idx === 1) {
            const tier3Line = nextPts[tier3Idx];
            const swapLine = nextPts[2];
            nextPts[tier3Idx] = swapLine;
            nextPts[2] = tier3Line;
          }
          // Ensure slots 0 & 1 don't hold duplicate eviction/lawsuit text already in dealNote
          if (
            factBook.dealNote?.code === 'eviction_unagreed' ||
            factBook.dealNote?.code === 'eviction_lawsuit'
          ) {
            const positivePool = [...candidatePool, ...factDerivedRaw]
              .map((c) => finalizeLine(c.text, false))
              .filter(
                (t) =>
                  Boolean(t) &&
                  !/명도|소송|인허가|건축허가|확인\s*가능|현장\s*확인|여건\s*확인/.test(t) &&
                  !nextPts.includes(t),
              );
            for (const slotIdx of [0, 1] as const) {
              if (/명도|소송/.test(nextPts[slotIdx]) && positivePool.length > 0) {
                nextPts[slotIdx] = positivePool.shift()!;
              }
            }
          }
        } else {
          // ChatGPT T1-03 & Claude T1-04 (R10): Single Tier-3 legal condition lives ONLY in Hybrid-Replace dealNote.
          // Never duplicate the SAME eviction/lawsuit/permit/illegal condition into points[0..2]!
          const dnCode = factBook.dealNote?.code;
          const isSameAsDealNote = (line: string): boolean => {
            if (dnCode === 'eviction_unagreed') {
              return /명도\s*(?:합의\s*전|협의\s*전|미합의|미협의|미확정)|전층\s*명도/.test(line);
            }
            if (dnCode === 'eviction_lawsuit') {
              return /명도[^\n,.]{0,12}소송|소송\s*진행/.test(line);
            }
            if (dnCode === 'permit_pending') {
              return /인허가\s*(?:미확정|미정|확인)|건축\s*허가\s*(?:미취득|취득\s*전)/.test(line);
            }
            if (dnCode === 'illegal_building') {
              return /위반\s*건축물/.test(line);
            }
            return false;
          };
          const positiveBackfill = [
            ...candidatePool.map((c) => finalizeLine(c.text, false)),
            ...factDerivedRaw.map((c) => finalizeLine(c.text, false)),
            mergedRawFacts.parkingCount && mergedRawFacts.parkingCount >= 5
              ? `${mergedRawFacts.parkingType ? `${mergedRawFacts.parkingType} ` : ''}주차 ${mergedRawFacts.parkingCount >= 10 ? 10 : 5}대 이상${mergedRawFacts.hasElevator ? '·승강기 보유' : ' 확보'}`
              : '',
            mergedRawFacts.stationName && mergedRawFacts.subwayWalkMinutes
              ? `${mergedRawFacts.stationName} 도보 ${mergedRawFacts.subwayWalkMinutes}분`
              : '',
            mergedRawFacts.completionYear ? `${mergedRawFacts.completionYear}년 준공 건물 컨디션` : '',
          ].filter(
            (t) =>
              Boolean(t) &&
              !isSameAsDealNote(t) &&
              !/명도|소송|중장기\s*토지\s*보유/.test(t) &&
              !nextPts.some((p) => p.replace(/\s+/g, '') === t.replace(/\s+/g, '')),
          );
          for (let slotIdx = 0; slotIdx < 3; slotIdx++) {
            if (isSameAsDealNote(nextPts[slotIdx]) && positiveBackfill.length > 0) {
              const rep = positiveBackfill.shift()!;
              nextPts[slotIdx] = rep;
            }
          }
        }
        result.points = nextPts;
      } else {
        result.points = ensureMemoLeaseConstraintsInPoints(
          factBookMemoText,
          [pts[0], pts[1], pts[2]],
          { posture: effectivePosture },
        );
      }
      // Claude T1-04 (R7): Never label AI/memo-generated draft points as 'broker' ('직접 입력');
      // 'broker' is reserved strictly for points manually edited by the broker in Card4ConfirmCard.
      if (hasVerifiedPublicFacts && result.points) {
        result.pointProvenance = result.points.map((pt) => {
          if (/보증금|월세|월\s*임대료|임대수익|전세|렌트프리|무상임대|공실|명도|인허가|재계약/.test(pt)) {
            return 'ai';
          }
          const groundedInFull = !isDisqualifiedDealCardStrength(pt, prompt.factContext);
          const strippedInMemoOnly =
            stripUngroundedNumbers(pt, memoOnlyFactContext).stripped.length > 0;
          const disqualifiedInMemoOnly = isDisqualifiedDealCardStrength(pt, memoOnlyFactContext);
          return groundedInFull && (strippedInMemoOnly || disqualifiedInMemoOnly) ? 'public' : 'ai';
        }) as ['public' | 'broker' | 'ai', 'public' | 'broker' | 'ai', 'public' | 'broker' | 'ai'];
      } else {
        result.pointProvenance = ['ai', 'ai', 'ai'];
      }

      // 검증된 공공데이터 참고 후보는 Top-3 밖의 중개인 선택형 예비 칩(recommended: false)으로만 추가
      // Claude T1-09 (R10): Enforce locked '렌트프리' terminology on reserve candidates too.
      const finalReserveCandidates: DealCardPointCandidate[] = reserveList.map((c) => ({
        text: c.text.replace(/무상\s*임대/g, '렌트프리'),
        axis: c.axis,
        recommended: false,
        ...(allowedSlotsMap.get(c.text)?.length
          ? { allowedSlots: allowedSlotsMap.get(c.text) }
          : {}),
      }));
      const existingCandidateKeys = new Set(
        [...recommendedList, ...reserveList].map((c) => c.text.replace(/\s+/g, '')),
      );
      const topPtsHasParking = (result.points ?? []).some((p) => /주차/.test(p));
      const topPtsHasElevator = (result.points ?? []).some((p) => /승강기|엘리베이터/.test(p));
      if (publicEnrichment?.ledgerTrusted) {
        for (const pubCand of publicEnrichment.verifiedCandidates) {
          const bandedPub = bandPublicSpecClauseForBlindCard(pubCand.text, {
            isDevSite: isDevSiteAsset,
          });
          const maskedPub = cleanBlindPoints([bandedPub])[0] || '';
          const repairedPub = repairDealCardLine(maskedPub);
          if (!repairedPub) continue;
          const isRedundantParkingOnly =
            topPtsHasParking && /주차/.test(repairedPub) && !/승강기|코너|역세권/.test(repairedPub);
          const isRedundantElevatorOnly =
            topPtsHasElevator && /승강기/.test(repairedPub) && !/주차|코너|역세권/.test(repairedPub);
          if (isRedundantParkingOnly || isRedundantElevatorOnly) continue;
          const k = repairedPub.replace(/\s+/g, '');
          if (existingCandidateKeys.has(k)) continue;
          existingCandidateKeys.add(k);
          finalReserveCandidates.push({
            text: repairedPub,
            axis: pubCand.axis,
            recommended: false,
          });
        }
      }

      // Claude T1-09 (R9): Drop hollow '~확인 가능' / '~현장 확인' reserve candidates when concrete memo/LLM candidates exist
      const hollowReserveRe = /(?:현장\s*확인|조건\s*확인\s*가능|여건\s*확인\s*가능|구성\s*확인\s*가능|조건\s*확인)$/;
      const richReserves = finalReserveCandidates.filter((c) => !hollowReserveRe.test(c.text.trim()));
      const prunedReserves = richReserves.length >= 2 ? richReserves : finalReserveCandidates;

      // Sync final result.points into recommended candidates so editor candidates always include reconciled rent/deposit/dev specs
      const syncedRecommended: DealCardPointCandidate[] = (result.points ?? []).map((pt, idx) => ({
        text: pt,
        axis:
          recommendedList.find((c) => c.text === pt)?.axis ??
          inferAxisFromText(pt, idx),
        recommended: true,
      }));
      const recKeys = new Set(syncedRecommended.map((c) => c.text.replace(/\s+/g, '')));
      const dedupedReserves = prunedReserves.filter((c) => !recKeys.has(c.text.replace(/\s+/g, '')));

      result.pointCandidates = [
        ...syncedRecommended,
        ...dedupedReserves.slice(0, Math.max(0, 8 - syncedRecommended.length)),
      ];
    }

    const buildNonWeakFallbackHeadline = (): string => {
      const cleanRegion = effectiveRegion || '';
      const cleanUse = effectiveUse || (effectivePosture === 'owner_occupied' ? '사옥용 빌딩' : '근생 빌딩');
      const stationHint =
        mergedRawFacts.stationName && mergedRawFacts.subwayWalkMinutes
          ? `${mergedRawFacts.stationName} 도보 ${mergedRawFacts.subwayWalkMinutes}분`
          : mergedRawFacts.stationName || '';
      const cornerHint = /코너|각지/.test(rawAuditMemo) ? '코너 ' : '';
      const candidate = stationHint
        ? `${stationHint} ${cleanUse}`
        : `${cleanRegion} ${cornerHint}${cleanUse}`.trim();
      return repairDealCardLine(candidate, { max: DEAL_CARD_HEADLINE_MAX }) || `${cleanRegion} ${cleanUse}`.trim();
    };
    const isWeakVacancyHeadline = (h: string): boolean =>
      (effectivePosture === 'income' || effectivePosture === 'owner_occupied') &&
      /(?:일부\s*)?공실\s*(?:근생|빌딩|사옥|오피스|건물)/.test(h);

    if (input.mode === 'headline' || input.mode === 'both') {
      const finalized = rerankedHeadlineChoice || finalizeLine(llmOut?.headline, true);
      // Claude T1-09 (R9) & Wave 14C: Never lead an income/owner headline with weakness ("일부 공실 빌딩/사옥")
      const isWeakIncomeHeadline = Boolean(finalized) && isWeakVacancyHeadline(finalized);
      const isRepeated =
        input.mode === 'headline' &&
        Boolean(finalized) &&
        avoidList.some((a) => a.replace(/\s+/g, '') === finalized.replace(/\s+/g, ''));
      let rawSelectedHeadline =
        finalized && !isRepeated && !isWeakIncomeHeadline
          ? finalized
          : pickFreshDealCardHeadline(
              {
                posture: input.posture,
                points: (result.points ?? currentRepaired).filter((p) => !/공실/.test(p)),
                headline: input.currentHeadline,
                region: effectiveRegion,
                use: effectiveUse,
              },
              avoidList,
            );
      if (isWeakVacancyHeadline(rawSelectedHeadline)) {
        rawSelectedHeadline = buildNonWeakFallbackHeadline();
      }
      result.headline = bandExactAreaTokensInPublicPoint(
        reconcileDealCardHeadlineWithUse(rawSelectedHeadline, effectiveUse),
        input.posture === 'value_add' ? '토지' : '연면적',
      ).replace(/([가-힣0-9]{2,8}역)\s+(\d{1,2}\s*분)/g, '$1 도보 $2');
    }

    // Pillar 2: Lightweight Post-Generation LLM Fact-Consistency Critic & 1-Shot Repair Pass
    // Only triggers on live LLM 'both' runs (0 overhead in Vitest or fallback); ensures natural copy with zero contradictions/omissions.
    if (
      source === 'llm' &&
      input.mode === 'both' &&
      result.points &&
      result.headline &&
      rawAuditMemo.length >= 20 &&
      process.env.NODE_ENV !== 'test' &&
      process.env.VITEST !== 'true'
    ) {
      try {
        const criticRes = await callLLM(
          {
            systemPrompt: [
              '당신은 한국 상업용 부동산 블라인드 딜카드 최종 검수관입니다.',
              '원문 메모와 생성된 (제목, 장점 3줄, 참고 줄)을 대조해 결함이 있으면 최소 교정 JSON을 반환하세요.',
              '반드시 순수 JSON만 반환: {"ok":true} 또는 {"ok":false,"headline":"...","points":["...","...","..."]}',
              '검수 규칙(위반 시에만 ok:false):',
              '1) 원문에 없는 매도인 명도·2개 역 미근거 더블역세권·명도 가능 반전·비문("대지 단독 사옥 규모") 제거',
              '2) 임대수익형 제목에 "일부 공실" 약점 선행 금지(역·코너·용도 우선)',
              '3) 렌트프리 종료 연월(예: 2028년 2월까지) 누락 및 2줄 이상 렌트프리 중복 제거',
              '4) 지번·건물명·상호·소유주·정밀 금액(월 210만 등) 노출 절대 금지(반드시 구간 유지)',
              '5) 2차 법적 조건(인허가 미확정 등)이 있으면 반드시 3번(마지막) 장점에 두고 1·2번은 긍정 강점 유지',
            ].join('\n'),
            userPrompt: JSON.stringify({
              posture: effectivePosture,
              memo: rawAuditMemo.slice(0, 1800),
              headline: result.headline,
              points: result.points,
              dealNote: result.dealNote ?? null,
            }),
            model: getModel('sol'),
            reasoningEffort: 'low',
            temperature: 0,
            maxTokens: 450,
            responseFormat: 'json_object',
          },
          { allowMock: false, timeoutMs: 6_000 },
        );
        if (!(criticRes as { isMock?: boolean }).isMock && typeof criticRes.content === 'string') {
          const mJson = criticRes.content.match(/\{[\s\S]*\}/);
          if (mJson) {
            const parsedCritic = JSON.parse(mJson[0]) as {
              ok?: boolean;
              headline?: unknown;
              points?: unknown;
            };
            if (parsedCritic.ok === false) {
              if (typeof parsedCritic.headline === 'string' && parsedCritic.headline.trim()) {
                const fh = finalizeLine(parsedCritic.headline, true);
                if (fh && !isWeakVacancyHeadline(fh)) result.headline = fh;
              }
              if (Array.isArray(parsedCritic.points) && parsedCritic.points.length === 3) {
                const repairedPts = parsedCritic.points.map((p) =>
                  finalizeLine(typeof p === 'string' ? p : '', false),
                );
                if (repairedPts.every((p) => p.length >= 6)) {
                  result.points = [repairedPts[0], repairedPts[1], repairedPts[2]];
                }
              }
            }
          }
        }
      } catch {
        // Non-blocking critic fallback — deterministic gates below still protect output
      }
    }

    // Wave 14C (Pillar 4 live catch): Deduplicate points that verbatim repeat result.dealNote (e.g. "일부 층 명도 소송 진행 중")
    if (result.points && typeof result.dealNote === 'string' && result.dealNote.trim()) {
      const dealNoteCore = result.dealNote.replace(/^참고:\s*/, '').replace(/\s+/g, '');
      const reserveTexts = (result.pointCandidates || [])
        .map((c) => c.text)
        .filter((t) => {
          const norm = t.replace(/\s+/g, '');
          return norm && norm !== dealNoteCore && !result.points!.some((p) => p.replace(/\s+/g, '') === norm);
        });
      const fallbackConcrete =
        mergedRawFacts.parkingCount && mergedRawFacts.parkingCount >= 5
          ? `${mergedRawFacts.parkingType ? `${mergedRawFacts.parkingType} ` : ''}주차 ${mergedRawFacts.parkingCount >= 10 ? 10 : 5}대 이상${mergedRawFacts.hasElevator ? '·승강기 보유' : ' 확보'}`
          : mergedRawFacts.roadWidthMeters
            ? `전면 ${mergedRawFacts.roadWidthMeters}m 도로 접면`
            : '';
      const nextPts: [string, string, string] = [result.points[0], result.points[1], result.points[2]];
      for (let i = 0; i < 3; i++) {
        const ptNorm = nextPts[i].replace(/\s+/g, '');
        if (ptNorm === dealNoteCore || (dealNoteCore.length >= 8 && ptNorm.includes(dealNoteCore))) {
          const repl = reserveTexts.shift() || fallbackConcrete;
          if (repl) nextPts[i] = repl;
        }
      }
      result.points = nextPts;
    }

    // Claude T1-04 & T1-05: Self-publish-gate pass so unedited AI drafts & reserve chips
    // never ship narrow area leaks, sub-street alleys, dangling ratios, or extracted private entities.
    const selfGateOpts = {
      memoText: rawAuditMemo || String(input.facts?.memoSummary || ''),
      extractedPrivateEntities: mergedExtractedEntities,
    };
    const isSingleLinePublishSafe = (text: string, isHeadlineLine: boolean): boolean => {
      const candidate = String(text || '').trim();
      if (!candidate) return false;
      const g = evaluateDealCardPublishContent(
        {
          region: effectiveRegion,
          use: effectiveUse,
          area: input.area,
          priceBand: input.priceBand,
          headline: isHeadlineLine ? candidate : '',
          points: isHeadlineLine ? [] : [candidate],
          landAreaPyung: typeof mergedRawFacts.landPyeong === 'number' ? mergedRawFacts.landPyeong : null,
          gfaPyung: typeof mergedRawFacts.gfaPyeong === 'number' ? mergedRawFacts.gfaPyeong : null,
        },
        selfGateOpts,
      );
      return g.ok || g.code === 'BLIND_PRICE_BAND_INVALID' || g.code === 'DEALCARD_PLACEHOLDER_COPY';
    };
    if (Array.isArray(result.pointCandidates)) {
      result.pointCandidates = result.pointCandidates.filter((c) =>
        isSingleLinePublishSafe(c.text, false),
      );
    }
    if (result.points) {
      const safeFallbackPts = (result.pointCandidates || [])
        .map((c) => c.text)
        .filter((t) => isSingleLinePublishSafe(t, false));
      const cleanPts: [string, string, string] = [result.points[0], result.points[1], result.points[2]];
      const activeHeadlineForDedup = result.headline || '';
      for (let i = 0; i < 3; i++) {
        if (isSingleLinePublishSafe(cleanPts[i], false)) continue;
        const replacement =
          safeFallbackPts.find(
            (cand) =>
              !cleanPts.some((existing, j) => j !== i && existing === cand) &&
              !isPointRedundantWithHeadline(activeHeadlineForDedup, cand),
          ) ??
          safeFallbackPts.find(
            (cand) => !cleanPts.some((existing, j) => j !== i && existing === cand),
          );
        cleanPts[i] = replacement ?? GENERIC_POINT_FALLBACKS[i] ?? '입지·상권 여건 확인 가능';
        warnings.add(WARN_REPAIRED);
      }
      result.points = cleanPts;
    }
    if (result.headline && !isSingleLinePublishSafe(result.headline, true)) {
      result.headline = pickFreshDealCardHeadline(
        {
          posture: input.posture,
          points: (result.points ?? currentRepaired).filter((p) => !/공실/.test(p)),
          headline: '',
          region: effectiveRegion,
          use: effectiveUse,
        },
        avoidList,
      );
      warnings.add(WARN_REPAIRED);
    }
    if (result.headline && isWeakVacancyHeadline(result.headline)) {
      result.headline = buildNonWeakFallbackHeadline();
    }

    // Wave 14E: Final exact-duplicate point sweep across slots 0..2 before strict check
    if (result.points) {
      const seenFinal = new Set<string>();
      const reservePool = (result.pointCandidates || [])
        .map((c) => c.text)
        .filter((t) => Boolean(t && t.trim()));
      const fallbackSpecs = [
        mergedRawFacts.parkingCount && mergedRawFacts.parkingCount >= 5
          ? `${mergedRawFacts.parkingType ? `${mergedRawFacts.parkingType} ` : ''}주차 ${mergedRawFacts.parkingCount >= 10 ? 10 : 5}대 이상${mergedRawFacts.hasElevator ? '·승강기 보유' : ' 확보'}`
          : '',
        mergedRawFacts.roadWidthMeters ? `전면 ${mergedRawFacts.roadWidthMeters}m 도로 접면` : '',
        '주요 동선 접면 상권 입지',
      ].filter(Boolean);
      const dedupedFinal: [string, string, string] = [result.points[0], result.points[1], result.points[2]];
      const dealNoteCoreForDedup =
        typeof result.dealNote === 'string'
          ? result.dealNote.replace(/^참고:\s*/, '').replace(/\s+/g, '')
          : '';
      const isFinalRentLine = (s: string) =>
        /(?:계약\s*월세|월\s*임대료|월세\s*합계|월세\s*[\d,천억]+만)/.test(s) && !/전세/.test(s);
      let seenRentFinal = false;
      for (let i = 0; i < 3; i++) {
        // Normalize locked terminology + strip abstract prefix
        dedupedFinal[i] = dedupedFinal[i]
          .replace(/무상\s*임대/g, '렌트프리')
          .replace(/^임대수익\s*구성\s*[,·]\s*/, '')
          .trim();
        const key = dedupedFinal[i].replace(/\s+/g, '');
        const isRentDup = isFinalRentLine(dedupedFinal[i]) && seenRentFinal;
        if (!seenFinal.has(key) && !isRentDup) {
          seenFinal.add(key);
          if (isFinalRentLine(dedupedFinal[i])) seenRentFinal = true;
          continue;
        }
        const replacement = [...reservePool, ...fallbackSpecs].find((cand) => {
          const normCand = cand.replace(/무상\s*임대/g, '렌트프리').replace(/^임대수익\s*구성\s*[,·]\s*/, '').trim();
          const ck = normCand.replace(/\s+/g, '');
          return (
            ck &&
            !seenFinal.has(ck) &&
            !(seenRentFinal && isFinalRentLine(normCand)) &&
            (!dealNoteCoreForDedup || ck !== dealNoteCoreForDedup)
          );
        });
        if (replacement) {
          const cleanRep = replacement.replace(/무상\s*임대/g, '렌트프리').replace(/^임대수익\s*구성\s*[,·]\s*/, '').trim();
          dedupedFinal[i] = cleanRep;
          seenFinal.add(cleanRep.replace(/\s+/g, ''));
          if (isFinalRentLine(cleanRep)) seenRentFinal = true;
        }
      }
      result.points = dedupedFinal;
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
                  points: (result.points ?? currentRepaired).filter((p) => !/공실/.test(p)),
                  headline: input.currentHeadline,
                  region: effectiveRegion,
                  use: effectiveUse,
                },
                avoidList,
              )
            : deriveDealCardHeadline({
                posture: input.posture,
                points: (result.points ?? currentRepaired).filter((p) => !/공실/.test(p)),
                region: effectiveRegion,
                use: effectiveUse,
              });
      }
    }
    if (result.headline && isWeakVacancyHeadline(result.headline)) {
      result.headline = buildNonWeakFallbackHeadline();
    }

    const latencyMs = Date.now() - startedAt;
    const metaPayload = {
      source,
      model: getModel('sol'),
      reasoningEffort: 'low',
      latencyMs,
      ledgerTrusted: Boolean(publicEnrichment?.ledgerTrusted),
      candidateCount: result.pointCandidates?.length ?? 0,
      isInitialGeneration: Boolean(input.isInitialGeneration),
    };
    if (source === 'fallback') {
      log.warn('[deal-card/ai-copy] fallback 사용', metaPayload);
    } else {
      log.info('[deal-card/ai-copy] 생성 완료', metaPayload);
    }

    const finalEditorNotices = [...factBook.editorNotices];
    if (
      factBook.reidentificationRisk.riskLevel === 'high' &&
      !finalEditorNotices.some((n) => n.code === 'reidentification_high')
    ) {
      finalEditorNotices.push({
        code: 'reidentification_high',
        text: "동 단위·층수·연식이 함께 들어가 건물이 특정될 수 있어요. 지역을 '구 단위'로 넓히는 것을 권장합니다.",
      });
    }

    const body: DealCardAiCopyResponse = {
      ok: true,
      result,
      subPosture: factBook.subPosture,
      ...(finalEditorNotices.length > 0 ? { editorNotices: finalEditorNotices } : {}),
      ...(factBook.reidentificationRisk.riskLevel === 'high'
        ? { reidentificationRisk: factBook.reidentificationRisk }
        : {}),
      source,
      ...(publicEnrichment?.matched
        ? {
            enrichedMeta: {
              matched: true,
              sourceBadges: publicEnrichment.sourceBadges,
              ...(publicEnrichment.facts.regionDongLabel
                ? { regionDongLabel: publicEnrichment.facts.regionDongLabel }
                : {}),
              ...(publicEnrichment.ledgerTrusted && publicEnrichment.facts.mainUseLabel
                ? { mainUseLabel: publicEnrichment.facts.mainUseLabel }
                : {}),
              ...(publicEnrichment.ledgerTrusted && publicEnrichment.facts.landPyeong
                ? { landPyeong: publicEnrichment.facts.landPyeong }
                : {}),
              ...(publicEnrichment.ledgerTrusted && publicEnrichment.facts.gfaPyeong
                ? { gfaPyeong: publicEnrichment.facts.gfaPyeong }
                : {}),
            },
          }
        : {}),
      ...(warnings.size > 0 ? { warnings: [...warnings] } : {}),
      ...(mergedExtractedEntities && hasAnyExtractedPrivateEntity(mergedExtractedEntities)
        ? { extractedPrivateEntities: mergedExtractedEntities }
        : {}),
      ...(llmFacts ? { extractedMemoFacts: llmFacts } : {}),
    };
    return NextResponse.json(body);
  } catch (outerErr: unknown) {
    if (isLLMMockNotAllowedError(outerErr)) {
      return buildAiUnavailable503Response();
    }
    return toApiError(outerErr);
  }
}
