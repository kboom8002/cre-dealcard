/**
 * @file src/lib/qa/dirty-byod-adversarial-corpus.ts
 * @description Zero-PII "Dirty BYOD" 8-Seed Adversarial Stress Corpus for
 *   Evolutionary PPGT L3 Deliverable Parity & Field Resilience Auditing.
 *
 * Governance Invariants (Rules 74–76, 84, 101–104):
 * - Strictly fictional/synthetic addresses, lot numbers, tenants, and filenames — zero PII.
 * - Covers the exact messy broker inputs that historically caused 422 publish blockers,
 *   title collapses, inverted city ordering, raw filename caption leaks, and register drift.
 */

import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";

export type DirtyByodSeedId =
  | "DIRTY-BYOD-01"
  | "DIRTY-BYOD-02"
  | "DIRTY-BYOD-03"
  | "DIRTY-BYOD-04"
  | "DIRTY-BYOD-05"
  | "DIRTY-BYOD-06"
  | "DIRTY-BYOD-07"
  | "DIRTY-BYOD-08";

export type InvestmentPostureId =
  | "income"
  | "owner_occupied"
  | "development"
  | "trading"
  | "operating";

export interface DirtyByodCorpusPayload {
  integratedRentRoll: RentRollRowItem[];
  partialUnconfirmedRentRoll: RentRollRowItem[];
  rentFreeMonthsMemo: number;
  areaBandMismatch: {
    memoGrossAreaSqm: number;
    registerGrossAreaSqm: number;
    expectedErrorCode: "AREA_BAND_MISMATCH";
  };
  metropolitanMultiParcel: {
    rawAddress: string;
    invertedTitleInput: string;
    buildingName: string;
    mainPurpose: string;
    askingPriceKrw: number;
    expectedOrderedPrefix: string;
    pnu: string;
    pnus: string[];
    parcels: Array<{ pnu: string; jibunAddress: string; areaSqm: number }>;
  };
  dirtyPhotos: Array<{
    id: string;
    url: string;
    name: string;
    caption?: string;
    isCover?: boolean;
    expectRawLeakBlocked: boolean;
    expectedCleanCaption?: string;
  }>;
  blindTitleBoundaryPair: {
    proprietaryName: string;
    proprietaryAddress: string;
    genericRegionLabel: string;
    genericAddress: string;
  };
  fivePostures: ReadonlyArray<{
    posture: InvestmentPostureId;
    address: string;
    buildingName: string;
    mainPurpose: string;
    askingPriceKrw: number;
  }>;
  newsletterV115Samples: {
    cleanCard: {
      headline: string;
      bodySentences: string[];
      temperaturePreset: "balanced" | "hot" | "calm";
      tonePreset: "advisor" | "briefing";
      expectedCardCount: number;
    };
    badDeclarativeHeadline: string;
    badMixedRegisterSentences: string[];
  };
}

export interface DirtyByodSeedMeta {
  id: DirtyByodSeedId;
  titleKo: string;
  category:
    | "rent_roll_integrated"
    | "rent_roll_partial_rentfree"
    | "area_band_mismatch"
    | "multi_parcel_city_order"
    | "photo_filename_and_format"
    | "blind_title_boundary"
    | "five_postures_poison_guard"
    | "newsletter_v115_copy_craft";
  descriptionKo: string;
  targetFileHint: string;
}

export const DIRTY_BYOD_SEEDS: readonly DirtyByodSeedMeta[] = [
  {
    id: "DIRTY-BYOD-01",
    titleKo: "통합계약 렌트롤 (B1 합산 + B2 0/0 비공실)",
    category: "rent_roll_integrated",
    descriptionKo: "B1에 보증금·임대료를 합산 입력하고 B2를 같은 임차인으로 0/0 비워둔 경우 통합계약 감지·원클릭 승격 검증",
    targetFileHint: "src/lib/rent-roll/convert-incomplete-to-unconfirmed.ts",
  },
  {
    id: "DIRTY-BYOD-02",
    titleKo: "부분 미확인 임대차 + 렌트프리 2개월 메모",
    category: "rent_roll_partial_rentfree",
    descriptionKo: "일부 층 금액 누락·unconfirmed 상태 및 렌트프리 메모에서 0원 조작 없이 정직 보존되는지 검증",
    targetFileHint: "src/lib/im-lite/canonical-im-fields.ts",
  },
  {
    id: "DIRTY-BYOD-03",
    titleKo: "메모 ↔ 건축물대장 연면적 구간 불일치",
    category: "area_band_mismatch",
    descriptionKo: "비정형 메모 면적과 건축물대장 면적 간 큰 괴리 시 정직 차단 및 동기화 메타 검증",
    targetFileHint: "src/lib/workspace/im-publish-recovery.ts",
  },
  {
    id: "DIRTY-BYOD-04",
    titleKo: "대도시 시+구+동 역전 어순 및 다필지 PNU 보존",
    category: "multi_parcel_city_order",
    descriptionKo: "경기도 성남시 분당구 정자동 외 2필지 입력 시 역전 어순 교정과 다필지 PNU 보존 검증",
    targetFileHint: "src/domain/building/mobile-im/pptx/builders/cover-title-builder.ts",
  },
  {
    id: "DIRTY-BYOD-05",
    titleKo: "오염 파일명(.jfif/자모/IMG_)·HEIC 사진 및 대표 배지 유지",
    category: "photo_filename_and_format",
    descriptionKo: "다운로드.jfif, ㅁㅁ.jpg, IMG_9115.jpeg, 외관컷.HEIC 캡션 정제와 명시적 isCover 추적 검증",
    targetFileHint: "src/lib/im-lite/photo-caption-sanitize.ts",
  },
  {
    id: "DIRTY-BYOD-06",
    titleKo: "블라인드 ON 경계 제목 (고유명 마스킹 vs 일반 지역·용도 보존)",
    category: "blind_title_boundary",
    descriptionKo: "고유 건물명은 가리고 지역+일반용도 제목은 '상업용 빌딩'으로 붕괴되지 않는지 양방향 검증",
    targetFileHint: "src/domain/building/mobile-im/export-leak-scanner.ts",
  },
  {
    id: "DIRTY-BYOD-07",
    titleKo: "5대 투자 포스처 전수 표지·금칙어(Poison Token) 0건",
    category: "five_postures_poison_guard",
    descriptionKo: "수익형·사옥·개발·매매차익·운영형 표지 생성 시 NaN/undefined/[GT-UAT-*] 0건 검증",
    targetFileHint: "src/domain/building/mobile-im/pptx/builders/cover-title-builder.ts",
  },
  {
    id: "DIRTY-BYOD-08",
    titleKo: "부동산뉴스 v11.5 헤드라인·문체 일관성·온도/말투 프리셋",
    category: "newsletter_v115_copy_craft",
    descriptionKo: "뉴스 헤드라인 서술문 종결 방지, 동일 카드 경어/평어 혼용 방지, 프리셋 건수 유지 검증",
    targetFileHint: "src/ai/prompts/v11/golden-reference-v115.ts",
  },
] as const;

export const DIRTY_BYOD_PAYLOAD: DirtyByodCorpusPayload = {
  integratedRentRoll: [
    {
      id: "syn-b1",
      floor: "B1",
      unit: "B101",
      use: "휴게음식점",
      tenantName: "가상로스터리(B1-B2 통합)",
      areaPyeong: 42,
      depositManwon: 15000,
      monthlyRentManwon: 850,
      maintenanceManwon: 120,
      leaseExpiry: "-",
      status: "occupied",
      note: "B1-B2 통합계약 합산 기재",
    },
    {
      id: "syn-b2",
      floor: "B2",
      unit: "B201",
      use: "휴게음식점",
      tenantName: "가상로스터리",
      areaPyeong: 38,
      // Intentionally messy runtime null values from broker draft input
      depositManwon: null,
      monthlyRentManwon: null,
      maintenanceManwon: 0,
      leaseExpiry: "-",
      status: "occupied",
      note: "",
    } as unknown as RentRollRowItem,
    {
      id: "syn-1f",
      floor: "1F",
      unit: "101",
      use: "근린생활시설",
      tenantName: "샘플약국",
      areaPyeong: 31,
      depositManwon: 10000,
      monthlyRentManwon: 620,
      maintenanceManwon: 80,
      leaseExpiry: "-",
      status: "occupied",
      note: "",
    },
  ],
  partialUnconfirmedRentRoll: [
    {
      id: "syn-2f",
      floor: "2F",
      unit: "201",
      use: "미확인",
      tenantName: "미확인 임차인",
      areaPyeong: 28,
      // Intentionally messy runtime null values for unconfirmed lease input
      depositManwon: null,
      monthlyRentManwon: null,
      maintenanceManwon: null,
      leaseExpiry: "-",
      status: "unconfirmed",
      note: "렌트프리 2개월 협의 중",
    } as unknown as RentRollRowItem,
    {
      id: "syn-3f",
      floor: "3F",
      unit: "301",
      use: "업무시설",
      tenantName: "가상디자인스튜디오",
      areaPyeong: 28,
      depositManwon: 5000,
      monthlyRentManwon: 310,
      maintenanceManwon: 50,
      leaseExpiry: "-",
      status: "occupied",
      note: "",
    },
  ],
  rentFreeMonthsMemo: 2,
  areaBandMismatch: {
    memoGrossAreaSqm: 1850,
    registerGrossAreaSqm: 980,
    expectedErrorCode: "AREA_BAND_MISMATCH",
  },
  metropolitanMultiParcel: {
    rawAddress: "경기도 성남시 분당구 정자동 901-1 외 2필지",
    invertedTitleInput: "분당구 정자동 성남시 근생빌딩 매각(샘플프라자)",
    buildingName: "샘플프라자",
    mainPurpose: "제1종근린생활시설",
    askingPriceKrw: 145_0000_0000,
    expectedOrderedPrefix: "성남시 분당구 정자동",
    pnu: "4113510300109010001",
    pnus: [
      "4113510300109010001",
      "4113510300109010002",
      "4113510300109010003",
    ],
    parcels: [
      { pnu: "4113510300109010001", jibunAddress: "성남시 분당구 정자동 901-1", areaSqm: 312.5 },
      { pnu: "4113510300109010002", jibunAddress: "성남시 분당구 정자동 901-2", areaSqm: 148.2 },
      { pnu: "4113510300109010003", jibunAddress: "성남시 분당구 정자동 901-3", areaSqm: 96.8 },
    ],
  },
  dirtyPhotos: [
    {
      id: "ph-dirty-1",
      url: "https://example.invalid/photos/photo-1.jfif",
      name: "다운로드.jfif",
      caption: "다운로드.jfif",
      isCover: false,
      expectRawLeakBlocked: true,
    },
    {
      id: "ph-dirty-2",
      url: "https://example.invalid/photos/photo-2.jpg",
      name: "ㅁㅁ.jpg",
      caption: "ㅁㅁ",
      isCover: false,
      expectRawLeakBlocked: true,
    },
    {
      id: "ph-dirty-3",
      url: "https://example.invalid/photos/photo-3.jpeg",
      name: "IMG_9115.jpeg",
      caption: "IMG_9115",
      isCover: false,
      expectRawLeakBlocked: true,
    },
    {
      id: "ph-dirty-4",
      url: "https://example.invalid/photos/photo-4.heic",
      name: "외관컷.HEIC",
      caption: "전면 외관(남측 도로변)",
      isCover: true,
      expectRawLeakBlocked: false,
      expectedCleanCaption: "전면 외관(남측 도로변)",
    },
  ],
  blindTitleBoundaryPair: {
    proprietaryName: "청담더프라임빌딩",
    proprietaryAddress: "서울특별시 강남구 청담동 999-1",
    genericRegionLabel: "마포구 연남동 근생빌딩",
    genericAddress: "서울특별시 마포구 연남동 999-2",
  },
  fivePostures: [
    {
      posture: "income",
      address: "서울특별시 강남구 역삼동 901-1",
      buildingName: "샘플인컴타워",
      mainPurpose: "업무시설",
      askingPriceKrw: 240_0000_0000,
    },
    {
      posture: "owner_occupied",
      address: "서울특별시 성동구 성수동2가 902-1",
      buildingName: "샘플사옥빌딩",
      mainPurpose: "업무시설",
      askingPriceKrw: 185_0000_0000,
    },
    {
      posture: "development",
      address: "경기도 용인시 기흥구 신갈동 903-1",
      buildingName: "신축 개발 부지",
      mainPurpose: "근린생활시설",
      askingPriceKrw: 98_0000_0000,
    },
    {
      posture: "trading",
      address: "서울특별시 마포구 합정동 904-1",
      buildingName: "샘플코너빌딩",
      mainPurpose: "제1종근린생활시설",
      askingPriceKrw: 132_0000_0000,
    },
    {
      posture: "operating",
      address: "서울특별시 중구 을지로3가 905-1",
      buildingName: "샘플부티크호텔",
      mainPurpose: "숙박시설",
      askingPriceKrw: 175_0000_0000,
    },
  ],
  newsletterV115Samples: {
    cleanCard: {
      headline: "방배 상가 229억 유찰… 인근 38년식 통건물은 119억 체결",
      bodySentences: [
        "입찰에 나선 매도 측과 매수 측의 가격 간격이 실제 개찰 결과로 확인되었습니다.",
        "같은 시기 체결된 인근 거래는 규모와 용도 조건이 달라 단일 건으로 권역 방향을 단정하기 어렵습니다.",
      ],
      temperaturePreset: "balanced",
      tonePreset: "advisor",
      expectedCardCount: 4,
    },
    badDeclarativeHeadline: "이번 주 서울 상업용 빌딩 매매가가 소폭 하락했습니다.",
    badMixedRegisterSentences: [
      "강남권 오피스 공실률이 3%대로 내려갔다.",
      "매수 검토 시 대출 금리 조건을 먼저 확인하시는 것이 좋습니다.",
    ],
  },
};

const PII_PATTERN =
  /@hanmail\.|@naver\.com|@gmail\.com|@nate\.com|010-\d{4}-\d{4}|서교석|이상덕|이상은|동교동\s*189-6|웰빙프라자|THE\.?PARK/i;

export function validateDirtyByodCorpusNoPii(
  seeds: readonly DirtyByodSeedMeta[] = DIRTY_BYOD_SEEDS,
  payload: DirtyByodCorpusPayload = DIRTY_BYOD_PAYLOAD,
): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  if (seeds.length !== 8) {
    violations.push(`Expected exactly 8 DIRTY_BYOD_SEEDS, got ${seeds.length}`);
  }
  const serialized = JSON.stringify({ seeds, payload });
  if (PII_PATTERN.test(serialized)) {
    violations.push("PII_DETECTED: Dirty BYOD corpus contains real name, email, phone, or real lot/building");
  }
  return { valid: violations.length === 0, violations };
}
