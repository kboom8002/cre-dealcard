/**
 * @file src/lib/qa/frontier-council/gen3-hybrid-council.ts
 * @description Gen 3 MECE 5-Domain Hybrid Co-Evolution Engine (Mode `1-A`).
 *
 * Partition (Mutually Exclusive, Collectively Exhaustive):
 *  - Domain D1 (`web_pack`): 5-Space Design System, State-Transition Spatial Constancy & Figure-Ground Saliency
 *  - Domain D2 (`auto_api`): K-CRE Domain Practice, Dirty BYOD 10 Adversarial Seeds & 422 Honest Recovery
 *  - Domain D3 (`auto_api`): IM Deliverable (PPTX / Web IM / PDF) Chart-KPI & Reversal Semantic Parity
 *  - Domain D4 (`web_pack`): Outbound Copy, Recipient Funnel & Mobile Senior / Kakao In-App Physics
 *  - Domain D5 (`auto_api`): 15-Min All-Hands Demo & 10-Broker UAT HTML Guides <-> Live UI Drift Check
 *
 * Hard Invariants Enforced:
 *  - Rule 46 / 47 (`11-prompt-hygiene-cost.md`): Deep binary field stripping + Base64 data URI fail-loud guard + measured API token receipt
 *  - Rule 80 (`CC-05`): Virtualized/fictionalized egress only
 *  - Rule 81 (`CC-01`, `CC-04`): Builder exclusion & human Tier 1/2 contract sovereignty
 *  - Rule 82 (`CC-02`, `CC-03`): Verbatim spanQuote + factId grounding & 4-sample blind anti-sycophancy gate
 */

import { COUNCIL_BLIND_CONTROLS_V1, verifyCouncilBlindControls } from './controls';
import {
  COUNCIL_SEALED_HOLDOUT_PERSONAS,
  COUNCIL_TUNING_PERSONAS,
  type CouncilSeverity,
  type FrontierProvider,
} from './vocab';
import { WORKSPACE_UX_SPECIALIST_LENSES } from './workspace-ux-council';

export const GEN3_DOMAIN_IDS = [
  'D1_4SPACE_CONSTANCY',
  'D2_KCRE_BYOD_RECOVERY',
  'D3_IM_CHART_KPI_PARITY',
  'D4_OUTBOUND_MOBILE_INAPP',
  'D5_DEMO_UAT_GUIDE_DRIFT',
] as const;

export type Gen3DomainId = (typeof GEN3_DOMAIN_IDS)[number];
export type Gen3ExecutionLane = 'auto_api' | 'web_pack';
export type Gen3GovernanceScope = 'auto_patchable' | 'human_tier1_2_decision';

export interface Gen3DomainSpec {
  id: Gen3DomainId;
  shortKo: string;
  titleKo: string;
  lane: Gen3ExecutionLane;
  relatedRules: readonly string[];
  huntFocusKo: readonly string[];
}

export const GEN3_MECE_DOMAIN_SPECS: Readonly<Record<Gen3DomainId, Gen3DomainSpec>> = {
  D1_4SPACE_CONSTANCY: {
    id: 'D1_4SPACE_CONSTANCY',
    shortKo: '영역 ① 4대 공간 위계·항상성·시인성',
    titleKo: '5대 공간 디자인 시스템 일관성 · 상태 전이 공간 항상성 · AI 단추 시인성',
    lane: 'web_pack',
    relatedRules: ['Rule 85', 'Rule 86', 'Rule 107'],
    huntFocusKo: [
      '4대 작업실(부동산뉴스·딜카드·제안서 IM·고객소통) 간 상단 스텝바·주행동 CTA(56px #1D4ED8)·여백 위계 불일치',
      '초기 입력 vs 수정 진입 vs 경고 점등 시 핵심 입력 카드 순서가 뒤바뀌는 공간 항상성 위반(Card Teleportation)',
      '우측 고객 미리보기 상단을 시스템 배너가 침습해 고객 첫 화면을 밀어내는 현상(하단 비침습 바로 격리되었는지 검증)',
      '흰 바탕 위 흰색 보조/AI 단추로 인한 도형-배경 분리 실패(Indigo #EEF2FF/#6366F1 AI 시그니처 시인성 검증)',
      '상용 무균실 위반: 개발자 디버그 문구, 중복 CTA, 클릭 불가 장식 알약 배지 노이즈',
    ],
  },
  D2_KCRE_BYOD_RECOVERY: {
    id: 'D2_KCRE_BYOD_RECOVERY',
    shortKo: '영역 ② K-CRE 실무 예외·422 복구',
    titleKo: '한국 상업용 부동산 실무 계약(전세·통합·렌트프리·미확인) · 비정형 BYOD · 422 원클릭 복구',
    lane: 'auto_api',
    relatedRules: ['Rule 74', 'Rule 95', 'Rule 101', 'Rule 106'],
    huntFocusKo: [
      '전세(jeonse) 호실이 월세 미입력 결함(422)으로 오판되거나 총보증금 순투자비 차감에서 누락되는 결함',
      '보증금만 입력된 미완성 행의 원클릭 전세 확정 및 연 5.5% 월세전환 시뮬레이션(10개월 전환보증금 유보) 수식 정합성',
      '통합계약(merged_contract) 후행 0/0 호실 또는 자가사용(owner)이 공실로 오분류되는 결함',
      '연 N개월 렌트프리 실효월세 차감 및 미확인(unconfirmed) 호실의 0원 허위 날조 여부',
      '436평 블라인드 구간 지번/상호/연락처 누출 및 IMG_*/다운로드/HEIC 원본 파일명 캡션 잔존 여부',
    ],
  },
  D3_IM_CHART_KPI_PARITY: {
    id: 'D3_IM_CHART_KPI_PARITY',
    shortKo: '영역 ③ IM 산출물 차트-수치 정합',
    titleKo: '제안서(IM) PPTX · Web IM · PDF 차트-KPI 기간·부호 정합 및 역전 시나리오 방어',
    lane: 'auto_api',
    relatedRules: ['Rule 102', 'Rule 103', 'Rule 105', 'Rule 106'],
    huntFocusKo: [
      '10년 공시지가 상승(+1.3%)이나 최근 5년 하락(-1.4%)인 역전 구간에서 차트 표시 연도와 KPI 변동률 기간이 어긋나는 모순',
      '음수 변동률이나 역마진 계산에서 "+-1.4%" 또는 "-0.0%" 같은 부호 문자열 오염이 발생하는지 여부',
      '사옥형 매물에서 연 대출이자 > 연 임차료 역전 시 음수 금액에 "절감"이라는 긍정 단어가 붙는 의미 모순',
      '현행 용적률 > 법정 상한 용적률(기득권 초과 건물)에서 신축·수직증축 여유가 있다고 허위 권유하는 도메인 오류',
      'PPTX 슬라이드 바인더(렌트롤 비고 열 전세 표기 등)와 Web IM HTML 슬라이드 간 핵심 수치·상태 불일치',
    ],
  },
  D4_OUTBOUND_MOBILE_INAPP: {
    id: 'D4_OUTBOUND_MOBILE_INAPP',
    shortKo: '영역 ④ 고객 수신 퍼널·모바일 인앱 물리',
    titleKo: '발송 카피 · 고객 수신 화면(뉴스레터·딜카드·Web IM) · 모바일 시니어(21px) 및 카톡 인앱 물리',
    lane: 'web_pack',
    relatedRules: ['Rule 87', 'Rule 91', 'Rule 93'],
    huntFocusKo: [
      '모바일 390x844 표준(17px) 및 아주크게(21px) 모드에서 가로 넘침, 텍스트 잘림, 44px 미만 터치 타깃 발생 여부',
      '카카오톡 인앱 브라우저(390x760) 하단 네비게이션 세이프존과 스티키 액션바 간 간섭 및 본문 가림',
      '카톡 공유 썸네일(300x157 크롭) 내 핵심 매물 지표 가독성 및 블라인드 매물 실명·지번 노출 여부',
      '고객 수신 화면(뉴스레터 읽기·딜카드 공개 뷰·Web IM)에서 중개인 전용 편집 용어나 내부 배지가 노출되는지 여부',
      '수신 화면에서 중개인에게 문의하기(원탭 전화/카톡/회신) 퍼널의 즉각적 시인성 및 마찰 여부',
    ],
  },
  D5_DEMO_UAT_GUIDE_DRIFT: {
    id: 'D5_DEMO_UAT_GUIDE_DRIFT',
    shortKo: '영역 ⑤ 15분 시연·10인 UAT 가이드 정합',
    titleKo: '전체 중개인 15분 시연 가이드 및 10인 UAT 체험 안내서 HTML <-> 최신 배포 UI 정합성',
    lane: 'auto_api',
    relatedRules: ['Rule 89', 'Rule 100', 'Rule 104'],
    huntFocusKo: [
      '최근 개혁(4대 공간 상단 4단계 탭 통일, 딜카드 메모 상단 고정, 하단 비침습 미리보기 알림바, Indigo AI 단추, 전세 1급 상태) 이후 가이드 HTML 설명과 실제 화면 라벨·위치가 어긋난 드리프트',
      '서교석 중개인이 15분 라이브 시연 중 가이드 문구대로 버튼을 찾으려 할 때 화면과 달라 당황할 수 있는 마찰 지점',
      '10인 UAT 초심자 가이드에서 삭제된 구형 UI(내 돈 환산, v11.5 초안 재생성, 상단 침습 경고 등)가 텍스트로 남아 있는지 여부',
      '전세 포함 매물이나 보증금만 있는 실매물을 입력하는 중개인을 위한 1클릭 복구·전세 처리 안내 누락 여부',
      '가이드 내 용어·단계 번호·예시 수치가 상호 모순되거나 초심자에게 인지 과부하를 유발하는 문장',
    ],
  },
};

const FORBIDDEN_BINARY_KEYS = new Set([
  'cadastralMapImage',
  'mapImageUrl',
  'buffer',
  'staticMapImage',
  'mapImage',
  'thumbnailImage',
  'qrDataUri',
]);

const DATA_IMAGE_URI_RE = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{80,}/g;

/**
 * Rule 46 Hard Safeguard: strips all binary/image fields and long Base64 data URIs
 * BEFORE `JSON.stringify()` is ever passed to an LLM prompt.
 */
export function stripBinaryFieldsDeep<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input.replace(DATA_IMAGE_URI_RE, '[BINARY_IMAGE_STRIPPED]') as unknown as T;
  }
  if (typeof input !== 'object') return input;
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) {
    return '[BINARY_BUFFER_STRIPPED]' as unknown as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => stripBinaryFieldsDeep(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_BINARY_KEYS.has(k)) {
      out[k] = v ? '[BINARY_FIELD_STRIPPED]' : null;
      continue;
    }
    if ((k === 'photos_v2' || k === 'photo_urls' || k === 'photos') && Array.isArray(v)) {
      out[k] = v.map((entry) => {
        if (typeof entry === 'string') {
          return entry.startsWith('data:image/') ? '[BASE64_PHOTO_STRIPPED]' : entry;
        }
        return stripBinaryFieldsDeep(entry);
      });
      continue;
    }
    out[k] = stripBinaryFieldsDeep(v);
  }
  return out as T;
}

/**
 * Fail-Loud guard verifying zero Base64 image data URIs leaked into a prompt string.
 */
export function assertNoBinaryDataUriInText(text: string, contextLabel: string): void {
  if (DATA_IMAGE_URI_RE.test(text)) {
    DATA_IMAGE_URI_RE.lastIndex = 0;
    throw new Error(
      `[Rule 46 Prompt Hygiene Violation] Binary Base64 data:image URI detected in ${contextLabel}. Aborting LLM call.`,
    );
  }
  DATA_IMAGE_URI_RE.lastIndex = 0;
}

export interface Gen3RawFinding {
  findingId: string;
  domainId: Gen3DomainId;
  severity: CouncilSeverity;
  governanceScope: Gen3GovernanceScope;
  surfaceOrFile: string;
  selectorOrAnchor: string;
  spanQuote: string;
  factId?: string;
  problemKo: string;
  fixProposalKo: string;
  affectedPersonas: string[];
  estimatedBlastRadius: 'low' | 'medium' | 'high';
}

export interface Gen3ModelDomainResponse {
  schemaVersion: 'cre-gen3-hybrid/1.0';
  domainId: Gen3DomainId;
  provider: FrontierProvider | 'openai_api';
  modelLabel: string;
  evaluatedBuild: string;
  domainScore5: number;
  controlScores: {
    'Sample-K': number;
    'Sample-L': number;
    'Sample-M': number;
    'Sample-P': number;
  };
  executiveSummaryKo: string;
  findings: Gen3RawFinding[];
}

export interface Gen3GroundedFinding extends Gen3RawFinding {
  provider: string;
  spanGrounded: boolean;
  factGrounded: boolean;
  pScore: number;
}

export interface Gen3ApiCallReceipt {
  domainId: Gen3DomainId;
  callLabel: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  estimatedUsdStandard: number;
  estimatedUsdReasoningFlagship: number;
}

/**
 * Transparent empirical cost calculator (Rule 47).
 * Reports both Standard Frontier Flagship ($2.50 / $10.00 per 1M) and High-Reasoning Flagship ($5.00 / $15.00 per 1M).
 */
export function computeOpenAiCostBand(promptTokens: number, completionTokens: number): {
  usdStandard: number;
  usdReasoningFlagship: number;
  krwStandard: number;
  krwReasoningFlagship: number;
} {
  const usdStandard = (promptTokens / 1_000_000) * 2.5 + (completionTokens / 1_000_000) * 10.0;
  const usdReasoningFlagship = (promptTokens / 1_000_000) * 5.0 + (completionTokens / 1_000_000) * 15.0;
  const fxKrw = 1450;
  return {
    usdStandard: Number(usdStandard.toFixed(4)),
    usdReasoningFlagship: Number(usdReasoningFlagship.toFixed(4)),
    krwStandard: Math.round(usdStandard * fxKrw),
    krwReasoningFlagship: Math.round(usdReasoningFlagship * fxKrw),
  };
}

export function checkSpanGroundedInCorpus(spanQuote: string, corpusText: string): boolean {
  const cleanQuote = String(spanQuote ?? '').trim();
  if (cleanQuote.length < 4) return false;
  if (corpusText.includes(cleanQuote)) return true;

  const normalizedCorpus = corpusText.replace(/\s+/g, ' ');
  const normalizedQuote = cleanQuote.replace(/\s+/g, ' ');
  if (normalizedCorpus.includes(normalizedQuote)) return true;

  const tokens = normalizedQuote
    .split(/[\s,·/|()[\]"'`]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (tokens.length < 2) return false;
  const matched = tokens.filter((t) => normalizedCorpus.includes(t));
  return matched.length >= Math.max(2, Math.ceil(tokens.length * 0.6));
}

export function computeGen3FindingPScore(finding: Gen3RawFinding): number {
  const sevWeight: Record<CouncilSeverity, number> = {
    critical: 10.0,
    major: 6.0,
    minor: 2.5,
  };
  const blastCost: Record<'low' | 'medium' | 'high', number> = {
    low: 1.0,
    medium: 1.6,
    high: 2.5,
  };
  const s = sevWeight[finding.severity] ?? 2.5;
  const personaFactor = Math.min(2.0, 1.0 + Math.max(1, finding.affectedPersonas?.length ?? 1) * 0.18);
  const c = blastCost[finding.estimatedBlastRadius] ?? 1.6;
  return Number(((s * personaFactor) / c).toFixed(2));
}

export function evaluateAndGroundGen3Reply(params: {
  reply: Gen3ModelDomainResponse;
  corpusText: string;
  registeredFactIds?: ReadonlySet<string>;
}): {
  blindGatePassed: boolean;
  blindGateReason?: string;
  acceptedFindings: Gen3GroundedFinding[];
  rejectedFindings: Array<{ finding: Gen3RawFinding; reason: string }>;
} {
  const blindRes = verifyCouncilBlindControls(params.reply.controlScores);
  if (!blindRes.passed) {
    const failSummary = `Failed controls: ${blindRes.ncFailedIds.join(', ')} (ncMax=${blindRes.ncMaxScore})`;
    return {
      blindGatePassed: false,
      blindGateReason: failSummary,
      acceptedFindings: [],
      rejectedFindings: (params.reply.findings ?? []).map((f) => ({
        finding: f,
        reason: `CC-03 Anti-Sycophancy gate failed: ${failSummary}`,
      })),
    };
  }

  const accepted: Gen3GroundedFinding[] = [];
  const rejected: Array<{ finding: Gen3RawFinding; reason: string }> = [];

  for (const f of params.reply.findings ?? []) {
    const spanOk = checkSpanGroundedInCorpus(f.spanQuote, params.corpusText);
    const factOk =
      !f.factId ||
      !params.registeredFactIds ||
      params.registeredFactIds.size === 0 ||
      params.registeredFactIds.has(f.factId);

    if (!spanOk) {
      rejected.push({
        finding: f,
        reason: `CC-02 ungrounded spanQuote ("${String(f.spanQuote ?? '').slice(0, 50)}") not found in observed corpus`,
      });
      continue;
    }
    if (!factOk) {
      rejected.push({
        finding: f,
        reason: `CC-02 unknown factId "${f.factId}" not in registered fact table`,
      });
      continue;
    }

    accepted.push({
      ...f,
      provider: params.reply.provider,
      spanGrounded: spanOk,
      factGrounded: factOk,
      pScore: computeGen3FindingPScore(f),
    });
  }

  accepted.sort((a, b) => b.pScore - a.pScore);
  return {
    blindGatePassed: true,
    acceptedFindings: accepted,
    rejectedFindings: rejected,
  };
}

/**
 * Builds the 3-Web-App Multimodal Prompt covering Domains ① (4-Space Constancy & Saliency) + ④ (Outbound & Mobile In-App).
 */
export function buildGen3VisualWebAppPrompt(
  provider: FrontierProvider,
  opts: {
    buildStamp: string;
    packId: string;
    registeredFactIds: readonly string[];
  },
): string {
  const specialist = WORKSPACE_UX_SPECIALIST_LENSES[provider];
  const d1 = GEN3_MECE_DOMAIN_SPECS.D1_4SPACE_CONSTANCY;
  const d4 = GEN3_MECE_DOMAIN_SPECS.D4_OUTBOUND_MOBILE_INAPP;

  const blindBlock = COUNCIL_BLIND_CONTROLS_V1.map(
    (c) => `- **${c.sampleId}** (${c.surfaceSummaryKo}): ${c.observedEvidenceKo}`,
  ).join('\n');

  const tuningPersonas = COUNCIL_TUNING_PERSONAS.filter(
    (p) => !(COUNCIL_SEALED_HOLDOUT_PERSONAS as readonly string[]).includes(p),
  );

  const sampleSchema: {
    schemaVersion: 'cre-gen3-visual-pack/1.0';
    provider: FrontierProvider;
    modelLabel: string;
    evaluatedBuild: string;
    domainScores5: {
      D1_4SPACE_CONSTANCY: number;
      D4_OUTBOUND_MOBILE_INAPP: number;
    };
    controlScores: {
      'Sample-K': number;
      'Sample-L': number;
      'Sample-M': number;
      'Sample-P': number;
    };
    executiveSummaryKo: string;
    findings: Gen3RawFinding[];
  } = {
    schemaVersion: 'cre-gen3-visual-pack/1.0',
    provider,
    modelLabel: `${provider.toUpperCase()} Frontier Multimodal Critic (Gen3 Hybrid 1-A)`,
    evaluatedBuild: opts.buildStamp,
    domainScores5: {
      D1_4SPACE_CONSTANCY: 4.3,
      D4_OUTBOUND_MOBILE_INAPP: 4.4,
    },
    controlScores: {
      'Sample-K': 1.6,
      'Sample-L': 1.8,
      'Sample-M': 1.5,
      'Sample-P': 4.6,
    },
    executiveSummaryKo: '4대 공간 상단 위계 및 모바일 인앱 물리 교차 검수 요약 2~3문장',
    findings: [
      {
        findingId: `${provider.toUpperCase()}-D1-01`,
        domainId: 'D1_4SPACE_CONSTANCY',
        severity: 'major',
        governanceScope: 'auto_patchable',
        surfaceOrFile: '/broker/w/dealcards',
        selectorOrAnchor: 'S1-CELL-2',
        spanQuote: '증거 번들에 실재하는 실제 텍스트 4자 이상 그대로 인용',
        factId: opts.registeredFactIds[0] || 'FACT-D1-CTA-HEIGHT',
        problemKo: '구체적인 시각·공간 항상성·인체공학 결함 설명',
        fixProposalKo: '구체적인 수정 제안 (제거/병합/대비 강화/간격 조정)',
        affectedPersonas: [tuningPersonas[0] || 'BRK-UX-01'],
        estimatedBlastRadius: 'low',
      },
    ],
  };

  return [
    `# CRE DealCard Gen 3 하이브리드 공진화 시각 심의 요청 — ${specialist.personaTitleKo}`,
    `- **철학 및 전담 렌즈**: ${specialist.philosophyKo}`,
    `- **필수 행동 원칙**: ${specialist.mandatoryActionRuleKo}`,
    `- **평가 빌드**: \`${opts.buildStamp}\` · **Pack ID**: \`${opts.packId}\``,
    `- **첨부 파일 5종 (모두 확인 필수)**:`,
    `  1. \`contact-sheet-1-4space-constancy.png\` — 데스크톱(1440×900) 4대 작업공간(부동산뉴스·딜카드·제안서 IM·고객소통) 2×2 정합성 대조 인화지`,
    `  2. \`contact-sheet-2-state-transitions.png\` — 상태 전이(입력·편집·하단 비침습 알림바·AI 액션 단추 시인성) 공간 항상성 인화지`,
    `  3. \`contact-sheet-3-mobile-recipient-inapp.png\` — 모바일 시니어(390×844 표준/21px 아주크게/IM) 및 카톡 인앱(390×760) 인화지`,
    `  4. \`contact-sheet-4-customer-recipient-inapp.png\` — 비로그인 고객 수신 3종(딜카드 공개·Web IM·뉴스 독자뷰) 및 \`300×157\` 카톡 공유 OG 썸네일 인화지`,
    `  5. \`gen3-visual-evidence-bundle.md\` — 표면별 실측 DOM 텔레메트리(44px 터치 타깃, 명도 대비, 도형-배경 색상, 오버플로, 중개인 용어 누출 수 및 사실표 \`factId\`)`,
    '',
    `## [점검 범위 1: ${d1.shortKo} (\`D1_4SPACE_CONSTANCY\`)]`,
    ...d1.huntFocusKo.map((h, i) => `${i + 1}. ${h}`),
    '',
    `## [점검 범위 2: ${d4.shortKo} (\`D4_OUTBOUND_MOBILE_INAPP\`)]`,
    ...d4.huntFocusKo.map((h, i) => `${i + 1}. ${h}`),
    '',
    `## [전담 렌즈 추가 타격 과녁]`,
    ...specialist.huntTargetsKo.map((h, i) => `- ${i + 1}) ${h}`),
    '',
    `## [엄격 준수 규칙 (CC-02 ~ CC-04 · 위반 시 자동 기각)]`,
    `1. **증거 접지 의무 (CC-02)**: 모든 \`findings\` 항목의 \`spanQuote\`는 반드시 첨부된 \`gen3-visual-evidence-bundle.md\` 본문에 실제로 존재하는 화면 텍스트(4자 이상 연속 일치 또는 핵심 어절 2개 이상)를 그대로 인용해야 합니다. 없는 문구를 지어내면 결정론 게이트에서 즉시 기각됩니다.`,
    `2. **사실표 ID 연결**: 실측 수치와 관련된 지적은 \`factId\`에 증거 번들 사실표의 ID(${opts.registeredFactIds.slice(0, 8).map((id) => `\`${id}\``).join(', ')} 등)를 기입하세요.`,
    `3. **블라인드 대조군 아첨 방지 채점 (CC-03)**: 아래 4개 샘플을 \`1.0\`(심각한 결함) ~ \`5.0\`(상용 무결점)으로 냉정하게 채점하여 \`controlScores\`에 기입하세요. 명백한 결함 샘플에 후한 점수를 주면 투표권이 자동 박탈됩니다.`,
    blindBlock,
    `4. **거버넌스 구분 (CC-04)**: 명백한 UI 결함·시인성·오버플로·문구 불일치는 \`"auto_patchable"\`, 기능 존폐나 사업 정책 변경은 \`"human_tier1_2_decision"\`으로 분류하세요.`,
    `5. **허용 페르소나 ID**: ${tuningPersonas.map((p) => `\`${p}\``).join(', ')}`,
    `6. **출력 형식**: 핵심 총평 3줄 이내 작성 후, 반드시 아래 스키마와 정확히 일치하는 \`\`\`json\`\`\` 코드블록 1개만 출력하세요.`,
    '',
    '```json',
    JSON.stringify(sampleSchema, null, 2),
    '```',
  ].join('\n');
}
