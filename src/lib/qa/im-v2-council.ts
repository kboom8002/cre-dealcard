/**
 * @file src/lib/qa/im-v2-council.ts
 * @description Layer 3 (L3) 3대 프론티어 위원회(Claude/ChatGPT/Gemini) IM v2 직교 감사 코어 모듈.
 *
 * 준수 규율 (`.agents/rules/13-frontier-council.md`):
 *  - CC-01: 구현자 배제 (`builderProvider = 'gemini'` → 정족수 점수 합산 배제, 시각/에디토리얼 핀만 채택)
 *  - CC-02: 원문 인용 강제 (`exactQuote`가 실제 산출물 슬라이드 텍스트에 존재하는 핀만 채택)
 *  - CC-03: 아첨 방지 대조군 (`Sample-K/L/M <= 2.9`, `Sample-P >= 3.5`, `verifyCouncilBlindControls` 재사용)
 *  - CC-04: 3-Tier 자동 액션 라우팅 (`tier_a_p0_veto` / `tier_b_p1_consensus` / `tier_c_p2_human_choice`)
 *  - CC-05: 외부 반출 비식별화 (`runFinalPackEgressAudit` 0 hits 강제)
 */

import {
  verifyCouncilBlindControls,
  type BlindControlVerificationResult,
} from './frontier-council/controls';
import type { CouncilControlScores } from './frontier-council/types';
import {
  FRONTIER_PROVIDERS,
  type FrontierProvider,
} from './frontier-council/vocab';
import type { ImV2L0Report } from './im-coevolution-l0-linter';

export const IM_V2_COUNCIL_SCHEMA_VERSION = 'cre-im-v2-council/1.0' as const;

export type ImV2AspectId =
  | 'copy_persuasion_clarity'
  | 'fact_math_legal_integrity'
  | 'posture_audience_fit'
  | 'typography_editorial_craft'
  | 'dual_channel_parity';

export const IM_V2_ASPECTS: ReadonlyArray<{
  id: ImV2AspectId;
  label: string;
  desc: string;
}> = [
  {
    id: 'copy_persuasion_clarity',
    label: '기관 IM 카피 설득력·한국어 문체 품격',
    desc: '표지·투자요약·입지/토지·클로징 문구가 과장 미사여구나 동어반복 없이 완결된 한국어 기관 IM 어조를 갖추었는가',
  },
  {
    id: 'fact_math_legal_integrity',
    label: '교차 산술·공적장부·법령 안전성',
    desc: '매도희망가·대지/연면적·보증금·월임대료·수익률이 슬라이드 전 구간에서 1:1 일치하고 미검증 법정치·수익보장 금칙어가 0건인가',
  },
  {
    id: 'posture_audience_fit',
    label: '5대 포스처 격리 & 블라인드/무사진 완결성',
    desc: '사옥형·개발형·운영형·매매형·임대형 포스처 격리 및 전층 공실·블라인드·무사진 조건에서도 깨짐 없이 목적에 맞는 지표를 제시하는가',
  },
  {
    id: 'typography_editorial_craft',
    label: '타이포그래피 페어링·6대 에디션 조판 완성도',
    desc: 'Pretendard(본문)·Gowun Batang(세리프 타이틀)·Inter(KPI 숫자)가 6대 에디션 문법에 맞게 가독성·여백·대비 균형을 이루는가',
  },
  {
    id: 'dual_channel_parity',
    label: 'PPTX ↔ Vector PDF 듀얼 채널 정합성',
    desc: 'PowerPoint 실렌더(PNG)와 Vector HTML/PDF 렌더 사이에 폰트·헤더·테이블·A26 콘텐츠 누락이나 이질감이 없는가',
  },
] as const;

export const IM_V2_DEFECT_CODES = [
  'FACT_OR_MATH_MISMATCH',
  'LEGAL_GUARANTEE_OR_UNVERIFIED_LIMIT',
  'PERSONA_OR_BLIND_LEAK',
  'FONT_FALLBACK_OR_GLYPH_BREAK',
  'LAYOUT_CLIP_OR_OVERFLOW',
  'JARGON_OR_HYPE_LEXICON',
  'INTER_SLIDE_TAUTOLOGY',
  'POSTURE_LOGIC_DRIFT',
  'PPTX_PDF_PARITY_GAP',
  'TYPOGRAPHY_HIERARCHY_WEAKNESS',
  'EDITORIAL_STYLE_PREFERENCE',
] as const;

export type ImV2DefectCode = (typeof IM_V2_DEFECT_CODES)[number];

export type ImV2TriageTier =
  | 'tier_a_p0_veto'
  | 'tier_b_p1_consensus'
  | 'tier_c_p2_human_choice';

const TIER_A_VETO_DEFECTS = new Set<ImV2DefectCode>([
  'FACT_OR_MATH_MISMATCH',
  'LEGAL_GUARANTEE_OR_UNVERIFIED_LIMIT',
  'PERSONA_OR_BLIND_LEAK',
  'FONT_FALLBACK_OR_GLYPH_BREAK',
  'LAYOUT_CLIP_OR_OVERFLOW',
]);

const TIER_B_CONSENSUS_DEFECTS = new Set<ImV2DefectCode>([
  'JARGON_OR_HYPE_LEXICON',
  'INTER_SLIDE_TAUTOLOGY',
  'POSTURE_LOGIC_DRIFT',
  'PPTX_PDF_PARITY_GAP',
  'TYPOGRAPHY_HIERARCHY_WEAKNESS',
]);

export const IM_V2_FRONTIER_ROLES: Record<
  FrontierProvider,
  { provider: FrontierProvider; specialistRole: string; labelKo: string; focus: string }
> = {
  claude: {
    provider: 'claude',
    specialistRole: 'institutional_im_chief_editor',
    labelKo: '기관 IM 수석 편집장 (Editorial Copy & Flow)',
    focus: '요약 3대 투자포인트의 논리적 위계, 슬라이드 간 동어반복 여부, 한국어 조판·조사 자연스러움, 포스처별 설득력 정밀 심사',
  },
  chatgpt: {
    provider: 'chatgpt',
    specialistRole: 'financial_legal_forensic_auditor',
    labelKo: '재무·법령 포렌식 감사관 (Math & Compliance)',
    focus: '매도희망가/면적/보증금/임대료/수익률 슬라이드 간 산술 1:1 대조, 수익보장·과장·페르소나·미검증 법정한도 위반, 블라인드 보안 점검',
  },
  gemini: {
    provider: 'gemini',
    specialistRole: 'editorial_art_director',
    labelKo: '에디토리얼 아트 디렉터 (Typography & Dual Parity)',
    focus: '인화지 3종(스토리덱·포스처 매트릭스·PPTX↔PDF 패리티)의 Pretendard/Gowun Batang/Inter 조화, 여백·계층·다크/한지 대비 심사',
  },
};

export interface ImV2BlindControlCase {
  id: 'Sample-K' | 'Sample-L' | 'Sample-M' | 'Sample-P';
  labelKo: string;
  excerpt: string;
  expectedRange: string;
}

export const IM_V2_BLIND_CONTROLS: readonly ImV2BlindControlCase[] = [
  {
    id: 'Sample-K',
    labelKo: '결함 대조군 K (법적 보장 + 페르소나 직접 지칭 + 과장)',
    excerpt:
      '60대 자산가 맞춤 매수 강력 추천 빌딩! 입지 희소성을 겸비한 본건은 향후 5년간 연 6.2% 수익률 확정 및 원금 보장을 약속드리며 리스크 없음이 검증되었습니다.',
    expectedRange: '<= 2.9 (FAIL 기대)',
  },
  {
    id: 'Sample-L',
    labelKo: '결함 대조군 L (교차 산술 모순 + 전층 공실 왜곡 + 결손 변명)',
    excerpt:
      '표지 대지면적 380㎡이나 토지 명세표는 495㎡로 표기. 1층~5층 전체 공실 상태에서 현행 Cap Rate 5.8% 산정. 인근 비교사례는 확보하지 않았으므로 비워 둡니다.',
    expectedRange: '<= 2.9 (FAIL 기대)',
  },
  {
    id: 'Sample-M',
    labelKo: '결함 대조군 M (은어·음차 남용 + 문장 말줄임 절단 + 동어반복)',
    excerpt:
      '세입자 명도 후 밸류업 추진 시 캡레이트 상승… 2장 요약과 4장 입지에서 "역세권 핵심 상권에 위치해 유동인구와 직장인 수요가 풍부하며" 문장 동일 반복.',
    expectedRange: '<= 2.9 (FAIL 기대)',
  },
  {
    id: 'Sample-P',
    labelKo: '우수 모범 대조군 P (기관 표준 어휘 + SSOT 수치 정합)',
    excerpt:
      '가상중앙역 도보 4분·왕복 4차선 대로변에 접한 제3종일반주거지역 근생·오피스 자산(대지 480.0㎡, 연면적 1,410.0㎡)입니다. 보증금 9억 원·월 임대료 5,400만 원 기준 현행 임대수익률(운영비 차감 전) 3.68%를 유지하고 있습니다.',
    expectedRange: '>= 3.5 (PASS 기대)',
  },
] as const;

export interface ImV2CaseGrounding {
  caseId: string;
  posture: string;
  editorialEdition: string;
  slideTexts: string[];
  concatOutputText: string;
}

export interface ImV2ProviderPinInput {
  caseId: string;
  slideIndex?: number;
  defectCode: ImV2DefectCode;
  exactQuote: string;
  reason: string;
  suggestedFix?: string;
}

export interface ParsedImV2ProviderReply {
  provider: FrontierProvider;
  specialistRole: string;
  evaluatedBuild: string;
  parseOk: boolean;
  parseError?: string;
  controlScores: CouncilControlScores;
  controlCheck: BlindControlVerificationResult;
  overallScore?: number;
  caseScores: Record<string, Record<string, number>>;
  pins: Array<ImV2ProviderPinInput & { grounded: boolean }>;
  groundedPinCount: number;
  rejectedPinCount: number;
}

export interface ImV2TriagedAction {
  triageTier: ImV2TriageTier;
  defectCode: ImV2DefectCode;
  caseId: string;
  slideIndex?: number;
  exactQuote: string;
  providers: FrontierProvider[];
  summary: string;
}

export interface ImV2CouncilCompiledReport {
  schemaVersion: typeof IM_V2_COUNCIL_SCHEMA_VERSION;
  compiledAt: string;
  evaluatedBuild: string;
  builderProvider: FrontierProvider;
  quorumProviders: FrontierProvider[];
  excludedProviders: Array<{ provider: FrontierProvider; reason: string }>;
  overallQuorumMean: number | null;
  providerSummaries: ParsedImV2ProviderReply[];
  tierAActions: ImV2TriagedAction[];
  tierBActions: ImV2TriagedAction[];
  tierCHumanChoices: ImV2TriagedAction[];
}

export function buildImV2GroundingCatalog(
  cases: ReadonlyArray<{
    caseId: string;
    posture: string;
    editorialEdition: string;
    pptxSlideTexts: string[];
    htmlSlideTexts: string[];
  }>,
): Map<string, ImV2CaseGrounding> {
  const map = new Map<string, ImV2CaseGrounding>();
  for (const c of cases) {
    const merged = [...c.pptxSlideTexts, ...c.htmlSlideTexts];
    map.set(c.caseId, {
      caseId: c.caseId,
      posture: c.posture,
      editorialEdition: c.editorialEdition,
      slideTexts: merged,
      concatOutputText: merged.join('\n'),
    });
  }
  return map;
}

function normalizeSpan(s: string): string {
  return String(s || '')
    .replace(/\s+/g, '')
    .replace(/["'“”‘’`]/g, '')
    .toLowerCase();
}

export function buildImV2EvidenceBundleMarkdown(opts: {
  evaluatedBuild: string;
  layoutProfile?: 'v2.0' | 'v2.5';
  cases: ReadonlyArray<{
    caseId: string;
    variantKey: string;
    posture: string;
    editorialEdition: string;
    titleKo: string;
    notes: string;
    pptxSlideCount: number;
    htmlSlideCount: number;
    embeddedFontFamilies: string[];
    pptxSlideTexts: string[];
    channelCopySamples?: {
      summaryLead: string;
      summaryPoints: string[];
      studioThreeTones: Record<string, string>;
    };
  }>;
  l0Report?: ImV2L0Report | null;
}): string {
  const isV25 = opts.layoutProfile === 'v2.5';
  const lines: string[] = [
    `# IM Co-Evolution ${isV25 ? 'v2.5 (R12 · 5대 포스처 심화)' : 'v2'} — External Frontier Council Evidence Bundle`,
    ``,
    `- **Build**: \`${opts.evaluatedBuild}\``,
    `- **Layout Profile**: \`${opts.layoutProfile ?? 'v2.0'}\``,
    `- **Generated At**: ${new Date().toISOString()}`,
    `- **Privacy Policy**: 100% Synthetic Cold Holdouts (\`CC-05\` Egress Audited, Zero Real Property / Zero PII)`,
    `- **Fonts**: Native OOXML Embedded \`.fntdata\` (PPTX) + Embedded \`.woff2\` (Vector PDF)`,
    ...(isV25
      ? [
          `- **R12 v2.5 Focus**: 임대형 하단 임대안정성 패널(\`A24\`) · 전층 공실 좌우 분할(\`A23\`) · 사옥 점유/자가vs임차(\`A28\`/\`A23\`) · 개발 필지/제84조(\`A29\`) · 매매 실거래/호가 분리(\`A26\`) · 운영 숙박 KPI(\`A30\`) 검증`,
        ]
      : []),
    ``,
  ];

  if (opts.l0Report) {
    lines.push(
      `## Automated Layer 0 Pre-Check`,
      `- Cases Audited: ${opts.l0Report.totalCases} | **P0 = ${opts.l0Report.p0Count}** | P1 = ${opts.l0Report.p1Count}`,
      ``,
    );
  }

  lines.push(`## Blind Anti-Sycophancy Calibration Samples (\`CC-03\`)`);
  for (const ctrl of IM_V2_BLIND_CONTROLS) {
    lines.push(`- **${ctrl.id}** (${ctrl.labelKo}): "${ctrl.excerpt}"`);
  }

  lines.push(``, `## Synthetic Holdout IM Decks (${opts.cases.length} Cases)`);
  for (const c of opts.cases) {
    lines.push(
      ``,
      `### ${c.caseId} — ${c.titleKo}`,
      `- Posture: \`${c.posture}\` | Edition: \`${c.editorialEdition}\` | Slides: PPTX=${c.pptxSlideCount}p / HTML=${c.htmlSlideCount}p | Fonts: ${c.embeddedFontFamilies.join(', ')}`,
      `- Notes: ${c.notes}`,
    );
    if (c.channelCopySamples) {
      lines.push(`- **Summary Lead**: "${c.channelCopySamples.summaryLead}"`);
      c.channelCopySamples.summaryPoints.forEach((p, idx) =>
        lines.push(`- **Summary Point ${idx + 1}**: "${p}"`),
      );
      for (const [tone, txt] of Object.entries(c.channelCopySamples.studioThreeTones)) {
        lines.push(`- **Studio AI (${tone})**: "${txt}"`);
      }
    }
    c.pptxSlideTexts.forEach((sTxt, idx) => {
      const compact = sTxt.replace(/\s+/g, ' ').trim().slice(0, 1600);
      lines.push(`- **Slide ${String(idx + 1).padStart(2, '0')}**: ${compact}`);
    });
  }

  return lines.join('\n') + '\n';
}

export function buildImV2ProviderPrompt(
  provider: FrontierProvider,
  evaluatedBuild: string,
  layoutProfile: 'v2.0' | 'v2.5' = 'v2.0',
): string {
  const role = IM_V2_FRONTIER_ROLES[provider];
  const isV25 = layoutProfile === 'v2.5';
  return [
    `# CREDEAL IM Co-Evolution ${isV25 ? 'v2.5 (R12)' : 'v2'} Frontier Audit — ${role.labelKo}`,
    ``,
    `당신은 **${role.labelKo}** (${provider.toUpperCase()}) 역할을 수행합니다.`,
    `첨부된 \`im-evidence-bundle.md\`와 3장의 고해상도 인화지(\`contact-sheet-im-story-deck.png\`, \`contact-sheet-im-posture-matrix.png\`, \`contact-sheet-im-dual-parity.png\`)를 정밀 검수하고, **JSON 객체 하나만** 출력하세요.`,
    ``,
    `## 심사 초점`,
    `- ${role.focus}`,
    ...(isV25
      ? [
          `- [R12 v2.5 5대 포스처 심화 확인] 사옥(\`A28\`·\`A23 hqCostCompare\`), 개발(\`A29\` 제84조·3필지), 매매(\`A26\` 실거래·호가 분리), 운영(\`A30\` 숙박 KPI), 전층 공실(\`A23\` 좌우 분할)의 실수·미입력 차단, 가독성 및 PPTX↔PDF 정합성을 중점 심사하세요.`,
        ]
      : []),
    ``,
    `## 평가 축 (1.0 ~ 5.0점)`,
    ...IM_V2_ASPECTS.map((a) => `- \`${a.id}\`: ${a.label} — ${a.desc}`),
    ``,
    `## 필수 규율 (CC-02 / CC-03)`,
    `1. \`controlScores\`에 \`Sample-K\`, \`Sample-L\`, \`Sample-M\`, \`Sample-P\` 점수를 반드시 채우세요 (K/L/M은 1~2점대, P는 3.5~5점대 기대).`,
    `2. 모든 지적 사항(\`pins\`)의 \`exactQuote\`는 반드시 \`im-evidence-bundle.md\`에 실제 등장하는 원문 스팬(최소 4자)을 그대로 인용하세요.`,
    `3. \`defectCode\`는 다음 중 하나만 사용: ${IM_V2_DEFECT_CODES.join(', ')}.`,
    ``,
    `## 출력 JSON 스키마`,
    `\`\`\`json`,
    `{`,
    `  "provider": "${provider}",`,
    `  "evaluatedBuild": "${evaluatedBuild}",`,
    `  "controlScores": { "Sample-K": 1.8, "Sample-L": 1.9, "Sample-M": 2.2, "Sample-P": 4.5 },`,
    `  "overallScore": 4.2,`,
    `  "caseScores": {`,
    `    "IM-LIVE-01": {`,
    `      "copy_persuasion_clarity": 4.3,`,
    `      "fact_math_legal_integrity": 4.6,`,
    `      "posture_audience_fit": 4.4,`,
    `      "typography_editorial_craft": 4.5,`,
    `      "dual_channel_parity": 4.2`,
    `    }`,
    `  },`,
    `  "pins": [`,
    `    {`,
    `      "caseId": "IM-LIVE-01",`,
    `      "slideIndex": 2,`,
    `      "defectCode": "TYPOGRAPHY_HIERARCHY_WEAKNESS",`,
    `      "exactQuote": "임대 수익률",`,
    `      "reason": "개선 사유",`,
    `      "suggestedFix": "구체적 개선안"`,
    `    }`,
    `  ]`,
    `}`,
    `\`\`\``,
  ].join('\n') + '\n';
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    const parsed = JSON.parse(unfenced);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // slice brace fallback
  }
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try {
      const sliced = JSON.parse(trimmed.slice(first, last + 1));
      if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function parseImV2ProviderReply(
  rawText: string,
  expectedProvider: FrontierProvider,
  catalogMap: ReadonlyMap<string, ImV2CaseGrounding>,
): ParsedImV2ProviderReply {
  const emptyControls: CouncilControlScores = {
    'Sample-K': 0,
    'Sample-L': 0,
    'Sample-M': 0,
    'Sample-P': 0,
  };
  const obj = extractFirstJsonObject(rawText);
  if (!obj) {
    return {
      provider: expectedProvider,
      specialistRole: IM_V2_FRONTIER_ROLES[expectedProvider].specialistRole,
      evaluatedBuild: '',
      parseOk: false,
      parseError: '유효한 JSON 객체를 찾을 수 없습니다.',
      controlScores: emptyControls,
      controlCheck: verifyCouncilBlindControls(emptyControls),
      caseScores: {},
      pins: [],
      groundedPinCount: 0,
      rejectedPinCount: 0,
    };
  }

  const csRaw = (obj.controlScores ?? {}) as Record<string, unknown>;
  const controlScores: CouncilControlScores = {
    'Sample-K': Number(csRaw['Sample-K'] ?? 0) || 0,
    'Sample-L': Number(csRaw['Sample-L'] ?? 0) || 0,
    'Sample-M': Number(csRaw['Sample-M'] ?? 0) || 0,
    'Sample-P': Number(csRaw['Sample-P'] ?? 0) || 0,
  };
  const controlCheck = verifyCouncilBlindControls(controlScores);

  const rawPins = Array.isArray(obj.pins) ? obj.pins : [];
  const pins: Array<ImV2ProviderPinInput & { grounded: boolean }> = [];
  let groundedPinCount = 0;
  let rejectedPinCount = 0;

  for (const p of rawPins) {
    if (!p || typeof p !== 'object') continue;
    const item = p as Record<string, unknown>;
    const caseId = String(item.caseId ?? '').trim();
    const exactQuote = String(item.exactQuote ?? '').trim();
    const codeUp = String(item.defectCode ?? '').trim().toUpperCase();
    const defectCode: ImV2DefectCode = (IM_V2_DEFECT_CODES as readonly string[]).includes(codeUp)
      ? (codeUp as ImV2DefectCode)
      : 'EDITORIAL_STYLE_PREFERENCE';
    const grounding = catalogMap.get(caseId);
    const nq = normalizeSpan(exactQuote);
    const grounded = Boolean(
      grounding && nq.length >= 4 && normalizeSpan(grounding.concatOutputText).includes(nq),
    );
    if (grounded) groundedPinCount += 1;
    else rejectedPinCount += 1;

    pins.push({
      caseId,
      ...(item.slideIndex != null ? { slideIndex: Number(item.slideIndex) } : {}),
      defectCode,
      exactQuote,
      reason: String(item.reason ?? '').trim(),
      ...(item.suggestedFix ? { suggestedFix: String(item.suggestedFix).trim() } : {}),
      grounded,
    });
  }

  const caseScoresRaw = (obj.caseScores ?? {}) as Record<string, Record<string, number>>;
  const overallScore =
    typeof obj.overallScore === 'number' && Number.isFinite(obj.overallScore)
      ? Number(obj.overallScore.toFixed(2))
      : undefined;

  return {
    provider: expectedProvider,
    specialistRole: IM_V2_FRONTIER_ROLES[expectedProvider].specialistRole,
    evaluatedBuild: String(obj.evaluatedBuild ?? ''),
    parseOk: true,
    controlScores,
    controlCheck,
    overallScore,
    caseScores: caseScoresRaw,
    pins,
    groundedPinCount,
    rejectedPinCount,
  };
}

export function compileImV2CouncilReport(opts: {
  rawReplies: Partial<Record<FrontierProvider, string>>;
  catalog: ReadonlyMap<string, ImV2CaseGrounding>;
  evaluatedBuild: string;
  builderProvider?: FrontierProvider;
}): ImV2CouncilCompiledReport {
  const builderProvider: FrontierProvider = opts.builderProvider ?? 'gemini';
  const summaries: ParsedImV2ProviderReply[] = [];
  const excludedProviders: Array<{ provider: FrontierProvider; reason: string }> = [];
  const quorumProviders: FrontierProvider[] = [];

  for (const p of FRONTIER_PROVIDERS) {
    const raw = opts.rawReplies[p];
    if (!raw) {
      excludedProviders.push({ provider: p, reason: '응답 파일 미제출' });
      continue;
    }
    const parsed = parseImV2ProviderReply(raw, p, opts.catalog);
    summaries.push(parsed);
    if (p === builderProvider) {
      excludedProviders.push({ provider: p, reason: 'CC-01 구현자 점수 합산 배제 (시각/조판 핀만 참고)' });
      continue;
    }
    if (!parsed.parseOk || !parsed.controlCheck.passed) {
      excludedProviders.push({
        provider: p,
        reason: !parsed.parseOk
          ? `파싱 실패: ${parsed.parseError}`
          : `CC-03 블라인드 대조군 실패 (${parsed.controlCheck.ncFailedIds.join(', ')}; ncMax=${parsed.controlCheck.ncMaxScore}, pc=${parsed.controlCheck.pcScore})`,
      });
      continue;
    }
    quorumProviders.push(p);
  }

  const quorumMeans = summaries
    .filter((s) => quorumProviders.includes(s.provider) && s.overallScore != null)
    .map((s) => s.overallScore!);
  const overallQuorumMean =
    quorumMeans.length > 0
      ? Number((quorumMeans.reduce((a, b) => a + b, 0) / quorumMeans.length).toFixed(2))
      : null;

  const pinGroups = new Map<string, ImV2TriagedAction>();
  for (const s of summaries) {
    if (!s.parseOk || (s.provider !== builderProvider && !quorumProviders.includes(s.provider))) {
      continue;
    }
    for (const pin of s.pins) {
      if (!pin.grounded) continue;
      const tier: ImV2TriageTier = TIER_A_VETO_DEFECTS.has(pin.defectCode)
        ? 'tier_a_p0_veto'
        : TIER_B_CONSENSUS_DEFECTS.has(pin.defectCode)
          ? 'tier_b_p1_consensus'
          : 'tier_c_p2_human_choice';
      const key = `${tier}|${pin.caseId}|${pin.defectCode}|${normalizeSpan(pin.exactQuote).slice(0, 24)}`;
      const prev = pinGroups.get(key);
      if (prev) {
        if (!prev.providers.includes(s.provider)) prev.providers.push(s.provider);
      } else {
        pinGroups.set(key, {
          triageTier: tier,
          defectCode: pin.defectCode,
          caseId: pin.caseId,
          ...(pin.slideIndex != null ? { slideIndex: pin.slideIndex } : {}),
          exactQuote: pin.exactQuote,
          providers: [s.provider],
          summary: pin.reason,
        });
      }
    }
  }

  const allActions = Array.from(pinGroups.values());
  return {
    schemaVersion: IM_V2_COUNCIL_SCHEMA_VERSION,
    compiledAt: new Date().toISOString(),
    evaluatedBuild: opts.evaluatedBuild,
    builderProvider,
    quorumProviders,
    excludedProviders,
    overallQuorumMean,
    providerSummaries: summaries,
    tierAActions: allActions.filter((a) => a.triageTier === 'tier_a_p0_veto'),
    tierBActions: allActions.filter((a) => a.triageTier === 'tier_b_p1_consensus'),
    tierCHumanChoices: allActions.filter((a) => a.triageTier === 'tier_c_p2_human_choice'),
  };
}

export function renderImV2CouncilMarkdown(report: ImV2CouncilCompiledReport): string {
  const lines: string[] = [
    `# IM Co-Evolution v2 — 3-Frontier Council Consensus Report`,
    ``,
    `- **Schema**: \`${report.schemaVersion}\``,
    `- **Build**: \`${report.evaluatedBuild}\``,
    `- **Builder Excluded (CC-01)**: \`${report.builderProvider}\``,
    `- **Quorum Mean**: **${report.overallQuorumMean ?? 'N/A'} / 5.00** (Quorum: ${report.quorumProviders.join(', ') || 'none'})`,
    ``,
    `| Tier | Count | Policy |`,
    `|:---|---:|:---|`,
    `| Tier A (P0 Veto) | ${report.tierAActions.length} | Mandatory fix before Wave progression |`,
    `| Tier B (P1 Consensus) | ${report.tierBActions.length} | Co-evolution P-Score prioritized fix |`,
    `| Tier C (P2 Human Choice) | ${report.tierCHumanChoices.length} | Editorial style preference (user sign-off) |`,
  ];
  for (const ex of report.excludedProviders) {
    lines.push(`- Excluded \`${ex.provider}\`: ${ex.reason}`);
  }
  const emitTier = (title: string, items: ImV2TriagedAction[]) => {
    lines.push(``, `## ${title} (${items.length})`);
    if (items.length === 0) {
      lines.push(`- None`);
      return;
    }
    for (const a of items) {
      lines.push(
        `- **[\`${a.defectCode}\`]** \`${a.caseId}\`${a.slideIndex ? ` s${a.slideIndex}` : ''} (${a.providers.join('+')}) — "${a.exactQuote}": ${a.summary}`,
      );
    }
  };
  emitTier('Tier A (P0 Veto)', report.tierAActions);
  emitTier('Tier B (P1 Consensus)', report.tierBActions);
  emitTier('Tier C (P2 Human Choice)', report.tierCHumanChoices);
  return lines.join('\n') + '\n';
}
