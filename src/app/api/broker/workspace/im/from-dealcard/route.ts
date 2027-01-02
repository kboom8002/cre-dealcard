/**
 * POST /api/broker/workspace/im/from-dealcard
 *
 * 중개인이 딜카드에서 [IM 만들기]를 명시적으로 클릭했을 때만 실행되는 1-Click IM 생성 엔드포인트.
 * - URL 직접 진입(GET)이나 존재하지 않는 ID로 암묵적 IM을 생성·폴백하는 W01/C02 금지 규정을 유지하면서,
 *   명시적 사용자 클릭에 대해서만:
 *   1) 대상 딜카드 로드 (없으면 404 DEALCARD_NOT_FOUND, 타 매물 폴백 0건)
 *   2) 동일 buildingId의 IM이 이미 있으면 중복 생성 없이 기존 IM 반환 (`deduplicated: true`)
 *   3) 비공개 exactAddress / 메모 지번으로 건축물대장·토지이용계획 조회 (best-effort)
 *   4) 정규화된 대장 층별개요로 층별 렌트롤 사전 세팅 (`status: "unconfirmed"`)
 *   5) 딜카드 `card4.points` 3개를 소제목 앵커(`seedHeadlines`)로 고정한 채 AI 장점 설명(`brief`) 자동 작성
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { requireBroker } from "@/lib/auth-guard";
import { deriveSecondaryParcelPnu } from "@/lib/external/vworld-pnu-centroid";
import { resolveAddress } from "@/lib/external/address-resolver";
import { fetchBuildingRegister } from "@/lib/external/building-register-api";
import { fetchLandUsePlan } from "@/lib/external/land-use-api";
import {
  extractMemoExactAddressAndPrice,
  extractMemoStructuredFacts,
  sumMemoDepositAndJeonseManwon,
  sumMemoMonthlyRentManwon,
} from "@/lib/deal-card/memo-pairing";
import { extractSellerContactFromMemo } from "@/lib/deal-card/seller-contact";
import { isUuid } from "@/lib/im-lite/quick-generate-store";
import { pyeongToM2 } from "@/domain/building/im-core/facts/area";
import { consolidateRegisterFloorsForRentRoll } from "@/lib/rent-roll/ledger-floor-reconciler";
import { parseFloorLeasesFromMemo } from "@/lib/rent-roll/memo-rent-roll-parser";
import {
  extractImMemoStructuredWithLlm,
  isSummaryRentRollRow,
  reconcileImMemoLlmWithRegex,
} from "@/lib/im-lite/llm-im-memo-extractor";
import { parseKoreanPriceKrw } from "@/lib/deal-card/price-band";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { extractRentFreeEndDateLabel } from "@/lib/rent-roll/rent-free-guard";
import { computeRentFreeAnnualDeductionFromRentRoll } from "@/domain/building/mobile-im/highlight-number-parity";
import { generateImPointsWithSsotFallback } from "@/domain/building/mobile-im/im-points-generator";
import { resolveDealCardSubPosture } from "@/domain/deal-card/fact-frame";
import { stripLotNumberForPublicCopy } from "@/domain/building/mobile-im/workspace-ai-enhancer";
import {
  getWorkspaceItemByAnyId,
  upsertWorkspaceItem,
  WorkspaceRepositoryError,
} from "@/lib/workspace/workspace-repository";
import { resolveCanonicalAxiosHighlights } from "@/lib/im-lite/axios-highlights-normalizer";
import { formatPriceRange } from "@/lib/deal-card/price-band";
import type { Card4Data } from "@/lib/deal-card/card4-schema";

export const maxDuration = 60;

const requestSchema = z.object({
  dealcardId: z.string().trim().min(1).max(160).optional(),
  buildingId: z.string().trim().min(1).max(160).optional(),
  exactAddress: z.string().trim().max(240).optional(),
  pnu: z.string().trim().max(30).optional(),
  memoText: z.string().max(10000).optional(),
});

function formatUseAprDay(raw: unknown): string {
  const str = String(raw || "").trim();
  if (!str) return "";
  // IM10.1 P1 Fix: Never fabricate "-01-01" when only a 4-digit year is known (Constitution §5)
  if (/^[12]\d{3}$/.test(str)) return str;
  if (/^[12]\d{3}[.-](?:0?[1-9]|1[0-2])$/.test(str)) {
    const [y, m] = str.split(/[.-]/);
    return `${y}-${m!.padStart(2, "0")}`;
  }
  const isoCandidate = /^\d{8}$/.test(str)
    ? `${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}`
    : /^\d{4}-\d{2}-\d{2}$/.test(str)
      ? str
      : null;
  if (isoCandidate) {
    const stamp = Date.parse(`${isoCandidate}T00:00:00Z`);
    if (Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === isoCandidate) {
      return isoCandidate;
    }
    return "";
  }
  return str;
}

function mapDealCardPostureToIm(
  raw?: string,
  ctx?: { memoText?: string; use?: string; hasActiveLeases?: boolean },
): string {
  const norm = String(raw || "").trim().toLowerCase();
  const memo = String(ctx?.memoText || "");
  // Claude T2-03/01 (R10): Explicit '임대수익형'/'수익형 빌딩' in memo overrides accidental owner_occupied tag
  // caused by a single owner-occupied floor (e.g. "임대수익형 ... 5층 소유주 자가사용").
  const hasExplicitIncomeInMemo =
    /(?:임대\s*수익형|수익형\s*(?:빌딩|건물|매물|근생|투자))/.test(memo) &&
    !/(?:단독\s*사옥|전\s*층\s*사옥|사옥\s*(?:용|형|매입|전용)|본사\s*사옥)/.test(memo);
  if (hasExplicitIncomeInMemo && ctx?.hasActiveLeases) {
    return "core_income";
  }
  if (norm === "owner_occupied" || norm === "owner_occupier") return "owner_occupier";
  if (norm === "development") return "development";
  if (norm === "value_add") {
    const useStr = String(ctx?.use || "");
    const isExplicitDevSite =
      /(?:신축[·\s/]*(?:개발|리모델링)\s*부지|신축[·\s/]*개발|신축\s*(?:용\s*)?부지|개발\s*(?:용\s*)?부지|합필\s*신축|나대지|철거(?!\s*(?:불가|안\s*됨|없음|제외))|재건축\s*부지|부지\s*매각)/.test(
        memo,
      ) || /신축부지|개발부지|토지|나대지/.test(useStr);
    if (isExplicitDevSite && !ctx?.hasActiveLeases) {
      return "development";
    }
    if (isExplicitDevSite && /(?:신축(?!\s*불가)|철거(?!\s*불가)|나대지|개발\s*(?:용\s*)?부지)/.test(memo)) {
      return "development";
    }
    return "core_income";
  }
  return "core_income";
}

export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  const userId = auth.user?.id || "";
  const isAdmin = auth.role === "admin";
  if (!userId) {
    return NextResponse.json(
      { ok: false, code: "UNAUTHORIZED", error: "로그인이 필요합니다." },
      { status: 401 },
    );
  }

  let bodyRaw: unknown;
  try {
    bodyRaw = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "BAD_REQUEST", error: "요청 형식이 올바르지 않습니다." },
      { status: 400 },
    );
  }

  const parsed = requestSchema.safeParse(bodyRaw);
  if (!parsed.success || (!parsed.data.dealcardId && !parsed.data.buildingId)) {
    return NextResponse.json(
      { ok: false, code: "BAD_REQUEST", error: "대상 딜카드 ID가 필요합니다." },
      { status: 400 },
    );
  }

  const supabase = createServiceClient();
  const lookupKey = parsed.data.buildingId || parsed.data.dealcardId || "";
  const ownerScope = isAdmin ? undefined : userId;

  let dealcardWs = await getWorkspaceItemByAnyId(
    supabase,
    lookupKey,
    "dealcard",
    ownerScope,
  ).catch(() => null);

  if (!dealcardWs && parsed.data.dealcardId && parsed.data.dealcardId !== lookupKey) {
    dealcardWs = await getWorkspaceItemByAnyId(
      supabase,
      parsed.data.dealcardId,
      "dealcard",
      ownerScope,
    ).catch(() => null);
  }

  if (!dealcardWs) {
    return NextResponse.json(
      {
        ok: false,
        code: "DEALCARD_NOT_FOUND",
        error: "연결할 딜카드를 찾을 수 없습니다.",
      },
      { status: 404 },
    );
  }

  // Verify or mint canonical shared buildingId so DealCard <-> IM share one envelope
  const canonicalBuildingId =
    (dealcardWs.buildingId && dealcardWs.buildingId.trim()) ||
    (isUuid(dealcardWs.id) ? dealcardWs.id : "") ||
    (dealcardWs.legacyId && dealcardWs.legacyId.trim()) ||
    crypto.randomUUID();

  // Deduplication: if IM already exists for this buildingId, return it directly
  const existingImWs = await getWorkspaceItemByAnyId(
    supabase,
    canonicalBuildingId,
    "im",
    ownerScope,
  ).catch(() => null);

  if (existingImWs) {
    const existingPayload = (existingImWs.draftPayload || {}) as Record<string, any>;
    const existingImItem =
      existingPayload.imItem && typeof existingPayload.imItem === "object"
        ? existingPayload.imItem
        : existingPayload;
    return NextResponse.json({
      ok: true,
      deduplicated: true,
      imId: existingImWs.id,
      buildingId: canonicalBuildingId,
      imItem: existingImItem,
      redirectHref: `/broker/w/im?buildingId=${encodeURIComponent(canonicalBuildingId)}`,
    });
  }

  const dcPayload = (dealcardWs.draftPayload || {}) as Record<string, any>;
  const card4 = (dcPayload.card4 || {}) as Partial<Card4Data>;
  const memoText = [
    parsed.data.memoText,
    typeof dcPayload.memoText === "string" ? dcPayload.memoText : "",
    typeof dcPayload.memo === "string" ? dcPayload.memo : "",
    typeof dcPayload.rawMemo === "string" ? dcPayload.rawMemo : "",
    typeof dcPayload.pairedMemoText === "string" ? dcPayload.pairedMemoText : "",
  ]
    .map((s) => String(s || "").trim())
    .find(Boolean) || "";
  const regexMemoExtracted = memoText.trim() ? extractMemoExactAddressAndPrice(memoText) : {};
  const memoStructuredFacts = memoText.trim() ? extractMemoStructuredFacts(memoText) : {};
  const regexMemoLeases = parseFloorLeasesFromMemo(memoText);
  const llmImMemoPromise =
    memoText.trim().length >= 15
      ? extractImMemoStructuredWithLlm(memoText)
      : Promise.resolve(null);
  const [{ data: brokerProfileRow }, { data: userProfileRow }, llmImMemo] = await Promise.all([
    supabase.from("broker_profiles").select("phone").eq("user_id", userId).maybeSingle(),
    supabase.from("profiles").select("phone").eq("id", userId).maybeSingle(),
    llmImMemoPromise,
  ]);
  const reconciledMemo = reconcileImMemoLlmWithRegex({
    llm: llmImMemo,
    regexExtracted: regexMemoExtracted,
    regexLeases: regexMemoLeases,
    memoText,
  });
  const memoExtracted = {
    ...regexMemoExtracted,
    ...(reconciledMemo.totalLandAreaSqm ? { landAreaSqm: reconciledMemo.totalLandAreaSqm } : {}),
    ...(reconciledMemo.gfaSqm ? { gfaSqm: reconciledMemo.gfaSqm } : {}),
    ...(reconciledMemo.askingPriceManwon ? { askingPriceManwon: reconciledMemo.askingPriceManwon } : {}),
    ...(reconciledMemo.floorsAbove ? { floorsAbove: reconciledMemo.floorsAbove } : {}),
    ...(reconciledMemo.floorsBelow !== undefined ? { floorsBelow: reconciledMemo.floorsBelow } : {}),
    ...(reconciledMemo.parkingCount !== undefined ? { parkingCount: reconciledMemo.parkingCount } : {}),
    ...(reconciledMemo.elevatorCount !== undefined ? { elevatorCount: reconciledMemo.elevatorCount } : {}),
    ...(reconciledMemo.completionYear ? { completionYear: reconciledMemo.completionYear } : {}),
    ...(reconciledMemo.zoning ? { zoning: reconciledMemo.zoning } : {}),
    ...(reconciledMemo.buildingName ? { buildingName: reconciledMemo.buildingName } : {}),
  };
  const memoLeases = reconciledMemo.leases;
  const brokerPhones = [
    typeof brokerProfileRow?.phone === "string" ? brokerProfileRow.phone : null,
    typeof userProfileRow?.phone === "string" ? userProfileRow.phone : null,
  ].filter((p): p is string => Boolean(p && p.trim()));
  const sellerContact = extractSellerContactFromMemo(memoText, brokerPhones);

  const resolvedExactAddress =
    (parsed.data.exactAddress && parsed.data.exactAddress.trim()) ||
    (typeof dcPayload.exactAddress === "string" && dcPayload.exactAddress.trim()) ||
    memoExtracted.exactAddress ||
    "";
  const resolvedPnuInput =
    (parsed.data.pnu && parsed.data.pnu.trim()) ||
    (typeof dcPayload.pnu === "string" && dcPayload.pnu.trim()) ||
    "";

  // Best-effort server building register + land use lookup when exact address is available
  let ledgerApplied = false;
  let resolvedAddressOut = resolvedExactAddress;
  let resolvedRoadAddressOut = memoExtracted.roadAddress || "";
  let resolvedPnuOut = resolvedPnuInput;
  let resolvedLat: number | undefined;
  let resolvedLng: number | undefined;
  let gfaSqmNum =
    memoExtracted.gfaSqm ||
    (card4.gfaPyung && card4.gfaPyung > 0
      ? Math.round(pyeongToM2(card4.gfaPyung) * 100) / 100
      : 0);
  let landAreaSqmNum =
    memoExtracted.landAreaSqm ||
    (card4.landAreaPyung && card4.landAreaPyung > 0
      ? Math.round(pyeongToM2(card4.landAreaPyung) * 100) / 100
      : 0);
  let zoningStr = memoExtracted.zoning || "";
  let completionDateStr =
    memoExtracted.completionDate ||
    (memoExtracted.completionYear ? `${memoExtracted.completionYear}` : "");
  const parsedMemoFloorsBelow =
    memoExtracted.floorsBelow ??
    (() => {
      const m = memoText.match(/(?:지하|B)\s*(\d+)/i);
      return m ? Math.max(0, Number(m[1])) : 0;
    })();
  const parsedMemoFloorsAbove =
    memoExtracted.floorsAbove ??
    (() => {
      const m = memoText.match(/(?:지상\s*(\d+)\s*층|(\d+)\s*F\b)/i);
      return m ? Math.max(0, Number(m[1] || m[2])) : 0;
    })();
  let floorsAboveNum = parsedMemoFloorsAbove;
  let floorsBelowNum = parsedMemoFloorsBelow;
  let bcrPctNum: number | undefined;
  let farPctNum: number | undefined;
  let parkingTotalNum = memoExtracted.parkingCount;
  let elevatorCountNum: number | undefined = memoExtracted.elevatorCount;
  let registerBldName = memoExtracted.buildingName || "";
  let registerFloorsRaw: Array<Record<string, any>> | undefined;
  let registerPlatAreaSqm = 0;
  let ledgerConflictCandidate:
    | {
        gfaSqm?: number;
        platAreaSqm?: number;
        floorsAbove?: number;
        floorsBelow?: number;
        buildingName?: string;
        mainUsage?: string;
        zoningDistrict?: string;
      }
    | undefined;
  const memoExplicitZoning = String(memoExtracted.zoning || "").trim();
  const memoExplicitBuildingName = String(memoExtracted.buildingName || "").trim();
  const memoIndicatesOldHouseOrDev = /(?:노후\s*단독주택|단독주택|다가구|철거\s*후\s*신축|신축\s*부지|나대지)/.test(memoText);
  // Claude T2-08 (R10): Parse BOTH "역삼역 도보 5분" AND distance-only "역삼역 320m" using canonical ×1.3 walk factor
  const stationWalkMatch = memoText.match(/([가-힣0-9]+역)\s*(?:도보(?:로)?|걸어서)?\s*(\d{1,2})\s*분/);
  const stationDistMatch = !stationWalkMatch
    ? memoText.match(/([가-힣0-9]+역)\s*(?:직선\s*)?(?:약\s*)?(\d{2,4})\s*m(?:\b|(?![가-힣0-9]))/i)
    : null;
  const memoStationDistM = stationDistMatch ? Number(stationDistMatch[2]) : 0;
  const memoWalkMinutes = stationWalkMatch
    ? Number(stationWalkMatch[2])
    : memoStationDistM > 0 && memoStationDistM <= 3000
      ? Math.max(1, Math.ceil((memoStationDistM * 1.3) / 80))
      : 0;
  const memoWalkGrade: "우수" | "양호" | "보통" | "보완 필요" | undefined =
    memoWalkMinutes > 0
      ? memoWalkMinutes <= 5
        ? "우수"
        : memoWalkMinutes <= 10
          ? "양호"
          : memoWalkMinutes <= 15
            ? "보통"
            : "보완 필요"
      : undefined;
  const memoTransportNote = stationWalkMatch
    ? `${stationWalkMatch[1]} 도보 약 ${stationWalkMatch[2]}분 (중개사 제공)`
    : stationDistMatch && memoWalkMinutes > 0
      ? `${stationDistMatch[1]} ${memoStationDistM.toLocaleString("ko-KR")}m, 도보 약 ${memoWalkMinutes}분 (중개사 제공)`
      : "";
  // ChatGPT T2-05 (R10): Preserve explicit broker memo road widths & road-contact class (e.g. "12m·6m 도로 중로각지")
  const memoRoadMatch = memoText.match(
    /(\d{1,2}(?:\.\d+)?\s*m(?:\s*[·,/×x]\s*\d{1,2}(?:\.\d+)?\s*m)+)\s*(?:양면\s*)?(?:도로|접면|코너|각지)?(?:\s*(중로각지|소로각지|광대세각|광대소각|중로한면|소로한면|코너|양면\s*코너))?|((?:중로각지|소로각지|중로한면|소로한면))/,
  );
  const memoRoadContactNote = memoRoadMatch
    ? memoRoadMatch[1]
      ? `${memoRoadMatch[1].replace(/\s+/g, "").replace(/[,/×x]/g, "·")} 도로${memoRoadMatch[2] ? `(${memoRoadMatch[2]})` : " 코너"}`
      : String(memoRoadMatch[3] || "")
    : "";

  const normalizeBldgNameForConflict = (s: string) =>
    String(s || "")
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/(?:빌딩|타워|오피스|건물|플라자|프라자|센터)$/g, "");
  const stripTrailingJusoBuildingName = (addr: string, regName?: string): string => {
    let out = String(addr || "").trim();
    if (!out) return out;
    if (regName && regName.trim()) {
      const compactReg = regName.trim().replace(/\s+/g, "\\s*");
      out = out.replace(new RegExp(`\\s+${compactReg}$`, "i"), "").trim();
    }
    // Strip trailing Juso-appended proper building names right after a jibun/road number
    // e.g. "서울특별시 성동구 성수동2가 315-4 MG빌딩" -> "서울특별시 성동구 성수동2가 315-4"
    out = out.replace(
      /(\b(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?)\s+(?!외\s*\d+\s*필지|[가-힣]+(?:동|가|읍|면|리|로|길)\b|\()([A-Za-z0-9가-힣][A-Za-z0-9가-힣\s\-]{1,24})$/,
      "$1",
    );
    return out.trim();
  };

  if (resolvedExactAddress) {
    try {
      const addrResolved = await Promise.race([
        resolveAddress(resolvedExactAddress),
        new Promise<null>((r) => setTimeout(() => r(null), 4500)),
      ]);
      if (addrResolved) {
        const rawResolvedAddr =
          addrResolved.jibunAddress || addrResolved.roadAddress || resolvedExactAddress;
        resolvedAddressOut = stripTrailingJusoBuildingName(rawResolvedAddr);
        if (!resolvedRoadAddressOut && addrResolved.roadAddress) {
          resolvedRoadAddressOut = stripTrailingJusoBuildingName(addrResolved.roadAddress);
        }
        if (!resolvedPnuOut && addrResolved.pnu) {
          resolvedPnuOut = addrResolved.pnu;
        }
        if (typeof addrResolved.lat === "number") resolvedLat = addrResolved.lat;
        if (typeof addrResolved.lng === "number") resolvedLng = addrResolved.lng;

        if (addrResolved.sigunguCd && addrResolved.bjdongCd && addrResolved.bun) {
          const [bldReg, landUse] = await Promise.race([
            Promise.all([
              fetchBuildingRegister(
                addrResolved.sigunguCd,
                addrResolved.bjdongCd,
                addrResolved.bun,
                addrResolved.ji || "0000",
                undefined,
                addrResolved.platGbCd || "0",
              ).catch(() => null),
              addrResolved.pnu && addrResolved.pnu.length === 19
                ? fetchLandUsePlan(addrResolved.pnu).catch(() => null)
                : Promise.resolve(null),
            ]),
            new Promise<[null, null]>((r) => setTimeout(() => r([null, null]), 5500)),
          ]);

          if (bldReg?.buildingName?.trim()) {
            resolvedAddressOut = stripTrailingJusoBuildingName(
              rawResolvedAddr,
              bldReg.buildingName.trim(),
            );
          }

          const normZone = (z: string) => z.replace(/\s+/g, "").replace(/지역$/, "");
          const hasZoningConflict = Boolean(
            memoExplicitZoning &&
              landUse?.zoningDistrict?.trim() &&
              normZone(memoExplicitZoning) !== normZone(landUse.zoningDistrict.trim()),
          );

          if (bldReg) {
            if (bldReg.platArea > 0) registerPlatAreaSqm = Math.round(bldReg.platArea * 100) / 100;
            // Wave 8B (Policy 1-A) + ChatGPT P03 Audit F-09 + P01 F-06 / P07 G-04:
            // 메모에 명시된 연면적/층수/용도지역/건물명/단독주택·신축부지 성격이 건축물대장·토지이용계획과
            // 충돌할 경우, 메모 값을 초기 기본값으로 유지하고 거짓 '검증필' 배지를 차단한다.
            const hasGfaConflict =
              Boolean(memoExtracted.gfaSqm && memoExtracted.gfaSqm > 0) &&
              bldReg.totalArea > 0 &&
              Math.abs(bldReg.totalArea - (memoExtracted.gfaSqm || 0)) /
                Math.max(1, memoExtracted.gfaSqm || 1) >=
                0.3;
            const hasFloorConflict =
              parsedMemoFloorsAbove > 0 &&
              bldReg.floorsAbove > 0 &&
              Math.abs(bldReg.floorsAbove - parsedMemoFloorsAbove) >= 2;
            const regMainPurpose = String(bldReg.mainPurpose || "").trim();
            const hasUsageConflict = Boolean(
              memoIndicatesOldHouseOrDev &&
                regMainPurpose &&
                /(?:업무시설|오피스|공동주택|근린생활)/.test(regMainPurpose) &&
                !/(?:단독|다가구)/.test(regMainPurpose),
            );
            const regBldNameTrimmed = String(bldReg.buildingName || "").trim();
            const hasBuildingNameConflict = Boolean(
              memoExplicitBuildingName &&
                regBldNameTrimmed &&
                normalizeBldgNameForConflict(memoExplicitBuildingName) !==
                  normalizeBldgNameForConflict(regBldNameTrimmed),
            );
            const hasLandAreaConflict =
              Boolean(memoExtracted.landAreaSqm && memoExtracted.landAreaSqm > 0) &&
              bldReg.platArea > 0 &&
              Math.abs(bldReg.platArea - (memoExtracted.landAreaSqm || 0)) /
                Math.max(1, memoExtracted.landAreaSqm || 1) >=
                0.25;
            const hasRegisterConflict =
              hasGfaConflict ||
              hasLandAreaConflict ||
              hasFloorConflict ||
              hasZoningConflict ||
              hasUsageConflict ||
              hasBuildingNameConflict;

            if (hasRegisterConflict) {
              ledgerApplied = false;
              ledgerConflictCandidate = {
                ...(bldReg.totalArea > 0 ? { gfaSqm: Math.round(bldReg.totalArea * 100) / 100 } : {}),
                ...(bldReg.platArea > 0 ? { platAreaSqm: Math.round(bldReg.platArea * 100) / 100 } : {}),
                ...(bldReg.floorsAbove > 0 ? { floorsAbove: bldReg.floorsAbove } : {}),
                ...(bldReg.floorsBelow > 0 ? { floorsBelow: bldReg.floorsBelow } : {}),
                ...(bldReg.buildingName?.trim() ? { buildingName: bldReg.buildingName.trim() } : {}),
                ...(regMainPurpose ? { mainUsage: regMainPurpose } : {}),
                ...(landUse?.zoningDistrict?.trim() ? { zoningDistrict: landUse.zoningDistrict.trim() } : {}),
              };
              if (memoExtracted.gfaSqm && memoExtracted.gfaSqm > 0) {
                gfaSqmNum = Math.round(memoExtracted.gfaSqm * 100) / 100;
              }
              if (parsedMemoFloorsAbove > 0) floorsAboveNum = parsedMemoFloorsAbove;
              if (parsedMemoFloorsBelow > 0) floorsBelowNum = parsedMemoFloorsBelow;
              // 충돌 시에는 메모 고유 건물명을 보존하고 타 건물 추정 대장명으로 덮어쓰지 않는다.
              registerBldName = memoExplicitBuildingName || "";
              registerFloorsRaw = undefined;
            } else {
              ledgerApplied = true;
              if (bldReg.totalArea > 0) gfaSqmNum = Math.round(bldReg.totalArea * 100) / 100;
              if (bldReg.platArea > 0) landAreaSqmNum = Math.round(bldReg.platArea * 100) / 100;
              if (bldReg.useAprDay) {
                completionDateStr = formatUseAprDay(bldReg.useAprDay);
              }
              if (bldReg.floorsAbove > 0) floorsAboveNum = bldReg.floorsAbove;
              if (bldReg.floorsBelow > 0) floorsBelowNum = bldReg.floorsBelow;
              if (bldReg.bcRat > 0) bcrPctNum = bldReg.bcRat;
              if (bldReg.vlRat > 0) farPctNum = bldReg.vlRat;
              if (typeof bldReg.parkingCount === "number" && bldReg.parkingCount > 0) {
                parkingTotalNum = bldReg.parkingCount;
              }
              if (typeof bldReg.elevatorCount === "number" && bldReg.elevatorCount > 0) {
                elevatorCountNum = bldReg.elevatorCount;
              }
              if (memoExplicitBuildingName) {
                registerBldName = memoExplicitBuildingName;
              } else if (bldReg.buildingName && bldReg.buildingName.trim()) {
                registerBldName = bldReg.buildingName.trim();
              }
              if (Array.isArray(bldReg.floors) && bldReg.floors.length > 0) {
                registerFloorsRaw = bldReg.floors;
              }
            }
          } else if (hasZoningConflict && landUse?.zoningDistrict?.trim()) {
            ledgerApplied = false;
            ledgerConflictCandidate = {
              zoningDistrict: landUse.zoningDistrict.trim(),
            };
          }
          if (!hasZoningConflict && landUse?.zoningDistrict && landUse.zoningDistrict.trim()) {
            zoningStr = landUse.zoningDistrict.trim();
          }
          if (!landAreaSqmNum && landUse?.landArea && landUse.landArea > 0) {
            landAreaSqmNum = Math.round(landUse.landArea * 100) / 100;
          }
        }
      }
    } catch {
      // Non-blocking: proceed with memo/card4 fields if external lookup fails
    }
  }

  const ledgerScaffold = consolidateRegisterFloorsForRentRoll(
    registerFloorsRaw,
    floorsAboveNum,
    floorsBelowNum,
  );
  // Preserve explicit memo floor-level / jeonse / rent-free / vacant / handover-owner / summary leases
  const memoVacantFloors: Array<Record<string, any>> = [];
  for (const vm of memoText.matchAll(/(?:지하\s*(\d+)\s*층|B(\d+)|(\d+)\s*층|(\d+)\s*F)(?=[\s(/,;·]|$)[^/;\n]{0,40}?공실/gi)) {
    const label = vm[1] ? `B${vm[1]}` : vm[2] ? `B${vm[2]}` : `${vm[3] || vm[4]}F`;
    if (/공실\s*(?:없|0|율)/.test(vm[0])) continue;
    // ChatGPT T2-04: Do not turn "5층 임대 현황 미확인, 공실 여부 미확인" into a vacant row.
    const matchEnd = (vm.index ?? 0) + vm[0].length;
    const lookahead = memoText.slice(vm.index ?? 0, matchEnd + 16);
    if (/(?:공실\s*여부\s*미확인|임대\s*(?:현황|여부)\s*미확인|입주\s*여부\s*미확인|미확인)/.test(lookahead)) {
      if (!memoVacantFloors.some((r) => r.floor === label)) {
        memoVacantFloors.push({
          floor: label,
          tenant: "",
          usage: "",
          status: "unconfirmed",
          is_vacant: false,
          depositManwon: 0,
          monthlyRentManwon: 0,
          expiry: "-",
          note: "임대 현황 미확인",
        });
      }
      continue;
    }
    if (!memoVacantFloors.some((r) => r.floor === label)) {
      memoVacantFloors.push({
        floor: label,
        tenant: "공실",
        usage: "공실",
        status: "vacant",
        depositManwon: 0,
        monthlyRentManwon: 0,
        expiry: "-",
        note: "메모 기재 공실",
      });
    }
  }
  const rawCombinedMemoRows = [
    ...memoLeases.rows,
    ...memoVacantFloors.filter(
      (vf) => !memoLeases.rows.some((mr) => mr.floor.toUpperCase() === vf.floor.toUpperCase()),
    ),
  ];
  const physicalCombinedRows = rawCombinedMemoRows.filter((r) => !isSummaryRentRollRow(r as any));
  const combinedMemoRows =
    physicalCombinedRows.length > 0 ? physicalCombinedRows : rawCombinedMemoRows;
  const rentRollScaffold =
    combinedMemoRows.length > 0
      ? (() => {
          const coveredFloors = new Set(combinedMemoRows.map((r) => r.floor.toUpperCase()));
          const isWholeSummary =
            combinedMemoRows.length === 1 && combinedMemoRows[0].floor === "전층 합계";
          if (isWholeSummary) {
            const firstRow = combinedMemoRows[0];
            const hasMgmt = Number(firstRow.maintenanceManwon ?? 0) > 0;
            const memoMgmt =
              memoStructuredFacts.estimatedMonthlyMgmtFeeManwon &&
              memoStructuredFacts.estimatedMonthlyMgmtFeeManwon > 0
                ? memoStructuredFacts.estimatedMonthlyMgmtFeeManwon
                : undefined;
            return [
              {
                ...firstRow,
                ...(!hasMgmt && memoMgmt ? { maintenanceManwon: memoMgmt } : {}),
              },
            ];
          }
          const uncoveredLedgerRows = ledgerScaffold.filter((lr) => {
            const lf = lr.floor.toUpperCase();
            if (coveredFloors.has(lf)) return false;
            const numM = lf.match(/^(\d+)F$/);
            if (numM) {
              const fn = Number(numM[1]);
              for (const mr of combinedMemoRows) {
                const rm = mr.floor.match(/^(\d+)F~(\d+)F$/i);
                if (rm && fn >= Number(rm[1]) && fn <= Number(rm[2])) return false;
              }
            }
            return true;
          });
          return [...combinedMemoRows, ...uncoveredLedgerRows];
        })()
      : ledgerScaffold;

  const hasActiveLeasesInMemo =
    (Array.isArray(dcPayload.rentRoll) && dcPayload.rentRoll.length > 0) ||
    /(?:보증금|보\s*[\d,.]+\s*(?:억|만)|월\s*[\d,.]+\s*만|월세|임대료|전세\s*[\d,.]+\s*(?:억|만))/.test(
      memoText,
    );
  const imPosture = mapDealCardPostureToIm(card4.posture, {
    memoText,
    use: card4.use,
    hasActiveLeases: hasActiveLeasesInMemo,
  });
  // Wave 8B + Claude T2-04 (R8): 사유 건물명은 블라인드 기본 제목에 넣지 않으며,
  // 임대수익용(active leases) 매물에 다필지 오탐으로 붙은 '신축·개발 부지'를 IM 제목으로 전파하지 않는다.
  const hasExplicitDevSiteInMemo =
    /(?:신축[·\s/]*개발|신축\s*(?:용\s*)?부지|철거\s*(?:후|예정|전제|미확정)|재건축\s*부지|개발\s*(?:용|부지)|나대지)/.test(
      memoText,
    );
  const rawCardUse = String(card4.use || "빌딩");
  const cleanUseForImTitle = (
    imPosture === "income" &&
    hasActiveLeasesInMemo &&
    !hasExplicitDevSiteInMemo &&
    /신축·?개발\s*부지|신축부지|개발부지/.test(rawCardUse)
      ? "근린생활시설"
      : rawCardUse
  )
    .replace(/신축부지\s*빌딩/g, "신축부지")
    .replace(/개발·리모델링\s*건물/g, "빌딩")
    .trim();
  const imTitle =
    `${String(card4.region || "").trim()} ${cleanUseForImTitle || "빌딩"} 제안서`.trim() ||
    stripLotNumberForPublicCopy(dealcardWs.title || "") ||
    "새 제안서(IM)";
  const card4BandKrw = card4.priceBand ? parseKoreanPriceKrw(card4.priceBand) : null;
  const card4BandManwon = card4BandKrw && card4BandKrw > 0 ? Math.round(card4BandKrw / 10_000) : 0;
  const rawAskingManwon =
    memoExtracted.askingPriceManwon ||
    (typeof dcPayload.exactAskingPriceManwon === "number" && dcPayload.exactAskingPriceManwon > 0
      ? Math.round(dcPayload.exactAskingPriceManwon)
      : 0);
  // Claude T2-01 P0: Never accept a 10x-wrong asking price (e.g. 12.8억 instead of 128억)
  const askingPriceManwon = (() => {
    if (card4BandManwon > 0 && rawAskingManwon > 0) {
      const ratio = rawAskingManwon / card4BandManwon;
      if (ratio < 0.4 || ratio > 2.5) {
        if (
          regexMemoExtracted.askingPriceManwon &&
          regexMemoExtracted.askingPriceManwon > 0
        ) {
          const rxRatio = regexMemoExtracted.askingPriceManwon / card4BandManwon;
          if (rxRatio >= 0.4 && rxRatio <= 2.5) {
            return regexMemoExtracted.askingPriceManwon;
          }
        }
        return card4BandManwon;
      }
    }
    return rawAskingManwon;
  })();

  const formatExactManwonKo = (man: number): string => {
    const rounded = Math.round(man);
    if (!Number.isFinite(rounded) || rounded <= 0) return "0원";
    const eok = Math.floor(rounded / 10_000);
    const rem = rounded % 10_000;
    if (eok > 0) {
      return rem > 0
        ? `${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만 원`
        : `${eok.toLocaleString("ko-KR")}억 원`;
    }
    return `${rounded.toLocaleString("ko-KR")}만 원`;
  };

  // F-03: 딜카드 구간 표현('보 5억 미만 월 800만원대' 등)은 딜카드 전용이므로, 제안서(IM)로 넘길 때 렌트롤 실제 값으로 복원한다.
  const rewriteBandedSeedHeadlineToExactIm = (rawSeed: string): string => {
    let s = rawSeed.trim();
    if (!s) return s;
    s = s.replace(
      /^(\d+\s*층)\s*(.+?)\s*(입점\s*문의\s*중)\s*공실$/,
      "$1 공실 · $2 입점 문의 중",
    );
    for (const row of memoLeases.rows) {
      const rawFl = String(row.floor || "").trim();
      if (!rawFl) continue;
      const flNumMatch = rawFl.match(/^(\d+(?:~\d+)?)F$/i);
      const flCandidates = [
        rawFl,
        ...(flNumMatch ? [`${flNumMatch[1]}층`] : []),
      ];
      if (!flCandidates.some((fc) => s.includes(fc))) continue;
      const koFloor = flNumMatch ? `${flNumMatch[1]}층` : rawFl;
      if (row.status === "occupied" && (row.depositManwon > 0 || row.monthlyRentManwon > 0)) {
        const hasBandToken = /(?:미만|억대|만원대|만\s*원대)/.test(s);
        if (hasBandToken) {
          const parts: string[] = [];
          if (row.depositManwon > 0) parts.push(`보증금 ${formatExactManwonKo(row.depositManwon)}`);
          if (row.monthlyRentManwon > 0) parts.push(`월 ${formatExactManwonKo(row.monthlyRentManwon)}`);
          if (parts.length > 0) {
            return `${koFloor} ${parts.join(" · ")}`;
          }
        }
      }
    }
    if (
      /(?:계약\s*월세|월\s*임대료|월세)/.test(s) &&
      /(?:천\s*만\s*원?대|만원대|만\s*원대|억원대|억대)/.test(s) &&
      memoLeases.totalMonthlyRentManwon > 0
    ) {
      s = s.replace(
        /(계약\s*월세(?:\s*합계)?|월\s*임대료(?:\s*합계)?|월세(?:\s*합계)?)\s*[\d,]+\s*(?:천\s*만\s*원?대|억\s*원?대|만\s*원?대)/g,
        `$1 ${formatExactManwonKo(memoLeases.totalMonthlyRentManwon)}`,
      );
    }
    if (parkingTotalNum && parkingTotalNum > 0) {
      s = s.replace(/주차\s*\d+\s*대\s*이상/g, `주차 ${parkingTotalNum}대`);
    }
    if (completionDateStr && /^(?:19|20)\d{2}/.test(completionDateStr)) {
      s = s.replace(/(?:19|20)\d0년대\s*준공/g, `${completionDateStr.slice(0, 4)}년 준공`);
    }
    if (landAreaSqmNum > 0) {
      const exactLandPy = Math.round(landAreaSqmNum / 3.305785);
      if (exactLandPy > 0) {
        s = s.replace(/대지\s*(?:약\s*)?\d[\d,]*\s*평대/g, `대지 약 ${exactLandPy.toLocaleString("ko-KR")}평`);
      }
    }
    return s;
  };

  // Generate 3 IM highlights anchoring DealCard's points as headlines & auto-expanding briefs
  const seedHeadlines = Array.isArray(card4.points)
    ? card4.points
        .map((p) => (typeof p === "string" ? rewriteBandedSeedHeadlineToExactIm(p) : ""))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const blindRegionAddress =
    stripLotNumberForPublicCopy(resolvedAddressOut || String(card4.region || "")) ||
    String(card4.region || "");

  const scaffoldSummary = summarizeRentRollContracts(
    rentRollScaffold as unknown as readonly Record<string, unknown>[],
  );
  const scaffoldRentFreeAnnualManwon =
    computeRentFreeAnnualDeductionFromRentRoll(
      rentRollScaffold as unknown as readonly Record<string, unknown>[],
    );
  const scaffoldTenantNames = Array.from(
    new Set(
      rentRollScaffold
        .map((r: any) => String(r?.tenantName || r?.tenant || r?.use || "").trim())
        .filter(
          (t) =>
            t.length >= 2 &&
            !/^(?:공실|미확인|임대중|임대|자가사용|근린생활시설|전세)$/.test(t),
        ),
    ),
  ).slice(0, 10);
  const scaffoldRentRollSummary = rentRollScaffold
    .slice(0, 12)
    .map((r: any) => {
      const fl = String(r?.floor || "").trim();
      const useStr = String(r?.tenantName || r?.tenant || r?.use || r?.status || "").trim();
      const dep = Number(r?.depositManwon || 0);
      const rent = Number(r?.monthlyRentManwon || 0);
      const rf = Number(r?.rentFreeMonths || 0);
      const parts = [fl, useStr].filter(Boolean);
      if (r?.status === "vacant") parts.push("공실");
      else if (r?.status === "jeonse" && dep > 0) parts.push(`전세 ${dep.toLocaleString("ko-KR")}만`);
      else if (dep > 0 || rent > 0) parts.push(`보 ${dep.toLocaleString("ko-KR")}만/월 ${rent.toLocaleString("ko-KR")}만`);
      if (rf > 0) {
        const noteStr = String(r?.note || r?.memo || "");
        const recStr = String(r?.rentFreeRecurrence || r?.rent_free_recurrence || "").trim();
        const endDateStr = extractRentFreeEndDateLabel(noteStr);
        const isOneTimeRow =
          recStr === "one_time" ||
          recStr === "first_year" ||
          Boolean(endDateStr) ||
          /일회성|1회성|1회|이번\s*한\s*번|한\s*번만|첫해|최초/.test(noteStr);
        const isAnnualRow =
          !isOneTimeRow && (recStr === "annual" || /매년|(?:^|[\s(·,/])연\s*\d/.test(noteStr));
        parts.push(
          isAnnualRow
            ? `렌트프리 매년 ${rf}개월`
            : isOneTimeRow
              ? `렌트프리 1회 ${rf}개월${endDateStr ? `(${endDateStr})` : ""}`
              : `렌트프리 ${rf}개월`,
        );
      }
      return parts.join(" ");
    })
    .filter(Boolean)
    .join(" | ");

  const pointsRes = await generateImPointsWithSsotFallback(
    {
      address: blindRegionAddress,
      title: imTitle,
      posture: imPosture,
      ...(askingPriceManwon > 0 ? { askingPriceManwon } : {}),
      ...(gfaSqmNum > 0 ? { gfaSqm: gfaSqmNum } : {}),
      ...(landAreaSqmNum > 0 ? { landAreaSqm: landAreaSqmNum } : {}),
      ...(zoningStr ? { zoning: zoningStr } : {}),
      ...(completionDateStr ? { completionDate: completionDateStr } : {}),
      ...(floorsAboveNum > 0 ? { floorsAbove: floorsAboveNum } : {}),
      ...(floorsBelowNum > 0 ? { floorsBelow: floorsBelowNum } : {}),
      ...(bcrPctNum ? { bcrPct: bcrPctNum } : {}),
      ...(farPctNum ? { farPct: farPctNum } : {}),
      ...(parkingTotalNum ? { parkingSpaces: parkingTotalNum } : {}),
      ...(elevatorCountNum ? { elevators: elevatorCountNum } : {}),
      ...(scaffoldSummary.totalDepositManwon > 0
        ? { totalDepositManwon: scaffoldSummary.totalDepositManwon }
        : {}),
      ...(scaffoldSummary.totalMonthlyRentManwon > 0
        ? { totalRentManwon: scaffoldSummary.totalMonthlyRentManwon }
        : {}),
      ...(scaffoldRentFreeAnnualManwon > 0
        ? { rentFreeAnnualDeductionManwon: scaffoldRentFreeAnnualManwon }
        : {}),
      ...(scaffoldSummary.vacantUnitCount > 0
        ? { vacantCount: scaffoldSummary.vacantUnitCount }
        : {}),
      ...(scaffoldSummary.ownerUnitCount > 0
        ? { ownerUseCount: scaffoldSummary.ownerUnitCount }
        : {}),
      ...(scaffoldTenantNames.length > 0 ? { tenantNames: scaffoldTenantNames } : {}),
      ...(scaffoldRentRollSummary ? { rentRollSummary: scaffoldRentRollSummary } : {}),
      ...(memoText
        ? {
            memoHighlights: stripLotNumberForPublicCopy(
              memoText
                .replace(/(?:0\d{1,2})[-.\s]\d{3,4}[-.\s]\d{4}/g, '')
                .replace(/\[소유주[^\]]*\][^\n]*/g, ''),
            ).slice(0, 700),
          }
        : {}),
      ...(seedHeadlines.length > 0 ? { seedHeadlines } : {}),
      dealCardSubPosture: resolveDealCardSubPosture({
        posture:
          card4.posture === "owner_occupied" || card4.posture === "value_add"
            ? card4.posture
            : "income",
        memoText: memoText || undefined,
        use: card4.use || undefined,
        askingPriceKrw: askingPriceManwon > 0 ? askingPriceManwon * 10_000 : undefined,
      }),
      ...(typeof card4.dealNote === "string" && card4.dealNote.trim().length > 0
        ? { dealCardDealNote: card4.dealNote.trim() }
        : {}),
    },
    { timeoutMs: 18000 },
  );

  const reserveHighlights = Array.isArray(pointsRes.reservePoints)
    ? pointsRes.reservePoints
        .filter((pt) => Boolean(pt?.title?.trim() || pt?.body?.trim()))
        .map((pt) => ({
          title: stripLotNumberForPublicCopy(pt.title || ""),
          body: stripLotNumberForPublicCopy(pt.body || ""),
        }))
    : [];
  const tones = ["amber", "sky", "mint"] as const;
  // Claude T2-06 & ChatGPT T2-07 (R10): Honestly tag highlight provenance per item by checking
  // whether the original DealCard seed headline was actually preserved vs rewritten by AI.
  const normSeedCmp = (s: string) => s.replace(/[\s·,.\-()]/g, "").toLowerCase();
  const seedNormList = seedHeadlines.map(normSeedCmp).filter((s) => s.length >= 4);
  const axiosHighlights = resolveCanonicalAxiosHighlights(
    pointsRes.points.slice(0, 3).map((pt, idx) => {
      const finalHeadline = stripLotNumberForPublicCopy(pt.title || seedHeadlines[idx] || "");
      const finalBrief = stripLotNumberForPublicCopy(pt.body);
      const normFinal = normSeedCmp(`${finalHeadline} ${finalBrief}`);
      const isSeedPreserved =
        seedNormList.length > 0 &&
        seedNormList.some((sn) => {
          const core = sn.slice(0, Math.min(sn.length, 8));
          return core.length >= 4 && normFinal.includes(core);
        });
      return {
        id: `hl-${idx + 1}`,
        headline: finalHeadline,
        brief: finalBrief,
        tone: tones[idx] ?? "amber",
        source: isSeedPreserved ? ("dealcard_preserved" as const) : ("ai_generated" as const),
        bullets: [],
      };
    }),
  );

  const extraParcels: Array<Record<string, any>> = [];
  if (reconciledMemo.parcels.length >= 2) {
    for (const lp of reconciledMemo.parcels) {
      const derivedSubPnu = resolvedPnuOut ? deriveSecondaryParcelPnu(resolvedPnuOut, lp.jibun) : "";
      extraParcels.push({
        jibun: lp.jibun,
        ...(derivedSubPnu ? { pnu: derivedSubPnu } : {}),
        landCategory: lp.landCategory || "대",
        ...(lp.areaM2 && lp.areaM2 > 0 ? { areaM2: lp.areaM2, areaSqm: lp.areaM2 } : {}),
        ...(lp.officialPricePerM2 && lp.officialPricePerM2 > 0
          ? { officialPricePerM2: lp.officialPricePerM2 }
          : {}),
        source: "memo_llm_extracted",
      });
    }
  } else if (resolvedAddressOut) {
    const primaryLotMatch = resolvedAddressOut.match(/([가-힣0-9]+(?:동(?:\d+가)?|읍|면|리|\d+가))\s+(산?\d+(?:-\d+)?)/);
    if (primaryLotMatch) {
      const dongPart = primaryLotMatch[1];
      const primaryLot = primaryLotMatch[2];
      const subLotGroupMatch = memoText.match(/외\s*\d+\s*필지\s*\(([^)]+)\)/);
      if (subLotGroupMatch?.[1]) {
        const subEntries = subLotGroupMatch[1].split(/[,/·]/);
        for (const rawEntry of subEntries) {
          // P01 F-03 · P07 G-05: '성수동2가 315-3 대 60평', '당산동4가 32-2 대 45평'에서
          // 법정동명('2가'/'4가')의 숫자를 본번으로 오인하지 않도록 행정구역·동 접두어를 먼저 제거한다.
          const strippedEntry = rawEntry
            .trim()
            .replace(
              /^(?:[가-힣]+(?:특별시|광역시|시|도)\s+)?(?:[가-힣]+(?:구|군|시)\s+)?[가-힣0-9]+(?:동(?:\d+가)?|로\d+가|읍|면|리)\s+/,
              "",
            )
            .trim();
          const em = strippedEntry.match(
            /^(산?\d+(?:-\d+)?)(?:\s+([대답전임도구잡]))?(?:\s*(?:면적\s*)?([\d,.]+)\s*(평|㎡|m2|m²))?/i,
          );
          if (!em || em[1] === primaryLot) continue;
          const areaVal = em[3] ? parseFloat(em[3].replace(/,/g, "")) : 0;
          const subAreaM2 =
            areaVal > 0
              ? em[4] === "평"
                ? Math.round(pyeongToM2(areaVal) * 100) / 100
                : Math.round(areaVal * 100) / 100
              : 0;
          const subJibun = `${dongPart} ${em[1]}`;
          const derivedSubPnu = deriveSecondaryParcelPnu(resolvedPnuOut, subJibun);
          extraParcels.push({
            jibun: subJibun,
            ...(derivedSubPnu ? { pnu: derivedSubPnu } : {}),
            landCategory: em[2] || "대",
            ...(subAreaM2 > 0 ? { areaM2: subAreaM2, areaSqm: subAreaM2 } : {}),
            source: "memo_extracted",
          });
        }
      } else if (Array.isArray(memoExtracted.extraParcelLots) && memoExtracted.extraParcelLots.length > 1) {
        for (const lot of memoExtracted.extraParcelLots) {
          if (lot === primaryLot) continue;
          const subJibun = `${dongPart} ${lot}`;
          const derivedSubPnu = deriveSecondaryParcelPnu(resolvedPnuOut, subJibun);
          extraParcels.push({
            jibun: subJibun,
            ...(derivedSubPnu ? { pnu: derivedSubPnu } : {}),
            landCategory: "대",
            source: "memo_extracted",
          });
        }
      }
      // ChatGPT T2-02: Parse inline per-lot areas directly from memo text
      // e.g. "동교동 987-81번지 150.31㎡와 987-82번지 97.62㎡ 합계 247.93㎡"
      const inlineLotAreaMap = new Map<string, number>();
      const inlineLotAreaRe =
        /(산?\d{1,4}-\d{1,4})\s*(?:번지)?\s*(?:([대답전임도구잡])\s*)?([\d,.]+)\s*(㎡|m2|m²|평)/gi;
      let ilm: RegExpExecArray | null;
      while ((ilm = inlineLotAreaRe.exec(memoText)) !== null) {
        const lotKey = ilm[1].replace(/\s+/g, "");
        const val = parseFloat(ilm[3].replace(/,/g, ""));
        if (!Number.isFinite(val) || val <= 0) continue;
        const m2 = ilm[4] === "평" ? Math.round(pyeongToM2(val) * 100) / 100 : Math.round(val * 100) / 100;
        if (!inlineLotAreaMap.has(lotKey)) inlineLotAreaMap.set(lotKey, m2);
      }
      if (extraParcels.length === 0 && inlineLotAreaMap.size >= 2) {
        for (const lotKey of inlineLotAreaMap.keys()) {
          if (lotKey === primaryLot) continue;
          const m2 = inlineLotAreaMap.get(lotKey) ?? 0;
          const subJibun = `${dongPart} ${lotKey}`;
          const derivedSubPnu = deriveSecondaryParcelPnu(resolvedPnuOut, subJibun);
          extraParcels.push({
            jibun: subJibun,
            ...(derivedSubPnu ? { pnu: derivedSubPnu } : {}),
            landCategory: "대",
            ...(m2 > 0 ? { areaM2: m2, areaSqm: m2 } : {}),
            source: "memo_extracted",
          });
        }
      }
      if (extraParcels.length > 0) {
        // Fill any missing secondary parcel area from inline map
        for (const ep of extraParcels) {
          if (!ep.areaM2) {
            const epLot = String(ep.jibun || "").match(/(산?\d+-\d+)/)?.[1];
            const foundM2 = epLot ? inlineLotAreaMap.get(epLot) : undefined;
            if (foundM2 && foundM2 > 0) {
              ep.areaM2 = foundM2;
              ep.areaSqm = foundM2;
            }
          }
        }
        const subSumM2 =
          Math.round(
            extraParcels.reduce((acc, p) => acc + (Number(p.areaM2) || 0), 0) * 100
          ) / 100;
        const memoStatesCombinedLand =
          /(?:대지|토지)\s*(?:\d+\s*필지\s*)?(?:합계|합산|총)|합계\s*[\d,.]+\s*(?:평|㎡|m2)|\d+\s*필지\s*합계/i.test(
            memoText
          );
        const inlinePrimaryM2 = inlineLotAreaMap.get(primaryLot);
        let primaryM2: number | undefined;
        if (inlinePrimaryM2 && inlinePrimaryM2 > 0) {
          primaryM2 = inlinePrimaryM2;
          if (subSumM2 > 0 && (!landAreaSqmNum || Math.abs(landAreaSqmNum - (primaryM2 + subSumM2)) > 0.5)) {
            landAreaSqmNum = Math.round((primaryM2 + subSumM2) * 100) / 100;
          }
        } else if (
          memoStatesCombinedLand &&
          memoExtracted.landAreaSqm &&
          memoExtracted.landAreaSqm > 0 &&
          (!registerPlatAreaSqm || Math.abs(registerPlatAreaSqm - memoExtracted.landAreaSqm) > 5)
        ) {
          // Case A: 메모가 합계 대지(예: 158평)를 명시한 경우 주필지 = 합계 - 부필지 (226평 이중합산 차단)
          // 부필지 면적이 전혀 모르면 합계를 대표 필지 단일 면적으로 덮어쓰지 않고 비워 둔다.
          landAreaSqmNum = Math.round(memoExtracted.landAreaSqm * 100) / 100;
          primaryM2 =
            subSumM2 > 0 && landAreaSqmNum > subSumM2
              ? Math.round((landAreaSqmNum - subSumM2) * 100) / 100
              : undefined;
        } else if (registerPlatAreaSqm > 0 && !memoStatesCombinedLand) {
          // Case B: 대장이 주필지 단일 면적(예: 250평)만 돌려준 경우 합계 = 주필지 + 부필지 (초기 로드 불일치 차단)
          primaryM2 = registerPlatAreaSqm;
          if (subSumM2 > 0) {
            landAreaSqmNum = Math.round((primaryM2 + subSumM2) * 100) / 100;
          }
        } else if (!registerPlatAreaSqm && subSumM2 > 0 && landAreaSqmNum > subSumM2) {
          primaryM2 = Math.round((landAreaSqmNum - subSumM2) * 100) / 100;
        } else {
          // Do not attribute combined multi-parcel total exclusively to parcel 1 when parcel 2 has no individual area.
          primaryM2 = undefined;
        }
        extraParcels.unshift({
          jibun: `${dongPart} ${primaryLot}`,
          ...(resolvedPnuOut ? { pnu: resolvedPnuOut } : {}),
          landCategory: "대",
          ...(primaryM2 ? { areaM2: primaryM2, areaSqm: primaryM2 } : {}),
          source: ledgerApplied ? "ledger" : "memo_extracted",
        });
      }
    }
  }

  const explicitMemoDepSum = memoText ? sumMemoDepositAndJeonseManwon(memoText) : 0;
  const explicitMemoRentInfo = memoText ? sumMemoMonthlyRentManwon(memoText) : null;
  const discrepancyParts: string[] = [];
  if (
    explicitMemoDepSum > 0 &&
    scaffoldSummary.totalDepositManwon > 0 &&
    Math.abs(explicitMemoDepSum - scaffoldSummary.totalDepositManwon) / explicitMemoDepSum > 0.01
  ) {
    discrepancyParts.push(
      `보증금 합계 차이(메모 ${formatExactManwonKo(explicitMemoDepSum)} vs 층별 합산 ${formatExactManwonKo(scaffoldSummary.totalDepositManwon)})`,
    );
  }
  if (
    explicitMemoRentInfo?.isExplicitTotal &&
    explicitMemoRentInfo.totalMonthlyRentManwon > 0 &&
    scaffoldSummary.totalMonthlyRentManwon > 0 &&
    Math.abs(explicitMemoRentInfo.totalMonthlyRentManwon - scaffoldSummary.totalMonthlyRentManwon) /
      explicitMemoRentInfo.totalMonthlyRentManwon >
      0.01
  ) {
    discrepancyParts.push(
      `월세 합계 차이(메모 ${formatExactManwonKo(explicitMemoRentInfo.totalMonthlyRentManwon)} vs 층별 합산 ${formatExactManwonKo(scaffoldSummary.totalMonthlyRentManwon)})`,
    );
  }
  const rentRollDiscrepancyNote = discrepancyParts.join(" · ");

  const newImId = `im-${canonicalBuildingId}`;
  const nowIso = new Date().toISOString();
  const imItem = {
    id: newImId,
    buildingId: canonicalBuildingId,
    title: imTitle,
    address: resolvedAddressOut || String(card4.region || ""),
    ...(resolvedRoadAddressOut ? { roadAddress: resolvedRoadAddressOut } : {}),
    ...(resolvedPnuOut ? { pnu: resolvedPnuOut } : {}),
    ...(extraParcels.length > 1 ? { parcels: extraParcels } : {}),
    ...(typeof resolvedLat === "number" ? { lat: resolvedLat } : {}),
    ...(typeof resolvedLng === "number" ? { lng: resolvedLng } : {}),
    askingPriceManwon,
    grossYieldPct: 0,
    status: "draft" as const,
    versionLabel: "작성 중",
    updatedAt: nowIso,
    updatedAtIso: nowIso,
    investmentPosture: imPosture,
    ...(imPosture === "owner_occupied" &&
    !/근린생활시설|근생/.test(String(card4.use || ""))
      ? { mainPurpose: "업무시설" }
      : {}),
    gfaSqm: gfaSqmNum > 0 ? String(gfaSqmNum) : "",
    landAreaSqm: landAreaSqmNum > 0 ? String(landAreaSqmNum) : "",
    zoning: zoningStr,
    completionDate: completionDateStr,
    ...(floorsAboveNum > 0 ? { floorsAbove: floorsAboveNum } : {}),
    ...(floorsBelowNum > 0 ? { floorsBelow: floorsBelowNum } : {}),
    ...(bcrPctNum ? { bcrPct: bcrPctNum } : {}),
    ...(farPctNum ? { farPct: farPctNum } : {}),
    ...(parkingTotalNum !== undefined ? { parkingTotal: parkingTotalNum } : {}),
    ...(elevatorCountNum !== undefined ? { elevatorCount: elevatorCountNum } : {}),
    ...(registerBldName
      ? {
          internalBuildingName: registerBldName,
          properBuildingName: registerBldName,
          fullName: registerBldName,
        }
      : {}),
    ...(extraParcels.length > 1
      ? {
          pnus: Array.from(
            new Set(
              [resolvedPnuOut, ...extraParcels.map((p) => String(p.pnu || "").trim())].filter(
                (p) => /^\d{19}$/.test(p),
              ),
            ),
          ),
        }
      : {}),
    ...(sellerContact ? { sellerContact } : {}),
    ...(memoTransportNote ? { transportNote: memoTransportNote } : {}),
    ...(memoRoadContactNote ? { memoRoadContactNote } : {}),
    ...(memoWalkGrade || memoRoadContactNote
      ? {
          ...(memoWalkGrade ? { locationGrades: { walk: memoWalkGrade } } : {}),
          brokerExtras: {
            ...(memoTransportNote ? { location_note: memoTransportNote } : {}),
            ...(memoRoadContactNote ? { road_contact_note: memoRoadContactNote } : {}),
            ...(memoWalkGrade ? { location_grades: { walk: memoWalkGrade } } : {}),
          },
        }
      : {}),
    ...(ledgerConflictCandidate ? { ledgerConflictCandidate, publicLedgerStatus: "mismatch_unresolved" } : {}),
    ledgerApplied,
    handoverNote: (() => {
      const hasLeasedOrJeonse = rentRollScaffold.some(
        (r: any) =>
          (r.status === "occupied" || r.status === "jeonse") &&
          String(r.floor || "") !== "전층 합계",
      );
      const ownerRows = rentRollScaffold.filter((r: any) => r.status === "owner");
      // ChatGPT T2-04 & Claude T2-05 (R8): Preserve explicit eviction lawsuit / unagreed eviction / DealCard dealNote ahead of generic succession default
      const rawCardDealNote =
        typeof card4.dealNote === "string"
          ? card4.dealNote.replace(/^참고:\s*/, "").trim()
          : "";
      const hasEvictionLawsuit =
        /명도[^\n,.]{0,20}소송|명도\s*소송/.test(memoText) ||
        /명도\s*소송/.test(rawCardDealNote) ||
        rentRollScaffold.some((r: any) => /명도[^\n,.]{0,16}소송|소송/.test(String(r?.note || "")));
      const lawsuitFloors = rentRollScaffold
        .filter((r: any) => /명도[^\n,.]{0,16}소송|소송/.test(String(r?.note || "")))
        .map((r: any) => String(r?.floor || "").trim())
        .filter(Boolean);
      const hasUnagreedEviction =
        /전\s*층\s*명도\s*(?:미합의|합의\s*전|미협의|미확정)|명도\s*합의(?:가|는|도)?\s*(?:아직\s*)?안\s*(?:됨|됐|된)|명도\s*미합의/.test(
          memoText,
        ) || /명도\s*협의\s*전/.test(rawCardDealNote);
      if (hasEvictionLawsuit || hasUnagreedEviction) {
        const parts: string[] = [];
        if (hasEvictionLawsuit) {
          parts.push(
            lawsuitFloors.length > 0
              ? `${lawsuitFloors.join("·")} 명도 소송 진행 중`
              : "일부 층 명도 소송 진행 중",
          );
        }
        if (hasUnagreedEviction) {
          parts.push("전층 명도 미합의(일정 협의 필요)");
        }
        return parts.join(" · ");
      }
      if (/전\s*층\s*명도\s*완료/.test(memoText) && !hasLeasedOrJeonse) {
        return "전 층 명도 완료";
      }
      if (/잔금\s*시\s*전\s*층\s*(?:명도|인도)/.test(memoText) && !hasLeasedOrJeonse) {
        return "잔금 시 전 층 명도";
      }
      if (/(?:전체|전\s*층)\s*(?:명도|인도)\s*예정/.test(memoText) && !hasLeasedOrJeonse) {
        return "전 층 명도 예정";
      }
      if (/(?:전체|전\s*층)\s*(?:명도|인도)\s*(?:가능|조건|협의)/.test(memoText) && !hasLeasedOrJeonse) {
        return "전 층 명도 협의 조건";
      }
      if (hasLeasedOrJeonse && ownerRows.length > 0) {
        const leasedFloors = rentRollScaffold
          .filter((r: any) => r.status === "occupied" || r.status === "jeonse")
          .map((r: any) => String(r.floor || "").trim())
          .filter(Boolean);
        const ownerFloors = ownerRows
          .map((r: any) => String(r.floor || "").trim())
          .filter(Boolean);
        const ownerAction = /잔금\s*시\s*명도\s*완료/.test(memoText)
          ? "잔금 시 명도"
          : /자가\s*사용|건물주\s*직영/.test(memoText)
            ? "자가사용(명도 협의)"
            : "명도 협의";
        return `${leasedFloors.join("·")} 임대차 승계 · ${ownerFloors.join("·")} ${ownerAction}`;
      }
      if (hasLeasedOrJeonse) {
        return "기존 임대차 계약 승계 조건";
      }
      return "";
    })(),
    axiosHighlights,
    photoNames: [],
    rentRoll: rentRollScaffold,
    ...(rentRollDiscrepancyNote
      ? {
          rentRollDiscrepancyNote,
          memoParseAudit: {
            explicitDepositManwon: explicitMemoDepSum,
            parsedDepositManwon: scaffoldSummary.totalDepositManwon,
            explicitMonthlyRentManwon: explicitMemoRentInfo?.isExplicitTotal
              ? explicitMemoRentInfo.totalMonthlyRentManwon
              : 0,
            parsedMonthlyRentManwon: scaffoldSummary.totalMonthlyRentManwon,
            discrepancyNote: rentRollDiscrepancyNote,
          },
        }
      : {}),
    ...(memoStructuredFacts.estimatedDepositManwon && memoStructuredFacts.estimatedDepositManwon > 0
      ? {
          memoDepositHint: {
            manwon: memoStructuredFacts.estimatedDepositManwon,
            label: `${memoStructuredFacts.depositSummaryLabel || `현 보증금 약 ${Math.round(memoStructuredFacts.estimatedDepositManwon).toLocaleString("ko-KR")}만 원(확인 중)`} · 반환 및 정산 조건 확인 중`,
          },
        }
      : {}),
    ...(memoStructuredFacts.estimatedMonthlyMgmtFeeManwon && memoStructuredFacts.estimatedMonthlyMgmtFeeManwon > 0
      ? { estimatedMonthlyMgmtFeeManwon: memoStructuredFacts.estimatedMonthlyMgmtFeeManwon }
      : {}),
    sourceDealCardId: dealcardWs.id,
    isSample: false,
  };

  try {
    // Also persist buildingId / exactAddress on the DealCard if we resolved a fresh UUID or address
    if (
      (!dealcardWs.buildingId && isUuid(canonicalBuildingId)) ||
      (resolvedExactAddress && resolvedExactAddress !== dcPayload.exactAddress) ||
      (resolvedPnuOut && resolvedPnuOut !== dcPayload.pnu)
    ) {
      await upsertWorkspaceItem(supabase, {
        id: dealcardWs.id,
        legacyId: dealcardWs.legacyId,
        buildingId: isUuid(canonicalBuildingId) ? canonicalBuildingId : dealcardWs.buildingId,
        ownerId: userId,
        isAdmin,
        kind: "dealcard",
        status: dealcardWs.status,
        title: dealcardWs.title,
        address: dealcardWs.address,
        priceBand: dealcardWs.priceBand,
        draftPayload: {
          ...dcPayload,
          ...(resolvedExactAddress ? { exactAddress: resolvedExactAddress } : {}),
          ...(resolvedPnuOut ? { pnu: resolvedPnuOut } : {}),
        },
        ...(dealcardWs.publishedSnapshot ? { publishedSnapshot: dealcardWs.publishedSnapshot } : {}),
      }).catch(() => undefined);
    }

    const imWsRes = await upsertWorkspaceItem(supabase, {
      id: isUuid(newImId) ? newImId : undefined,
      legacyId: newImId,
      buildingId: isUuid(canonicalBuildingId) ? canonicalBuildingId : null,
      ownerId: userId,
      isAdmin,
      kind: "im",
      status: "draft",
      title: imTitle,
      address: resolvedAddressOut || String(card4.region || ""),
      priceBand:
        askingPriceManwon > 0
          ? formatPriceRange(askingPriceManwon * 10_000)
          : dealcardWs.priceBand,
      draftPayload: {
        ...imItem,
        imItem,
        imId: newImId,
        sourceDealCardId: dealcardWs.id,
      },
    });

    return NextResponse.json({
      ok: true,
      deduplicated: false,
      imId: imWsRes.item?.id || newImId,
      buildingId: canonicalBuildingId,
      imItem,
      ledgerLookupApplied: ledgerApplied,
      highlightsSource: pointsRes.source,
      ...(reserveHighlights.length > 0 ? { reserveHighlights } : {}),
      redirectHref: `/broker/w/im?buildingId=${encodeURIComponent(canonicalBuildingId)}`,
    });
  } catch (err: unknown) {
    if (err instanceof WorkspaceRepositoryError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "IM 생성에 실패했습니다." },
      { status: 500 },
    );
  }
}
