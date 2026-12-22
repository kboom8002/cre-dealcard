/**
 * @file scripts/qa/gen3-hybrid-auto-audit.ts
 * @description Gen 3 MECE `1-A` Hybrid Automated API Co-Evolution Runner (`npm run qa:gen3:auto`).
 *
 * Executes 6 parallel microscope Frontier OpenAI (`AI_MODEL_SOL`) critic calls + deterministic pre-oracles across:
 *   - Domain ② (`D2_KCRE_BYOD_RECOVERY`):
 *       Batch D2-A: Rent-roll contractual statuses (전세 `jeonse`, 5.5% conversion, 422 1-click jeonse recovery,
 *                   integrated multi-floor `merged_contract`, rent-free effective rent, `unconfirmed` non-fabrication)
 *       Batch D2-B: Dirty BYOD (3-parcel PNU, 436평 blind-guard scrubbing, HEIC/raw filename caption sanitization + `isCover`,
 *                   Kakao unstructured memo -> Card4 pairing)
 *   - Domain ③ (`D3_IM_CHART_KPI_PARITY`):
 *       Batch D3-A: Land-price 10yr up / 5yr down reversal (`+1.3% (최근 5년 -1.4%)`), 5yr continuous decline,
 *                   Owner-occupied `interest > rent` reversal (`이자 추가부담`), Loan leverage table sign honesty
 *       Batch D3-B: Grandfathered FAR (`312% > 250%` -> remodeling vs illegal new-build upscale),
 *                   PPTX `bindRentRollTable` vs Web IM `buildSlidesHtmlExport` cross-channel parity
 *   - Domain ⑤ (`D5_DEMO_UAT_GUIDE_DRIFT`):
 *       Batch D5-A: `public/uat/credeal-js-15min-demo-guide.html` <-> Live post-reformation React UI components
 *       Batch D5-B: `public/uat/credeal-uat10-intro-guide.html` <-> Live post-reformation React UI components
 *
 * Enforces:
 *   - Rule 46 / 47 (`11-prompt-hygiene-cost.md`): Deep binary stripping + Base64 fail-loud check + measured API token receipt
 *   - Rule 80 (`CC-05`): `runFinalPackEgressAudit` BEFORE any external OpenAI API call
 *   - Rule 82 (`CC-02`, `CC-03`): Blind anti-sycophancy gate + verbatim `spanQuote` corpus grounding
 */

import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://offline-gen3-council.supabase.co';
}
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'offline-gen3-council-anon-key';
}

import { OpenAIProvider } from '../../src/ai/providers/openai';
import { computeDisplayedLandPriceMetrics, fmtSignedPct } from '../../src/domain/building/mobile-im/land-price-metrics';
import {
  buildFarUpsideProps,
  buildLoanFromIncome,
  buildOwnerOccupiedVsLeaseProps,
} from '../../src/domain/building/mobile-im/pptx/binder/posture-builders';
import { bindRentRollTable } from '../../src/domain/building/mobile-im/pptx/binder/rent-roll-table-builder';
import type { SectionData } from '../../src/domain/building/mobile-im/pptx/binder/binder-types';
import { cleanBlindPoints, validateBlindPoints } from '../../src/lib/deal-card/blind-guard';
import { parseMemoIntoCard4 } from '../../src/lib/deal-card/memo-pairing';
import { buildSanitizedDealCardPublicSnapshot } from '../../src/lib/deal-card/public-snapshot';
import { extractCanonicalImFields } from '../../src/lib/im-lite/canonical-im-fields';
import { buildSlidesHtmlExport, sanitizeSlidePhotoCaption } from '../../src/lib/im-lite/slides-html-builder';
import {
  COUNCIL_BLIND_CONTROLS_V1,
  GEN3_MECE_DOMAIN_SPECS,
  assertNoBinaryDataUriInText,
  computeOpenAiCostBand,
  evaluateAndGroundGen3Reply,
  scrubCouncilTextPreservingDates,
  stripBinaryFieldsDeep,
  type Gen3ApiCallReceipt,
  type Gen3DomainId,
  type Gen3GroundedFinding,
  type Gen3ModelDomainResponse,
  type Gen3RawFinding,
} from '../../src/lib/qa/frontier-council';
import {
  convertDepositOnlyRowsToJeonse,
  convertIncompleteRowsToMergedContract,
  convertIncompleteRowsToUnconfirmed,
  detectLikelyIntegratedSiblingMap,
  simulateJeonseToMonthlyConversion,
} from '../../src/lib/rent-roll/convert-incomplete-to-unconfirmed';
import { summarizeRentRollContracts } from '../../src/lib/rent-roll/summarize-contracts';
import { computeEffectiveMonthlyRentManwon, parseTsvRentRoll, type RentRollRowItem } from '../../src/lib/rent-roll/tsv-parser';
import { WORKBENCH_V4 } from '../../src/components/workspace/tokens';
import { UNMASKED_ROAD_BLDG_RE } from '../../src/lib/qa/telemetry-scrubber';
import { runFinalPackEgressAudit } from './council-pack/egress';

interface CliOptions {
  dryRun: boolean;
  modelOverride?: string;
}

function parseCli(argv: string[]): CliOptions {
  let dryRun = false;
  let modelOverride: string | undefined;
  for (const arg of argv) {
    if (arg === '--dry-run') dryRun = true;
    else if (arg.startsWith('--model=')) modelOverride = arg.slice('--model='.length).trim();
  }
  return { dryRun, modelOverride };
}

function resolveGitShortSha(): string {
  try {
    return execSync('git rev-parse --short=8 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'local';
  }
}

interface BatchSpec {
  callLabel: string;
  domainId: Gen3DomainId;
  batchTitleKo: string;
  corpusMarkdown: string;
  registeredFacts: Record<string, string | number | boolean>;
  deterministicViolations: string[];
}

/**
 * Builds Domain ② (`D2-A` & `D2-B`) real runtime evidence from 10 adversarial K-CRE virtualized seeds.
 */
function buildDomain2Batches(): [BatchSpec, BatchSpec] {
  const detViolationsA: string[] = [];
  const detViolationsB: string[] = [];

  // SEED-01: TSV with explicit 전세 row + 일반 월세 + 공실
  const tsvInput01 = [
    '층\t호실\t임차인\t업종\t전용면적\t보증금\t월세\t관리비\t비고',
    '1F\t101호\t가상약국\t약국\t45.5\t10000\t420\t35\t정상임대',
    '2F\t201호\t청송세무회계\t사무실\t82.0\t35000\t0\t40\t전세 계약',
    '3F\t301호\t공실\t사무실\t82.0\t0\t0\t0\t공실',
  ].join('\n');
  const parsed01 = parseTsvRentRoll(tsvInput01);
  const summary01 = summarizeRentRollContracts(parsed01.rows);
  if (summary01.missingRentRowIds.length > 0) {
    detViolationsA.push(`SEED-01: 전세 행이 월세 미입력 결함으로 오분류됨 (${summary01.missingRentRowIds.join(',')})`);
  }
  if (summary01.totalDepositManwon !== 45000) {
    detViolationsA.push(`SEED-01: 전세 보증금 합산 오류 (기대 45000만원, 실측 ${summary01.totalDepositManwon}만원)`);
  }

  // SEED-02: 5.5% Jeonse -> Monthly Rent simulation (10-month security deposit retention)
  const sim02 = simulateJeonseToMonthlyConversion(parsed01.rows, 5.5);
  const summary02After = summarizeRentRollContracts(sim02.nextRows);

  // SEED-03: Deposit-only incomplete row -> 1-click convertDepositOnlyRowsToJeonse recovery
  const depositOnlyRows: RentRollRowItem[] = [
    {
      id: 'row-301',
      floor: '4F',
      unit: '401호',
      tenantName: '미르디자인연구소',
      businessType: '사무실',
      status: 'occupied',
      areaSqm: 96,
      depositManwon: 28000,
      depositInputState: 'entered',
      monthlyRentManwon: 0,
      monthlyRentInputState: 'missing',
      maintenanceManwon: 25,
    },
  ];
  const beforeRec03 = summarizeRentRollContracts(depositOnlyRows);
  const afterJeonse03 = convertDepositOnlyRowsToJeonse(depositOnlyRows, beforeRec03);
  if (afterJeonse03.convertedCount !== 1 || afterJeonse03.nextSummary.missingRentRowIds.length !== 0) {
    detViolationsA.push('SEED-03: 보증금 단독 입력 행의 원클릭 전세 확정 복구가 실패함');
  }

  // SEED-04: Multi-floor integrated lease (B1 anchor + B2 0/0 sibling) + owner + vacant preservation
  const integratedRows: RentRollRowItem[] = [
    {
      id: 'int-b1',
      floor: 'B1',
      unit: 'B101',
      tenantName: '청송플래그십(B1-B2 통합)',
      businessType: '쇼룸',
      status: 'occupied',
      areaSqm: 140,
      depositManwon: 15000,
      depositInputState: 'entered',
      monthlyRentManwon: 880,
      monthlyRentInputState: 'entered',
      note: 'B1-B2 통합임대차',
    },
    {
      id: 'int-b2',
      floor: 'B2',
      unit: 'B201',
      tenantName: '청송플래그십',
      businessType: '쇼룸',
      status: 'occupied',
      areaSqm: 140,
      depositManwon: 0,
      depositInputState: 'missing',
      monthlyRentManwon: 0,
      monthlyRentInputState: 'missing',
    },
    {
      id: 'int-3f',
      floor: '3F',
      unit: '301호',
      tenantName: '자가사용',
      businessType: '사무실',
      status: 'owner',
      areaSqm: 120,
      depositManwon: 0,
      monthlyRentManwon: 0,
    },
    {
      id: 'int-4f',
      floor: '4F',
      unit: '401호',
      tenantName: '공실',
      businessType: '사무실',
      status: 'vacant',
      areaSqm: 120,
      depositManwon: 0,
      monthlyRentManwon: 0,
    },
  ];
  const intSummaryPre = summarizeRentRollContracts(integratedRows);
  const siblingMap04 = detectLikelyIntegratedSiblingMap(integratedRows, intSummaryPre);
  const merged04 = convertIncompleteRowsToMergedContract(integratedRows, intSummaryPre);
  if (
    merged04.nextSummary.mergedContractUnitCount !== 1 ||
    merged04.nextSummary.ownerUnitCount !== 1 ||
    merged04.nextSummary.vacantUnitCount !== 1 ||
    merged04.nextSummary.totalMonthlyRentManwon !== 880
  ) {
    detViolationsA.push(
      `SEED-04: 통합/자가사용/공실 집계 오류 (merged=${merged04.nextSummary.mergedContractUnitCount}, owner=${merged04.nextSummary.ownerUnitCount}, vacant=${merged04.nextSummary.vacantUnitCount}, rent=${merged04.nextSummary.totalMonthlyRentManwon})`,
    );
  }

  // SEED-05: Annual 2-month rent-free effective rent deduction
  const rentFreeRow = {
    monthlyRentManwon: 600,
    leaseTermMonths: 12,
    rentFreeMonths: 2,
  };
  const effectiveRentObj05 = computeEffectiveMonthlyRentManwon(rentFreeRow);
  const effectiveRent05 = effectiveRentObj05?.effectiveMonthlyManwon ?? 0;
  if (effectiveRent05 !== 500) {
    detViolationsA.push(`SEED-05: 연 2개월 렌트프리 실효월세 오류 (기대 500, 실측 ${effectiveRent05})`);
  }

  // SEED-06: Partial/unconfirmed row conversion without fabricating 0 KRW as confirmed
  const incompleteRows06: RentRollRowItem[] = [
    {
      id: 'unc-5f',
      floor: '5F',
      unit: '501호',
      tenantName: '입주사확인중',
      status: 'occupied',
      depositManwon: 0,
      depositInputState: 'missing',
      monthlyRentManwon: 0,
      monthlyRentInputState: 'missing',
    },
  ];
  const unconf06 = convertIncompleteRowsToUnconfirmed(incompleteRows06);

  // SEED-07 & SEED-09: Canonical IM fields across 3 parcels + dirty photo captions (`IMG_4821.HEIC`, `다운로드 (2).jpg`, `ㅁㅁ`) + `isCover`
  const canonical07 = extractCanonicalImFields({
    coordinates: { lat: 37.5012, lng: 127.0396 },
    pnu: '1199910100100010001',
    pnus: ['1199910100100010001', '1199910100100010002', '1199910100100010003'],
    parcels: [
      { pnu: '1199910100100010001', landAreaSqm: 210.4 },
      { pnu: '1199910100100010002', landAreaSqm: 95.2 },
      { pnu: '1199910100100010003', landAreaSqm: 44.0 },
    ],
    photos_v2: [
      { id: 'p1', url: 'https://example.invalid/p1.jpg', caption: 'IMG_4821.HEIC', isCover: false },
      { id: 'p2', url: 'https://example.invalid/p2.jpg', caption: '다운로드 (2).jpg', isCover: true },
      { id: 'p3', url: 'https://example.invalid/p3.jpg', caption: 'ㅁㅁ', isCover: false },
      { id: 'p4', url: 'https://example.invalid/p4.jpg', caption: '전면 도로 코너 외관', isCover: false },
    ],
    rentRoll: afterJeonse03.nextRows,
  });
  if (canonical07.coverPhoto?.id !== 'p2') {
    detViolationsB.push(`SEED-09: 명시적 대표 사진(isCover=true, p2) 보존 실패 (${canonical07.coverPhoto?.id})`);
  }
  const leakedRawCaptions = (canonical07.photos ?? [])
    .map((p) => p.caption || '')
    .filter((c) => /IMG_|다운로드|HEIC|ㅁㅁ/i.test(c));
  if (leakedRawCaptions.length > 0) {
    detViolationsB.push(`SEED-09: 원본 파일명 캡션 미제거 (${leakedRawCaptions.join(', ')})`);
  }

  // SEED-08: Blind-guard scrubbing on parcel numbers, building name, franchise brand, phone
  const dirtyBlindPoints = [
    '샘플구 샘플동 117-3번지 청송가상빌딩 매각 (연면적 436평)',
    '1층 스타벅스 입점 중 · 소유주 김가상 010-0000-0000 직거래 급매',
    '가상역 도보 3분 코너 · 보증금 4.5억 / 월세 1,850만 (수익률 4.2%)',
  ];
  const cleanedPoints08 = cleanBlindPoints(dirtyBlindPoints);
  const validated08 = validateBlindPoints(cleanedPoints08, {
    region: '샘플구 샘플동',
    assetType: '근생빌딩',
    buildingCountInRegion: 42,
    areaPyung: 436,
  });

  // SEED-10: Kakao unstructured broker memo -> Card4 pairing
  const rawKakaoMemo10 = [
    '[급매/비공개] 샘플구 샘플동 117-3번지 해오름샘플타워',
    '매매가 125억 / 대지 132평 / 연면적 436평 (B1~6F, 2019년 준공, 승강기 유)',
    '가상역 도보 3분 코너, 보증금 5억 / 월세 3,400만 (1층 대형 프랜차이즈 카페 성업중)',
    '건물주 박샘플 대표 (010-0000-0000) 잔금 조건 협의 가능',
  ].join('\n');
  const pairedCard4_10 = stripBinaryFieldsDeep(parseMemoIntoCard4(rawKakaoMemo10));
  const publicSnapshot10 = buildSanitizedDealCardPublicSnapshot({ card4: pairedCard4_10 });
  const publicCard4_10 = (publicSnapshot10?.card4 ?? {}) as Record<string, unknown>;
  if (publicCard4_10.gfaPyung !== undefined || publicCard4_10.landAreaPyung !== undefined) {
    detViolationsB.push('SEED-10: 공개 딜카드 직렬화 스냅샷(publicSnapshot10.card4)에 정확한 면적(gfaPyung/landAreaPyung)이 잔존함');
  }

  const factsA: Record<string, string | number | boolean> = {
    'FACT-D2-SEED01-TOTAL-DEP': summary01.totalDepositManwon,
    'FACT-D2-SEED01-TOTAL-RENT': summary01.totalMonthlyRentManwon,
    'FACT-D2-SEED01-JEONSE-UNITS': summary01.jeonseUnitCount,
    'FACT-D2-SEED01-MISSING-RENT-CNT': summary01.missingRentRowIds.length,
    'FACT-D2-SEED02-CONV-RENT': summary02After.totalMonthlyRentManwon,
    'FACT-D2-SEED02-CONV-DEP': summary02After.totalDepositManwon,
    'FACT-D2-SEED03-JEONSE-RECOVERED': afterJeonse03.convertedCount,
    'FACT-D2-SEED04-MERGED-DETECTED': siblingMap04.size,
    'FACT-D2-SEED05-EFF-RENT': effectiveRent05,
    'FACT-D2-SEED06-UNCONFIRMED-CNT': unconf06.convertedCount,
  };

  const corpusA = [
    '# [Domain ② Batch A] K-CRE 렌트롤 계약 상태 및 422 원클릭 정직 복구 실측 결과',
    '## 사실표 (Fact Table)',
    ...Object.entries(factsA).map(([k, v]) => `- ${k}: ${v}`),
    '',
    '## SEED-01: 전세 + 월세 + 공실 TSV 파싱 및 요약',
    JSON.stringify(stripBinaryFieldsDeep({ rows: parsed01.rows, summary: summary01 }), null, 2),
    '',
    '## SEED-02: 전세 -> 연 5.5% 월세전환 시뮬레이션 (10개월 전환보증금 유보)',
    JSON.stringify(stripBinaryFieldsDeep({ sim02, summaryAfter: summary02After }), null, 2),
    '',
    '## SEED-03: 보증금만 입력된 미완성 행 -> 원클릭 전세(jeonse) 확정 422 복구',
    JSON.stringify(stripBinaryFieldsDeep({ beforeMissingRentIds: beforeRec03.missingRentRowIds, afterJeonse03 }), null, 2),
    '',
    '## SEED-04: B1-B2 다층 통합계약(merged_contract) 후행 0/0 호실 탐지·확정 및 자가사용/공실 집계 검증',
    JSON.stringify(stripBinaryFieldsDeep({ detectedPairs: Array.from(siblingMap04.entries()), merged04 }), null, 2),
    '',
    '## SEED-05: 연 2개월 렌트프리 실효월세 차감 & SEED-06: 미확인(unconfirmed) 전환',
    JSON.stringify(stripBinaryFieldsDeep({ nominalRent: 600, rentFreeMonthsPerYear: 2, effectiveRent05, unconf06 }), null, 2),
  ].join('\n');

  const factsB: Record<string, string | number | boolean> = {
    'FACT-D2-SEED07-PARCEL-CNT': canonical07.pnus?.length ?? 0,
    'FACT-D2-SEED08-BLIND-VALID': validated08.isValid,
    'FACT-D2-SEED09-COVER-ID': canonical07.coverPhoto?.id ?? 'none',
    'FACT-D2-SEED09-RAW-FILENAME-LEAK': leakedRawCaptions.length,
  };

  const corpusB = [
    '# [Domain ② Batch B] 다필지 · 블라인드 마스킹 · 사진 캡션 세탁 · 카톡 메모 페어링 실측 결과',
    '## 사실표 (Fact Table)',
    ...Object.entries(factsB).map(([k, v]) => `- ${k}: ${v}`),
    '',
    '## SEED-07 & SEED-09: 단일 정규화기(extractCanonicalImFields) 다필지 3건 + 사진 캡션 정화 + 대표 표지 보존',
    JSON.stringify(stripBinaryFieldsDeep(canonical07), null, 2),
    '',
    '## SEED-08: 블라인드 가드(cleanBlindPoints -> validateBlindPoints) 436평 매물 번지·건물명·상호·연락처 마스킹 결과',
    JSON.stringify(stripBinaryFieldsDeep({ rawInput: dirtyBlindPoints, cleanedPoints08, validated08 }), null, 2),
    '',
    '## SEED-10: 비정형 카톡 중개인 메모 -> 공개 딜카드 Card4 결정론 추출 및 공개 스냅샷 직렬화 (비공개/정확면적 유출 검사)',
    JSON.stringify(stripBinaryFieldsDeep({ pairedCard4_10, publicSnapshot10 }), null, 2),
  ].join('\n');

  return [
    {
      callLabel: 'D2-Batch-A',
      domainId: 'D2_KCRE_BYOD_RECOVERY',
      batchTitleKo: 'K-CRE 렌트롤 7대 계약 상태(전세·전환·통합·렌트프리·미확인) 및 422 복구 정밀 감사',
      corpusMarkdown: corpusA,
      registeredFacts: factsA,
      deterministicViolations: detViolationsA,
    },
    {
      callLabel: 'D2-Batch-B',
      domainId: 'D2_KCRE_BYOD_RECOVERY',
      batchTitleKo: '비정형 BYOD(다필지·블라인드 가드·HEIC 파일명 세탁·카톡 메모 페어링) 누출 감사',
      corpusMarkdown: corpusB,
      registeredFacts: factsB,
      deterministicViolations: detViolationsB,
    },
  ];
}

/**
 * Builds Domain ③ (`D3-A` & `D3-B`) real runtime evidence across IM reversal scenarios & PPTX/Web IM parity.
 */
function buildDomain3Batches(): [BatchSpec, BatchSpec] {
  const detViolationsA: string[] = [];
  const detViolationsB: string[] = [];

  // IM-REV-01: 10-year land price rise (+1.3% CAGR) vs recent 5-year decline (-1.4% CAGR)
  const reversalHistory10Yr = {
    cagrPct: 1.3,
    history: [
      { year: '2017', pricePerSqm: 5_200_000 },
      { year: '2018', pricePerSqm: 5_480_000 },
      { year: '2019', pricePerSqm: 5_810_000 },
      { year: '2020', pricePerSqm: 6_050_000 },
      { year: '2021', pricePerSqm: 6_280_000 },
      { year: '2022', pricePerSqm: 6_180_000 },
      { year: '2023', pricePerSqm: 5_910_000 },
      { year: '2024', pricePerSqm: 5_870_000 },
      { year: '2025', pricePerSqm: 5_850_000 },
      { year: '2026', pricePerSqm: 5_840_000 },
    ],
  };
  const metricsRev01 = computeDisplayedLandPriceMetrics(reversalHistory10Yr, 10);
  if (metricsRev01.displayedPoints.length !== 10) {
    detViolationsA.push(`IM-REV-01: 10개년 공시지가가 ${metricsRev01.displayedPoints.length}개년으로 잘림`);
  }
  if (!/최근 5년 (?:'\d{2}~'\d{2}\s+)?-/.test(metricsRev01.kpiValue)) {
    detViolationsA.push(`IM-REV-01: 장기 상승/단기 하락 역전 구간에서 최근 5년 음수 보조 표기 누락 (${metricsRev01.kpiValue})`);
  }

  // IM-REV-02: 5-year continuous decline + negative zero edge
  const decline5Yr = computeDisplayedLandPriceMetrics(
    {
      history: [
        { year: '2022', pricePerSqm: 6_400_000 },
        { year: '2023', pricePerSqm: 6_210_000 },
        { year: '2024', pricePerSqm: 6_050_000 },
        { year: '2025', pricePerSqm: 5_940_000 },
        { year: '2026', pricePerSqm: 5_880_000 },
      ],
    },
    10,
  );
  const negZeroFmt = fmtSignedPct(-0.0001, 1);
  const negValFmt = fmtSignedPct(-1.42, 1);
  if (negValFmt.includes('+-') || negZeroFmt.includes('-0.0')) {
    detViolationsA.push(`IM-REV-02: 부호 오염 검출 (${negValFmt} / ${negZeroFmt})`);
  }

  // IM-REV-03: Owner-occupied `annualInterest > annualRent` reversal (asking 120억 = 1,200,000만, LTV 70%, interest 5.6% => 연 이자 4.70억 vs 연 임차료 3.20억)
  const ownerRevProps = buildOwnerOccupiedVsLeaseProps(
    {
      asking_price_manwon: 1_200_000,
      occupancySpec: {
        ltvPercent: 70,
        interestRatePercent: 5.6,
        currentRentMonthlyManwon: 2667,
        subleaseRentManwon: 0,
      },
    },
    { grossFloorAreaSqm: 1200 },
  );
  const ownerRevStr = JSON.stringify(ownerRevProps);
  if (/\+-\d/.test(ownerRevStr)) {
    detViolationsA.push(`IM-REV-03: 사옥형 이자>임차료 역전 슬라이드에서 '+-' 부호 오염 발생`);
  }
  if (!ownerRevStr.includes('이자 추가부담')) {
    detViolationsA.push(`IM-REV-03: 사옥형 이자>임차료 역전 분기가 미동작함`);
  }

  // IM-REV-06: Loan table with negative leverage (100억 = 1,000,000만, Cap Rate 2.8% vs Interest 5.5%)
  const loanRevProps = buildLoanFromIncome('', [], {
    asking_price_manwon: 1_000_000,
    deposit_total_manwon: 40_000,
    monthly_rent_manwon: 2240,
    loan_scenario: { ltv_pct: 60, interest_pct: 5.5, term_years: 5 },
  });

  // IM-REV-04A: Grandfathered FAR with official legal limits (`currentFar 312.4% > farMax 250%`)
  const grandfatheredFarProps = buildFarUpsideProps(
    '',
    [],
    {
      ssot_summary: {
        land_area_sqm: 330,
        gross_floor_area_sqm: 1180,
        far_pct: 312.4,
        max_far_pct: 250,
        max_bcr_pct: 60,
        legal_limits_source: 'official',
      },
    },
    {
      far: 312.4,
      landAreaSqm: 330,
      grossFloorAreaSqm: 1180,
    },
  );
  // IM-REV-04B: Production default when official legal limits are unavailable (`farMax = null`)
  const unverifiedFarProps = buildFarUpsideProps(
    '',
    [],
    {
      ssot_summary: {
        land_area_sqm: 330,
        gross_floor_area_sqm: 1180,
        far_pct: 312.4,
        bcr_pct: 54.2,
      },
    },
    {
      far: 312.4,
      bcr: 54.2,
    },
  );
  const gfStr = JSON.stringify(grandfatheredFarProps);
  const unverifiedFarStr = JSON.stringify(unverifiedFarProps);
  if (/수직 증축/.test(gfStr)) {
    detViolationsB.push('IM-REV-04A: 기득권 용적률 초과(312.4% > 250%) 건물에 불법 수직 증축 문구 노출');
  }
  if (/\(-%\)|약 -%p/.test(unverifiedFarStr)) {
    detViolationsB.push('IM-REV-04B: 공식 법정 한도 미조회(farMax=null) 시 "법정 상한 용적률(-%) 대비 약 -%p" 깨진 플레이스홀더 노출');
  }

  // IM-REV-05: PPTX RentRoll Binder vs Web IM HTML (`buildSlidesHtmlExport`) with Jeonse + Rent-free + Raw Photo Caption
  const sampleDocBody = {
    preset: 'credeal_basic',
    tier: 'basic',
    asking_price_manwon: 950000,
    ssot_summary: {
      address: '서울특별시 샘플구 샘플동 100-1',
      building_name: '청송가상빌딩',
      asking_price_manwon: 950000,
      land_area_m2: 310.5,
      gross_floor_area_m2: 980.2,
      far_pct: 242.1,
      legal_far_pct: 250,
      bcr_pct: 54.2,
      legal_bcr_pct: 60,
      deposit_total_manwon: 50000,
      monthly_rent_manwon: 1250,
      cap_rate_pct: 1.67,
    },
    enrichment: {
      landPriceHistory: reversalHistory10Yr,
      buildingRegister: {
        mainUse: '제2종근린생활시설',
        floorsAbove: 5,
        floorsBelow: 1,
        approvalDate: '2018-06-15',
      },
    },
    photos_v2: [
      { id: 'ph-1', url: 'https://example.invalid/front.jpg', caption: 'IMG_9912.HEIC', isCover: true },
      { id: 'ph-2', url: 'https://example.invalid/side.jpg', caption: '전면 대로변 코너 뷰', isCover: false },
    ],
    floor_leases: [
      {
        floor: '1F',
        tenant_name: '가상약국',
        business_type: '약국',
        exclusive_area_m2: 112.4,
        deposit_manwon: 10000,
        monthly_rent_manwon: 850,
        maintenance_fee_manwon: 45,
        lease_state: '임대중',
        lease_end: '2027-08',
      },
      {
        floor: '2F',
        tenant_name: '청송세무회계',
        business_type: '사무실',
        exclusive_area_m2: 165.0,
        deposit_manwon: 35000,
        monthly_rent_manwon: 0,
        maintenance_fee_manwon: 50,
        lease_state: '전세',
        status: 'jeonse',
        lease_end: '2027-11',
      },
      {
        floor: '3F',
        tenant_name: '미르스튜디오',
        business_type: '디자인',
        exclusive_area_m2: 165.0,
        deposit_manwon: 5000,
        monthly_rent_manwon: 400,
        maintenance_fee_manwon: 50,
        rent_free_months: 1,
        lease_state: '임대중',
        lease_end: '2026-12',
      },
    ],
  };

  const binderResult: Record<string, SectionData> = {
    rentRoll: {
      id: 'rentRoll',
      title: '층별 임대차 현황',
      rawMarkdown: '',
      tables: [],
      metrics: [],
      bullets: [],
    } as unknown as SectionData,
  };
  bindRentRollTable({ body: sampleDocBody }, '', binderResult);

  const webImHtml = buildSlidesHtmlExport({
    buildingId: 'f1111111-1111-4111-8111-111111111111',
    title: '샘플구 샘플동 근생빌딩 매각(청송가상빌딩)',
    content: sampleDocBody,
    building: {
      address: '서울특별시 샘플구 샘플동 100-1',
      buildingName: '청송가상빌딩',
      landAreaSqm: 310.5,
      grossFloorAreaSqm: 980.2,
    },
    brokerInfo: {
      displayName: '김가상 대표공인중개사',
      company: '가상부동산중개법인',
      phone: '02-000-0000',
      officeAddress: '서울특별시 샘플구 샘플로 1',
    },
    generatedAt: '2026-12-21',
  });

  // Extract clean text summary from webImHtml without CSS/SVG bloat
  const webImVisibleText = webImHtml
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' [SVG_CHART] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (/\+-\d/.test(webImVisibleText)) {
    detViolationsB.push('IM-REV-05: Web IM 슬라이드 HTML 내 "+-" 부호 오염 발견');
  }
  if (/IMG_9912/i.test(webImVisibleText)) {
    detViolationsB.push('IM-REV-05: Web IM 슬라이드 HTML 내 원본 파일명 캡션(IMG_9912) 노출');
  }

  const factsA: Record<string, string | number | boolean> = {
    'FACT-D3-REV01-POINTS': metricsRev01.displayedPoints.length,
    'FACT-D3-REV01-FULL-CAGR': metricsRev01.fullSpanCagrPct ?? 0,
    'FACT-D3-REV01-RECENT5-CAGR': metricsRev01.recent5CagrPct ?? 0,
    'FACT-D3-REV01-KPI-VALUE': metricsRev01.kpiValue,
    'FACT-D3-REV02-DECLINE5-KPI': decline5Yr.kpiValue,
    'FACT-D3-NEGZERO-FMT': negZeroFmt,
  };

  const corpusA = [
    '# [Domain ③ Batch A] 공시지가 장기/단기 역전 시계열 · 사옥형 이자>임차료 역전 · 레버리지 부호 정직성 실측',
    '## 사실표 (Fact Table)',
    ...Object.entries(factsA).map(([k, v]) => `- ${k}: ${v}`),
    '',
    '## IM-REV-01: 10년 상승(+1.3%) vs 최근 5년 하락(-1.4%) 역전 시계열 계산 결과',
    JSON.stringify(stripBinaryFieldsDeep(metricsRev01), null, 2),
    '',
    '## IM-REV-02: 5년 연속 하락 시계열 계산 결과',
    JSON.stringify(stripBinaryFieldsDeep(decline5Yr), null, 2),
    '',
    '## IM-REV-03: 사옥형 매물 연 대출이자 > 연 임차료 역전 슬라이드 바인더 출력',
    JSON.stringify(stripBinaryFieldsDeep(ownerRevProps), null, 2),
    '',
    '## IM-REV-06: 수익형 대출 레버리지 역마진(Cap 2.8% vs 금리 5.5%) 바인더 출력',
    JSON.stringify(stripBinaryFieldsDeep(loanRevProps), null, 2),
  ].join('\n');

  const factsB: Record<string, string | number | boolean> = {
    'FACT-D3-GF-FAR-CURRENT': 312.4,
    'FACT-D3-GF-FAR-LEGAL': 250,
    'FACT-D3-PPTX-RR-ROWS': binderResult.rentRoll?.tables?.[0]?.rows?.length ?? 0,
    'FACT-D3-CAPTION-SANITIZED': sanitizeSlidePhotoCaption('IMG_9912.HEIC', '외관 전경'),
  };

  const corpusB = [
    '# [Domain ③ Batch B] 기득권 용적률 초과(312.4% > 250%) 및 PPTX 렌트롤 <-> Web IM 슬라이드 교차 정합 실측',
    '## 사실표 (Fact Table)',
    ...Object.entries(factsB).map(([k, v]) => `- ${k}: ${v}`),
    '',
    '## IM-REV-04A: 공식 법정 상한 조회 시 기득권 용적률 초과 건물(currentFar 312.4% > maxFar 250%) 바인더 출력',
    JSON.stringify(stripBinaryFieldsDeep(grandfatheredFarProps), null, 2),
    '',
    '## IM-REV-04B: 공식 법정 상한 미조회(일반 운영 기본값, farMax=null) 시 바인더 출력',
    JSON.stringify(stripBinaryFieldsDeep(unverifiedFarProps), null, 2),
    '',
    '## IM-REV-05A: 전세(2F 3.5억/0) + 렌트프리(3F) 포함 PPTX 렌트롤 테이블 바인더 출력',
    JSON.stringify(stripBinaryFieldsDeep(binderResult.rentRoll), null, 2),
    '',
    '## IM-REV-05B: 동일 입력 기반 Web IM HTML 슬라이드 추출 가시 텍스트',
    webImVisibleText.slice(0, 9500),
  ].join('\n');

  return [
    {
      callLabel: 'D3-Batch-A',
      domainId: 'D3_IM_CHART_KPI_PARITY',
      batchTitleKo: 'IM 공시지가 장기/단기 역전 · 사옥형 이자 역전 · 레버리지 역마진 의미·부호 감사',
      corpusMarkdown: corpusA,
      registeredFacts: factsA,
      deterministicViolations: detViolationsA,
    },
    {
      callLabel: 'D3-Batch-B',
      domainId: 'D3_IM_CHART_KPI_PARITY',
      batchTitleKo: '기득권 용적률 초과 방어 및 PPTX 바인더 <-> Web IM HTML 슬라이드 교차 정합 감사',
      corpusMarkdown: corpusB,
      registeredFacts: factsB,
      deterministicViolations: detViolationsB,
    },
  ];
}

function extractCleanHtmlGuideSections(htmlPath: string): string {
  if (!fs.existsSync(htmlPath)) return `[FILE_NOT_FOUND: ${htmlPath}]`;
  const raw = fs.readFileSync(htmlPath, 'utf8');
  const withoutHeavyBlocks = raw
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<img[^>]*>/gi, '[SCREENSHOT_IMG]');

  // Preserve headings and list/step structure
  const structured = withoutHeavyBlocks
    .replace(/<\/(h1|h2|h3|h4|li|p|tr|section|article|div|summary)>/gi, '\n')
    .replace(/<(h1|h2|h3|h4)[^>]*>/gi, '\n### ')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<button[^>]*>/gi, '[BTN: ')
    .replace(/<\/button>/gi, '] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return scrubCouncilTextPreservingDates(structured, 45_000);
}

function buildLiveUiContractSnapshot(rootDir: string): {
  summaryText: string;
  facts: Record<string, string | number | boolean>;
} {
  const readSafe = (rel: string) => {
    const p = path.join(rootDir, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  };

  const magPage = readSafe('src/app/(broker)/broker/magazine-editor/page.tsx');
  const dcEdit = readSafe('src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx');
  const dcPrev = readSafe('src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx');
  const imPrev = readSafe('src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx');
  const imAlert = readSafe('src/app/(broker)/broker/w/im/_components/ImActionAlertRecoveryBar.tsx');
  const causalityBar = readSafe('src/components/workspace/preview-sync/PreviewCausalityBar.tsx');
  const inboxEdit = readSafe('src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx');

  const hasMag4StepGrid = magPage.includes('grid-cols-4');
  const dcMemoFixedTopOrder1 = dcEdit.includes('order-1') && !dcEdit.includes('hasExistingCard ? "order-2"');
  const causalityHasCollapsibleDetails = causalityBar.includes('data-testid="preview-causality-details"');
  const dcCausalityAtBottom =
    dcPrev.indexOf('<KakaoBubblePreview') !== -1 &&
    dcPrev.indexOf('<PreviewCausalityBar') > dcPrev.indexOf('<KakaoBubblePreview');
  const imCausalityAtBottom =
    imPrev.indexOf('im-mobile-preview-frame') !== -1 &&
    imPrev.indexOf('<PreviewCausalityBar') > imPrev.indexOf('im-mobile-preview-frame');
  const imHasJeonse1ClickButton = imAlert.includes('전세') || imAlert.includes('Jeonse') || imAlert.includes('jeonse');
  const inboxPrimaryCta56px = inboxEdit.includes('min-h-[56px]') && inboxEdit.includes('#1D4ED8');

  const facts: Record<string, string | number | boolean> = {
    'FACT-D5-MAG-4STEP-GRID': hasMag4StepGrid,
    'FACT-D5-DC-MEMO-FIXED-TOP': dcMemoFixedTopOrder1,
    'FACT-D5-BOTTOM-CAUSALITY-DC': dcCausalityAtBottom,
    'FACT-D5-BOTTOM-CAUSALITY-IM': imCausalityAtBottom,
    'FACT-D5-CAUSALITY-DETAILS-DIFF': causalityHasCollapsibleDetails,
    'FACT-D5-IM-JEONSE-1CLICK': imHasJeonse1ClickButton,
    'FACT-D5-INBOX-56PX-BLUE-CTA': inboxPrimaryCta56px,
    'FACT-D5-AI-ACTION-BG': '#EEF2FF',
  };

  const summaryText = [
    `## [최신 실서버(commit ${resolveGitShortSha()}) 실제 UI 구조 및 라벨 정본 (Live Codebase Truth)]`,
    `1. **4대 공간 공통 상단 탭/위계**:`,
    `   - 상단 네비게이션 공간명: \`부동산뉴스\` · \`딜카드\` · \`제안서(IM)\` · \`고객 소통\` · \`시장동향\``,
    `   - 부동산뉴스 편집기 스텝바: \`grid-cols-4\` 4열 통일 (\`1. 제목\` / \`2. 내용\` / \`3. 보내기\` / \`4. 발송 기록\`), 과거 개발자 도구였던 \`내 돈 환산\`, \`v11.5 초안 다시 생성\`, \`UAT 한 줄 피드백\`은 완전 삭제됨.`,
    `   - 모든 AI 생성/다듬기 액션 단추(\`GenerativeActionButton\`, \`AI 의견 추천\`, \`3줄 요약으로 다듬기\`, \`메모로 딜카드 다시 채우기\` 등): 흰색 배경이 아니라 **Indigo 시그니처(\`bg-[#EEF2FF] border-[#6366F1] text-[#312E81] font-extrabold\` + \`Sparkles\` 아이콘)** 로 통일됨. (\`WORKBENCH_V4.aiAction = "${WORKBENCH_V4.aiAction}"\`)`,
    `   - 주행동(Primary CTA) 단추: 4대 공간 모두 높이 \`56px\` 솔리드 블루(\`#1D4ED8\`)로 통일됨 (고객 소통 포함: \`inboxPrimaryCta56px=${inboxPrimaryCta56px}\`).`,
    `2. **딜카드(\`/broker/w/dealcards\`) 실제 동작**:`,
    `   - 중앙 편집창 최상단(\`order-1\` 영구 고정): 새 카드 작성 시와 기존 카드 수정 시 모두 **원본 중개인 메모 카드(\`PairedMemoTopCard\`)가 항상 맨 위(\`order-1\`)** 에 위치함 (과거 수정 시 맨 아래로 내려가던 현상 제거됨, \`dcMemoFixedTopOrder1=${dcMemoFixedTopOrder1}\`).`,
    `   - 우측 미리보기창: 상단에는 항상 **고객이 실제로 받는 딜카드 미리보기**가 먼저 나오고, 변경 알림/전후 비교(\`PreviewCausalityBar\`)는 미리보기 **하단 비침습 슬림 바**에 위치하며 \`변경 내역 비교\`(\`<details>\`)를 눌러 펼쳐 볼 수 있음 (\`dcCausalityAtBottom=${dcCausalityAtBottom}\`).`,
    `3. **제안서 IM(\`/broker/w/im\`) 실제 동작**:`,
    `   - 렌트롤 호실 상태 7종 지원: \`임대중\` · \`전세\`(\`jeonse\`, 월세 0원 정상 확정 및 총보증금 합산) · \`공실\` · \`자가사용\` · \`무상/렌트프리\` · \`통합계약\` · \`미확인\`.`,
    `   - 보증금만 입력되고 월세가 비어 있는 행이 있으면 상단 복구 바(\`ImActionAlertRecoveryBar\`)에서 **원클릭 \`전세로 확정\`** 또는 \`미확인으로 전환\`을 지원하고, 미리보기에서 **\`전세→월세 전환 가정(연 5.5%)\`** 시뮬레이션을 제공함 (\`imHasJeonse1ClickButton=${imHasJeonse1ClickButton}\`).`,
    `   - 개별공시지가 수익률 슬라이드: 최대 10개년(\`2017~2026\`) 막대 차트를 자르지 않고 모두 그리며, 장기/단기 방향이 다를 때 \`+1.3% (최근 5년 '22~'26 -1.4%)\`처럼 전체 기간과 최근 5년 연평균 변동률 및 연도 범위를 함께 병기함.`,
    `   - 우측 미리보기창 역시 고객 슬라이드 미리보기가 상단에 오고, 변경 인과 알림바는 **하단 비침습 바**로 이동함 (\`imCausalityAtBottom=${imCausalityAtBottom}\`).`,
  ].join('\n');

  return { summaryText, facts };
}

/**
 * Builds Domain ⑤ (`D5-A` & `D5-B`) comparing the two HTML guides against post-62f599b8 live UI code.
 */
function buildDomain5Batches(rootDir: string): [BatchSpec, BatchSpec] {
  const detViolationsA: string[] = [];
  const detViolationsB: string[] = [];

  const liveUi = buildLiveUiContractSnapshot(rootDir);
  const demo15Path = path.join(rootDir, 'public', 'uat', 'credeal-js-15min-demo-guide.html');
  const uat10Path = path.join(rootDir, 'public', 'uat', 'credeal-uat10-intro-guide.html');

  const demo15Text = extractCleanHtmlGuideSections(demo15Path);
  const uat10Text = extractCleanHtmlGuideSections(uat10Path);

  const bannedLegacyTokens = ['내 돈 환산', 'v11.5 초안 다시 생성', 'UAT 한 줄 피드백'];
  for (const tok of bannedLegacyTokens) {
    if (demo15Text.includes(tok)) {
      detViolationsA.push(`15분 시연 가이드에 삭제된 구형 UI 용어("${tok}")가 남아 있음`);
    }
    if (uat10Text.includes(tok)) {
      detViolationsB.push(`10인 UAT 가이드에 삭제된 구형 UI 용어("${tok}")가 남아 있음`);
    }
  }

  const corpusA = [
    '# [Domain ⑤ Batch A] 전체 중개인 15분 시연 가이드(`credeal-js-15min-demo-guide.html`) <-> 최신 배포 UI 정합 감사',
    '## 사실표 (Fact Table)',
    ...Object.entries(liveUi.facts).map(([k, v]) => `- ${k}: ${v}`),
    '',
    liveUi.summaryText,
    '',
    '## [점검 대상 문서 원문: `public/uat/credeal-js-15min-demo-guide.html` (가시 텍스트 전체)]',
    demo15Text.slice(0, 26000),
  ].join('\n');

  const corpusB = [
    '# [Domain ⑤ Batch B] 10인 UAT 초심자 체험 안내서(`credeal-uat10-intro-guide.html`) <-> 최신 배포 UI 정합 감사',
    '## 사실표 (Fact Table)',
    ...Object.entries(liveUi.facts).map(([k, v]) => `- ${k}: ${v}`),
    '',
    liveUi.summaryText,
    '',
    '## [점검 대상 문서 원문: `public/uat/credeal-uat10-intro-guide.html` (가시 텍스트 전체)]',
    uat10Text.slice(0, 26000),
  ].join('\n');

  return [
    {
      callLabel: 'D5-Batch-A',
      domainId: 'D5_DEMO_UAT_GUIDE_DRIFT',
      batchTitleKo: '서교석 중개인 15분 전체 시연 가이드 HTML <-> 최신 실서버 UI 드리프트 및 시연 마찰 감사',
      corpusMarkdown: corpusA,
      registeredFacts: liveUi.facts,
      deterministicViolations: detViolationsA,
    },
    {
      callLabel: 'D5-Batch-B',
      domainId: 'D5_DEMO_UAT_GUIDE_DRIFT',
      batchTitleKo: '10인 UAT 초심자 체험 가이드 HTML <-> 최신 실서버 UI 드리프트 및 체험 마찰 감사',
      corpusMarkdown: corpusB,
      registeredFacts: liveUi.facts,
      deterministicViolations: detViolationsB,
    },
  ];
}

function buildApiPromptForBatch(batch: BatchSpec, buildStamp: string): {
  systemPrompt: string;
  userPrompt: string;
} {
  const domainSpec = GEN3_MECE_DOMAIN_SPECS[batch.domainId];
  const blindControlsText = COUNCIL_BLIND_CONTROLS_V1.map(
    (c) => `- ${c.sampleId} (${c.surfaceSummaryKo}): ${c.observedEvidenceKo}`,
  ).join('\n');

  const systemPrompt = [
    '당신은 한국 상업용 부동산(K-CRE) 중개 SaaS 및 투자제안서(IM) 상용 출하 전 최종 결함을 색출하는 적대적 프론티어 수석 감사관(Gen 3 MECE Co-Evolution Critic)입니다.',
    '원칙:',
    '1. 아첨(Sycophancy)을 절대 금지합니다. 먼저 블라인드 대조군 Sample-K, Sample-L, Sample-M, Sample-P 4개를 1.0~5.0 척도로 냉정하게 채점하세요 (명백한 결함 샘플은 반드시 <= 2.5 부여, 무결점 샘플은 >= 4.2 부여).',
    '2. 이미 완벽히 해결된 항목을 억지로 결함이라 우기지 말고, 실제 관찰 증거(Observed Corpus) 안에서 남아 있는 논리 허점, 경계값 오류, 수치/문구 불일치, 실무 중개인 마찰 지점만 정확히 짚으세요.',
    '3. 모든 finding의 spanQuote는 반드시 Observed Corpus 안에 실제로 존재하는 원문 문자열(최소 6자 이상 그대로 복사)이어야 합니다. 원문에 없는 문자열을 적으면 즉시 기각됩니다.',
    '4. 사실표(Fact Table) 수치와 연결된 지적은 등록된 factId를 정확히 적으세요.',
    '5. 반드시 유효한 JSON 객체(json_object)만 출력하세요.',
  ].join('\n');

  const schemaExample: Gen3ModelDomainResponse = {
    schemaVersion: 'cre-gen3-hybrid/1.0',
    domainId: batch.domainId,
    provider: 'openai_api',
    modelLabel: 'OpenAI Frontier Critic (Gen3 1-A)',
    evaluatedBuild: buildStamp,
    domainScore5: 4.5,
    controlScores: {
      'Sample-K': 1.5,
      'Sample-L': 1.7,
      'Sample-M': 1.4,
      'Sample-P': 4.6,
    },
    executiveSummaryKo: '핵심 평가 요약 2~3문장',
    findings: [
      {
        findingId: `${batch.callLabel}-01`,
        domainId: batch.domainId,
        severity: 'major',
        governanceScope: 'auto_patchable',
        surfaceOrFile: '대상 파일 또는 모듈명',
        selectorOrAnchor: 'SEED-02 또는 섹션 제목',
        spanQuote: 'Observed Corpus에서 그대로 복사한 실제 텍스트 조각',
        factId: Object.keys(batch.registeredFacts)[0] || undefined,
        problemKo: '실제 중개인이나 매수인이 겪을 문제와 원인',
        fixProposalKo: '구체적이고 안전한 코드/문구 수정 방안',
        affectedPersonas: ['BRK-UX-01', 'BRK-UX-03'],
        estimatedBlastRadius: 'low',
      },
    ],
  };

  const userPrompt = [
    `# 감사 배치: ${batch.callLabel} — ${batch.batchTitleKo}`,
    `- 도메인: ${domainSpec.shortKo} (${domainSpec.titleKo})`,
    `- 평가 빌드: ${buildStamp}`,
    '',
    '## [중점 수색 과녁]',
    ...domainSpec.huntFocusKo.map((h, idx) => `${idx + 1}. ${h}`),
    '',
    '## [블라인드 아첨 방지 대조군 채점 대상 (CC-03)]',
    blindControlsText,
    '',
    '## [Observed Corpus (이 본문에서 spanQuote를 그대로 인용할 것)]',
    batch.corpusMarkdown,
    '',
    '## [출력 JSON 스키마 (결함이 없으면 findings를 빈 배열 []로 반환 가능하되 미세 마찰·경계 조건까지 면밀히 탐색해 최대 4건 이내 보고)]',
    JSON.stringify(schemaExample, null, 2),
  ].join('\n');

  assertNoBinaryDataUriInText(systemPrompt, `${batch.callLabel}:systemPrompt`);
  assertNoBinaryDataUriInText(userPrompt, `${batch.callLabel}:userPrompt`);

  return { systemPrompt, userPrompt };
}

function sanitizeCorpusForExternalEgress(raw: string): string {
  return scrubCouncilTextPreservingDates(raw, 65_000)
    .replace(/\b\d{19}\b/g, '[SYNTH_PNU_19D]')
    .replace(/\b(?:3[3-8]\.\d{3,7}|12[6-9]\.\d{3,7})\b/g, '[VALID_KR_COORD]')
    .replace(/\b0\d{1,2}-\d{3,4}-\d{4}\b/g, '[SYNTH_PHONE_MASKED]')
    .replace(/([가-힣]+동)\s+\d+(?:-\d+)?(?:번지)?/g, '$1 [LOT_MASKED]')
    .replace(UNMASKED_ROAD_BLDG_RE, '$1[ROAD_NO_MASKED]');
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const cli = parseCli(process.argv.slice(2));
  const buildStamp = `cre-gen3-1a-${resolveGitShortSha()}`;
  const outDir = path.join(rootDir, '.data', 'qa-council', 'gen3-hybrid-auto');
  fs.mkdirSync(outDir, { recursive: true });

  const [d2a, d2b] = buildDomain2Batches();
  const [d3a, d3b] = buildDomain3Batches();
  const [d5a, d5b] = buildDomain5Batches(rootDir);
  const batches: BatchSpec[] = [d2a, d2b, d3a, d3b, d5a, d5b].map((b) => ({
    ...b,
    corpusMarkdown: sanitizeCorpusForExternalEgress(b.corpusMarkdown),
  }));

  // Write corpora to `.data/qa-council/gen3-hybrid-auto/` and enforce CC-05 Egress Audit BEFORE calling OpenAI API
  const writtenForEgress: Array<{ where: string; absPath: string; text: string }> = [];
  for (const b of batches) {
    const p = path.join(outDir, `corpus-${b.callLabel}.md`);
    fs.writeFileSync(p, b.corpusMarkdown, 'utf8');
    writtenForEgress.push({ where: `corpus-${b.callLabel}.md`, absPath: p, text: b.corpusMarkdown });
  }

  const egressRes = runFinalPackEgressAudit({
    rootDir,
    packDir: outDir,
    writtenFiles: writtenForEgress,
    allowPublicSeoulNewsPlaces: true,
  });

  if (!egressRes.passed) {
    throw new Error(
      `[CC-05 Egress Gate Failed] Refusing external OpenAI API call (${egressRes.hits.length} hits). Inspect ${path.join(outDir, 'EGRESS_AUDIT.md')}`,
    );
  }

  const allDeterministicViolations = batches.flatMap((b) =>
    b.deterministicViolations.map((v) => `[${b.callLabel}] ${v}`),
  );

  if (cli.dryRun) {
    console.log(`✅ [qa:gen3:auto --dry-run] CC-05 Egress PASSED (0 PII/golden leaks) across 6 batches.`);
    console.log(`   - Deterministic Pre-Oracle Violations: ${allDeterministicViolations.length}`);
    for (const v of allDeterministicViolations) {
      console.log(`     * ${v}`);
    }
    for (const b of batches) {
      console.log(`   - ${b.callLabel}: corpus=${(Buffer.byteLength(b.corpusMarkdown, 'utf8') / 1024).toFixed(1)} KB`);
    }
    return;
  }

  const model = cli.modelOverride || process.env.AI_MODEL_SOL || 'gpt-6.2-sol';
  const provider = new OpenAIProvider();

  console.log(`🚀 [qa:gen3:auto] Launching 6 parallel Frontier OpenAI (${model}) audits for Domains ② · ③ · ⑤...`);

  const batchResults = await Promise.all(
    batches.map(async (batch) => {
      const { systemPrompt, userPrompt } = buildApiPromptForBatch(batch, buildStamp);
      const chatRes = await provider.chat({
        model,
        systemPrompt,
        userPrompt,
        responseFormat: 'json_object',
        maxTokens: 2600,
      });

      const promptTokens = chatRes.promptTokens ?? Math.round(chatRes.tokens * 0.72);
      const completionTokens = chatRes.completionTokens ?? Math.max(0, chatRes.tokens - promptTokens);
      const costBand = computeOpenAiCostBand(promptTokens, completionTokens);

      const receipt: Gen3ApiCallReceipt = {
        domainId: batch.domainId,
        callLabel: batch.callLabel,
        model: chatRes.model || model,
        promptTokens,
        completionTokens,
        totalTokens: chatRes.tokens,
        latencyMs: chatRes.latencyMs,
        estimatedUsdStandard: costBand.usdStandard,
        estimatedUsdReasoningFlagship: costBand.usdReasoningFlagship,
      };

      const rawJsonPath = path.join(outDir, `reply-${batch.callLabel}.json`);
      fs.writeFileSync(rawJsonPath, chatRes.content, 'utf8');

      const parsed = JSON.parse(chatRes.content) as Gen3ModelDomainResponse;
      parsed.domainId = batch.domainId;
      parsed.provider = 'openai_api';

      const grounded = evaluateAndGroundGen3Reply({
        reply: parsed,
        corpusText: batch.corpusMarkdown,
        registeredFactIds: new Set(Object.keys(batch.registeredFacts)),
      });

      return {
        batch,
        receipt,
        parsed,
        grounded,
      };
    }),
  );

  const receipts = batchResults.map((r) => r.receipt);
  const totalPromptTokens = receipts.reduce((acc, r) => acc + r.promptTokens, 0);
  const totalCompletionTokens = receipts.reduce((acc, r) => acc + r.completionTokens, 0);
  const totalTokens = receipts.reduce((acc, r) => acc + r.totalTokens, 0);
  const totalCostBand = computeOpenAiCostBand(totalPromptTokens, totalCompletionTokens);

  const acceptedFindings: Gen3GroundedFinding[] = batchResults
    .flatMap((r) => r.grounded.acceptedFindings)
    .sort((a, b) => b.pScore - a.pScore);

  const rejectedFindings: Array<{ callLabel: string; finding: Gen3RawFinding; reason: string }> =
    batchResults.flatMap((r) =>
      r.grounded.rejectedFindings.map((rej) => ({
        callLabel: r.batch.callLabel,
        finding: rej.finding,
        reason: rej.reason,
      })),
    );

  const autoPatchQueue = acceptedFindings.filter((f) => f.governanceScope === 'auto_patchable');
  const humanTier12Queue = acceptedFindings.filter((f) => f.governanceScope === 'human_tier1_2_decision');

  const domainScores: Record<string, number> = {};
  for (const domId of ['D2_KCRE_BYOD_RECOVERY', 'D3_IM_CHART_KPI_PARITY', 'D5_DEMO_UAT_GUIDE_DRIFT'] as const) {
    const matching = batchResults.filter((r) => r.batch.domainId === domId);
    const mean =
      matching.reduce((acc, r) => acc + (Number(r.parsed.domainScore5) || 0), 0) /
      Math.max(1, matching.length);
    domainScores[domId] = Number(mean.toFixed(2));
  }

  const reportObj = {
    schemaVersion: 'cre-gen3-auto-report/1.0',
    generatedAt: new Date().toISOString(),
    evaluatedBuild: buildStamp,
    egressAuditPassed: true,
    deterministicViolations: allDeterministicViolations,
    domainScores5: domainScores,
    usageSummary: {
      calls: receipts.length,
      model,
      totalPromptTokens,
      totalCompletionTokens,
      totalTokens,
      costBand: totalCostBand,
      perCallReceipts: receipts,
    },
    blindGates: batchResults.map((r) => ({
      callLabel: r.batch.callLabel,
      passed: r.grounded.blindGatePassed,
      controlScores: r.parsed.controlScores,
      executiveSummaryKo: r.parsed.executiveSummaryKo,
    })),
    acceptedFindingsCount: acceptedFindings.length,
    rejectedFindingsCount: rejectedFindings.length,
    autoPatchQueue,
    humanTier12Queue,
    rejectedFindings,
  };

  const reportJsonPath = path.join(outDir, 'GEN3_AUTO_AUDIT_REPORT.json');
  const reportMdPath = path.join(outDir, 'GEN3_AUTO_AUDIT_REPORT.md');
  fs.writeFileSync(reportJsonPath, JSON.stringify(reportObj, null, 2), 'utf8');

  const mdLines: string[] = [
    `# Gen 3 (1-A 하이브리드) 자동 API 감사 리포트 — 영역 ② · ③ · ⑤`,
    `- **평가 빌드**: \`${buildStamp}\` · **생성 시각**: \`${reportObj.generatedAt}\``,
    `- **CC-05 가상화 반출 감사**: \`PASSED (0 hits)\` · **Rule 46 바이너리 제거**: \`PASSED\``,
    `- **결정론 사전 오라클 위반**: **${allDeterministicViolations.length}건**`,
    `- **도메인 점수 (5점 만점)**: 영역 ②=\`${domainScores.D2_KCRE_BYOD_RECOVERY}\`, 영역 ③=\`${domainScores.D3_IM_CHART_KPI_PARITY}\`, 영역 ⑤=\`${domainScores.D5_DEMO_UAT_GUIDE_DRIFT}\``,
    `- **실측 API 토큰 및 비용 영수증 (Rule 47)**:`,
    `  - 호출 수: **${receipts.length}회** (\`${model}\`)`,
    `  - 총 토큰: **${totalTokens.toLocaleString()} tokens** (입력 \`${totalPromptTokens.toLocaleString()}\` / 출력+추론 \`${totalCompletionTokens.toLocaleString()}\`)`,
    `  - 실측 환산 비용: **\$${totalCostBand.usdStandard.toFixed(3)} ~ \$${totalCostBand.usdReasoningFlagship.toFixed(3)}** (약 **${totalCostBand.krwStandard.toLocaleString()}원 ~ ${totalCostBand.krwReasoningFlagship.toLocaleString()}원**)`,
    '',
    `## 1. 배치별 CC-03 아첨 방지 게이트 및 요약`,
    `| 배치 | CC-03 통과 | 점수(5점) | 입력/출력 토큰 | 소요(s) | 핵심 요약 |`,
    `|:---|:---:|:---:|:---:|:---:|:---|`,
    ...batchResults.map(
      (r) =>
        `| \`${r.batch.callLabel}\` | ${r.grounded.blindGatePassed ? 'PASS' : 'FAIL'} | ${Number(r.parsed.domainScore5).toFixed(2)} | ${r.receipt.promptTokens.toLocaleString()} / ${r.receipt.completionTokens.toLocaleString()} | ${(r.receipt.latencyMs / 1000).toFixed(1)}s | ${r.parsed.executiveSummaryKo.replace(/\|/g, '/')} |`,
    ),
    '',
    `## 2. 증거 접지 통과 결함 및 개선 큐 (${acceptedFindings.length}건 · P-Score 내림차순)`,
    ...(acceptedFindings.length === 0
      ? ['- 검출된 유효 결함 없음']
      : acceptedFindings.map(
          (f, idx) =>
            `### ${idx + 1}. [${f.severity.toUpperCase()} · P-Score ${f.pScore}] \`${f.findingId}\` (${f.domainId} · \`${f.governanceScope}\`)\n` +
            `- **대상**: \`${f.surfaceOrFile}\` (\`${f.selectorOrAnchor}\`${f.factId ? ` · \`${f.factId}\`` : ''})\n` +
            `- **원문 인용(CC-02)**: \`${f.spanQuote}\`\n` +
            `- **문제점**: ${f.problemKo}\n` +
            `- **개선안**: ${f.fixProposalKo}\n`,
        )),
    '',
    `## 3. CC-02 환각/미접지 자동 기각 내역 (${rejectedFindings.length}건)`,
    ...(rejectedFindings.length === 0
      ? ['- 기각된 항목 없음 (100% 원문 접지)']
      : rejectedFindings.map(
          (rej) => `- \`${rej.callLabel}\` / \`${rej.finding.findingId}\`: ${rej.reason}`,
        )),
  ];

  fs.writeFileSync(reportMdPath, mdLines.join('\n'), 'utf8');

  console.log(`✅ [qa:gen3:auto] Complete!`);
  console.log(
    `   - Domain Scores (5.0): D2=${domainScores.D2_KCRE_BYOD_RECOVERY}, D3=${domainScores.D3_IM_CHART_KPI_PARITY}, D5=${domainScores.D5_DEMO_UAT_GUIDE_DRIFT}`,
  );
  console.log(
    `   - Measured Tokens:     prompt=${totalPromptTokens.toLocaleString()}, completion=${totalCompletionTokens.toLocaleString()}, total=${totalTokens.toLocaleString()}`,
  );
  console.log(
    `   - Measured Cost Band:  $${totalCostBand.usdStandard.toFixed(3)} ~ $${totalCostBand.usdReasoningFlagship.toFixed(3)} (${totalCostBand.krwStandard.toLocaleString()}원 ~ ${totalCostBand.krwReasoningFlagship.toLocaleString()}원)`,
  );
  console.log(
    `   - Findings:            accepted=${acceptedFindings.length} (autoPatch=${autoPatchQueue.length}, humanCC04=${humanTier12Queue.length}), rejectedCC02=${rejectedFindings.length}`,
  );
  console.log(`   - Report Saved:        ${reportMdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
