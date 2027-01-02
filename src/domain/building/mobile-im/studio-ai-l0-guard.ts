/**
 * @file src/domain/building/mobile-im/studio-ai-l0-guard.ts
 * @description Track 4 — Studio AI 문구 생성 시점 실시간 L0 가드 (감사 + 결정론적 안전 보정).
 *
 * `im-coevolution-l0-linter.ts`와 동일한 CRE 금융·법령 불변식(Rule 48·77, 5대 포스처 격리,
 * 수익률 비용 한정어, 블라인드·PII 차단, 기계적 오탈자 방지)을 Studio `ai-text` API 응답
 * 직전에 인라인 적용한다.
 */

import { auditImCopyLexicon, sanitizeImCopyLexicon } from './im-copy-lexicon-ssot';

export interface StudioAiL0GuardContext {
  posture?: string;
  dataKey?: string;
  fieldKey?: string;
  tone?: 'conservative' | 'balanced' | 'aggressive';
  isBlind?: boolean;
  isAllVacant?: boolean;
  hasUnconfirmedUnits?: boolean;
  hasUnverifiedTransit?: boolean;
  hasRetainedLease?: boolean;
  rawBuildingName?: string;
}

export type StudioAiL0Code =
  | 'L0-AI-01'
  | 'L0-AI-02'
  | 'L0-AI-03'
  | 'L0-AI-04'
  | 'L0-AI-05'
  | 'L0-AI-06';

export interface StudioAiL0Violation {
  code: StudioAiL0Code;
  severity: 'P0' | 'P1';
  message: string;
  repairHint: string;
}

export interface StudioAiL0AuditResult {
  ok: boolean;
  p0Count: number;
  p1Count: number;
  violations: StudioAiL0Violation[];
}

export interface StudioAiL0EnforceResult {
  text: string;
  autoRepaired: string[];
  audit: StudioAiL0AuditResult;
}

const ENGINE_TOKEN_RE = /\b(?:undefined|null|NaN|Infinity)\b/;
const ENGINE_LOG_TONE_RE =
  /(?:미입력\s*상태|생성하지\s*않습니다|임의\s*합산하지\s*않습니다|임의\s*산정하지\s*않습니다|비표시|연식\s*확인)/;
const ISOLATED_SPACED_HANGUL_RUN_RE =
  /(?<![가-힣A-Za-z0-9])(?:[가-힣]\s+){3,}[가-힣](?![가-힣A-Za-z0-9])/g;
const VALID_SINGLE_SYLLABLE_KO_RE =
  /^(?:수|층|동|호|곳|평|년|월|일|중|더|잘|못|안|다|한|두|세|네|전|후|내|외|위|밑|옆|앞|뒤|간|별|당|시|및|등|약|총|연|만|억|원|건|대|분|초|배|점|줄|장|번|차|폭|길|비|겸|쓴|쓸|될|된|할|볼|본|산|새|큰|빈)$/;

function hasCorruptedSpacedHangul(text: string): boolean {
  for (const m of text.matchAll(ISOLATED_SPACED_HANGUL_RUN_RE)) {
    const syllables = m[0].trim().split(/\s+/);
    let nonFunctionRun = 0;
    for (const syl of syllables) {
      if (VALID_SINGLE_SYLLABLE_KO_RE.test(syl)) {
        nonFunctionRun = 0;
      } else {
        nonFunctionRun += 1;
        if (nonFunctionRun >= 4) return true;
      }
    }
    if (syllables.length >= 6 && syllables.filter((x) => !VALID_SINGLE_SYLLABLE_KO_RE.test(x)).length >= 4) {
      return true;
    }
  }
  return false;
}

const YIELD_WITH_PCT_RE =
  /(?:(?:실투자|총|임대|현행|기대|목표|안정화|연)\s*수익률|Cap\s*Rate|자본환원율)\s*(?:\([^)]{0,28}\)\s*)?(?:은|는|:|약)?\s*\d+(?:\.\d+)?\s*%|\d+(?:\.\d+)?\s*%\s*(?:수익률|Cap\s*Rate|자본환원율)/i;
const OPEX_QUALIFIER_RE =
  /(?:운영비\s*차감\s*전|비용\s*차감\s*전|제세공과금|NOI|순영업소득)/;

const RULE77_UNVERIFIED_NUM_RE =
  /환산보증금[^.\n]{0,24}(?<![\d.])(?:9억|6\.9억|5\.4억|3\.7억)|5%\s*(?:증액)?\s*상한\s*(?:무조건|일괄|자동)\s*적용/;
const RENT_INCREASE_RE = /(?:5%\s*증액|상가\s*임대차|상가임대차|차임\s*증액)/;
const RENT_INCREASE_CAVEAT_RE =
  /(?:환산보증금|법률\s*검토|임대차보호법\s*확인|적용\s*여부)/;

const DEV_CONFIRMED_LIMIT_RE =
  /(?:(?:가중평균|용적률|인허가|합필)(?:\s*\d+(?:\.\d+)?\s*%)?\s*(?:적용\s*)?(?:확정|보장)(?!\s*(?:은|는|이|가)?\s*(?:인허가\s*단계|미정|아닙|아니|불가|없|전|여부))|용적률\s*\d{3,4}(?:\.\d+)?\s*%\s*(?:로|까지)?\s*(?:신축|증축)\s*(?:확정|보장))/;
const DEV_WEIGHTED_MENTION_RE = /(?:가중평균|검토\s*용적률)/;
const DEV_REVIEW_CAVEAT_RE =
  /(?:조례\s*확인|인허가\s*확인|적용\s*검토|미확정|가정|확인\s*필요|대지\s*범위)/;

const OPERATING_PROFIT_RE = /(?<!추정\s*)영업이익(?:률)?/;
const OPERATING_GOP_QUAL_RE =
  /(?:영업총이익|수수료|적립금|실사\s*확인|미검증)/;

const OWNER_OCCUPIED_FAKE_YIELD_RE =
  /(?:현행\s*임대수익률|안정적\s*임대\s*현금흐름)/;
const OWNER_OCCUPIED_RENT_SUM_RE = /월\s*임대료\s*합계/;
const HYBRID_RETAINED_LEASE_CONTEXT_RE =
  /(?:(?:\d+(?:~\d+)?\s*(?:층|F)|저층|일부\s*층)[^.\n]{0,36}(?:임대(?:차)?\s*승계|임차\s*유지|이어받)|(?:임대(?:차)?\s*승계|임차\s*유지)[^.\n]{0,36}(?:\d+(?:~\d+)?\s*(?:층|F)|저층|일부\s*층))/i;
const ALL_VACANT_CASHFLOW_RE =
  /(?:현행\s*임대수익률|실투자\s*수익률\s*(?:은|는|:)?\s*[1-9]\d*(?:\.\d+)?\s*%|안정적인?\s*(?:월\s*)?현금흐름을?\s*(?:창출|확보)|현행\s*계약\s*기준\s*연\s*수익률)/;

const MOBILE_PHONE_RE = /(?<!\d)01[016789][-\s]?\d{3,4}[-\s]?\d{4}(?!\d)/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const BLIND_JIBUN_RE =
  /(?:[가-힣0-9]+(?:동(?:\d+가)?|리|가)\s+(?:산\s*)?(?!(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])\b)\d{1,5}(?:-\d{1,5})?(?:\s*번지)?|(?<![0-9-])(?!(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])\b)(?:산\s*)?\d{1,4}-\d{1,4}(?![0-9-])(?:\s*번지)?)/;
const BLIND_SHARE_LEAK_RE =
  /(?:상위\s*1개\s*임차\s*비중\s*\d|\d+(?:\.\d+)?%\s*\(1건\))/;

const HYGIENE_RE = /전면m\b|등록번호\s+등록번호|공실으로/;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function appendSentenceQualifier(text: string, qualifier: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  if (/[.!?]$/.test(trimmed)) {
    return `${trimmed.slice(0, -1)}(${qualifier}).`;
  }
  return `${trimmed} (${qualifier})`;
}

export function auditStudioAiCopyL0(
  text: string,
  ctx: StudioAiL0GuardContext = {},
): StudioAiL0AuditResult {
  const s = String(text || '');
  const violations: StudioAiL0Violation[] = [];
  const posture = String(ctx.posture || '').trim().toLowerCase();

  // L0-AI-01: 4-Channel Lexicon + Engine tokens + Engine-log tone + Spaced Hangul
  const lex = auditImCopyLexicon(s);
  if (!lex.ok) {
    const postSanitizeLex = auditImCopyLexicon(sanitizeImCopyLexicon(s));
    const hasBlockingLex =
      lex.hits.some((h) => h.category !== 'jargon') || !postSanitizeLex.ok;
    violations.push({
      code: 'L0-AI-01',
      severity: hasBlockingLex ? 'P0' : 'P1',
      message: `금지어·렉시콘 위반(${lex.hits.map((h) => `${h.category}:${h.match}`).join(', ')})`,
      repairHint: `금지 표현(${lex.hits.map((h) => h.match).join(', ')})을 표준 CRE 용어로 교체하세요.`,
    });
  }
  if (ENGINE_TOKEN_RE.test(s) || ENGINE_LOG_TONE_RE.test(s)) {
    violations.push({
      code: 'L0-AI-01',
      severity: 'P0',
      message: '시스템 내부 상태/미입력 로그 어휘 노출',
      repairHint: 'undefined/null/미입력 상태/생성하지 않습니다 같은 내부 상태 문구를 제거하세요.',
    });
  }
  if (hasCorruptedSpacedHangul(s)) {
    violations.push({
      code: 'L0-AI-01',
      severity: 'P0',
      message: '한글 자간 띄어쓰기 파괴(4자 이상 비정상 분절) 검출',
      repairHint: '한글 단어를 음절 단위로 띄어 쓰지 말고 정상 어절로 작성하세요.',
    });
  }

  // L0-AI-02: Yield % missing OpEx qualifier
  if (YIELD_WITH_PCT_RE.test(s) && !OPEX_QUALIFIER_RE.test(s)) {
    violations.push({
      code: 'L0-AI-02',
      severity: 'P1',
      message: '수익률 수치(%)에 운영비·제세공과금 차감 전 한정어 누락',
      repairHint: '수익률 수치 옆에 "(운영비 차감 전)" 한정어를 명시하세요.',
    });
  }

  // L0-AI-03: Rule 77
  if (RULE77_UNVERIFIED_NUM_RE.test(s)) {
    violations.push({
      code: 'L0-AI-03',
      severity: 'P0',
      message: '상가임대차법 환산보증금 임의 한도·5% 일괄 적용 단정(Rule 77 위반)',
      repairHint: '환산보증금 한도 숫자를 단정하지 말고 "법률 검토 필요"로 표현하세요.',
    });
  } else if (RENT_INCREASE_RE.test(s) && !RENT_INCREASE_CAVEAT_RE.test(s)) {
    violations.push({
      code: 'L0-AI-03',
      severity: 'P1',
      message: '차임 증액·5% 언급 시 환산보증금/법률 검토 단서 누락',
      repairHint: '차임 증액 언급 시 "환산보증금·계약갱신요구권 별도 법률 검토"를 병기하세요.',
    });
  }

  // L0-AI-04: Posture & Legal Integrity
  if (posture === 'development') {
    if (DEV_CONFIRMED_LIMIT_RE.test(s)) {
      violations.push({
        code: 'L0-AI-04',
        severity: 'P0',
        message: '개발형 자산에서 가중평균·용적률·인허가 적용을 확정으로 단정',
        repairHint: '인허가·합필·용적률 완화 여부를 확정하지 말고 "검토 대상"으로 서술하세요.',
      });
    } else if (DEV_WEIGHTED_MENTION_RE.test(s) && !DEV_REVIEW_CAVEAT_RE.test(s)) {
      violations.push({
        code: 'L0-AI-04',
        severity: 'P1',
        message: '가중평균·검토 용적률 언급 시 관할 조례·인허가 확인 전제 누락',
        repairHint: '"관할 조례·인허가 확인 필요" 단서를 추가하세요.',
      });
    }
  }
  if (posture === 'operating') {
    if (OPERATING_PROFIT_RE.test(s) && !OPERATING_GOP_QUAL_RE.test(s)) {
      violations.push({
        code: 'L0-AI-04',
        severity: 'P1',
        message: '숙박·운영형 자산에서 영업이익(율)을 수수료·적립금 단서 없이 표기',
        repairHint: '"추정 영업총이익(수수료·적립금 차감 전)"으로 구분 표기하세요.',
      });
    }
  }
  if (
    posture === 'owner_occupied' &&
    (OWNER_OCCUPIED_FAKE_YIELD_RE.test(s) ||
      (OWNER_OCCUPIED_RENT_SUM_RE.test(s) &&
        !ctx.hasRetainedLease &&
        !HYBRID_RETAINED_LEASE_CONTEXT_RE.test(s)))
  ) {
    violations.push({
      code: 'L0-AI-04',
      severity: 'P0',
      message: '사옥형(자가사용) 포스처에 임대수익형 현금흐름 문구 혼입',
      repairHint: '사옥형에서는 현행 임대수익률 대신 자가 입주·명도·공간 활용도를 서술하세요.',
    });
  }
  if (ctx.isAllVacant && ALL_VACANT_CASHFLOW_RE.test(s)) {
    violations.push({
      code: 'L0-AI-04',
      severity: 'P0',
      message: '전 층 공실 자산에 현행 임대 현금흐름 창출 문구 혼입',
      repairHint: '전 층 공실 자산은 즉시 인도·신규 임차/사옥 활용 검토로 서술하세요.',
    });
  }
  if (ctx.hasUnconfirmedUnits && /(?:전\s*층\s*만실|만실\s*운영|만실|가동률\s*100%)/.test(s)) {
    violations.push({
      code: 'L0-AI-04',
      severity: 'P0',
      message: '미확인 호실이 존재하는 매물에 만실·가동률 100% 단정 표현 사용',
      repairHint: '미확인 호실이 있으므로 "만실"·"가동률 100%"를 쓰지 말고 확인 호실과 미확인 호실을 구분해 표기하세요.',
    });
  }
  if (
    ctx.hasUnverifiedTransit &&
    /(?:주요\s*간선도로\s*및\s*대중교통\s*인접|대중교통\s*및\s*간선도로\s*접근성이\s*확보|역세권\s*입지|핵심\s*입지\s*요건|우수한?\s*(?:입지|교통|접근성)|접근성이\s*우수|뛰어난\s*입지|편리한\s*교통|(?:확인\s*전|현장\s*실사\s*시\s*확인)[^.\n]{0,18}(?:접근성|입지|교통|역세권|동선))/.test(s)
  ) {
    violations.push({
      code: 'L0-AI-04',
      severity: 'P0',
      message: '교통·역세권 근거 미확보 매물에 입지 우수 단정 또는 확인 전 문구의 수식어 오결합 사용',
      repairHint: '교통 근거가 없으면 핵심 입지 요건·우수 입지를 쓰지 말고 "대중교통 여건은 현장 실사 시 확인합니다"처럼 독립 문장으로 서술하세요.',
    });
  }

  // L0-AI-05: Blind Anti-Leak & PII
  if (MOBILE_PHONE_RE.test(s) || EMAIL_RE.test(s)) {
    violations.push({
      code: 'L0-AI-05',
      severity: 'P0',
      message: '개인 휴대번호 또는 이메일 등 PII 노출 검출',
      repairHint: '휴대번호와 이메일 주소를 제거하세요.',
    });
  }
  if (ctx.isBlind) {
    const rawName = String(ctx.rawBuildingName || '').trim();
    if (
      rawName.length >= 2 &&
      !/^(?:본건\s*빌딩|대상\s*건물|비공개)$/.test(rawName) &&
      s.includes(rawName)
    ) {
      violations.push({
        code: 'L0-AI-05',
        severity: 'P0',
        message: `블라인드 매물에서 실제 건물명("${rawName}") 노출`,
        repairHint: '블라인드 모드에서는 구체적 건물명 대신 권역·자산 유형으로 표기하세요.',
      });
    }
    if (BLIND_JIBUN_RE.test(s) || BLIND_SHARE_LEAK_RE.test(s)) {
      violations.push({
        code: 'L0-AI-05',
        severity: 'P0',
        message: '블라인드 매물에서 상세 지번 또는 호실 역산 비중 노출',
        repairHint: '상세 지번 및 개별 호실 비중 수치를 비식별 표현으로 제거하세요.',
      });
    }
  }

  // L0-AI-06: Mechanical hygiene
  if (HYGIENE_RE.test(s)) {
    violations.push({
      code: 'L0-AI-06',
      severity: 'P1',
      message: '기계적 오탈자(전면m/등록번호 중복/조사 오류 공실으로) 검출',
      repairHint: '전면m→전면 도로, 공실으로→공실로 등 표기를 정정하세요.',
    });
  }

  const p0Count = violations.filter((v) => v.severity === 'P0').length;
  const p1Count = violations.filter((v) => v.severity === 'P1').length;
  return { ok: violations.length === 0, p0Count, p1Count, violations };
}

export function enforceStudioAiCopyL0(
  rawText: string,
  ctx: StudioAiL0GuardContext = {},
): StudioAiL0EnforceResult {
  let out = String(rawText || '');
  const autoRepaired: string[] = [];
  const posture = String(ctx.posture || '').trim().toLowerCase();

  const preAudit = auditStudioAiCopyL0(out, ctx);

  // 1. Lexicon sanitization
  const afterLex = sanitizeImCopyLexicon(out);
  if (afterLex !== out) {
    out = afterLex;
    autoRepaired.push('lexicon_sanitized');
  }

  // 2. Engine tokens & engine log tone cleanup
  const afterEngine = out
    .replace(new RegExp(ENGINE_TOKEN_RE.source, 'g'), '')
    .replace(/연식\s*확인/g, '준공연도 실사 확인')
    .replace(/(?:미입력\s*상태|임의\s*합산하지\s*않습니다|임의\s*산정하지\s*않습니다)/g, '실사 시 세부 내역 확인')
    .replace(/생성하지\s*않습니다/g, '별도 검증 후 산정합니다');
  if (afterEngine !== out) {
    out = afterEngine;
    autoRepaired.push('engine_tone_cleaned');
  }

  // 3. Mechanical hygiene (L0-AI-06)
  const afterHygiene = out
    .replace(/전면m\b/g, '전면 도로')
    .replace(/(등록번호)\s+\1/g, '$1')
    .replace(/공실으로/g, '공실로');
  if (afterHygiene !== out) {
    out = afterHygiene;
    autoRepaired.push('hygiene_fixed');
  }

  // 3b. Unverified transit modifier / ungrounded praise cleanup (ChatGPT R9 T2-05)
  if (ctx.hasUnverifiedTransit) {
    const afterTransitCleanup = out
      .replace(
        /대중교통\s*확인\s*전(?:\s*[·•]\s*현장\s*실사\s*시\s*확인)?\s*(?:입지와|접근성|교통\s*동선|교통망과?|입지의?)/g,
        '현장 실사 확인 대상인 입지 여건과',
      )
      .replace(/핵심\s*입지\s*요건을\s*갖춘/g, '제원을 갖춘')
      .replace(/핵심\s*입지\s*요건/g, '용도지역 제원')
      .replace(/핵심\s*입지\s*조건\s*및\s*/g, '');
    if (afterTransitCleanup !== out) {
      out = afterTransitCleanup;
      autoRepaired.push('unverified_transit_cleaned');
    }
  }

  // 4. Blind masking of raw building name (if present)
  if (ctx.isBlind) {
    const rawName = String(ctx.rawBuildingName || '').trim();
    if (
      rawName.length >= 2 &&
      !/^(?:본건\s*빌딩|대상\s*건물|비공개)$/.test(rawName) &&
      out.includes(rawName)
    ) {
      out = out.replace(new RegExp(escapeRe(rawName), 'g'), '대상 자산');
      autoRepaired.push('blind_name_masked');
    }
  }

  // 5. Qualitative qualifiers (P1 auto-repair)
  if (YIELD_WITH_PCT_RE.test(out) && !OPEX_QUALIFIER_RE.test(out)) {
    out = appendSentenceQualifier(out, '운영비·제세공과금 차감 전 기준');
    autoRepaired.push('yield_opex_qualifier');
  }

  if (RENT_INCREASE_RE.test(out) && !RENT_INCREASE_CAVEAT_RE.test(out) && !RULE77_UNVERIFIED_NUM_RE.test(out)) {
    out = appendSentenceQualifier(out, '환산보증금·계약갱신요구권 별도 법률 검토');
    autoRepaired.push('rule77_legal_caveat');
  }

  if (posture === 'development' && DEV_WEIGHTED_MENTION_RE.test(out) && !DEV_REVIEW_CAVEAT_RE.test(out)) {
    out = appendSentenceQualifier(out, '관할 조례·단일 대지 요건 및 인허가 확인 필요');
    autoRepaired.push('dev_ordinance_caveat');
  }

  if (posture === 'operating' && OPERATING_PROFIT_RE.test(out) && !OPERATING_GOP_QUAL_RE.test(out)) {
    out = out.replace(/(?<!추정\s*)영업이익률/g, '영업총이익률(수수료·적립금 차감 전)');
    out = out.replace(/(?<!추정\s*)영업이익/g, '추정 영업총이익(수수료·적립금 차감 전)');
    autoRepaired.push('operating_gop_qualifier');
  }

  out = out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,])/g, '$1').trim();
  const audit = auditStudioAiCopyL0(out, ctx);

  // If preAudit was already clean, ensure empty autoRepaired when no edits happened
  void preAudit;
  return { text: out, autoRepaired, audit };
}

export function buildStudioAiL0PromptGuard(ctx: StudioAiL0GuardContext = {}): string {
  const posture = String(ctx.posture || '').trim().toLowerCase();
  const lines = [
    '[L0 실시간 품질·법령 불변식 가드]',
    '- 수익률(%) 언급 시 반드시 "(운영비·제세공과금 차감 전)" 또는 기준 조건을 함께 명시하세요.',
    '- 상가임대차법 5% 증액 상한·환산보증금 기준금액(9억/6.9억 등)을 임의로 단정하지 말고 "별도 법률 검토"를 병기하세요.',
    '- "미입력 상태", "생성하지 않습니다", "비표시", "연식 확인" 같은 시스템 내부 로그 말투와 휴대번호·이메일 등 개인정보를 금지합니다.',
  ];
  if (posture === 'development') {
    lines.push('- 개발형 자산에서는 용적률·건폐율 가중평균·합필·인허가 적용을 확정/보장하지 말고 "검토 대상(관할 조례 확인 필요)"으로 서술하세요.');
  } else if (posture === 'operating') {
    lines.push('- 숙박·운영형 자산에서는 "영업이익" 대신 "추정 영업총이익(위탁수수료·비품교체적립금 차감 전)"으로 표기하세요.');
  } else if (posture === 'owner_occupied') {
    lines.push('- 사옥형(자가사용) 자산에서는 현행 임대수익률·월 임대료 합계 대신 명도 일정·자가 입주 활용성을 중심으로 서술하세요.');
  }
  if (ctx.isAllVacant) {
    lines.push('- 전 층 공실 자산에서는 현행 임대 현금흐름을 서술하지 말고 즉시 인도·신규 임대/사옥 활용 조건만 서술하세요.');
  }
  lines.push(
    '- 일회성/종료일 한정 렌트프리와 매년 반복 렌트프리가 혼재할 경우 "첫해 X.XX% · 2년차부터 Y.YY%"로 1년차와 2년차 이후를 구분하고, 일회성 조건을 "연 N개월"로 표기하지 마세요.',
  );
  if (ctx.hasUnverifiedTransit) {
    lines.push(
      '- 대중교통·역세권이 미확인(확인 전)인 매물에서는 "핵심 입지 요건"·"우수 입지"·"접근성 우수"를 절대 쓰지 말고, "확인 전"을 입지/교통 앞 수식어로 이어 붙이지 마세요.',
    );
  }
  if (ctx.isBlind) {
    lines.push('- 블라인드 매물에서는 건물명·상세 지번·개별 임차인 매출/월세 비중 역산 수치를 절대 포함하지 마세요.');
  }
  return lines.join('\n');
}
