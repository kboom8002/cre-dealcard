/**
 * Domain service: broker deal card
 *
 * Orchestrates: memo → MemoParser → BuildingMiniTruth → BlindTeaser
 * Persists: building_ssot_lite, building_signal_card, document_object (blind_teaser)
 * Logs: ai_run, 4 activity_events
 *
 * Source: docs/08-api-contracts.md section 7
 */
import type { InvestmentPosture } from '@/domain/ontology';
import { syncLeaseData } from '@/domain/building/lease-data-sync';

export interface PostureProposal {
  value: InvestmentPosture | null;
  confidence: number;        // 0~1
  reason: string;
  confirmedBy: string | null;
  confirmedAt: Date | null;
  secondaryPosture?: InvestmentPosture; // W-1.1: 복합 포스처 감지 시 2순위
}

import { createServiceClient } from "@/lib/supabase/service";
import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('broker-deal-card');

// W-2.1: 지수 백오프 재시도 래퍼 — 백그라운드 작업 실패 시 자동 재시도
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  label: string,
  maxRetries = 3,
  baseDelayMs = 2000,
): Promise<T | null> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      log.warn(`[${label}] Attempt ${attempt}/${maxRetries} failed, retrying in ${delay}ms`, err);
      if (attempt < maxRetries) await new Promise(r => setTimeout(r, delay));
    }
  }
  log.error(`[${label}] All ${maxRetries} attempts failed — recording permanent failure`);
  return null;
}
import { runBrokerDealCard } from "@/ai/agents/broker-deal-card";
import { recordEvent } from "@/domain/analytics/record-event";
import { extractDealCardCasePack } from "@/domain/casepack/casepack-extractor";
import { computePromotionScore } from "@/domain/promotion/promotion-ranker";
import { verifyAgainstPublicData } from "@/domain/verification/public-data-verifier";
import { SupabaseBuildingRepository } from "./building-repository.supabase";
import { geocodeAddress } from "@/domain/verification/address-resolver";
import { getModel } from "@/ai/model-selector";
import { detectDuplicateBuilding, type DedupResult } from "./building-dedup";
import { linkBuildingToCanonicalProperty } from "./canonical-property";
import { extractSlotsFromMemo, extractPostureProposal } from "./memo-slot-mapper";
import { reconcileAskingPrice } from "./price-reconcile";
import { isPlannedFloorAreaInMemo } from "./mobile-im/resolve-total-area";
import { derivePriceBand } from "./cre-area-ontology";
import {
  computeCard4Hash,
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardPosture,
} from "@/lib/deal-card/card4-schema";
import {
  DEAL_CARD_HEADLINE_MAX,
  deriveDealCardHeadline,
  isBareRegionUseHeadline,
  repairDealCardLine,
  repairDealCardPoints,
} from "@/lib/deal-card/copy-limits";
import { cleanBlindPoints, stripSubjectiveNumericSpin } from "@/lib/deal-card/blind-guard";
import { scrubExactAreasInProse } from "@/domain/building/mobile-im/disclosure-policy";

function sanitizeGeneratedDealCardLine(raw: string): string {
  const withoutPrivateParens = String(raw || "")
    .replace(/\([^)]*(?:구두\s*메모|공부\s*확인|확인\s*요망|비공개|내부\s*메모|직거래\s*주의|소유주\s*직통|연락처\s*주의)[^)]*\)/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const areaBanded = scrubExactAreasInProse(withoutPrivateParens);
  const cleaned = stripSubjectiveNumericSpin(areaBanded).trim();
  // Drop degenerate fragments like "성수동2가 인근" that convey zero investment attribute
  if (cleaned.length < 10 && /^[가-힣0-9\s]+(?:인근|주변|일대|부근)\.?$/.test(cleaned)) {
    return "";
  }
  return cleaned;
}


export interface BrokerDealCardFromMemoInput {
  memo: string;
  visibilityPreference: "blind" | "internal";
  photoUrls?: string[];
  /** 기존 물건 업데이트 시 해당 building ID */
  existingBuildingId?: string;
}

/**
 * 딜카드 생성 전 동일 물건 중복 여부를 사전 검사합니다.
 * AI 파이프라인 실행 전 단계에서 호출하여 불필요한 AI 비용을 방지합니다.
 */
export async function checkDuplicateBeforeCreation(
  memo: string,
  userId: string,
): Promise<DedupResult> {
  const supabase = createServiceClient();
  return detectDuplicateBuilding(supabase, userId, memo);
}

export interface BrokerDealCardFromMemoResult {
  buildingId: string;
  signalCardId: string;
  teaserDocId: string;
  hiddenFields: string[];
  postureProposal?: PostureProposal;
  card4?: Card4Data;
}

export async function brokerDealCardFromMemo(
  input: BrokerDealCardFromMemoInput,
  userId: string,
): Promise<BrokerDealCardFromMemoResult> {
  const supabase = createServiceClient();
  const startTime = Date.now();

  // 1. Run chained AI pipeline
  let aiResult;
  try {
    aiResult = await runBrokerDealCard({
      memo: input.memo,
      visibilityPreference: input.visibilityPreference,
    });
  } catch (aiErr) {
    // Log failed AI run
    await supabase.from("ai_runs").insert({
      user_id: userId,
      run_type: "broker_deal_card",
      input_ref: {},
      output_ref: {},
      model: getModel("sol"),
      prompt_version: "prompt_memo_parser_v1",
      status: "failed",
      latency_ms: Date.now() - startTime,
      error: aiErr instanceof Error ? aiErr.message : "Unknown error",
    });

    await recordEvent(supabase, {
      actorId: userId,
      actorRole: "broker",
      eventType: "ai_run_failed",
      entityType: "session",
      metadata: {
        run_type: "broker_deal_card",
        error_code: "ai_generation_failed",
      },
    });

    throw aiErr;
  }

  const latencyMs = Date.now() - startTime;
  const { buildingTruth, blindTeaser } = aiResult;

  // 1.5. Geocoding & Address Resolution
  const exactAddress = aiResult.parsedMemo.extractedFacts.exactAddressCandidate;
  const addressQuery = exactAddress || aiResult.parsedMemo.extractedFacts.region;
  let coordinates = null;
  if (addressQuery) {
    coordinates = await geocodeAddress(addressQuery);
  }

  // resolvedAddress from AI agent contains PNU from address resolution
  const resolvedAddr = aiResult.resolvedAddress || {};

  const layersData: Record<string, unknown> = {};
  if (coordinates) layersData.coordinates = coordinates;
  if (addressQuery || exactAddress) {
    layersData.location = {
      address: addressQuery,
      // 정확한 주소 후보 (메모에서 파싱된 원문 그대로)
      raw_address: exactAddress || null,
      // 주소 해석 결과 (PNU, 도로명 등)
      pnu: resolvedAddr.pnu || null,
    };
  }
  // PNU를 top-level에도 저장 (ssot-adapter에서 빠르게 접근)
  if (resolvedAddr.pnu) {
    layersData.pnu = resolvedAddr.pnu;
  }
  if (input.photoUrls && input.photoUrls.length > 0) {
    layersData.photos = input.photoUrls.map((url, i) => ({
      url,
      type: i === 0 ? "exterior" : "interior",
      label: i === 0 ? "건물 외관" : "기타",
    }));
  }

  // 1.6. 원문 메모 및 AI 추출 결과 기반 정밀 재무/물리 데이터 보존
  const memoSlots = extractSlotsFromMemo(input.memo || '');
  const slotMap = new Map(memoSlots.slots.map(s => [s.key, s.value]));
  const postureProposal = extractPostureProposal(input.memo || '');

  // 매각가: AI 추출값과 메모 결정론적 슬롯 교차 검증 (AI 10배 오추출 방어 — reconcileAskingPrice)
  const priceRec = reconcileAskingPrice(buildingTruth.askingPriceManwon, Number(slotMap.get('askingPriceKrw')) || null);
  if (priceRec.warning) log.warn(`[broker-deal-card] ${priceRec.warning}`);
  const exactAskingPriceManwon = priceRec.manwon;
  const exactAskingPriceKrw = priceRec.krw;
  if (exactAskingPriceManwon && exactAskingPriceManwon > 0) {
    buildingTruth.askingPriceManwon = exactAskingPriceManwon;
    buildingTruth.priceBand = derivePriceBand(exactAskingPriceManwon);
  }

  const exactMonthlyRentKrw = Number(slotMap.get('monthlyRentKrw')) || null;
  const exactTotalDepositKrw = Number(slotMap.get('totalDepositKrw')) || null;
  const exactLoanAmountKrw = Number(slotMap.get('loanAmountKrw')) || null;
  const exactLandAreaPyung = Number(slotMap.get('landAreaPyung')) || null;
  // 메모의 "신축 가능/계획/예정 연면적"은 기존(현황) 연면적이 아니라 계획 GFA → total_floor_area_pyung 슬롯에 넣지 않고 planned_floor_area_pyung 로 분리 (2026-10 RCA R6)
  const floorAreaSlotPyung = Number(slotMap.get('totalFloorAreaPyung')) || null;
  const floorAreaIsPlanned = !!floorAreaSlotPyung
    && isPlannedFloorAreaInMemo(input.memo || '', floorAreaSlotPyung, { development: postureProposal.value === 'development' });
  const exactFloorAreaPyung = floorAreaIsPlanned ? null : floorAreaSlotPyung;
  const plannedFloorAreaPyung = floorAreaIsPlanned ? floorAreaSlotPyung : null;
  const exactVacancyPct = slotMap.has('vacancyRatePct') ? Number(slotMap.get('vacancyRatePct')) : null;

  // W-3: syncLeaseData ensures finance & lease_summary are always consistent
  const { finance: syncedFinance, lease_summary: syncedLeaseSummary } = syncLeaseData({
    monthly_rent_krw: exactMonthlyRentKrw,
    total_deposit_krw: exactTotalDepositKrw,
    vacancy_pct: exactVacancyPct,
  });

  layersData.finance = {
    ...syncedFinance,
    asking_price_krw: exactAskingPriceKrw,
    asking_price_manwon: exactAskingPriceManwon,
    loan_amount_krw: exactLoanAmountKrw,
    loan_amount_manwon: exactLoanAmountKrw ? exactLoanAmountKrw / 10000 : null,
  };

  layersData.lease_summary = { ...syncedLeaseSummary };

  if (exactLandAreaPyung) layersData.land_area_pyung = exactLandAreaPyung;
  if (exactFloorAreaPyung) layersData.total_floor_area_pyung = exactFloorAreaPyung;
  if (plannedFloorAreaPyung) layersData.planned_floor_area_pyung = plannedFloorAreaPyung;

  // 2. Create or update building_ssot_lite (via Repository Pattern)
  const buildingRepo = new SupabaseBuildingRepository(supabase);
  const isUpdate = !!input.existingBuildingId;
  let building: { id: string };

  if (isUpdate) {
    // ── 기존 물건 업데이트 모드 ──
    building = { id: input.existingBuildingId! };
    await buildingRepo.updateBuildingSsotLite(building.id, {
      raw_input: input.memo,
      raw_address: exactAddress || null,
      area_signal: buildingTruth.areaSignal,
      asset_type: buildingTruth.assetType,
      price_band: buildingTruth.priceBand,
      size_signal: buildingTruth.sizeSignal,
      current_use_signal: buildingTruth.currentUseSignal,
      vacancy_signal: buildingTruth.vacancySignal,
      fit_summary: buildingTruth.fitSummary,
      caution_summary: buildingTruth.cautionSummary,
      hidden_fields: buildingTruth.hiddenFields,
      layers: layersData,
      confidence: buildingTruth.confidence as unknown as Record<string, unknown>,
      disclosure: { guard_checked: true },
      status: "draft",
    });
  } else {
    // ── 신규 물건 생성 모드 ──
    building = await buildingRepo.createBuildingSsotLite({
      owner_id: userId,
      created_by_role: "broker",
      input_type: "broker_memo",
      raw_input: input.memo,
      raw_address: exactAddress || null,
      area_signal: buildingTruth.areaSignal,
      asset_type: buildingTruth.assetType,
      price_band: buildingTruth.priceBand,
      size_signal: buildingTruth.sizeSignal,
      current_use_signal: buildingTruth.currentUseSignal,
      vacancy_signal: buildingTruth.vacancySignal,
      fit_summary: buildingTruth.fitSummary,
      caution_summary: buildingTruth.cautionSummary,
      hidden_fields: buildingTruth.hiddenFields,
      layers: layersData,
      confidence: buildingTruth.confidence as unknown as Record<string, unknown>,
      disclosure: { guard_checked: true },
      status: "draft",
    });
  }

  // 2-b. photo_urls 칼럼 동기화 (IM, 매거진, Vibe 카드 등에서 참조)
  if (input.photoUrls && input.photoUrls.length > 0) {
    // TODO: photo_urls column does not exist on building_ssot_lite.
    // Photos should be stored in layers.photos JSONB field.
    // await supabase
    //   .from("building_ssot_lite")
    //   .update({ photo_urls: input.photoUrls })
    //   .eq("id", building.id);
  }

  // 3. Create building_signal_card
  const visibility =
    input.visibilityPreference === "internal" ? "internal_only" : "public_blind";

  const { data: signalCard, error: signalErr } = await supabase
    .from("building_signal_cards")
    .insert({
      building_id: building.id,
      owner_id: userId,
      title: blindTeaser.title,
      area_signal: buildingTruth.areaSignal,
      asset_type: buildingTruth.assetType,
      price_band: buildingTruth.priceBand,
      deal_points: blindTeaser.dealPoints,
      caution_points: blindTeaser.cautionPoints,
      buyer_fit_types: [],
      visibility,
      status: "draft",
      body: blindTeaser as unknown as Record<string, unknown>,
    })
    .select("id")
    .single();

  if (signalErr || !signalCard) {
    throw new Error(`Failed to create signal card: ${signalErr?.message}`);
  }

  // 4. Log AI run
  const { data: aiRun } = await supabase
    .from("ai_runs")
    .insert({
      user_id: userId,
      run_type: "broker_deal_card",
      input_ref: { building_id: building.id },
      output_ref: {
        signal_card_id: signalCard.id,
        hidden_fields: buildingTruth.hiddenFields,
      },
      model: aiResult.model,
      prompt_version: `${aiResult.promptVersions.memoParser}+${aiResult.promptVersions.buildingMiniTruth}+${aiResult.promptVersions.blindTeaser}`,
      status: "completed",
      token_usage: { total_tokens: aiResult.usage.totalTokens },
      latency_ms: latencyMs,
    })
    .select("id")
    .single();

  // 5. Create blind_teaser document_object (with card4: Card4Data attached)
  const rawPosture = buildingTruth.investmentPosture || postureProposal.value;
  const card4Posture: DealCardPosture =
    rawPosture === "owner_occupied"
      ? "owner_occupied"
      : rawPosture === "development"
      ? "value_add"
      : "income";
  const card4Region = buildingTruth.areaSignal || blindTeaser.regionLabel || "서울 주요권역";
  const card4Use = buildingTruth.assetType || blindTeaser.assetTypeLabel || "근린생활시설";
  const card4PriceBand = buildingTruth.priceBand || "가격 협의";
  const card4Points = repairDealCardPoints(
    cleanBlindPoints(
      blindTeaser.card4Points && blindTeaser.card4Points.length > 0
        ? blindTeaser.card4Points
        : blindTeaser.dealPoints || [],
    )
      .map((pt) => sanitizeGeneratedDealCardLine(pt))
      .filter(Boolean),
    { fillEmpty: true },
  );
  const rawCandidateHeadline = repairDealCardLine(
    sanitizeGeneratedDealCardLine(
      cleanBlindPoints([blindTeaser.card4Headline || ""])[0] || "",
    ),
    { max: DEAL_CARD_HEADLINE_MAX },
  );
  const card4Headline =
    rawCandidateHeadline &&
    !isBareRegionUseHeadline(rawCandidateHeadline, { region: card4Region, use: card4Use })
      ? rawCandidateHeadline
      : deriveDealCardHeadline({
          posture: card4Posture,
          points: card4Points,
          region: card4Region,
          use: card4Use,
          memo: input.memo,
        });
  const card4Area = resolveCard4AreaLabel({
    posture: card4Posture,
    gfaPyung: exactFloorAreaPyung && exactFloorAreaPyung > 0 ? exactFloorAreaPyung : undefined,
    landAreaPyung: exactLandAreaPyung && exactLandAreaPyung > 0 ? exactLandAreaPyung : undefined,
  });
  const card4Hash = computeCard4Hash({
    region: card4Region,
    use: card4Use,
    priceBand: card4PriceBand,
    points: card4Points,
    ...(card4Area ? { area: card4Area } : {}),
    headline: card4Headline,
  });
  const initialCard4: Card4Data = {
    headline: card4Headline,
    posture: card4Posture,
    region: card4Region,
    use: card4Use,
    ...(card4Area ? { area: card4Area } : {}),
    ...(exactFloorAreaPyung && exactFloorAreaPyung > 0 ? { gfaPyung: exactFloorAreaPyung } : {}),
    ...(exactLandAreaPyung && exactLandAreaPyung > 0 ? { landAreaPyung: exactLandAreaPyung } : {}),
    priceBand: card4PriceBand,
    points: card4Points,
    provenance: { points: ["ai", "ai", "ai"] },
    card4_version: 1,
    card4_hash: card4Hash,
  };
  const teaserDocBody: Record<string, unknown> = {
    ...(blindTeaser as unknown as Record<string, unknown>),
    card4: initialCard4,
  };

  const { data: teaserDoc, error: teaserErr } = await supabase
    .from("document_objects")
    .insert({
      owner_id: userId,
      source_type: "building_ssot_lite",
      source_id: building.id,
      building_id: building.id,
      document_type: "blind_teaser",
      visibility,
      status: "draft",
      title: blindTeaser.title,
      body: teaserDocBody,
      markdown: blindTeaser.kakaoText,
      source_refs: {
        building_ssot_lite_id: building.id,
        signal_card_id: signalCard.id,
        ai_run_id: aiRun?.id ?? null,
        prompt_versions: aiResult.promptVersions,
      },
      model_version: aiResult.model,
      prompt_version: aiResult.promptVersions.blindTeaser,
    })
    .select("id")
    .single();

  if (teaserErr || !teaserDoc) {
    throw new Error(`Failed to create teaser doc: ${teaserErr?.message}`);
  }

  // 6. Log activity events
  await Promise.all([
    recordEvent(supabase, {
      actorId: userId,
      actorRole: "broker",
      eventType: "broker_memo_submitted",
      entityType: "building_ssot_lite",
      entityId: building.id,
      metadata: { source: isUpdate ? "broker_deal_card_update" : "broker_deal_card_new" },
    }),
    recordEvent(supabase, {
      actorId: userId,
      actorRole: "broker",
      eventType: isUpdate ? "building_ssot_lite_updated" : "building_ssot_lite_created",
      entityType: "building_ssot_lite",
      entityId: building.id,
      metadata: {
        input_type: "broker_memo",
        hidden_fields: buildingTruth.hiddenFields,
      },
    }),
    recordEvent(supabase, {
      actorId: userId,
      actorRole: "broker",
      eventType: "building_signal_card_created",
      entityType: "building_signal_card",
      entityId: signalCard.id,
      metadata: {
        building_id: building.id,
        visibility,
      },
    }),
    recordEvent(supabase, {
      actorId: userId,
      actorRole: "broker",
      eventType: "blind_teaser_generated",
      entityType: "document_object",
      entityId: teaserDoc.id,
      metadata: {
        building_id: building.id,
        signal_card_id: signalCard.id,
        document_type: "blind_teaser",
        prompt_version: aiResult.promptVersions.blindTeaser,
      },
    }),
  ]);

  // 7. CasePack extraction (Phase 2 ④)
  try {
    const casePack = extractDealCardCasePack(aiResult, building.id, userId);
    await supabase.from("deal_casepacks").insert(casePack);
  } catch (cpErr) {
    log.warn("[broker-deal-card] CasePack extraction failed", cpErr);
  }

  // 8. Initialize deal pipeline (Phase 2 ⑤)
  try {
    await supabase.from("deal_pipeline_states").insert({
      building_ssot_lite_id: building.id,
      broker_id: userId,
      stage: "deal_card_created",
      metadata: {
        building_ssot_lite_id: building.id,
        signal_card_id: signalCard.id,
      },
    });
  } catch (pipeErr) {
    log.warn("[broker-deal-card] Pipeline init failed", pipeErr);
  }

  // 9. Initial promotion score (Phase 1 ③)
  try {
    const promoResult = computePromotionScore({
      dealCuriosityScore: 50, // no curiosity score yet at creation time
      matchedBuyerCount: 0,
      inquiryCount: 0,
      vacancyDemandVerified: false,
      createdAt: new Date().toISOString(),
    });
    await supabase
      .from("building_ssot_lite")
      .update({
        promotion_score: promoResult.score,
        promotion_updated_at: new Date().toISOString(),
      })
      .eq("id", building.id);
  } catch (promoErr) {
    log.warn("[broker-deal-card] Promotion score init failed", promoErr);
  }

  // 11. 공공데이터 교차검증 (건축물대장 API) — W-2.1: 지수 백오프 재시도
  if (buildingTruth.areaSignal || buildingTruth.assetType) {
    retryWithBackoff(
      () => verifyAgainstPublicData(
        buildingTruth.areaSignal || "",
        buildingTruth.assetType || "",
        buildingTruth.sizeSignal || "",
      ),
      'public-data-verify',
    )
      .then(async (verificationResult) => {
        if (verificationResult) {
          await supabase
            .from("building_ssot_lite")
            .update({
              verification_status: verificationResult.status,
              verification_details: verificationResult as unknown as Record<string, unknown>,
            })
            .eq("id", building.id);
        } else {
          await supabase
            .from("building_ssot_lite")
            .update({ verification_status: 'retry_exhausted' })
            .eq("id", building.id);
        }
      });
  }

  // 12. P1: Canonical Property 연결 — W-2.1: 지수 백오프 재시도
  retryWithBackoff(
    () => linkBuildingToCanonicalProperty(supabase, building.id, {
      jibunAddress: addressQuery ?? null,
      coordinates: coordinates ?? null,
    }),
    'canonical-property-link',
  ).catch(() => {
    // retryWithBackoff 내부에서 이미 로깅 완료
  });

  return {
    buildingId: building.id,
    signalCardId: signalCard.id,
    teaserDocId: teaserDoc.id,
    hiddenFields: buildingTruth.hiddenFields,
    postureProposal,
    card4: initialCard4,
  };
}
