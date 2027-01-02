/**
 * @file src/domain/building/mobile-im/im-style-linter.ts
 * @description CREDEAL IM 멀티슬롯(투자 포인트 3선 + 슬라이드 4~10 4대 해설) 전용 문체·조판·직교성 린터.
 *
 * - IM-STYLE-01: 소제목 핵심 수치/키워드의 본문 첫머리(앞 20자) 동어반복 탐지
 * - IM-STYLE-02: 등기부·번역체 말투('포괄 승계', '양면 접도 기반', '~을 위한', '~으로 나뉘는 동선') 탐지
 * - IM-STYLE-03: 숙제형·수동 종결('~검토해야 합니다', '~확인이 필요합니다') 탐지
 * - IM-STYLE-04: 괄호 미닫힘·기계적 어절 절단·말줄임('…') 차단
 * - IM-STYLE-05: 내부 지시어·메모 태그('(미검증)', '(기간·부호 정합', '소제목 유지') 차단
 * - IM-STYLE-06: im-copy-lexicon-ssot 금지어·과장어 연동
 * - compute3GramJaccard: Slide 2 ↔ Slide 4~10 교차 중복(>0.40 감점, >0.65 차단) 계산기
 * - detectMonotoneSentenceEndings: 3개 포인트 동일 어미 반복('~할 수 있습니다' 3연속) 탐지
 */

import { auditImCopyLexicon } from './im-copy-lexicon-ssot';

export type ImStyleRuleId =
  | 'IM-STYLE-01'
  | 'IM-STYLE-02'
  | 'IM-STYLE-03'
  | 'IM-STYLE-04'
  | 'IM-STYLE-05'
  | 'IM-STYLE-06';

export interface ImStyleHit {
  id: ImStyleRuleId;
  label: string;
  severity: 'block' | 'penalty';
  matched: string;
}

export interface ImStyleLintReport {
  hits: ImStyleHit[];
  penaltyScore: number;
  hasHardBlock: boolean;
}

const INTERNAL_DIRECTIVE_RE =
  /\((?:미검증|기간·부호\s*정합[^\)]*|실사\s*대조\s*전[^\)]*|AI\s*참고[^\)]*)\)|소제목\s*유지|앵커\s*유지|특성\s*부각|핵심\s*주제\s*유지/;

const REGISTRY_OR_TRANSLATIONESE_RE =
  /(?:포괄\s*승계|양면\s*접도\s*기반|두\s*면\s*도로\s*접면|(?:임차인|방문객|이용객)[과와\s·]*(?:편의|이동)[를을]?\s*(?:위한|돕는)|(?:으로|로)\s*(?:나뉘는|이어지는)\s*(?:출퇴근|이동)\s*동선)/;

const HOMEWORK_ENDING_RE =
  /(?:검토해야\s*합니다|확인해야\s*합니다|주의해야\s*합니다|파악해야\s*합니다|점검이\s*필요합니다)\.?\s*$/;

function hasUnclosedParenthesis(s: string): boolean {
  let depth = 0;
  for (const ch of s) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    if (depth < 0) return true;
  }
  return depth !== 0;
}

function hasTitleNumberEchoInBodyLead(title: string, body: string): string | null {
  const lead = body.trim().slice(0, 22);
  if (!title.trim() || !lead) return null;
  const nums = Array.from(
    title.matchAll(/(\d[\d,.]*\s*(?:억|만\s*원|%|평|대|분|층))/g),
  ).map((m) => m[1].replace(/\s+/g, ''));
  const normLead = lead.replace(/\s+/g, '');
  for (const tok of nums) {
    if (tok.length >= 2 && normLead.includes(tok)) {
      return tok;
    }
  }
  return null;
}

export function inspectImCopyStyle(params: {
  title?: string;
  body: string;
  isCommentary?: boolean;
}): ImStyleLintReport {
  const title = String(params.title ?? '').trim();
  const body = String(params.body ?? '').trim();
  const combined = `${title} ${body}`.trim();
  if (!combined) return { hits: [], penaltyScore: 0, hasHardBlock: false };

  const hits: ImStyleHit[] = [];
  let penalty = 0;

  // IM-STYLE-01: 소제목 핵심 수치의 본문 첫머리 복창
  if (title && body) {
    const echoed = hasTitleNumberEchoInBodyLead(title, body);
    if (echoed) {
      hits.push({
        id: 'IM-STYLE-01',
        label: '소제목 수치 본문 첫머리 복창',
        severity: 'penalty',
        matched: echoed,
      });
      penalty += 0.25;
    }
  }

  // IM-STYLE-02: 등기부·번역체 말투
  const regM = combined.match(REGISTRY_OR_TRANSLATIONESE_RE);
  if (regM) {
    hits.push({
      id: 'IM-STYLE-02',
      label: '등기부·번역체 어투',
      severity: 'penalty',
      matched: regM[0],
    });
    penalty += 0.25;
  }

  // IM-STYLE-03: 숙제형 종결 (투자 포인트 본문에선 감점)
  if (!params.isCommentary) {
    const hwM = body.match(HOMEWORK_ENDING_RE);
    if (hwM) {
      hits.push({
        id: 'IM-STYLE-03',
        label: '숙제형 종결 어미',
        severity: 'penalty',
        matched: hwM[0].trim(),
      });
      penalty += 0.2;
    }
  }

  // IM-STYLE-04: 괄호 미닫힘 · 말줄임 절단
  if (hasUnclosedParenthesis(title) || hasUnclosedParenthesis(body) || /[…\.]{2,}|…/.test(combined)) {
    hits.push({
      id: 'IM-STYLE-04',
      label: '괄호 미닫힘 또는 말줄임 절단',
      severity: 'block',
      matched: hasUnclosedParenthesis(title) ? title : body.slice(-24),
    });
    penalty += 0.6;
  }

  // IM-STYLE-05: 내부 메모·지시어 노출
  const dirM = combined.match(INTERNAL_DIRECTIVE_RE);
  if (dirM) {
    hits.push({
      id: 'IM-STYLE-05',
      label: '내부 지시어·미검증 태그 고객 노출',
      severity: 'block',
      matched: dirM[0],
    });
    penalty += 0.7;
  }

  // IM-STYLE-06: IM 표준 렉시콘 금지어
  const lex = auditImCopyLexicon(combined);
  if (!lex.ok) {
    for (const lh of lex.hits) {
      hits.push({
        id: 'IM-STYLE-06',
        label: `IM 렉시콘 금지어(${lh.category})`,
        severity: lh.category === 'jargon' ? 'penalty' : 'block',
        matched: lh.match,
      });
      penalty += lh.category === 'jargon' ? 0.3 : 0.6;
    }
  }

  return {
    hits,
    penaltyScore: Math.min(1, Math.round(penalty * 100) / 100),
    hasHardBlock: hits.some((h) => h.severity === 'block'),
  };
}

/**
 * 공백 제거 문자 3-gram Jaccard 유사도 (0.0 ~ 1.0).
 * - Slide 2 투자 포인트 ↔ Slide 4~10 4대 해설 교차 중복 판정 SSOT:
 *   > 0.40: I4 직교성 최대 2점 캡, > 0.65: Stage 1 하드 차단
 */
export function compute3GramJaccard(textA: string, textB: string): number {
  const norm = (s: string) =>
    String(s ?? '')
      .replace(/[^\p{L}\p{N}]/gu, '')
      .toLowerCase();
  const a = norm(textA);
  const b = norm(textB);
  if (a.length < 3 || b.length < 3) return 0;

  const setA = new Set<string>();
  for (let i = 0; i <= a.length - 3; i++) setA.add(a.slice(i, i + 3));
  const setB = new Set<string>();
  for (let i = 0; i <= b.length - 3; i++) setB.add(b.slice(i, i + 3));

  let inter = 0;
  for (const g of setA) {
    if (setB.has(g)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? Math.round((inter / union) * 1000) / 1000 : 0;
}

/**
 * 3개 투자 포인트 본문이 모두 동일한 종결 어미('~할 수 있습니다' 3연속 등)로 끝나는지 탐지한다.
 */
export function detectMonotoneSentenceEndings(bodies: readonly string[]): boolean {
  if (bodies.length < 3) return false;
  const tails = bodies.map((b) => {
    const clean = String(b ?? '').trim().replace(/[.。]+$/u, '');
    const m = clean.match(/(할\s*수\s*있습니다|구조입니다|조건입니다|구성입니다|입지입니다|자산입니다|예상됩니다|기대됩니다|가능합니다)$/);
    return m ? m[1].replace(/\s+/g, '') : clean.slice(-5);
  });
  return tails.every((t) => t.length > 0 && t === tails[0]);
}

/**
 * 주입된 Few-Shot IM 예시 문장을 연속 10자 이상 그대로 베꼈는지 검사한다.
 */
export function hasImFewShotCopyLeak(
  candidateText: string,
  injectedPhrases: readonly string[],
  minContiguousChars = 10,
): boolean {
  const normCand = String(candidateText ?? '').replace(/[\s·,()]+/g, '');
  if (normCand.length < minContiguousChars || injectedPhrases.length === 0) return false;
  for (const ref of injectedPhrases) {
    const normRef = String(ref ?? '').replace(/[\s·,()]+/g, '');
    if (normRef.length < minContiguousChars) continue;
    for (let i = 0; i <= normCand.length - minContiguousChars; i++) {
      const slice = normCand.slice(i, i + minContiguousChars);
      if (normRef.includes(slice)) return true;
    }
  }
  return false;
}
