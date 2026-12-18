/**
 * IM 생성 후 매거진 추천 매물 스니펫 자동 추출 브릿지
 * - HeroCard에서 핵심 투자포인트 추출
 * - 블라인드 매물명 생성 (area_signal 기반)
 * - RPC append_magazine_deal_snippet 호출
 *
 * [C-05 / D2-26 / M2-29]
 *  - 동일 buildingId 는 `broker_profiles.pending_magazine_deals` 에 1건만 유지한다 (호출 전 조회로 dedupe).
 *  - 최근 MAX_PENDING_MAGAZINE_DEALS(20)건만 유지한다. 한도를 넘거나 기존 목록에 중복이 있으면
 *    정리된 목록으로 교체한다(RPC 는 append 전용이라 trim 불가).
 *  - export 시그니처(`extractAndAppendDealSnippet`)는 im-lite handler 가 dynamic import 하므로 불변.
 */
import { createServiceClient } from "@/lib/supabase/service";
import type { HeroCardData } from "@/domain/building/mobile-im/types";
import type { BrokerDealBridgeInput } from "./v10-realtime-assembler";
import { sanitizePendingDealText } from "./deal-bridge-composer";
import { resolveDealCoverPhoto } from "./deal-adapter";

export * from "./deal-adapter";
export { sanitizePendingDealText };

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('im-to-magazine-bridge');

/** pending_magazine_deals 에 유지할 최대 건수(최근 N건). */
export const MAX_PENDING_MAGAZINE_DEALS = 20;

export interface DealSnippet {
  buildingId: string;
  blindName: string;          // "성수 · 꼬마빌딩"
  investmentPoint: string;    // heroCard.keyInvestmentPoint
  assetType: string;          // "꼬마빌딩"
  priceBand: string;          // "50억"
  photoUrl: string | null;    // 대표사진
  imUrl: string;              // /im-lite/{buildingId}
  createdAt: string;          // ISO
}

export type PendingDealsPlan =
  | { action: "skip" }
  | { action: "append" }
  | { action: "replace"; list: DealSnippet[] };

/**
 * 순수 함수: 기존 pending 목록과 새 스니펫으로 어떤 조치를 할지 결정한다.
 *  - skip    : 이미 같은 buildingId 가 있고 기존 목록도 깨끗함 → 아무것도 하지 않음 (동일 건물 2회 → 1건)
 *  - append  : 새 건물이고 목록이 깨끗하며 한도 이내 → 원자적 RPC append
 *  - replace : 기존 목록에 중복/ID 없는 항목이 있거나 한도를 넘음 → 정리된 목록(최근 N건)으로 교체
 */
export function planPendingDeals(
  existing: unknown,
  snippet: Pick<DealSnippet, "buildingId"> & Partial<DealSnippet>,
  max: number = MAX_PENDING_MAGAZINE_DEALS,
): PendingDealsPlan {
  const raw = Array.isArray(existing) ? existing : [];
  // 같은 buildingId 는 마지막(최신) 항목만 유지, buildingId 없는 항목은 버린다
  const byId = new Map<string, DealSnippet>();
  for (const d of raw) {
    if (!d || typeof d !== "object") continue;
    const id = (d as { buildingId?: unknown }).buildingId;
    if (typeof id !== "string" || !id) continue;
    byId.delete(id);
    byId.set(id, d as DealSnippet);
  }
  const cleaned = Array.from(byId.values());
  const dirty = cleaned.length !== raw.length;

  if (byId.has(snippet.buildingId)) {
    return dirty ? { action: "replace", list: cleaned.slice(-max) } : { action: "skip" };
  }
  const next = [...cleaned, snippet as DealSnippet];
  if (!dirty && next.length <= max) return { action: "append" };
  return { action: "replace", list: next.slice(-max) };
}

export async function extractAndAppendDealSnippet(opts: {
  userId: string;
  buildingId: string;
  heroCard: HeroCardData;
  ssot: { area_signal?: string; asset_type?: string; price_band?: string };
  photoUrls?: string[];
}): Promise<void> {
  const { userId, buildingId, heroCard, ssot, photoUrls } = opts;

  // 블라인드 매물명: 성수 · 꼬마빌딩
  const blindName = [ssot.area_signal, ssot.asset_type]
    .filter(Boolean)
    .join(" · ") || "미공개 매물";

  const snippet: DealSnippet = {
    buildingId,
    blindName,
    investmentPoint: heroCard.keyInvestmentPoint || "",
    assetType: heroCard.assetType || ssot.asset_type || "",
    priceBand: heroCard.askingPriceDisplay || ssot.price_band || "",
    photoUrl: resolveDealCoverPhoto(photoUrls),
    imUrl: `/im-lite/${buildingId}`,
    createdAt: new Date().toISOString(),
  };

  try {
    const supabase = createServiceClient();

    // 1) 기존 목록 조회 (dedupe/상한 판단). 조회 실패 시 중복 위험이 있어 append 하지 않는다.
    const { data: profile, error: readErr } = await supabase
      .from("broker_profiles")
      .select("pending_magazine_deals")
      .eq("user_id", userId)
      .maybeSingle();
    if (readErr) {
      log.error("[im-to-magazine-bridge] pending_magazine_deals read failed — append skipped:", readErr);
      return;
    }
    if (!profile) {
      log.warn("[im-to-magazine-bridge] broker_profiles row not found — append skipped");
      return;
    }

    const plan = planPendingDeals(profile.pending_magazine_deals, snippet);
    if (plan.action === "skip") return;

    if (plan.action === "replace") {
      const { error: updErr } = await supabase
        .from("broker_profiles")
        .update({ pending_magazine_deals: plan.list })
        .eq("user_id", userId);
      if (updErr) log.error("[im-to-magazine-bridge] pending_magazine_deals trim/update failed:", updErr);
      return;
    }

    // 2) 새 건물 + 깨끗한 목록 + 한도 이내 → 기존 원자적 RPC append
    const { error } = await supabase.rpc("append_magazine_deal_snippet", {
      p_user_id: userId,
      p_snippet: snippet,
    });
    if (error) {
      log.error("[im-to-magazine-bridge] RPC error:", error);
    }
  } catch (err) {
    log.error("[im-to-magazine-bridge] Failed to call RPC:", err);
  }
}

function toPositiveFiniteNumber(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/,/g, "").trim()) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

const NON_REGION_ASSET_LABELS = new Set([
  "근생빌딩",
  "오피스빌딩",
  "꼬마빌딩",
  "상업용 빌딩",
  "기타",
  "제1종근린생활시설",
  "제2종근린생활시설",
  "근린생활시설",
  "업무시설",
  "미공개 매물",
  "추천 매물",
]);

function extractCleanDealRegion(params: {
  explicitRegion?: string;
  explicitAddress?: string;
  blindName?: string;
  cleanedPoint?: string;
  assetType?: string;
}): string {
  const isBadRegion = (v: string): boolean =>
    !v ||
    NON_REGION_ASSET_LABELS.has(v) ||
    (Boolean(params.assetType) && v === params.assetType);

  if (params.explicitRegion && !isBadRegion(params.explicitRegion)) {
    return params.explicitRegion;
  }
  if (params.explicitAddress && !isBadRegion(params.explicitAddress)) {
    return params.explicitAddress;
  }
  if (params.blindName) {
    const left = params.blindName.split("·")[0]?.trim() ?? "";
    if (left && !isBadRegion(left)) {
      return left;
    }
  }
  const text = params.cleanedPoint ?? "";
  const m = text.match(
    /([가-힣]{2,6}구\s+[가-힣0-9]{1,6}동(?:\d+가)?|[가-힣]{2,6}권역|[가-힣]{2,5}역(?=\s|$))/,
  );
  if (m && !isBadRegion(m[1])) {
    return m[1].trim();
  }
  return "";
}

/**
 * `broker_profiles.pending_magazine_deals` JSONB 배열을
 * `assembleBrokerEditionFromEnsemble` 및 `finalizeNewsletterDealCommentSSOT` 입력용 `BrokerDealBridgeInput[]`로 정규화한다.
 * - 원천 스니펫에 없는 주차/지하/신용등급 사실은 절대 생성하지 않는다.
 */
export function mapPendingDealsToBridgeInputs(
  pendingDeals: unknown,
  maxDeals = 2,
): BrokerDealBridgeInput[] {
  if (!Array.isArray(pendingDeals) || pendingDeals.length === 0 || maxDeals <= 0) {
    return [];
  }
  const out: BrokerDealBridgeInput[] = [];
  const seen = new Set<string>();
  for (let i = pendingDeals.length - 1; i >= 0; i -= 1) {
    const raw = pendingDeals[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const id = String(rec.buildingId ?? rec.building_id ?? rec.id ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const assetType = String(rec.assetType ?? rec.asset_type ?? "").trim();
    const priceBand = String(rec.priceBand ?? rec.price_band ?? rec.price ?? "").trim();
    const rawPoint = String(rec.investmentPoint ?? rec.investment_point ?? rec.comment ?? "").trim();
    const investmentPoint = sanitizePendingDealText(rawPoint);

    const rawRegion = String(rec.region ?? rec.area_signal ?? rec.areaSignal ?? "").trim();
    const rawAddress = String(rec.address ?? "").trim();
    const rawBlindName = String(rec.blindName ?? rec.title ?? rec.building_name ?? "").trim();

    const region = extractCleanDealRegion({
      explicitRegion: rawRegion,
      explicitAddress: rawAddress,
      blindName: rawBlindName,
      cleanedPoint: investmentPoint,
      assetType,
    });
    const address = rawAddress && !NON_REGION_ASSET_LABELS.has(rawAddress) ? rawAddress : region;
    const blindName =
      rawBlindName && !NON_REGION_ASSET_LABELS.has(rawBlindName)
        ? rawBlindName
        : [region, assetType].filter(Boolean).join(" · ") || "추천 매물";

    const gfaPyung = toPositiveFiniteNumber(
      rec.gfaPyung ?? rec.gross_floor_area_pyeong ?? rec.gfa_pyung,
    );
    const posture = String(rec.posture ?? rec.investment_posture ?? "").toLowerCase();
    const isDevSite =
      typeof rec.isDevSite === "boolean"
        ? rec.isDevSite
        : posture === "land_dev" || posture === "development" || /(?:신축부지|개발부지|토지)/.test(`${blindName} ${assetType}`);
    const hasSelfParking =
      typeof rec.hasSelfParking === "boolean"
        ? rec.hasSelfParking
        : /자주식/.test(`${blindName} ${investmentPoint}`)
          ? true
          : undefined;

    const pointNorm = investmentPoint.replace(/[·\s—\-()]/g, "");
    const priceCore = priceBand.replace(/(?:원대|원|대|\s)/g, "");
    const blindAlreadyCovered =
      Boolean(investmentPoint) &&
      ((blindName && pointNorm.includes(blindName.replace(/[·\s—\-()]/g, ""))) ||
        (Boolean(region) &&
          Boolean(assetType) &&
          pointNorm.includes(region.replace(/\s+/g, "")) &&
          pointNorm.includes(assetType.replace(/\s+/g, ""))));
    const priceAlreadyCovered = Boolean(priceCore) && pointNorm.includes(priceCore);

    let comment = "";
    if (investmentPoint) {
      if (blindAlreadyCovered && priceAlreadyCovered) {
        comment = investmentPoint;
      } else if (blindAlreadyCovered) {
        comment = priceBand ? `${investmentPoint} (${priceBand})` : investmentPoint;
      } else {
        const prefixParts = [
          blindName,
          !priceAlreadyCovered ? priceBand : "",
        ].filter(Boolean);
        comment = [...prefixParts, investmentPoint].join(" · ");
      }
    } else {
      comment = [blindName, priceBand].filter(Boolean).join(" · ");
    }

    const sourceContext = [region, address, assetType, priceBand, blindName, investmentPoint]
      .filter(Boolean)
      .join(" | ");

    out.push({
      id,
      title: blindName,
      region: region || undefined,
      address: address || undefined,
      ...(gfaPyung !== undefined ? { gfaPyung } : {}),
      ...(isDevSite ? { isDevSite: true } : {}),
      ...(hasSelfParking !== undefined ? { hasSelfParking } : {}),
      ...(comment ? { comment } : {}),
      ...(sourceContext ? { sourceContext } : {}),
    });
    if (out.length >= maxDeals) break;
  }
  return out;
}

/**
 * DB `broker_profiles.pending_magazine_deals` 를 조회해 브릿지 입력으로 변환한다.
 * `audienceRole === 'owner'` 인 경우 건물주 무매물 불변식을 보장하기 위해 항상 빈 배열을 반환한다.
 */
export async function loadPendingBridgeDealsForBroker(
  supabase: { from: (table: string) => unknown },
  opts: { userId?: string | null; audienceRole: "buyer" | "owner" | "all"; maxDeals?: number },
): Promise<BrokerDealBridgeInput[]> {
  if (opts.audienceRole === "owner" || !opts.userId) return [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await (supabase as any)
      .from("broker_profiles")
      .select("pending_magazine_deals")
      .eq("user_id", opts.userId)
      .maybeSingle();
    if (res?.error) return [];
    return mapPendingDealsToBridgeInputs(
      res?.data?.pending_magazine_deals,
      opts.maxDeals ?? 2,
    );
  } catch {
    return [];
  }
}
