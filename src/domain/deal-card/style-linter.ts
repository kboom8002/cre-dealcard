/**
 * @file src/domain/deal-card/style-linter.ts
 * @description CREDEAL 블라인드 딜카드 통합 문체 안티패턴 린터(STYLE-01~STYLE-10) 및
 *              의미 불변 재검사(Semantic Invariance Re-Check) 포함 결정론 압축 교정기.
 *
 * 4자 통합 마스터 전략서 Wave 2:
 * - 번역체 관형절·목적어 장식·설비 의인화·모호한 보고서 말투·전단지 감탄어·금지 외래어·장점 칸 방어어 탐지
 * - STYLE-10(조사 3연쇄)은 "공시지가" 등 오탐 방지를 위해 감점 전용(차단 미사용)
 * - 정규식 교정 후 원래의 범위·상태·조건 표지어(일부·지상·지하·추정·검토·협의·조건)가 훼손되면 원본 유지
 */

export type StyleAntiPatternId =
  | 'STYLE-01'
  | 'STYLE-02'
  | 'STYLE-03'
  | 'STYLE-04'
  | 'STYLE-05'
  | 'STYLE-06'
  | 'STYLE-07'
  | 'STYLE-08'
  | 'STYLE-09'
  | 'STYLE-10';

export interface StyleLintHit {
  id: StyleAntiPatternId;
  label: string;
  severity: 'block' | 'penalty';
  matched: string;
}

export interface StyleLintReport {
  hits: StyleLintHit[];
  /** 0.0 (완벽) ~ 1.0 (심각한 문체 결함) */
  penaltyScore: number;
  hasHardBlock: boolean;
}

const STYLE_RULES: ReadonlyArray<{
  id: StyleAntiPatternId;
  label: string;
  severity: 'block' | 'penalty';
  weight: number;
  re: RegExp;
  skipWhenDealNote?: boolean;
}> = [
  {
    id: 'STYLE-01',
    label: '번역체 관형절',
    severity: 'penalty',
    weight: 0.35,
    re: /(?:으로|로)\s*(?:나뉘는|이어지는|구성되는|연결되는)\s+/,
  },
  {
    id: 'STYLE-02',
    label: '자명한 수혜자·목적어 장식',
    severity: 'penalty',
    weight: 0.35,
    re: /(?:임차인|방문객|이용객|입주사|내방객)[과와\s·]*(?:임차인|방문객|이용객|입주사|내방객)?[의\s]*(?:편의|이동|접근)[를을]?\s*(?:위한|돕는)\s*/,
  },
  {
    id: 'STYLE-03',
    label: '설비 의인화',
    severity: 'penalty',
    weight: 0.3,
    re: /(?:층간\s*이동을\s*돕는|수직\s*이동을\s*돕는|이동을\s*돕는)\s*승강기/,
  },
  {
    id: 'STYLE-04',
    label: '모호한 보고서 말투',
    severity: 'penalty',
    weight: 0.3,
    re: /(?:공간\s*배치|동선|활용)[의\s]*(?:여지|가능성)$|내\s+.{1,14}(?:검토|추진)$/,
  },
  {
    id: 'STYLE-05',
    label: '중복 가능성 꼬리',
    severity: 'penalty',
    weight: 0.25,
    re: /(?:가능성|여지)\s*(?:보유|존재)$/,
  },
  {
    id: 'STYLE-06',
    label: '추상 명사+우수 단독',
    severity: 'penalty',
    weight: 0.2,
    re: /^(?:대중교통\s*)?(?:편의성?|접근성|가시성|쾌적성|채광)\s*(?:우수|양호|탁월|뛰어남)$/,
  },
  {
    id: 'STYLE-07',
    label: '서술형·개조식 종결',
    severity: 'block',
    weight: 0.5,
    re: /(?:합니다|입니다|됩니다|있음|없음|가능함|예정임|됨)\.?$/,
  },
  {
    id: 'STYLE-08',
    label: '전단지 감탄어·금지 외래어',
    severity: 'block',
    weight: 0.6,
    re: /(?:최고의|완벽한|놓치면|놓칠\s*수\s*없는|강력\s*추천|절호의|초특급|대박|무조건|압도적|독보적|수익\s*보장|황금\s*입지|명품\s*입지|업사이드|다운사이드|밸류애드|밸류업|포텐셜|니즈|솔루션|시너지|캡레이트|배당|앵커)/i,
  },
  {
    id: 'STYLE-09',
    label: '장점 칸 방어어',
    severity: 'penalty',
    weight: 0.4,
    re: /(?:미합의|입주\s*불가|우려|리스크|애로|하자|문제|주의|수익률\s*미달|공실\s*부담|노후\s*건물\s*부담)/,
    skipWhenDealNote: true,
  },
  {
    id: 'STYLE-10',
    label: '조사 3회 이상 연쇄(감점 전용)',
    severity: 'penalty',
    weight: 0.2,
    // "공시지가" 등 오탐 방지를 위해 차단(block)하지 않고 감점 전용으로만 사용
    re: /(?:[가-힣0-9]+(?:은|는|이|가|을|를|의|에|에서|으로|로|와|과)\s+){3,}/,
  },
];

export function inspectDealCardStyleAntiPatterns(
  line: string,
  opts?: { allowDefensiveForDealNote?: boolean },
): StyleLintReport {
  const s = String(line ?? '').trim();
  if (!s) return { hits: [], penaltyScore: 0, hasHardBlock: false };

  const hits: StyleLintHit[] = [];
  let sumWeight = 0;

  for (const rule of STYLE_RULES) {
    if (opts?.allowDefensiveForDealNote && rule.skipWhenDealNote) continue;
    const m = s.match(rule.re);
    if (!m) continue;
    hits.push({
      id: rule.id,
      label: rule.label,
      severity: rule.severity,
      matched: m[0].trim(),
    });
    sumWeight += rule.weight;
  }

  return {
    hits,
    penaltyScore: Math.min(1, Math.round(sumWeight * 100) / 100),
    hasHardBlock: hits.some((h) => h.severity === 'block'),
  };
}

/** 치환 전후 반드시 보존되어야 하는 진실 표지어 토큰 */
const INVARIANT_TRUTH_MARKERS: ReadonlyArray<RegExp> = [
  /일부/,
  /지상/,
  /지하/,
  /공실/,
  /추정/,
  /추산/,
  /협의/,
  /조건/,
  /계획/,
  /검토/,
  /예정/,
  /전세/,
  /렌트프리/,
  /기계식/,
  /자주식/,
];

function preservesSemanticMarkers(before: string, after: string): boolean {
  for (const re of INVARIANT_TRUTH_MARKERS) {
    if (re.test(before) && !re.test(after)) {
      return false;
    }
  }
  return true;
}

/**
 * 번역체·수혜자 장식·중복 꼬리를 현업 압축 명사구로 결정론 교정한다.
 * 교정 결과에서 범위·상태·조건 표지어가 하나라도 사라지면 교정을 롤백(원본 유지)한다.
 */
export function compressBrokerSalesLine(line: string): {
  text: string;
  compressed: boolean;
  preservedModality: boolean;
} {
  const original = String(line ?? '').trim();
  if (!original) {
    return { text: '', compressed: false, preservedModality: true };
  }

  let next = original
    // STYLE-02: "임차인과 방문객 편의를 위한 주차 20대 이상" → "주차 20대 이상 확보"
    .replace(
      /(?:임차인|방문객|이용객|입주사|내방객)[과와\s·]*(?:임차인|방문객|이용객|입주사|내방객)?[의\s]*(?:편의|이동|접근)[를을]?\s*(?:위한|돕는)\s*/g,
      '',
    )
    // STYLE-03: "층간 이동을 돕는 승강기" → "승강기 완비"
    .replace(/(?:층간\s*이동을\s*돕는|수직\s*이동을\s*돕는|이동을\s*돕는)\s*승강기(?:\s*설치)?/g, '승강기 완비')
    // STYLE-01: "인근 지하철역 2곳으로 나뉘는 출퇴근 동선" → "지하철 2개역 도보권 입지"
    .replace(
      /(?:인근\s*)?(?:지하철역?\s*)?([2-5])\s*(?:곳|개역?)\s*(?:으로|로)\s*(?:나뉘는|이어지는|연결되는)\s*(?:출퇴근|이동|보행)\s*동선/g,
      '지하철 $1개역 도보권 입지',
    )
    // STYLE-05: "추가 임대 가능성 보유" → "추가 임대 여력"
    .replace(/(?:추가\s*임대\s*)?(?:가능성|여지)\s*(?:보유|존재)$/g, (m) =>
      m.includes('추가') ? '추가 임대 여력' : '여력',
    )
    // 중복 주차 표현 압축: "주차 20대 이상, 주차 공간 확보" → "주차 20대 이상 확보"
    .replace(/((?:자주식\s*|기계식\s*)?주차\s*\d+대\s*이상)\s*[,·]\s*주차\s*(?:공간|여건)\s*확보/g, '$1 확보')
    // 금지 외래어 순수 현업 한국어 정화
    .replace(/임대\s*업사이드/g, '추가 임대 여력')
    .replace(/업사이드/g, '추가 수익 여력')
    .replace(/리모델링\s*(?:밸류애드|밸류업)/g, '리모델링 수익 개선')
    .replace(/(?:밸류애드|밸류업)/g, '가치 제고')
    .replace(/하방\s*가치/g, '토지가치 비중')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // 주차 수식 제거 후 "주차 20대 이상"만 덩그러니 남으면 "확보" 보강
  if (/^(?:자주식\s*|기계식\s*)?주차\s*\d+대\s*이상$/.test(next)) {
    next = `${next} 확보`;
  }

  if (next === original) {
    return { text: original, compressed: false, preservedModality: true };
  }

  const preserved = preservesSemanticMarkers(original, next);
  if (!preserved) {
    return { text: original, compressed: false, preservedModality: false };
  }

  return { text: next, compressed: true, preservedModality: true };
}
