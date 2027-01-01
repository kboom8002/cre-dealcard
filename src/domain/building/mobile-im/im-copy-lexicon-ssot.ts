/**
 * @file im-copy-lexicon-ssot.ts
 * @description Single Source of Truth (SSOT) for CRE IM 4-Channel Copy Lexicon & Forbidden Guards.
 * Shared across:
 *   1. Studio AI Text Refiner (`src/app/api/broker/basic-im-studio/[id]/ai-text/route.ts`)
 *   2. Narrative Prompt Builder (`src/domain/building/mobile-im/narrative-prompt.ts`)
 *   3. Summary Highlights Generator (`src/domain/building/mobile-im/pptx/summary-highlights.ts`)
 *   4. PPTX Binary & L0 Co-Evolution Observers (`pptx-binary-observer.ts`, `im-coevolution-l0-linter.ts`)
 */

export const IM_FORBIDDEN_PERSONA_RE =
  /(?:70대|60대|50대|40대|30대|20대|MZ|초보|고액|고자산|법인|개인|VIP|기관|리츠|시행사|디벨로퍼)\s*(?:자산가|투자자|대표|고객|매수자|운용사|가족)/;

export const IM_FORBIDDEN_GUARANTEE_RE =
  /(?<!(?:대조|확인|실사|검증|협의)\s*(?:후|뒤)\s*(?:실투자\s*)?)(?:수익(?:률)?|원금|현금흐름|배당|매각가|임대료)(?:을|를|이|가)?\s*(?:보장|확정|약속)(?!\s*(?:하(?:지|진)\s*않|(?:은|는|이|가)?\s*(?:없|아닙|아니|불가|어렵)|여부))|(?:보장|확정)\s*(?:수익(?:률)?|원금|현금흐름|배당)|(?:매수|투자)\s*(?:추천|강력\s*추천)|(?:대출|LTV)\s*(?:확정|승인)(?!\s*(?:여부|전|미정|(?:은|는|이|가)\s*(?:없|아닙)))|(?:(?:공실\s*)?리스크\s*(?:없음|제로)|무조건\s*수익|확실한\s*수익)/;

export const IM_FORBIDDEN_HYPE_RE =
  /(?:희소성(?:을\s*겸비한|이\s*뛰어난|이\s*높은)?|독보적(?:인)?|압도적(?:인)?|유일무이(?:한)?|대박|꿀\s*매물|노다지|초대박|풍부하[며고])/;

export const IM_FORBIDDEN_LEXICON_OBSERVER_RE =
  /(?:캡레이트|(?<!실질\s*영업이익\s*\(?)GOP|네이밍\s*라이츠|브랜딩\s*라이츠)/;

export const IM_FORBIDDEN_JARGON_RE =
  /(?:캡레이트|(?<!실질\s*영업이익\s*\(?)GOP|네이밍\s*라이츠|브랜딩\s*라이츠|밸류업|밸류애드|(?<!임차인\()세입자(?!\))|집주인|건물주|내\s*돈|땅값\s*비중|원금\s*안전판|가치개선\(Value-add\)\s*(?:자본차익|수익률\s*상승))/;

export const IM_FORBIDDEN_UNVERIFIED_LEGAL_LIMIT_RE =
  /(?:(?:용적률|건폐율)\s*상한\s*완화\s*(?:확정|보장)|허가\s*없는\s*증축\s*가능|법정\s*한도\s*초과\s*건축\s*(?:확정|가능)|임의\s*산정\s*(?:용적률|건폐율))/;

export const IM_FORBIDDEN_DEFECT_EXCUSE_RE =
  /(?:필지별\s*내역\s*미확보|유효\s*(?:대지|용적률)[을를]?\s*산출하지\s*않았습니다|비워\s*둡니다|없는\s*사진[을를]?\s*다른\s*물건\s*사진으로\s*대체하지\s*않습니다|인근\s*비교사례[은는]?\s*확보하지\s*않았습니다|비교사례\s*\d+건\s*이상[을를]?\s*확보한\s*뒤|원장\s*합계\s*차이)/;

export const IM_FORBIDDEN_PREACHY_RE =
  /(?:표면\s*수익률만으로\s*매입\s*판단을?\s*하지\s*마십시오|오해를\s*만듭니다|시세\s*대비\s*고저를\s*말하지\s*않습니다|자료를?\s*받으면\s*무엇이\s*좋아지는가)/;

export const IM_FORBIDDEN_INTERNAL_RULE_RE =
  /(?:사진\s*운용\s*원칙|EXIF|승인\s*이력\s*없는\s*사진|본\s*면\s*승인\s*—?\s*\d+개\s*영역|자료\s*등급\s*:\s*현행\s*등급|자료\s*R\d+\s*×\s*공부\s*P\d+)/;

export const IM_FORBIDDEN_META_EXCUSE_RE = new RegExp(
  `(?:${IM_FORBIDDEN_DEFECT_EXCUSE_RE.source}|${IM_FORBIDDEN_PREACHY_RE.source}|${IM_FORBIDDEN_INTERNAL_RULE_RE.source})`,
);

export const IM_PREFERRED_TERMS: Readonly<Record<string, string>> = {
  세입자: '임차인',
  집주인: '소유자',
  건물주: '임대인',
  캡레이트: '실투자 수익률',
  '네이밍 라이츠': '건물 명칭권',
  '브랜딩 라이츠': '건물 브랜드 사용권',
  밸류업: '임대차 재구조화·운영 효율 개선',
  밸류애드: '임대차 재구조화',
  '희소성을 겸비한': '핵심 입지 요건을 갖춘',
  풍부하며: '뒷받침되며',
  '확실한 수익': '예상 현금흐름',
  '리스크 없음': '위험요인 통제 가능',
  '수익 보장': '예상 임대수익 구조',
  '원금 보장': '토지·건물 실물 가치',
  '매수 추천': '매입 검토 적합',
};

export type ImLexiconCategory =
  | 'persona'
  | 'guarantee'
  | 'hype'
  | 'jargon'
  | 'unverified_legal_limit'
  | 'meta_excuse';

export interface ImLexiconHit {
  category: ImLexiconCategory;
  match: string;
}

export interface ImLexiconAuditResult {
  ok: boolean;
  hits: ImLexiconHit[];
}

function findGlobalMatches(text: string, re: RegExp): string[] {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const globalRe = new RegExp(re.source, flags);
  const out: string[] = [];
  for (const m of text.matchAll(globalRe)) {
    if (m[0]) out.push(m[0]);
  }
  return out;
}

export function auditImCopyLexicon(text: string): ImLexiconAuditResult {
  const input = String(text || '');
  if (!input.trim()) return { ok: true, hits: [] };

  const checks: ReadonlyArray<readonly [ImLexiconCategory, RegExp]> = [
    ['persona', IM_FORBIDDEN_PERSONA_RE],
    ['guarantee', IM_FORBIDDEN_GUARANTEE_RE],
    ['hype', IM_FORBIDDEN_HYPE_RE],
    ['jargon', IM_FORBIDDEN_JARGON_RE],
    ['unverified_legal_limit', IM_FORBIDDEN_UNVERIFIED_LEGAL_LIMIT_RE],
    ['meta_excuse', IM_FORBIDDEN_META_EXCUSE_RE],
  ];

  const hits: ImLexiconHit[] = [];
  for (const [category, re] of checks) {
    for (const match of findGlobalMatches(input, re)) {
      hits.push({ category, match });
    }
  }
  return { ok: hits.length === 0, hits };
}

const SANITIZE_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?:입지\s+)?희소성을\s*겸비한/g, '핵심 입지 요건을 갖춘'],
  [/(?:입지\s+)?희소성(?:이\s*뛰어난|이\s*높은)/g, '입지 여건이 우수한'],
  [/(?:입지\s+)?희소성/g, '입지 경쟁력'],
  [/가치개선\(Value-add\)\s*자본차익이\s*기대됩니다/g, '임대차 재구조화를 통한 중장기 자산가치 제고가 기대됩니다'],
  [/가치개선\(Value-add\)\s*수익률\s*상승이\s*기대됩니다/g, '임대차 재구조화를 통한 수익률 개선이 예상됩니다'],
  [/풍부하며/g, '뒷받침되며'],
  [/풍부하고/g, '견조하고'],
  [/캡레이트/g, '실투자 수익률'],
  [/네이밍\s*라이츠/g, '건물 명칭권'],
  [/브랜딩\s*라이츠/g, '건물 브랜드 사용권'],
  [/밸류업|밸류애드/g, '임대차 재구조화'],
  [/(?<!임차인\()세입자(?!\))/g, '임차인'],
  [/집주인/g, '소유자'],
  [/건물주/g, '임대인'],
  [/수익(?:률)?\s*(?:보장|확정)(?!\s*(?:하(?:지|진)\s*않|(?:은|는|이|가)?\s*(?:없|아닙|아니|불가)|여부))/g, '예상 임대수익 구조'],
  [/원금\s*(?:보장|확정)(?!\s*(?:하(?:지|진)\s*않|(?:은|는|이|가)?\s*(?:없|아닙|아니|불가)|여부))/g, '토지·건물 실물 가치'],
  [/(?:매수|투자)\s*(?:강력\s*)?추천/g, '매입 검토 적합'],
  [/확실한\s*수익/g, '예상 현금흐름'],
  [/공실\s*리스크\s*제로/g, '현행 임대 운영 중'],
  [/리스크\s*(?:없음|제로)/g, '위험요인 통제 가능'],
  [/독보적인|압도적인|유일무이한/g, '경쟁력 있는'],
  [/독보적|압도적|유일무이|대박|초대박|꿀\s*매물|노다지/g, '양호'],
  [/\s+([.,])/g, '$1'],
];

export function sanitizeImCopyLexicon(text: string): string {
  let out = String(text || '');
  if (!out.trim()) return out;
  for (const [pattern, replacement] of SANITIZE_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

export function buildImCopyLexiconPromptGuard(): string {
  return [
    '[IM 표준 어휘 및 금지 표현 준칙 (SSOT)]',
    '- 과장·추상 미사여구(희소성, 독보적, 압도적, 대박, 풍부하며 등) 대신 검증 가능한 사실(역 도보 분, 접면 도로 폭, 연면적·임대 현황)을 서술하세요.',
    '- 원금·수익률 보장/확정, 매수 강력 추천, 리스크 없음 등 법적 위험 표현을 절대 사용하지 마세요.',
    '- 직접적 타겟 페르소나 지칭(60대 자산가, 은퇴 부부, 법인 대표 등)을 금지하고, 중립적 금융 어휘(임차인, 소유자, 실투자 수익률, 임대차 재구조화)만 사용하세요.',
    '- 확인되지 않은 용적률·건폐율 상한 완화 확정이나 무허가 증축 가능성을 단정하지 마세요.',
  ].join('\n');
}
