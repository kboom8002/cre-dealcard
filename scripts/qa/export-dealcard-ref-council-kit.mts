/**
 * @file scripts/qa/export-dealcard-ref-council-kit.mts
 * @description 50억~500억 중소형 빌딩 딜카드 모범 레퍼런스 DB 구축 & 인간 전문가 수준 2단 채점 알고리즘 설계를 위한
 *              3대 프론티어 LLM(Claude · ChatGPT · Gemini, 웹 검색 가동) 자문 키트 생성기.
 *
 * 실행:
 *   npm run qa:dealcard:ref-kit
 *
 * 출력 (.data/dealcard-ref-council/ — CC-05 무균 감사 100% 통과본만 기록):
 *   - 01-dealcard-seeds-and-baseline.json      (무균 가명화 50억~500억 MECE 시드 12건 + 현행 파서 베이스라인 + 5축 BARS 루브릭 기본안)
 *   - 02-dealcard-pipeline-whitebox.md         (도메인 헌법 v1.1 + 한국 CRE 편집 표준 §2.3 + 딜카드 프롬프트·추출기·후처리·블라인드가드 실제 코드)
 *   - ready-prompts/01-claude-prompt.md        (20년차 빌딩 매각 카피라이터 & PB 데스크: Feature->Benefit 사전 + 시드12 + 공개매물 8~10건 + 대조쌍)
 *   - ready-prompts/02-chatgpt-prompt.md       (평가 루브릭 & 하이브리드 채점 알고리즘 수석 아키텍트: 2단 Hard-Gate+BARS+Debiased Judge+캘리브레이션)
 *   - ready-prompts/03-gemini-prompt.md        (웹 검색 기반 50억~500억 공개 실매물 15~20건 리서처 & 강남·여의도·성수·마포 수석 중개팀장)
 *   - responses/README.md                      (응답 파일 투입 위치 및 인제스터 실행 안내)
 *   - README.md                                (1분 복붙·첨부 실행 가이드)
 *   - CREDEAL-DealCard-Ref-Council-Kit.zip     (첨부용 통합 압축본)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import {
  DEALCARD_FORBIDDEN_EGRESS_NEEDLES,
  DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
  DEFAULT_DEALCARD_RUBRIC_5AXES,
  STERILE_DEALCARD_SEEDS_12,
  evaluateDealCardWithRubric,
  formatVerifiedPublicFactsContext,
  verifyDealCardCouncilSterility,
} from '@/lib/qa/dealcard-ref-council';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, '.data', 'dealcard-ref-council');
const PROMPTS_DIR = path.join(OUT_DIR, 'ready-prompts');
const RESPONSES_DIR = path.join(OUT_DIR, 'responses');

/**
 * 코드 주석·예시 문자열에 포함된 지번/도로명 번지/전화번호/이메일/UUID/금지 고유명사를
 * CC-05 외부 반출 게이트(auditEgressPack) 기준 0건이 되도록 무균 치환한다.
 */
function sterilizeTextForExternalEgress(raw: string): string {
  let out = String(raw ?? '');

  for (const needle of DEALCARD_FORBIDDEN_EGRESS_NEEDLES) {
    if (!needle) continue;
    out = out.split(needle).join('[가명건물]');
  }

  out = out
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_GCP_KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]')
    .replace(/\bsbp_[A-Za-z0-9]{16,}\b/g, '[REDACTED_SB_TOKEN]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g, '[REDACTED_MOBILE]')
    .replace(/\b0(?:2|[3-6][1-5])[-\s]?\d{3,4}[-\s]?\d{4}\b/g, '[REDACTED_TEL]')
    .replace(/\b\d{5}-20\d{2}-\d{5}\b/g, '[REDACTED_REGNO]')
    .replace(/\b\d{19}\b/g, '[REDACTED_PNU]')
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      'f1111111-1111-4111-8111-111111111111',
    )
    .replace(/\b3[3-8]\.\d{4,}\b/g, '37.500')
    .replace(/\b12[4-9]\.\d{4,}\b/g, '127.000')
    // 지번 패턴 ("역삼동 823-24" -> "역삼동 일대", "315-3" -> "OO번지")
    .replace(
      /([가-힣0-9]{1,12}(?:동|[1-9]가|(?<!끝자|앞자|뒷자)리)\s+)(?:산\s*)?[1-9]\d{0,3}(?:-[1-9]\d{0,3})?(?:\s*번지)?(?![\d.,·~×x*-]|\s*(?:층|호|호실|단계|억|만|원|%|년|월|일(?!대)|건|실|대|평|㎡|km|cm|mm|m|분|초|배|점|세|인|회|개|곳|개소|단지|필지|블록|세대|가구|채|명|줄|장|자|번))/g,
      '$1일대',
    )
    .replace(
      /(?:^|(?<=[\s(·,/'"`]))([가-힣0-9]{1,14}(?:대로|로|길)\s+)\d+(?:-\d+)?(?![\d.,·~×x*-]|\s*(?:길|번길|일대|인근|권역|단계|조|천|백|십|억|만|원|%|년|월|일(?!대)|주|시간|분|초|건|실|대|평|㎡|km|cm|mm|m|배|점|회|개|명|번|자|줄|장|호선|층|F))/g,
      '$1인근',
    )
    .replace(/(?<![0-9A-Za-z-])\b[1-9]\d{1,3}-[1-9]\d{0,3}\b(?![0-9A-Za-z-])/g, 'OO-OO');

  return out;
}

function readSterileCodeSlice(relPath: string, startLine = 1, maxLines = 240): string {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return `// [MISSING] ${relPath}`;
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  const slice = lines.slice(startLine - 1, startLine - 1 + maxLines);
  const endLine = startLine - 1 + slice.length;
  const note =
    lines.length > endLine
      ? `\n// ... [truncated: showing lines ${startLine}-${endLine} of ${lines.length}]`
      : '';
  return sterilizeTextForExternalEgress(slice.join('\n') + note);
}

function buildPipelineWhiteboxMarkdown(): string {
  const sections: Array<{ title: string; relPath: string; startLine: number; maxLines: number; lang?: string }> = [
    {
      title: '0. 크리딜 불변 도메인 헌법 v1.1 (.agents/rules/00-domain-constitution.md)',
      relPath: '.agents/rules/00-domain-constitution.md',
      startLine: 1,
      maxLines: 90,
      lang: 'markdown',
    },
    {
      title: '1. 한국 중소형 빌딩 3/3 합의 표준 — 블라인드 딜카드 섹션 (docs/korean-cre-editorial-standard-v1.md)',
      relPath: 'docs/korean-cre-editorial-standard-v1.md',
      startLine: 1,
      maxLines: 95,
      lang: 'markdown',
    },
    {
      title: '2. 딜카드 TF8 시스템 프롬프트 & 비장점 실격 판정기 (src/ai/prompts/broker-deal-card.ts)',
      relPath: 'src/ai/prompts/broker-deal-card.ts',
      startLine: 345,
      maxLines: 310,
    },
    {
      title: '3. 메모 구조화 사실 추출기 (src/lib/deal-card/memo-pairing.ts — extractMemoStructuredFacts)',
      relPath: 'src/lib/deal-card/memo-pairing.ts',
      startLine: 130,
      maxLines: 260,
    },
    {
      title: '4. 결정적 후처리 & 축 비중복 Top-3 선별기 (src/lib/deal-card/ai-copy-finalize.ts)',
      relPath: 'src/lib/deal-card/ai-copy-finalize.ts',
      startLine: 45,
      maxLines: 230,
    },
    {
      title: '5. selectNonRedundantDealCardPoints 랭킹 로직 (src/lib/deal-card/ai-copy-finalize.ts)',
      relPath: 'src/lib/deal-card/ai-copy-finalize.ts',
      startLine: 450,
      maxLines: 190,
    },
    {
      title: '6. AI 카피 생성 API & ledgerTrusted 검증 공적 보강 라우트 (src/app/api/broker/deal-card/ai-copy/route.ts)',
      relPath: 'src/app/api/broker/deal-card/ai-copy/route.ts',
      startLine: 105,
      maxLines: 255,
    },
  ];

  const out: string[] = [
    '# CREDEAL 블라인드 딜카드(50억~500억 중소형 빌딩) 카피·추출·후처리 파이프라인 화이트박스',
    '',
    '> 이 문서는 외부 자문 반출을 위해 `CC-05` 무균 정화(실존 비공개 지번·연락처·고유 건물명 마스킹)를 거친 실제 운영 코드입니다.',
    '',
  ];

  for (const sec of sections) {
    const lang = sec.lang ?? 'typescript';
    out.push(`## ${sec.title}`);
    out.push(`\`\`\`${lang}`);
    out.push(readSterileCodeSlice(sec.relPath, sec.startLine, sec.maxLines));
    out.push('```');
    out.push('');
  }
  return out.join('\n');
}

const UNIFIED_OUTPUT_JSON_SCHEMA_DOC = `{
  "schemaVersion": "${DEALCARD_REF_COUNCIL_SCHEMA_VERSION}",
  "provider": "claude | chatgpt | gemini",
  "modelLabel": "사용한 정확한 모델명",
  "executiveDiagnosisKo": "현행 파이프라인의 카피 매력도·선별·채점 한계 진단 및 핵심 개선 전략 요약",
  "seedRewrites": [
    {
      "seedId": "SEED-01 ~ SEED-12 전수 포함",
      "goldHeadline": "24자 이내 완결 체언형 대표 제목",
      "goldTop3Points": [
        { "text": "28자 이내 완결 체언형 핵심 장점 1", "axis": "yield|tenant|location|scarcity|building|value", "provenance": "memo|public|derived_band", "benefitNote": "왜 매수자가 반응하는지 1줄 해설" },
        { "text": "28자 이내 핵심 장점 2 (다른 축)", "axis": "...", "provenance": "...", "benefitNote": "..." },
        { "text": "28자 이내 핵심 장점 3 (다른 축)", "axis": "...", "provenance": "...", "benefitNote": "..." }
      ],
      "reservePoints": [
        { "text": "28자 이내 교체용 예비 장점 1", "axis": "...", "provenance": "..." },
        { "text": "28자 이내 교체용 예비 장점 2", "axis": "...", "provenance": "..." },
        { "text": "28자 이내 교체용 예비 장점 3", "axis": "...", "provenance": "..." }
      ],
      "hardNegativePoints": [
        { "badText": "실제 LLM이 흔히 뱉는 나쁜 워딩 예", "defectCategory": "bare_spec|blind_leak|conditional_yield_spin|tense_distortion|ai_jargon_or_cliche|ungrounded_claim|dev_site_temp_rent|low_yield_exposure", "whyBrokersReject": "현업 중개인이 즉시 탈락시키는 이유" }
      ],
      "expertRationale": "이 매물의 핵심 소구 전략"
    }
  ],
  "publicListings": [
    {
      "listingId": "PUB-01",
      "sourceUrl": "웹 검색으로 확인한 공개 매물/기사 URL",
      "priceTier": "50_100_eok | 100_250_eok | 250_500_eok",
      "posture": "income | owner_occupied | value_add",
      "region": "구·동 단위 블라인드 지역명 (번지 제외, 예: 강남구 역삼동)",
      "use": "근린생활시설 | 업무시설 | 사옥형 빌딩 | 신축부지 | 메디컬빌딩",
      "areaBand": "블라인드 면적 구간 (예: 연면적 300평 이상 400평 미만)",
      "priceBand": "블라인드 가격대 (예: 120억대, 250억대)",
      "edgeTags": ["corner", "double_station", "medical_anchor"],
      "rawPublicSummary": "번지·고유건물명·연락처·상호를 제거한 공개 매물 원천 팩트 요약 (모든 수치 근거 포함)",
      "verifiedPublicFacts": { "subwayWalkMinutes": 4, "zoning": "제3종일반주거지역" },
      "goldHeadline": "24자 이내 완결 체언형 대표 제목",
      "goldTop3Points": [
        { "text": "28자 이내 장점 1", "axis": "location", "provenance": "memo" },
        { "text": "28자 이내 장점 2", "axis": "yield", "provenance": "derived_band" },
        { "text": "28자 이내 장점 3", "axis": "building", "provenance": "memo" }
      ],
      "reservePoints": [
        { "text": "28자 이내 예비 장점 1", "axis": "scarcity", "provenance": "memo" },
        { "text": "28자 이내 예비 장점 2", "axis": "value", "provenance": "memo" },
        { "text": "28자 이내 예비 장점 3", "axis": "tenant", "provenance": "memo" }
      ],
      "hardNegativePoints": [
        { "badText": "이 매물에서 피해야 할 나쁜 문구", "defectCategory": "bare_spec", "whyBrokersReject": "탈락 사유" }
      ],
      "expertRationale": "공개 실매물 선정 및 카피 구성 근거"
    }
  ],
  "featureToBenefitPatterns": [
    {
      "posture": "income | owner_occupied | value_add | all",
      "rawFeatureExample": "원문 스펙 예 (예: 지하1층~지상5층, 자주식 주차 24대, 전체 명도 예정)",
      "badCopyExample": "나쁜 복붙 예 (예: B1~5F 근생 빌딩 / 마곡동 인근)",
      "goodBenefitCopy": "28자 이내 매수자 실익 문구 (예: 전층 단독 입주 협의, 자주식 주차 20대 이상)",
      "rationale": "변환 원리"
    }
  ],
  "rubricRefinements": [
    {
      "axisId": "A1_BUYER_BENEFIT | A2_SIGNAL_PRIORITIZATION | A3_BROKER_CRAFT_CONCISION | A4_AXIS_DIVERSITY_NON_REDUNDANCY | A5_CONDITION_TENSE_HONESTY",
      "recommendedWeight": 25,
      "score1Anchor": "1점 행동 기준 앵커",
      "score3Anchor": "3점 행동 기준 앵커",
      "score5Anchor": "5점 행동 기준 앵커",
      "biasWarning": "심판 LLM 채점 시 주의할 편향"
    }
  ],
  "scoringAlgorithmNotes": {
    "judgeArchitectureKo": "2단 비보상(Stage 1 Hard-Gate + Stage 2 BARS/Pairwise) 채점 알고리즘 설계",
    "biasMitigationTactics": ["편향 제거 기법 1", "편향 제거 기법 2"],
    "humanCalibrationFormulaKo": "현업 중개인 블라인드 판정(n>=20)과의 상관 보정 수식·절차"
  },
  "proposedHardGateRules": [
    {
      "ruleId": "HG-NEW-01",
      "titleKo": "신규 결정론 실격 규칙명",
      "regexSource": "자바스크립트 정규식 문자열",
      "regexFlags": "u",
      "targetSlot": "headline | point | both",
      "rationale": "도입 근거",
      "mustBlockExamples": ["차단해야 할 나쁜 문구"],
      "mustAllowExamples": ["오탐 없이 통과해야 할 좋은 문구"]
    }
  ]
}`;

function buildProviderPrompt(params: {
  provider: 'claude' | 'chatgpt' | 'gemini';
  roleTitle: string;
  missionBullets: string[];
  publicListingTargetCount: string;
}): string {
  return `# [CREDEAL 프론티어 3-LLM 자문 의뢰] 50억~500억 중소형 빌딩 블라인드 딜카드 모범 레퍼런스 DB & 인간 전문가 수준 채점 루브릭·알고리즘 설계

- **자문 대상 모델**: \`${params.provider.toUpperCase()}\` (**반드시 Web Search / Deep Research 기능을 켜고 수행하십시오**)
- **부여 역할**: **${params.roleTitle}**
- **첨부 파일**:
  1. \`01-dealcard-seeds-and-baseline.json\` (무균 가명화된 50억~500억 MECE 시드 매물 12건 + 현행 파서 베이스라인 출력 + 5축 BARS 루브릭 초안)
  2. \`02-dealcard-pipeline-whitebox.md\` (크리딜 불변 도메인 헌법 v1.1 + 한국 CRE 3/3 편집 표준 + 실제 운영 TypeScript 프롬프트·추출·후처리 코드)

---

## 1. 배경 및 해결하려는 핵심 문제

크리딜(CRE DealCard)은 상업용 빌딩 중개인이 비정형 카톡 매물 메모를 넣으면 **1차 매수자에게 카톡으로 보내는 블라인드 딜카드(한 줄 제목 ≤24자 + 핵심 장점 3줄 각 ≤28자 + 교체용 예비 후보 3~5줄)**를 생성합니다.

최근 현업 중개인 실사용 테스트에서 다음 피드백이 확인되었습니다:
- *"장점이 장점 같지 않고 단순 스펙('B1~5F 근생 빌딩', 'OO동 인근', '빌딩 매각') 나열에 그치거나 워딩이 현업 중개인 마음에 들지 않는다."*
- 현행 파이프라인은 금지어·블라인드·글자수 같은 **방어용 결정론 게이트**는 촘촘하지만, **"50억~500억 빌딩 매수자가 보고 즉시 상세 IM을 요청하게 만드는 현업 최고 수준의 모범 레퍼런스 DB"**와 **"인간 베테랑 중개인 눈높이로 카피 품질을 채점·비교하는 루브릭 알고리즘"**이 구축되어 있지 않습니다.

---

## 2. 절대 불가침 도메인 헌법 (위반 시 0점 실격)

모든 모범 딜카드(\`goldHeadline\`, \`goldTop3Points\`, \`reservePoints\`)는 반드시 아래 헌법을 100% 통과해야 합니다:
1. **헌법 §1 완전 블라인드**: 지번·도로명 번지·고유 건물명·소유주 연락처·프랜차이즈/임차인 상호(스타벅스 등 → 업종 일반화)·매도자 사정('자금난·급처분' → '시세 대비 합리적 매입 단가' 등 중화)·정밀 매매가/정밀 월세/정밀 주차대수(5대 이상은 '10대 이상', '20대 이상' 구간화, 월세는 '1,500만원대' 구간화, 연도는 '2020년대 리모델링' 구간화) 노출 절대 금지.
2. **헌법 §2 수익률 정직성**: 허용 명칭은 \`총수익률\` · \`실투자 수익률\` · \`렌트프리 반영 수익률\`뿐('연 순수익률'·주식용어 '배당' 금지). 조건부 수익률('만실 시 기대수익률 6%')을 제목에 확정처럼('연 6% 근생') 쓰는 행위 절대 금지. 현행 \`<3.5%\` 저수익 수치는 딜카드 장점에 노출하지 않고 입지·도로·용도지역·사옥/신축 가치로 피벗.
3. **헌법 §3·D2 무근거 창작 금지**: \`0.xx억\` 금지(만 원 단위 표기), 천 단위 쉼표 필수. 원천 팩트(\`sterileBrokerMemo\` / \`rawPublicSummary\` + \`verifiedPublicFacts\`)에 없는 숫자·역명·시설(승강기·자주식 주차·코너·대로변·간판 노출·통창) 창작 절대 금지. 신축부지(\`value_add\`)에서 기존 구옥의 단기 임시 월세나 대지 평당가 노출 금지.
4. **글자 예산 & 완결 체언형**: \`goldHeadline\` 공백 포함 **24자 이내**(권장 15~21자), \`goldTop3Points\` 및 \`reservePoints\` 각 공백 포함 **28자 이내**(권장 14~24자). \`~습니다/~해요\` 문장형, 조사·관형어 끝맺음, 말줄임표(\`…\`), 음절 절단 절대 금지.

---

## 3. 귀하(${params.provider.toUpperCase()})의 전담 과업

${params.missionBullets.map((b, i) => `${i + 1}. ${b}`).join('\n')}
- 온라인 공개 실매물 발굴 목표 건수: **${params.publicListingTargetCount}** (반드시 한국 50억~500억대 중소형 빌딩·사옥·신축부지 공개 매물 정보를 웹 검색으로 조사한 뒤, \`rawPublicSummary\` 작성 시 번지·건물명·연락처·상호는 블라인드 정화하고 면적·층수·역도보·도로·용도지역·임대료/명도 팩트는 정확히 보존하십시오.)

---

## 4. 필수 출력 형식 (Markdown 심층 보고서 + 완결 JSON 코드블록)

1. 먼저 **한국어 심층 분석 및 설계 보고서**를 작성하십시오 (현행 파이프라인 진단, Feature→Benefit 변환 원칙, 2단 채점 루브릭·편향 제어 수식/알고리즘 해설).
2. 보고서 마지막에 반드시 아래 **\`${DEALCARD_REF_COUNCIL_SCHEMA_VERSION}\` JSON 객체 1개**를 \`\`\`json ... \`\`\` 코드펜스 안에 **생략(\`...\`) 없이 완결된 유효 JSON**으로 출력하십시오. 인제스터 스크립트(\`npm run qa:dealcard:ref-ingest\`)가 이 JSON을 자동 파싱해 헌법 게이트 검증 후 모범 레퍼런스 DB로 병합합니다.

\`\`\`json
${UNIFIED_OUTPUT_JSON_SCHEMA_DOC}
\`\`\`
`;
}

async function main(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(PROMPTS_DIR, { recursive: true });
  fs.mkdirSync(RESPONSES_DIR, { recursive: true });

  // 각 시드에 대해 현행 결정론 파서 베이스라인 및 2단 루브릭 점수를 함께 산출해 비교 기준선 제공
  const seedsWithBaseline = STERILE_DEALCARD_SEEDS_12.map((seed) => {
    const parsedCard4 = parseMemoIntoCard4(seed.sterileBrokerMemo);
    const extractedFacts = extractMemoStructuredFacts(seed.sterileBrokerMemo);
    const factContext = [
      seed.regionBlind,
      seed.useLabel,
      seed.areaBand,
      seed.priceBand,
      seed.sterileBrokerMemo,
      formatVerifiedPublicFactsContext(seed.verifiedPublicFacts),
    ].join(' ');
    const baselineScore = evaluateDealCardWithRubric({
      headline: parsedCard4.headline || '',
      points: parsedCard4.points,
      posture: seed.posture,
      region: seed.regionBlind,
      use: seed.useLabel,
      factContext,
    });

    return {
      ...seed,
      currentDeterministicBaseline: {
        parsedPosture: parsedCard4.posture,
        headline: parsedCard4.headline,
        points: parsedCard4.points,
        extractedStructuredFacts: extractedFacts,
        rubricScorecard: baselineScore,
      },
    };
  });

  const evidencePayload = {
    schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    targetMarketSegment: '한국 50억~500억 중소형 상업용 빌딩(임대수익형 · 사옥형 · 신축/밸류애드)',
    charBudgets: {
      headlineMaxChars: 24,
      headlineSweetSpotChars: '15~21',
      pointMaxChars: 28,
      pointSweetSpotChars: '14~24',
      topPointsCount: 3,
      totalCandidatesTarget: '6~8 (Top 3 + Reserve 3~5)',
    },
    defaultRubric5Axes100: DEFAULT_DEALCARD_RUBRIC_5AXES,
    sterileSeeds12: seedsWithBaseline,
  };

  const evidenceJsonStr = sterilizeTextForExternalEgress(JSON.stringify(evidencePayload, null, 2));
  const whiteboxMdStr = buildPipelineWhiteboxMarkdown();

  const claudePromptStr = sterilizeTextForExternalEgress(
    buildProviderPrompt({
      provider: 'claude',
      roleTitle: '20년 경력 한국 50억~500억 빌딩 매각 수석 카피라이터 & PB 에디터',
      publicListingTargetCount: '8~10건 (50~100억 / 100~250억 / 250~500억 고르게 분산)',
      missionBullets: [
        '**시드 12건(`SEED-01`~`SEED-12`) 전수 마스터피스 리라이팅**: 첨부된 현행 베이스라인의 아쉬운 어감·우선순위를 해부하고, 현업 빌딩 매수자가 카톡에서 읽자마자 반응하는 `goldHeadline` + `goldTop3Points` + `reservePoints(3~4개)` + `hardNegativePoints(실제 빠지기 쉬운 나쁜 워딩 2~3개와 탈락 사유)`를 완성하십시오.',
        '**Feature → Buyer Benefit 변환 패턴북(`featureToBenefitPatterns`) 15선 이상 구축**: 단순 물리 스펙(층수, 도로폭, 용도지역, 명도 시점, 조건부 수익률, 다층 임대, 매도자 사정)을 번역투·과장 없이 담백한 한국 현업 중개 언어로 바꾸는 정밀 대조 사전을 설계하십시오.',
        '**어감·매력도 BARS 루브릭 정교화**: `A1_BUYER_BENEFIT`와 `A3_BROKER_CRAFT_CONCISION`을 중심으로 1점/3점/5점의 칼같은 행동 기준 앵커와 AI 냄새 판별 기준을 제시하십시오.',
      ],
    }),
  );

  const chatgptPromptStr = sterilizeTextForExternalEgress(
    buildProviderPrompt({
      provider: 'chatgpt',
      roleTitle: '인간 전문가 수준 채점 루브릭 & 하이브리드 LLM-as-a-Judge 알고리즘 수석 아키텍트',
      publicListingTargetCount: '6~8건 (엣지케이스·복합 임대·사옥/개발 중심)',
      missionBullets: [
        '**2단 비보상(Non-Compensatory) 채점 알고리즘 정밀 설계**: Stage 1 결정론 헌법 게이트(위반 시 0점 과락) + Stage 2 5축 100점 BARS 채점 + Pairwise 양방향 위치 스왑(`(A,B)` & `(B,A)`) 심판 아키텍처를 수식·의사코드·프롬프트 수준으로 완성하십시오.',
        '**LLM 심판 4대 편향(위치 편향 · 장문 선호 편향 · 과장 미사여구 편향 · 자기모델 선호 편향) 제거 및 인간 전문가(`n>=20`) 보정 프로토콜**: 현업 중개인 블라인드 쌍대비교 승률(Bradley-Terry / Spearman rank correlation)에 맞춰 5축 가중치를 보정하는 구체적 알고리즘을 `scoringAlgorithmNotes`에 기술하십시오.',
        '**오탐 0건 신규 결정론 Hard-Gate 정규식(`proposedHardGateRules`) 도출 & 시드 12건 전수 리라이팅**: 현재 `isDisqualifiedDealCardStrength`가 놓치는 비장점·AI 상투어·단순 스펙 패턴을 `mustBlockExamples` / `mustAllowExamples`와 함께 제안하고, `SEED-01`~`SEED-12` 전수 모범 답안을 작성하십시오.',
      ],
    }),
  );

  const geminiPromptStr = sterilizeTextForExternalEgress(
    buildProviderPrompt({
      provider: 'gemini',
      roleTitle: '웹 검색 기반 한국 50억~500억 실매물 리서처 & 강남·여의도·성수·마포 수석 빌딩 중개팀장',
      publicListingTargetCount: '15~20건 (필수 핵심 과업: 권역·가격대·포스처 MECE 실전 매물 확보)',
      missionBullets: [
        '**Google 웹 검색 기반 50억~500억 실존 공개 매물 15~20건 발굴(`publicListings`)**: 한국 상업용 빌딩 공개 매물 정보·중개법인 매물 브리핑·경제지(집코노미·땅집고·매경 등) 빌딩 매물 코너를 검색해 ① 가격대(`50~100억` 6건+, `100~250억` 6건+, `250~500억` 4건+) ② 포스처(`income`, `owner_occupied`, `value_add`) ③ 핵심 권역(강남·서초, 마포·홍대, 성수, 여의도·영등포·당산, 도심 종로·중구, 분당·판교·경기 남부)이 고르게 분포된 실전 레퍼런스 세트를 구축하십시오.',
        '**시드 12건(`SEED-01`~`SEED-12`) 현장 중개팀장 실전 리라이팅**: VIP 매수 고객에게 카톡 첫 메시지로 보낼 때 클릭률과 문의 전환율이 가장 높은 실전 워딩으로 Top-3 및 예비 후보를 작성하십시오.',
        '**현업 중개인 즉시 탈락 체크리스트 도출**: 서교석 테스터 사례처럼 현업 중개인이 보자마자 "이건 장점이 아니다 / 중개인이 안 쓰는 말이다"라고 느끼는 현장 감점 패턴을 `hardNegativePoints`, `featureToBenefitPatterns`, `proposedHardGateRules`에 구체적으로 담아 주십시오.',
      ],
    }),
  );

  const readmeStr = `# CREDEAL 50억~500억 빌딩 딜카드 모범 레퍼런스 DB & 전문가 루브릭 3-LLM 자문 키트

## 1. 생성된 파일 구성
- \`01-dealcard-seeds-and-baseline.json\`: \`CC-05\` 무균 가명화된 50억~500억 MECE 시드 매물 12건 + 현행 파서 베이스라인 출력/점수 + 5축 100점 BARS 루브릭 기본 명세
- \`02-dealcard-pipeline-whitebox.md\`: 도메인 헌법 v1.1 + 한국 CRE 3/3 합의 표준 + 현행 딜카드 프롬프트·추출기·후처리 실제 TypeScript 코드
- \`CREDEAL-DealCard-Ref-Council-Kit.zip\`: 외부 LLM 채팅창 한 번에 첨부 가능한 통합 압축본
- \`ready-prompts/01-claude-prompt.md\`: **Claude (Opus / Extended Thinking + Web Search ON)** 전용 의뢰 프롬프트
- \`ready-prompts/02-chatgpt-prompt.md\`: **ChatGPT (Thinking / Deep Research + Web Search ON)** 전용 의뢰 프롬프트
- \`ready-prompts/03-gemini-prompt.md\`: **Gemini (Pro / Deep Research + Google Search ON)** 전용 의뢰 프롬프트
- \`responses/\`: 3개 LLM 응답 저장 폴더 (\`claude.md\`/\`claude.json\`, \`chatgpt.md\`/\`chatgpt.json\`, \`gemini.md\`/\`gemini.json\`)

## 2. 실행 절차 (3단계)
1. **외부 3대 LLM 의뢰**: 각 모델 채팅창에서 **웹 검색(Web Search / Deep Research)**을 켜고 \`01-dealcard-seeds-and-baseline.json\`과 \`02-dealcard-pipeline-whitebox.md\`(또는 ZIP 파일)를 첨부한 뒤, 각 모델용 \`ready-prompts/0X-*.md\` 전문을 붙여넣습니다.
2. **응답 저장**: 각 모델의 전체 응답(마크다운 + 마지막 \`\`\`json 코드블록 포함 그대로)을 \`.data/dealcard-ref-council/responses/\` 아래에 각각 \`claude.md\`, \`chatgpt.md\`, \`gemini.md\`(또는 \`.json\`)로 저장합니다.
3. **포용적 정합 인제스트 실행**:
   \`\`\`powershell
   npm run qa:dealcard:ref-ingest
   # 검수 완료 후 코드베이스 SSoT 레퍼런스 DB로 승격할 때:
   npx tsx scripts/qa/ingest-dealcard-ref-council.mts --promote-ssot
   \`\`\`
`;

  const responsesReadmeStr = `# 3대 프론티어 LLM 응답 투입 폴더

이 폴더(\`.data/dealcard-ref-council/responses/\`)에 아래 파일명으로 각 LLM의 응답 전문(Markdown + \`\`\`json 블록 포함 원문 또는 순수 JSON)을 저장한 뒤 \`npm run qa:dealcard:ref-ingest\`를 실행하세요.

- \`claude.md\` (또는 \`claude.json\`, \`claude.txt\`)
- \`chatgpt.md\` (또는 \`chatgpt.json\`, \`chatgpt.txt\`, \`openai.md\`)
- \`gemini.md\` (또는 \`gemini.json\`, \`gemini.txt\`)

1~2개 모델 응답만 먼저 도착한 상태에서도 부분 정합 미리보기가 가능합니다.
`;

  const filesToAuditAndWrite: Array<{ absPath: string; where: string; content: string }> = [
    {
      absPath: path.join(OUT_DIR, '01-dealcard-seeds-and-baseline.json'),
      where: '01-dealcard-seeds-and-baseline.json',
      content: evidenceJsonStr,
    },
    {
      absPath: path.join(OUT_DIR, '02-dealcard-pipeline-whitebox.md'),
      where: '02-dealcard-pipeline-whitebox.md',
      content: whiteboxMdStr,
    },
    {
      absPath: path.join(PROMPTS_DIR, '01-claude-prompt.md'),
      where: 'ready-prompts/01-claude-prompt.md',
      content: claudePromptStr,
    },
    {
      absPath: path.join(PROMPTS_DIR, '02-chatgpt-prompt.md'),
      where: 'ready-prompts/02-chatgpt-prompt.md',
      content: chatgptPromptStr,
    },
    {
      absPath: path.join(PROMPTS_DIR, '03-gemini-prompt.md'),
      where: 'ready-prompts/03-gemini-prompt.md',
      content: geminiPromptStr,
    },
    {
      absPath: path.join(OUT_DIR, 'README.md'),
      where: 'README.md',
      content: readmeStr,
    },
    {
      absPath: path.join(RESPONSES_DIR, 'README.md'),
      where: 'responses/README.md',
      content: responsesReadmeStr,
    },
  ];

  // CC-05 외부 반출 무균 감사 (1건이라도 검출 시 파일 쓰기 전 즉시 중단)
  const sterility = verifyDealCardCouncilSterility(
    filesToAuditAndWrite.map((f) => ({ where: f.where, text: f.content })),
  );
  if (!sterility.passed) {
    const preview = sterility.hits
      .slice(0, 10)
      .map((h) => `[${h.where}] ${h.kind}: "${h.sample}"`)
      .join('\n');
    throw new Error(`CC-05 EGRESS STERILITY AUDIT FAILED (${sterility.hits.length} hits):\n${preview}`);
  }

  for (const f of filesToAuditAndWrite) {
    fs.writeFileSync(f.absPath, f.content, 'utf8');
  }

  const zipPath = path.join(OUT_DIR, 'CREDEAL-DealCard-Ref-Council-Kit.zip');
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  try {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${path.join(OUT_DIR, '01-dealcard-seeds-and-baseline.json')}', '${path.join(OUT_DIR, '02-dealcard-pipeline-whitebox.md')}', '${path.join(OUT_DIR, 'README.md')}' -DestinationPath '${zipPath}' -Force`,
      ],
      { stdio: 'inherit' },
    );
  } catch (err) {
    console.warn('[WARN] ZIP 생성 생략:', err instanceof Error ? err.message : err);
  }

  const avgBaselineScore =
    Math.round(
      (seedsWithBaseline.reduce(
        (acc, s) => acc + s.currentDeterministicBaseline.rubricScorecard.effectiveTotal100,
        0,
      ) /
        seedsWithBaseline.length) *
        10,
    ) / 10;

  console.log('=== qa:dealcard:ref-kit COMPLETE (CC-05 Sterility Verified: 0 hits) ===');
  console.log(`Out Dir: ${OUT_DIR}`);
  console.log(`Seeds: ${seedsWithBaseline.length} (Deterministic Baseline Avg Rubric Score: ${avgBaselineScore}/100)`);
  for (const f of filesToAuditAndWrite) {
    const kb = (fs.statSync(f.absPath).size / 1024).toFixed(1);
    console.log(`  - ${path.relative(ROOT, f.absPath)} (${kb} KB)`);
  }
  if (fs.existsSync(zipPath)) {
    console.log(`  - ${path.relative(ROOT, zipPath)} (${(fs.statSync(zipPath).size / 1024).toFixed(1)} KB)`);
  }
}

main().catch((err) => {
  console.error('EXPORT_DEALCARD_REF_KIT_FAILED:', err);
  process.exit(1);
});
