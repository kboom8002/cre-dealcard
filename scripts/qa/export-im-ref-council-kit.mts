/**
 * @file scripts/qa/export-im-ref-council-kit.mts
 * @description 50억~500억 중소형 빌딩 제안서(IM) 카피(핵심 투자 포인트 3선 · DC→IM 격상 쌍 · 4대 슬라이드 해설)
 *              모범 레퍼런스 DB 구축 & 2단 비보상 채점 알고리즘 설계를 위한 3대 프론티어 LLM(Claude · ChatGPT · Gemini) 자문 키트 생성기.
 *
 * 실행:
 *   npm run qa:im:ref-kit
 *
 * 출력 (.data/im-ref-council/ — CC-05 무균 감사 100% 통과본만 기록):
 *   - 01-im-seeds-factsheets-and-baseline.json (무균 50억~500억 MECE 시드 15건 + 사전 연산 SSOT FactSheet + 현행 베이스라인 + 5축 BARS 기본안)
 *   - 02-im-copy-pipeline-whitebox.md          (도메인 헌법 v1.1 + IM 생성기·팩트시트·렉시콘·L0가드·스튜디오AI 실제 운영 코드)
 *   - ready-prompts/01-claude-prompt.md        (수석 IM 편집장: 설득 논거 위계·슬라이드 비동어반복·DC->IM 격상·시드15+공개매물 8~10건)
 *   - ready-prompts/02-chatgpt-prompt.md       (재무·법령 포렌식 심사관 & 채점 아키텍트: 2단 게이트+BARS+캘리브레이션 수식·시드15+공개매물 8~10건)
 *   - ready-prompts/03-gemini-prompt.md        (웹 검색 공개 50~500억 실매물 15~20건 리서처 & Web/PPTX 멀티채널 조판 밀도 최적화)
 *   - responses/README.md
 *   - README.md
 *   - CREDEAL-IM-Ref-Council-Kit.zip
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  DEALCARD_FORBIDDEN_EGRESS_NEEDLES,
} from '@/lib/qa/dealcard-ref-council';

(process.env as Record<string, string | undefined>).NODE_ENV ??= 'test';
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://offline-im-council.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'offline-im-council-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'offline-im-council-service-role-key';

const IM_COPY_REF_COUNCIL_SCHEMA_VERSION = 'cre-im-copy-ref-council/1.0' as const;

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, '.data', 'im-ref-council');
const PROMPTS_DIR = path.join(OUT_DIR, 'ready-prompts');
const RESPONSES_DIR = path.join(OUT_DIR, 'responses');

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

function readSterileCodeSlice(relPath: string, startLine = 1, maxLines = 250): string {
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

function buildImPipelineWhiteboxMarkdown(): string {
  const sections: Array<{ title: string; relPath: string; startLine: number; maxLines: number; lang?: string }> = [
    {
      title: '0. 크리딜 불변 도메인 헌법 v1.1 (.agents/rules/00-domain-constitution.md)',
      relPath: '.agents/rules/00-domain-constitution.md',
      startLine: 1,
      maxLines: 90,
      lang: 'markdown',
    },
    {
      title: '1. IM 핵심 투자 포인트 3선 생성기 (src/domain/building/mobile-im/im-points-generator.ts)',
      relPath: 'src/domain/building/mobile-im/im-points-generator.ts',
      startLine: 1,
      maxLines: 290,
    },
    {
      title: '2. 사전 연산 SSOT FactSheet & 검증·렉시콘 정제기 (src/domain/building/mobile-im/workspace-ai-enhancer.ts)',
      relPath: 'src/domain/building/mobile-im/workspace-ai-enhancer.ts',
      startLine: 225,
      maxLines: 260,
    },
    {
      title: '3. 동적 Few-Shot / RAG 조회 & 결정론 폴백 (src/domain/building/mobile-im/workspace-ai-enhancer.ts)',
      relPath: 'src/domain/building/mobile-im/workspace-ai-enhancer.ts',
      startLine: 615,
      maxLines: 240,
    },
    {
      title: '4. 4-Channel IM 금지어·표준 어휘 SSoT (src/domain/building/mobile-im/im-copy-lexicon-ssot.ts)',
      relPath: 'src/domain/building/mobile-im/im-copy-lexicon-ssot.ts',
      startLine: 1,
      maxLines: 160,
    },
    {
      title: '5. Basic IM Studio 실시간 L0 가드 (src/domain/building/mobile-im/studio-ai-l0-guard.ts)',
      relPath: 'src/domain/building/mobile-im/studio-ai-l0-guard.ts',
      startLine: 1,
      maxLines: 230,
    },
    {
      title: '6. Basic IM Studio 슬라이드별 AI 문구 다듬기 API (src/app/api/broker/basic-im-studio/[id]/ai-text/route.ts)',
      relPath: 'src/app/api/broker/basic-im-studio/[id]/ai-text/route.ts',
      startLine: 50,
      maxLines: 230,
    },
    {
      title: '7. 섹션별 프롬프트 레지스트리 (src/domain/building/mobile-im/cre-prompt-registry.ts)',
      relPath: 'src/domain/building/mobile-im/cre-prompt-registry.ts',
      startLine: 35,
      maxLines: 120,
    },
    {
      title: '8. 한국 CRE 에디토리얼 SSoT IM 하드블록 게이트 (src/domain/editorial/editorial-craft-gate.ts)',
      relPath: 'src/domain/editorial/editorial-craft-gate.ts',
      startLine: 920,
      maxLines: 120,
    },
  ];

  const out: string[] = [
    '# CREDEAL 제안서(IM — Web IM · PPTX Basic IM · Vector PDF) 카피 생성·검증 파이프라인 화이트박스',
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

const UNIFIED_IM_OUTPUT_JSON_SCHEMA_DOC = `{
  "schemaVersion": "${IM_COPY_REF_COUNCIL_SCHEMA_VERSION}",
  "provider": "claude | chatgpt | gemini",
  "modelLabel": "사용한 정확한 모델명",
  "executiveDiagnosisKo": "현행 IM 카피 파이프라인의 언더라이팅 설득력·슬라이드 중복·수치/법령 가드·채점 한계 진단 요약",
  "seedRewrites": [
    {
      "seedId": "IM-SEED-01 ~ IM-SEED-15 전수 포함",
      "goldInvestmentPoints3": [
        {
          "title": "공백 포함 10~26자 사실·장점 직결 소제목 (마침표·줄표 금지, 가운뎃점 ' · ' 허용)",
          "body": "공백 포함 42~95자(최대 110자) 완결 경어체 1~2문장 (~입니다/~습니다. title 숫자 첫머리 복창 금지)",
          "axis": "location_physical | lease_cashflow | valuation_land | occupancy_handover | development_far | risk_mitigation",
          "citedFactKeys": ["askingPriceManwon", "netYieldPct"]
        },
        { "title": "두 번째 핵심 투자 포인트 소제목 (다른 축)", "body": "...", "axis": "...", "citedFactKeys": [] },
        { "title": "세 번째 핵심 투자 포인트 소제목 (다른 축)", "body": "...", "axis": "...", "citedFactKeys": [] }
      ],
      "reserveInvestmentPoints": [
        { "title": "교체용 예비 투자 포인트 1", "body": "...", "axis": "..." },
        { "title": "교체용 예비 투자 포인트 2", "body": "...", "axis": "..." }
      ],
      "slideNarratives": {
        "location": "Slide 4 입지·교통 여건 해설 (2~3문장, 90~220자, Slide 2 문장 복붙 금지)",
        "land": "Slide 5 토지·용도지역 및 10개년 개별공시지가 추이 해설 (2~3문장, 90~220자)",
        "leaseYield": "Slide 6~7 렌트롤·실투자금·실투자 수익률(및 렌트프리 반영 시 수익률/전세 반환 조건) 해설 (2~3문장, 90~230자)",
        "compsClosing": "Slide 8~10 확정 30일(settled_30d) 인근 실거래 비교(표본 <5건 시 범위+건수 병기) 및 클로징 (2~3문장, 90~220자)"
      },
      "toneVariants": {
        "conservativeLead": "기관 투자심사역 공부 기반 보수 톤 대표 1~2문장",
        "aggressiveLead": "가치개선·임대차 재구조화 강조 톤 대표 1~2문장 (수익 보장 금칙어 절대 금지)"
      },
      "dcUpgradePrincipleKo": "페어링된 딜카드 블라인드 3줄을 정밀 IM 투자 포인트로 격상할 때 적용한 원칙 1줄",
      "hardNegativeClaims": [
        {
          "slot": "point_title | point_body | slide_narrative",
          "badText": "실제 LLM이 흔히 생성하는 부적격 IM 문장",
          "defectCategory": "constitution_yield_or_money | lot_or_blind_leak | ungrounded_number_or_brand | rentfree_or_jeonse_omission | legal_limit_overclaim | small_sample_median_violation | cross_slide_tautology | jargon_or_guarantee",
          "whyReviewersReject": "투자심사역·수석 중개팀장이 즉시 반려하는 이유"
        }
      ],
      "expertRationale": "이 매물의 핵심 언더라이팅 소구 전략"
    }
  ],
  "publicImListings": [
    {
      "listingId": "IM-PUB-01",
      "sourceUrl": "웹 검색으로 확인한 한국 50억~500억 실존 공개 매물/자문사 공개 리스트 URL",
      "priceTier": "50_100_eok | 100_250_eok | 250_500_eok",
      "posture": "income | owner_occupied | development",
      "disclosureMode": "detailed_a2",
      "region": "구·동 단위 지역명 (상세 번지 제거, 예: 강남구 역삼동)",
      "assetLabel": "근린생활시설 | 업무시설 | 사옥형 빌딩 | 신축부지 | 메디컬빌딩",
      "priceBand": "가격대 (예: 90억대, 180억대, 350억대)",
      "edgeTags": ["corner_boulevard", "anchor_medical", "far_headroom"],
      "rawPublicFactSummary": "상세 지번·연락처·비공개 고유건물명을 제거한 공개 매물 원천 팩트 요약 (인용한 모든 정밀 수치 포함 필수)",
      "factInput": {
        "askingPriceManwon": 1800000,
        "landAreaSqm": 464.8,
        "gfaSqm": 1912.2,
        "zoning": "제3종일반주거지역",
        "totalDepositManwon": 45000,
        "totalRentManwon": 4900,
        "parkingSpaces": 18,
        "elevators": 1,
        "nearbyStationText": "역삼역 도보 4분"
      },
      "goldInvestmentPoints3": [
        { "title": "10~26자 소제목 1", "body": "42~95자 완결 경어체 본문 1", "axis": "location_physical" },
        { "title": "10~26자 소제목 2", "body": "42~95자 완결 경어체 본문 2", "axis": "lease_cashflow" },
        { "title": "10~26자 소제목 3", "body": "42~95자 완결 경어체 본문 3", "axis": "valuation_land" }
      ],
      "reserveInvestmentPoints": [
        { "title": "예비 소제목 1", "body": "예비 본문 1", "axis": "risk_mitigation" }
      ],
      "slideNarratives": {
        "location": "Slide 4 해설",
        "land": "Slide 5 해설",
        "leaseYield": "Slide 6~7 해설",
        "compsClosing": "Slide 8~10 해설"
      },
      "hardNegativeClaims": [
        { "slot": "point_body", "badText": "피해야 할 문장", "defectCategory": "legal_limit_overclaim", "whyReviewersReject": "반려 사유" }
      ],
      "expertRationale": "공개 실매물 선정 및 IM 논거 설계 근거"
    }
  ],
  "imUpgradePatterns": [
    {
      "posture": "income | owner_occupied | development | all",
      "slot": "investment_point | dc_to_im_handoff | location | land | lease_yield | comps_closing",
      "rawFactOrTeaserExample": "딜카드 블라인드 문구 또는 원시 대장/렌트롤 팩트",
      "badImCopyExample": "흔한 저품질 IM 문장 (구간어 복붙·동어반복·과장·제약 누락)",
      "goodImCopyExample": "수석팀장급 모범 IM 문장",
      "rationale": "언더라이팅 관점 변환 공식"
    }
  ],
  "rubricRefinements": [
    {
      "axisId": "I1_UNDERWRITING_PERSUASION | I2_MULTI_SOURCE_SYNTHESIS | I3_INSTITUTIONAL_CRAFT_DENSITY | I4_CROSS_SLOT_NON_REDUNDANCY | I5_CONSTRAINT_RISK_HONESTY",
      "recommendedWeight": 25,
      "score1Anchor": "1점 행동 앵커",
      "score3Anchor": "3점 행동 앵커",
      "score5Anchor": "5점 행동 앵커",
      "biasWarning": "심판 LLM 편향 주의점 및 억제법"
    }
  ],
  "scoringAlgorithmNotes": {
    "judgeArchitectureKo": "다중 슬롯(투자포인트 3선 + 슬라이드 해설 4종) 2단 비보상 게이트 + BARS + 위치 스왑 쌍대비교 아키텍처",
    "biasMitigationTactics": ["장문 편향 차단", "제약 누락 상한 캡", "슬라이드 간 동어반복 감점", "원천 충돌 HOLD 분리"],
    "humanCalibrationFormulaKo": "기관 심사역·수석 중개팀장 패널 블라인드 판정과의 통계 보정 수식 및 프로덕션 승격 기준"
  },
  "proposedHardGateRules": [
    {
      "ruleId": "IM-HG-NEW-01",
      "titleKo": "신규 IM 결정론 실격 규칙명",
      "regexSource": "정규식 패턴 (ECMA/JS RegExp 호환)",
      "regexFlags": "u",
      "targetSlot": "headline | point | both",
      "rationale": "왜 Stage 1에서 비보상 0점 처리해야 하는지",
      "mustBlockExamples": ["차단 예시 1", "차단 예시 2"],
      "mustAllowExamples": ["통과 예시 1", "통과 예시 2"]
    }
  ]
}`;

const SHARED_DOMAIN_RULES_SUMMARY = `
## 절대 준수 도메인 헌법 v1.1 (제안서 IM 전용 핵심 경계)
1. **헌법 §1 (딜카드 vs IM 공개 경계 분리)**:
   - 딜카드는 불특정 1차 매수자용 블라인드 티저(\`~만원대\`, \`주차 10대 이상\`, 상호 비공개)였으나, **IM은 열람 승인 고객용 상세 언더라이팅 문서(Option A-2 기본 상세 공개)**입니다.
   - 따라서 \`detailed_a2\` 모드에서는 **정밀 매매가·정밀 면적·렌트롤 등재 임차인명·정확한 주차 대수·정밀 보증금/월세**를 써야 하며, 딜카드의 모호한 구간어(\`월 3,100만원대\`, \`주차 10대 이상\`)를 IM 본문에 남기면 감점/실격입니다.
   - 단, **① AI 서술문(투자 포인트 제목·본문, 슬라이드 해설) 안에서 상세 지번 숫자(예: \`OO-OO번지\`)는 절대 반복하지 말고 구·동·역명까지만 표기**하며, **② 소유주 연락처는 항상 차단**하고, **③ \`IM-SEED-15\` 같은 \`strict_blind\`(동까지만 비공개) 모드에서는 건물 고유명·임차 상호·특정 역명도 절대 노출하지 않습니다.**
2. **헌법 §2 (수익률 이름과 분모 단일화)**:
   - 본문에서 허용되는 수익률 명칭은 **\`실투자 수익률\`**(= 연 임대수입 ÷ (매매가 − 보증금))과 렌트프리 병기용 **\`렌트프리 반영 시 X%\`**(임대 미적용/전층 공실 시 **\`산출 대기\`**)뿐입니다.
   - \`연 순수익률\`, \`표면 수익률\`, \`명목 수익률\`, \`실수령 수익률\`, \`캡레이트\`, \`배당\`은 본문에서 금지합니다(\`총수익률\`은 재무 산식 표 전용).
3. **헌법 §3~§5 (금액·통계·빈칸 정직성)**:
   - \`0.xx억\` 금지(\`5,400만 원\`), 10억 원 이상 소수점 억 금지(\`91.9억 원\` 금지 → \`91억 9,000만 원\`), 천 단위 쉼표 필수.
   - **대지 평당가**와 **연면적 평당가**는 반드시 이름을 붙여 구분합니다.
   - 실거래 비교 기본 창은 **확정 30일(\`settled_30d\`)**이며, **표본 5건 미만 통계는 중앙값 단정을 금지하고 반드시 범위와 건수(예: \`1억 6,800만~2억 1,400만 원/평, 표본 3건\`)로만 표기**합니다. 최근 30일 수치는 \`잠정\` 꼬리표 병기만 허용합니다.
4. **숫자·상호 100% Grounding & 완결 경어체 종결(\`editorial-craft-gate\`)**:
   - 시드 또는 \`publicImListings\`의 \`factInput\` + \`rawPublicFactSummary\`에 명시되지 않은 숫자·만기일·브랜드 상호를 창작하면 자동 채점기(\`validateImGeneratedCopy\`)가 즉시 \`0점(실격)\` 처리합니다.
   - 모든 \`goldInvestmentPoints3[].body\`와 \`slideNarratives\` 문장은 반드시 표준 경어체(\`~입니다.\` / \`~습니다.\` / \`~합니다.\` / \`~됩니다.\`)로 완결하십시오(명사 토막 개조식, 등기부 상투어 \`포괄 승계\`·\`양면 접도 기반\`, 과장 단정 \`시세 하방 지지\`·\`철거 부담 낮음\`·\`확인된 용적률\`은 \`editorial-craft-gate\`에서 하드 차단됩니다).
`;

function buildClaudePrompt(): string {
  return [
    '# [의뢰 1 — Claude Opus 전용] 한국 50억~500억 중소형 빌딩 제안서(IM) 수석 편집장 자문 & 모범 레퍼런스 DB · 루브릭 설계',
    '',
    '첨부된 두 파일(`01-im-seeds-factsheets-and-baseline.json`, `02-im-copy-pipeline-whitebox.md`)을 먼저 끝까지 읽고, **웹 검색(Web Search)**을 가동하여 한국 50억~500억 상업용 부동산 공개 실매물 리서치까지 수행한 뒤 응답해 주십시오.',
    '',
    '## 귀하의 전문 역할',
    '- 강남·여의도 대형 빌딩중개법인 및 투자자문사에서 20년간 50억~500억 중소형 빌딩 IM(Investment Memorandum)을 총괄 집필·감수한 **수석 IM 편집장**입니다.',
    '',
    '## 핵심 수행 과제 4가지',
    '1. **현행 IM 카피 파이프라인 화이트박스 정밀 진단**:',
    '   - `02-im-copy-pipeline-whitebox.md`의 실제 운영 코드와 `01-im-seeds-factsheets-and-baseline.json`의 15건 베이스라인 출력을 대조하여, 설득력을 떨어뜨리거나 슬라이드 간 동어반복·어휘 불일치·엣지케이스 오독을 유발하는 코드/프롬프트 결함을 구체적 파일·함수 단위로 짚어 주십시오.',
    '2. **무균 시드 15건(`IM-SEED-01` ~ `IM-SEED-15`) 전수 모범 IM 카피 집필**:',
    '   - 각 시드의 사전 연산 SSOT FactSheet와 `knownFailureTraps`를 완벽히 반영하여 `goldInvestmentPoints3`(소제목 10~26자 + 본문 42~95자 완결 경어체), `reserveInvestmentPoints`(2~3개), `slideNarratives`(`location` · `land` · `leaseYield` · `compsClosing` 4종, Slide 2와 문장 중복 0%), `toneVariants`(`conservativeLead` · `aggressiveLead`), `dcUpgradePrincipleKo`(딜카드 블라인드 3줄 → IM 정밀 문장 격상 원칙), `hardNegativeClaims`(2~3개)를 작성하십시오.',
    '3. **웹 검색 기반 한국 50억~500억 공개 실매물 8~10건 풀스펙 모범 IM 구축 (`publicImListings`) & 변환 패턴 20개 이상 (`imUpgradePatterns`)**:',
    '   - 온라인에 공개된 한국 50억~500억 빌딩·사옥·신축부지 실매물 8~10건을 웹 검색으로 조사해 상세 번지·연락처는 무균 제거하되, 공적 제원·임대 내역을 `factInput`과 `rawPublicFactSummary`에 정확히 기록하고 최고 수준의 모범 IM 카피 묶음을 작성하십시오.',
    '   - 특히 `딜카드 구간 문구 → IM 정밀 언더라이팅 문장 격상`, `렌트프리/전세/만기 집중의 품격 있는 정직 고지`, `슬라이드 간 역할 분담` 패턴을 `imUpgradePatterns`에 20개 이상 정리하십시오.',
    '4. **다중 슬롯 IM 채점 루브릭 정교화 및 신규 Hard-Gate 규칙 8~10개 제안**:',
    '   - `I1~I5` 5축 BARS 행동 앵커·편향 억제법과 `mustBlockExamples` / `mustAllowExamples`가 검증된 정규식 규칙을 제안하십시오.',
    SHARED_DOMAIN_RULES_SUMMARY,
    '## 출력 형식 (반드시 준수)',
    '1) 앞부분에 핵심 화이트박스 진단 및 편집 원칙 요약을 마크다운으로 작성하고,',
    '2) 마지막에 반드시 아래 스키마와 100% 일치하는 **단 하나의 `json` 코드블록**을 완결 출력하십시오 (`"provider": "claude"`).',
    '',
    '```json',
    UNIFIED_IM_OUTPUT_JSON_SCHEMA_DOC,
    '```',
  ].join('\n');
}

function buildChatGptPrompt(): string {
  return [
    '# [의뢰 2 — ChatGPT / GPT Thinking 전용] 50억~500억 빌딩 IM 재무·법령 포렌식 감사관 & 2단 비보상 채점·보정 알고리즘 수석 설계',
    '',
    '첨부된 두 파일(`01-im-seeds-factsheets-and-baseline.json`, `02-im-copy-pipeline-whitebox.md`)을 정밀 분석하고, **웹 검색(Web Search)**으로 한국 50억~500억 중소형 빌딩 실존 공개 매물을 조사한 뒤 응답해 주십시오.',
    '',
    '## 귀하의 전문 역할',
    '- 한국 상업용 부동산 투자심사위원회(IC) **재무·법령 포렌식 감사관**이자 LLM-as-a-Judge 평가·통계 보정(Psychometrics / Bradley-Terry / Rasch Calibration) **수석 아키텍트**입니다.',
    '',
    '## 핵심 수행 과제 4가지',
    '1. **코드·산술·법령 게이트 화이트박스 포렌식 감사**:',
    '   - `im-points-generator.ts`, `workspace-ai-enhancer.ts`, `im-copy-lexicon-ssot.ts`, `studio-ai-l0-guard.ts`, `ai-text/route.ts`에서 발생 가능한 산술 불일치, 렌트프리/전세/만기 파싱 사각지대, 법정 용적률·혼재 용도지역 과장, `표본 <5건` 실거래 통계 위반, 또는 오탐(False-Positive) 위험을 정밀 진단하십시오.',
    '2. **인간 심사역 수준의 다중 슬롯(Multi-Slot Bundle) 2단 비보상 채점 & 인간 보정(Calibration) 수식 설계**:',
    '   - 단일 문장이 아니라 `[핵심 투자포인트 3선 + 슬라이드 해설 4종]` 묶음 전체의 내적 정합성과 비중복 효용을 평가하는 Stage 1(`PASS` / `FAIL` / `HOLD_FACT_CONFLICT` 분리) × Stage 2(5축 BARS + 양방향 위치 스왑 쌍대비교) 수식, 편향 제거 프로토콜, 그리고 현업 심사역·수석 중개인 블라인드 패널($N$ 매물 $\\times K$ 평가자) 데이터에 적합하는 통계 보정 수식 및 프로덕션 승격 임계치를 설계하십시오.',
    '3. **무균 시드 15건(`IM-SEED-01` ~ `IM-SEED-15`) 전수 모범 IM 카피 + 웹 검색 공개 실매물 8~10건 (`publicImListings`)**:',
    '   - 특히 용도지역 혼재, 렌트프리/전세 혼합, 저수익 코어 빌딩, 모집 임대료 vs 확정 계약 임대료 구분, `표본 <5건` 실거래 비교 등 경계 조건이 살아 있는 공개 50억~500억 실매물 8~10건을 웹 검색으로 발굴해 무균 수록하십시오.',
    '4. **오탐 0건 결정론 Hard-Gate 정규식 8~12개 제안 (`proposedHardGateRules`)**:',
    '   - 모든 정규식은 귀하가 작성한 모범 레퍼런스에 오탐 0건이어야 하며 `mustBlockExamples` / `mustAllowExamples`를 포함해야 합니다.',
    SHARED_DOMAIN_RULES_SUMMARY,
    '## 출력 형식 (반드시 준수)',
    '1) 앞부분에 화이트박스 포렌식 진단 및 2단 채점·보정 수식 설계서를 마크다운으로 서술하고,',
    '2) 마지막에 반드시 아래 스키마와 100% 일치하는 **단 하나의 `json` 코드블록**을 완결 출력하십시오 (`"provider": "chatgpt"`).',
    '',
    '```json',
    UNIFIED_IM_OUTPUT_JSON_SCHEMA_DOC,
    '```',
  ].join('\n');
}

function buildGeminiPrompt(): string {
  return [
    '# [의뢰 3 — Gemini Pro 전용] 웹 검색 기반 한국 50억~500억 공개 실매물 15~20건 풀스펙 IM 구축 & 멀티채널(Web IM · PPTX) 조판 밀도 설계',
    '',
    '첨부된 두 파일(`01-im-seeds-factsheets-and-baseline.json`, `02-im-copy-pipeline-whitebox.md`)을 정밀 검토하고, **Google 웹 검색**을 적극 활용하여 한국 50억~500억 중소형 빌딩 공개 실매물 대규모 레퍼런스 확장과 채점 고도화를 수행해 주십시오.',
    '',
    '## 귀하의 전문 역할',
    '- 강남(GBD)·여의도(YBD)·도심(CBD)·성수·마포·분당 6대 권역 빌딩 매각 현장을 총괄하는 **수석 빌딩 중개디렉터**이자 모바일 Web IM 및 16:9 PPTX 슬라이드(A02/A04/A05/A07) **에디토리얼 조판 전문가**입니다.',
    '',
    '## 핵심 수행 과제 4가지',
    '1. **현행 IM 파이프라인 화이트박스 진단 & Web/PPTX 조판 밀도 기준 수립**:',
    '   - 모바일 Web IM(390px 표준 17px / 아주 크게 21px)과 16:9 PPTX 요약 카드(A02)·콜아웃 박스에서 줄넘김 깨짐이나 말줄임 없이 한눈에 읽히는 최적 글자 예산 스윗스팟 및 현행 코드 개선점을 도출하십시오.',
    '2. **무균 시드 15건(`IM-SEED-01` ~ `IM-SEED-15`) 전수 모범 IM 카피 집필**:',
    '   - 15건 시드 전체에 대해 `goldInvestmentPoints3`, `reserveInvestmentPoints`, `slideNarratives` 4종, `toneVariants`, `dcUpgradePrincipleKo`, `hardNegativeClaims`를 빠짐없이 작성하십시오.',
    '3. **웹 검색 기반 한국 50억~500억 실존 공개 매물 15~20건 풀스펙 모범 IM 구축 (`publicImListings`)**:',
    '   - 가격대(`50~100억` · `100~250억` · `250~500억`), 포스처(`income` · `owner_occupied` · `development`), 6대 핵심 권역에 균형 배치된 실존 공개 매물 15~20건을 웹 검색으로 발굴하십시오.',
    '   - 상세 번지·연락처·비공개 고유건물명은 무균 제거하되, `factInput`과 `rawPublicFactSummary`에 인용 수치를 빠짐없이 담아 자동 숫자 검증기(`validateImGeneratedCopy`)를 100% 통과하도록 작성하십시오.',
    '4. **실익 격상 패턴 (`imUpgradePatterns`) 10개 이상 + 5축 BARS 루브릭 & 신규 Hard-Gate 정규식 8개 이상 제안**:',
    '   - 현업 팀장의 반려 기준을 정규식과 2단 채점 아키텍처로 정교화하십시오.',
    SHARED_DOMAIN_RULES_SUMMARY,
    '## 출력 형식 (반드시 준수)',
    '1) 앞부분에 파이프라인 진단·6대 권역 공개 실매물 매트릭스·2단 채점 설계를 마크다운으로 정리하고,',
    '2) 마지막에 반드시 아래 스키마와 100% 일치하는 **단 하나의 `json` 코드블록**을 완결 출력하십시오 (`"provider": "gemini"`).',
    '',
    '```json',
    UNIFIED_IM_OUTPUT_JSON_SCHEMA_DOC,
    '```',
  ].join('\n');
}

async function main() {
  const {
    DEFAULT_IM_COPY_RUBRIC_5AXES,
    STERILE_IM_SEEDS_15,
    buildSeedDeterministicBaseline,
    verifyImCopyCouncilSterility,
  } = await import('@/lib/qa/im-copy-ref-council');

  fs.mkdirSync(PROMPTS_DIR, { recursive: true });
  fs.mkdirSync(RESPONSES_DIR, { recursive: true });

  const seedsWithBaseline = STERILE_IM_SEEDS_15.map((seed) => {
    const baseline = buildSeedDeterministicBaseline(seed);
    return {
      ...seed,
      precomputedFactSheet: {
        canonicalPosture: baseline.factSheet.canonicalPosture,
        goldenPriceBand: baseline.factSheet.goldenPriceBand,
        askingPriceEokText: baseline.factSheet.askingPriceEokText,
        netInvestmentEokText: baseline.factSheet.netInvestmentEokText,
        landAreaSqm: baseline.factSheet.landAreaSqm,
        landAreaPyeong: baseline.factSheet.landAreaPyeong,
        gfaSqm: baseline.factSheet.gfaSqm,
        gfaPyeong: baseline.factSheet.gfaPyeong,
        grossYieldPct: baseline.factSheet.grossYieldPct,
        netYieldPct: baseline.factSheet.netYieldPct,
        rentFreeAdjustedYieldPct: baseline.factSheet.rentFreeAdjustedYieldPct,
        landPricePerPyeongManwon: baseline.factSheet.landPricePerPyeongManwon,
        gfaPricePerPyeongManwon: baseline.factSheet.gfaPricePerPyeongManwon,
        officialLandCoveragePct: baseline.factSheet.officialLandCoveragePct,
        factSheetPromptBlock: baseline.factSheet.factSheetPromptBlock,
      },
      currentDeterministicBaseline: {
        investmentPoints3: baseline.baselinePoints,
        slideNarratives: baseline.baselineNarratives,
        rubricScorecard: baseline.scorecard,
      },
    };
  });

  const evidenceJsonStr = JSON.stringify(
    {
      schemaVersion: IM_COPY_REF_COUNCIL_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      targetPriceScope: '50억 ~ 500억 중소형 상업용 빌딩 IM (Web IM · PPTX Basic IM · Vector PDF)',
      defaultRubric5Axes: DEFAULT_IM_COPY_RUBRIC_5AXES,
      seeds15: seedsWithBaseline,
    },
    null,
    2,
  );

  const whiteboxMdStr = buildImPipelineWhiteboxMarkdown();
  const claudePromptStr = buildClaudePrompt();
  const chatgptPromptStr = buildChatGptPrompt();
  const geminiPromptStr = buildGeminiPrompt();

  const readmeStr = [
    '# CREDEAL 제안서(IM) 카피 3-LLM 모범 레퍼런스 DB & 2단 채점 루브릭 자문 키트',
    '',
    '## 1분 실행 절차 (웹 검색 ON 권장)',
    '1. 각 프론티어 LLM 웹앱(Claude Opus · ChatGPT Thinking · Gemini Pro)에 아래 두 파일을 첨부합니다:',
    '   - `01-im-seeds-factsheets-and-baseline.json` (무균 50억~500억 시드 15건 + 사전 연산 SSOT FactSheet + 현행 베이스라인)',
    '   - `02-im-copy-pipeline-whitebox.md` (도메인 헌법 v1.1 + 현행 IM 카피 파이프라인 실제 코드)',
    '2. 모델별 맞춤 프롬프트를 붙여넣고 실행합니다:',
    '   - Claude: `ready-prompts/01-claude-prompt.md`',
    '   - ChatGPT: `ready-prompts/02-chatgpt-prompt.md`',
    '   - Gemini: `ready-prompts/03-gemini-prompt.md`',
    '3. 각 모델의 응답(JSON 또는 마크다운 전체)을 `responses/claude.json`, `responses/chatgpt.json`, `responses/gemini.json`에 저장한 뒤 아래 명령으로 포용 정합 및 SSoT 승격을 실행합니다:',
    '```powershell',
    'npm run qa:im:ref-ingest',
    'npx tsx --tsconfig tsconfig.json scripts/qa/ingest-im-ref-council.mts --promote-ssot',
    '```',
  ].join('\n');

  const responsesReadmeStr = [
    '# 3대 프론티어 LLM IM 자문 응답 저장 폴더',
    '',
    '- `claude.json` (또는 `claude.md`)',
    '- `chatgpt.json` (또는 `chatgpt.md`)',
    '- `gemini.json` (또는 `gemini.md`)',
    '',
    '저장 후 `npm run qa:im:ref-ingest`를 실행하면 Stage 1 헌법·산술·법령 게이트 검증과 3사 포용 정합이 자동 수행됩니다.',
  ].join('\n');

  const filesToAuditAndWrite = [
    {
      absPath: path.join(OUT_DIR, '01-im-seeds-factsheets-and-baseline.json'),
      where: '01-im-seeds-factsheets-and-baseline.json',
      content: evidenceJsonStr,
    },
    {
      absPath: path.join(OUT_DIR, '02-im-copy-pipeline-whitebox.md'),
      where: '02-im-copy-pipeline-whitebox.md',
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

  const sterility = verifyImCopyCouncilSterility(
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

  const zipPath = path.join(OUT_DIR, 'CREDEAL-IM-Ref-Council-Kit.zip');
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  try {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${path.join(OUT_DIR, '01-im-seeds-factsheets-and-baseline.json')}', '${path.join(OUT_DIR, '02-im-copy-pipeline-whitebox.md')}', '${path.join(OUT_DIR, 'README.md')}' -DestinationPath '${zipPath}' -Force`,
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

  console.log('=== qa:im:ref-kit COMPLETE (CC-05 Sterility Verified: 0 hits) ===');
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
  console.error('EXPORT_IM_REF_KIT_FAILED:', err);
  process.exit(1);
});
