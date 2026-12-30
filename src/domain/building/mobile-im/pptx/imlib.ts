/**
 * @file imlib.ts
 * @description CREDEAL PPTX 컴포넌트 라이브러리 — PPTX_TEMPLATE_SPEC.md §2~§10 구현
 *
 * 골든 덱(24p)에서 추출한 디자인 시스템의 TypeScript 구현체.
 * 모든 아키타입 빌더는 이 라이브러리의 함수만 조합하여 슬라이드를 구성합니다.
 *
 * 단위: 인치 (pptxgenjs 기본)
 */
import type PptxGenJS from 'pptxgenjs';
import {
  getEditorialEditionSpec,
  resolveEditorialEditionId,
  type EditorialEditionId,
  type EditorialEditionScale,
  type EditorialEditionSpec,
  type PptxThemeTokens,
} from './pptx-theme';
import { textH as computeTextH, fitTextToBox, fitTableCell, getCharWidthInches, simulateTextWrap } from './layout-physics';
import { shortenWithoutEllipsis } from './text-budget';
import { AsyncLocalStorage } from 'node:async_hooks';

// ════════════════════════════════════════
// §2 기하
// ════════════════════════════════════════

export const W = 13.333;   // LAYOUT_WIDE 캔버스 폭
export const H = 7.5;      // 높이
export const M = 0.62;     // 좌우 표준 안전 마진 (SSoT 정본: im.budget.yaml)
export const CW = 12.093;  // 콘텐츠 폭 = W - M*2 (13.333 - 1.24 = 12.093)
export const SAFE_BOTTOM = 6.75; // 안전 지면 하한 (푸터 침범 차단)

export function getEditionId(): EditorialEditionId {
  const store = ActiveThemeStore.getStore();
  return resolveEditorialEditionId(
    store?.THEME_META?.editorialEdition ?? store?.theme?.editorialEdition ?? rawTHEME_META.editorialEdition,
  );
}

export function getEditionSpec(): EditorialEditionSpec {
  return getEditorialEditionSpec(getEditionId());
}

export function isDarkCanvasEdition(): boolean {
  return getEditionSpec().isDarkCanvas;
}

export function getMarginX(): number {
  const ed = getEditionId();
  return ed === 'institutional_standard' ? M : getEditorialEditionSpec(ed).marginX;
}

export function getContentW(): number {
  const ed = getEditionId();
  if (ed === 'institutional_standard') return CW;
  const mx = getEditorialEditionSpec(ed).marginX;
  return Math.round((W - mx * 2) * 1000) / 1000;
}

export function getEditorialScale(): EditorialEditionScale {
  return getEditionSpec().scale;
}

export function setDealRibbonText(text: string): void {
  const store = ActiveThemeStore.getStore();
  if (store) {
    store.THEME_META.dealRibbonText = text;
  } else {
    rawTHEME_META.dealRibbonText = text;
  }
}

/** §6 컬럼 패턴 — 컬럼 폭 계산 */
export const col = (n: number, gap: number): number => (getContentW() - gap * (n - 1)) / n;

/** §6 컬럼 패턴 — i번째 컬럼 x 좌표 */
export const colX = (i: number, w: number, gap: number): number => getMarginX() + i * (w + gap);

/** §6.1 표준 2컬럼 분할 바운더리 */
export interface TwoColBounds {
  left: { x: number; y: number; w: number; h: number };
  right: { x: number; y: number; w: number; h: number };
  gap: number;
}

/**
 * §6.2 정규 2컬럼 분할 프리셋 계산기
 * - 60_40: lw = 7.30", gap = 0.40", rw = 4.393"
 * - 50_50: lw = 5.846", gap = 0.40", rw = 5.847"
 * - 45_55: lw = 5.45", gap = 0.28", rw = 6.363"
 * - stacking: lw = 3.40", gap = 0.30", rw = 8.393"
 */
export function split2Col(
  preset: '60_40' | '50_50' | '45_55' | 'stacking',
  y: number,
  h: number,
  customGap?: number
): TwoColBounds {
  const mx = getMarginX();
  const cw = getContentW();
  let lw = Math.round(cw * 0.604 * 1000) / 1000;
  let gap = customGap ?? 0.40;

  if (getEditionId() === 'institutional_standard') {
    lw = 7.30;
    switch (preset) {
      case '60_40':
        lw = 7.30;
        gap = customGap ?? 0.40;
        break;
      case '50_50':
        gap = customGap ?? 0.40;
        lw = customGap !== undefined ? Math.floor(((CW - gap) / 2) * 1000) / 1000 : 5.846;
        break;
      case '45_55':
        lw = 5.45;
        gap = customGap ?? 0.28;
        break;
      case 'stacking':
        lw = 3.40;
        gap = customGap ?? 0.30;
        break;
    }
  } else {
    switch (preset) {
      case '60_40':
        gap = customGap ?? 0.40;
        lw = Math.round((cw - gap) * 0.62 * 1000) / 1000;
        break;
      case '50_50':
        gap = customGap ?? 0.40;
        lw = Math.floor(((cw - gap) / 2) * 1000) / 1000;
        break;
      case '45_55':
        gap = customGap ?? 0.28;
        lw = Math.round((cw - gap) * 0.46 * 1000) / 1000;
        break;
      case 'stacking':
        gap = customGap ?? 0.30;
        lw = 3.20;
        break;
    }
  }

  const rw = Math.round((cw - lw - gap) * 1000) / 1000;
  const left = { x: mx, y, w: lw, h };
  const right = { x: Math.round((mx + lw + gap) * 1000) / 1000, y, w: rw, h };

  return { left, right, gap };
}


// ════════════════════════════════════════
// §10 provenance 배지 타입 선언 (테마 컨텍스트 참조용)
// ════════════════════════════════════════

// D29 M-5: 정본 9종(+1) 출처 체계 (ontology/provenance.ts 정본)
import type { ProvenanceKind } from '@/domain/ontology';
export type { ProvenanceKind };



// ════════════════════════════════════════
// §3 색 팔레트 (테마 동적 주입 및 AsyncLocalStorage 테마 격리)
// ════════════════════════════════════════

export interface ActiveThemeContext {
  theme: PptxThemeTokens;
  C: Record<string, string>;
  CD: Record<string, string>;
  KR: string;
  TITLE_KR: string;
  NUM: string;
  THEME_META: {
    coverStyle: string;
    layoutStyle: string;
    companyName: string;
    companyTagline: string;
    presetId: string;
    editorialEdition: EditorialEditionId;
    dealRibbonText?: string;
  };
  PV: Record<ProvenanceKind, [string, string, string]>;
}

export const ActiveThemeStore = new AsyncLocalStorage<ActiveThemeContext>();

function createThemeProxy<T extends Record<string, any>>(
  target: T,
  keyExtractor: (ctx: ActiveThemeContext) => T
): T {
  return new Proxy(target, {
    get(t, prop, receiver) {
      const store = ActiveThemeStore.getStore();
      if (store && typeof prop === 'string') {
        const storeMap = keyExtractor(store);
        if (prop in storeMap) {
          return storeMap[prop];
        }
      }
      return Reflect.get(t, prop, receiver);
    },
    set(t, prop, value, receiver) {
      const store = ActiveThemeStore.getStore();
      if (store && typeof prop === 'string') {
        const storeMap = keyExtractor(store);
        (storeMap as any)[prop] = value;
        return true;
      }
      return Reflect.set(t, prop, value, receiver);
    },
    has(t, prop) {
      const store = ActiveThemeStore.getStore();
      if (store && typeof prop === 'string') {
        const storeMap = keyExtractor(store);
        return prop in storeMap || prop in t;
      }
      return Reflect.has(t, prop);
    },
    ownKeys(t) {
      const store = ActiveThemeStore.getStore();
      return store ? Reflect.ownKeys(keyExtractor(store)) : Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, prop) {
      const store = ActiveThemeStore.getStore();
      if (store && typeof prop === 'string') {
        const storeMap = keyExtractor(store);
        if (prop in storeMap) {
          return {
            configurable: true,
            enumerable: true,
            value: storeMap[prop],
            writable: true,
          };
        }
      }
      return Reflect.getOwnPropertyDescriptor(t, prop);
    },
  });
}

/**
 * C: 라이트 슬라이드 색상 팔레트.
 * 기본값은 golden_institutional. withThemeIsolation() 또는 setActiveTheme()으로 안전하게 격리/교체됩니다.
 */
const rawC: Record<string, string> = {
  // 무채 — 지배색
  ink:   '10161F',
  ink2:  '1B2531',
  ink3:  '27333F',
  slate: '2E3A4A',
  body:  '2B3440',
  mute:  '52606D',
  mute2: '64748B',
  line:  'DDE3E8',
  line2: 'EEF1F4',
  bg:    'FFFFFF',
  tint:  'F5F7F9',

  // 브랜드 및 네이비 테마 토큰
  brand: '10161F',
  navy:  '1E3A8A',

  // 액센트 — 프리셋에 따라 황동/네온그린/에메랄드/시안/골드
  brass:  'B98A2E',
  brassD: '8E6A20',
  brassL: 'F2E7CF',
  brassT: 'FBF6EC',
  brassS: 'D4C89A',

  // 의미색 — 장식 금지, 의미가 있을 때만
  green:   '3A7350',
  greenL:  'E7F0EA',
  red:     'A33A3D',
  redL:    'F6E9E9',
  amber:   '96702A',
  amberL:  'F7EFDC',
  blue:    '44637F',
  blueL:   'E9EEF3',
  violet:  '6D4AA8',
  violetL: 'EDE7F6',
};

export const C: Record<string, string> = createThemeProxy(rawC, ctx => ctx.C);

/** 다크 슬라이드 전용 색상 — setActiveTheme() / withThemeIsolation()에 의해 교체 */
const rawCD: Record<string, string> = {
  card:          '1B2531',
  block:         '232F3C',
  border:        '2A3644',
  body:          'A8B2BC',
  mute:          '8A96A2',
  faint:         '6B7885',
  accentBg:      '2A1F12',
  accentBorder:  '5C4620',
  accentText:    'D3C6AC',
  brand:         'FFFFFF',
  navy:          '475569',
};

export const CD: Record<string, string> = createThemeProxy(rawCD, ctx => ctx.CD);

// ════════════════════════════════════════
// §4 타이포
// ════════════════════════════════════════

const rawTypography: { KR: string; TITLE_KR: string; NUM: string } = {
  KR: 'Pretendard',
  TITLE_KR: 'Pretendard',
  NUM: 'Inter',
};

/**
 * Typography Token Proxy:
 * Wraps String.prototype to dynamically resolve the font family from ActiveThemeStore.
 * Ensures concurrent requests under different themes never bleed typography settings,
 * while remaining 100% backward-compatible with archetype call sites importing KR and TITLE_KR.
 */
function createTypographyProxy(
  key: 'KR' | 'TITLE_KR' | 'NUM',
  fallback: string
): string {
  const currentValue = (): string => {
    const store = ActiveThemeStore.getStore();
    return (store ? store[key] : undefined) ?? rawTypography[key] ?? fallback;
  };

  const target = Object.create(String.prototype);
  Object.defineProperties(target, {
    toJSON: {
      value() {
        return currentValue();
      },
      configurable: true,
      enumerable: false,
    },
    [Symbol.toPrimitive]: {
      value() {
        return currentValue();
      },
      configurable: true,
      enumerable: false,
    },
    toString: {
      value() {
        return currentValue();
      },
      configurable: true,
      enumerable: false,
    },
    valueOf: {
      value() {
        return currentValue();
      },
      configurable: true,
      enumerable: false,
    },
    [Symbol.for('nodejs.util.inspect.custom')]: {
      value(_depth: number, opts: { stylize?: (v: string, t: string) => string } | undefined) {
        const current = currentValue();
        return opts && typeof opts.stylize === 'function'
          ? opts.stylize(current, 'string')
          : current;
      },
      configurable: true,
      enumerable: false,
    },
  });

  return new Proxy(target, {
    get(t, prop, receiver) {
      const current = currentValue();

      if (prop === Symbol.toPrimitive) {
        return () => currentValue();
      }
      if (prop === 'toString' || prop === 'valueOf') {
        return () => currentValue();
      }
      if (prop === 'toJSON') {
        return () => currentValue();
      }
      if (prop === 'length') {
        return current.length;
      }
      if (typeof prop === 'string' && !isNaN(Number(prop))) {
        return current[Number(prop)];
      }
      const val = (current as unknown as Record<PropertyKey, unknown>)[prop];
      if (typeof val === 'function') {
        return (val as (...args: unknown[]) => unknown).bind(current);
      }
      return Reflect.get(t, prop, receiver);
    },
    set(_t, _prop, value) {
      const store = ActiveThemeStore.getStore();
      if (store) {
        store[key] = String(value);
        return true;
      }
      rawTypography[key] = String(value);
      return true;
    },
    has(t, prop) {
      const current = currentValue();
      return prop in Object(current) || prop in t;
    },
    ownKeys() {
      const current = currentValue();
      return Reflect.ownKeys(Object(current));
    },
    getOwnPropertyDescriptor(t, prop) {
      const current = currentValue();
      if (prop === 'length') {
        return {
          configurable: true,
          enumerable: false,
          value: current.length,
          writable: false,
        };
      }
      return Reflect.getOwnPropertyDescriptor(t, prop);
    },
  }) as unknown as string;
}

export const KR: string = createTypographyProxy('KR', 'Pretendard');
export const TITLE_KR: string = createTypographyProxy('TITLE_KR', 'Pretendard');
export const NUM: string = createTypographyProxy('NUM', 'Inter');

// ════════════════════════════════════════
// §3.1 테마 동적 주입
// ════════════════════════════════════════

/** 활성 테마 메타데이터 (coverStyle 등 비-색상 속성) */
const rawTHEME_META: {
  coverStyle: string;
  layoutStyle: string;
  companyName: string;
  companyTagline: string;
  presetId: string;
  editorialEdition: EditorialEditionId;
  dealRibbonText?: string;
} = {
  coverStyle: 'institutional_masses',
  layoutStyle: 'classic',
  companyName: '크리딜',
  companyTagline: '상업용 부동산 투자 플랫폼',
  presetId: 'golden_institutional',
  editorialEdition: 'institutional_standard',
  dealRibbonText: undefined,
};

export const THEME_META = createThemeProxy(rawTHEME_META, ctx => ctx.THEME_META);

const rawPV: Record<ProvenanceKind, [string, string, string]> = {
  registry:               ['✓ 등기·대장',    rawC.green,  rawC.greenL ],
  public_api:             ['✓ 공공데이터',   rawC.green,  rawC.greenL ],
  public_api_identified:  ['✓ 공공+중개인',  rawC.green,  rawC.greenL ],
  broker_aug:             ['● 현장확인',     rawC.blue,   rawC.blueL  ],
  expert:                 ['★ 전문가검증',   rawC.amber,  rawC.amberL ],
  ledger:                 ['✓ 원장확인',     rawC.green,  rawC.greenL ],
  seller:                 ['▲ 매도인고지',   rawC.violet, rawC.violetL],
  broker:                 ['● 중개인입력',   rawC.blue,   rawC.blueL  ],
  derived:                ['◈ 파생계산',     rawC.mute,   rawC.line2  ],
  assumed:                ['◇ AI추정·가정',  rawC.mute,   rawC.line2  ],
};

export const PV: Record<ProvenanceKind, [string, string, string]> = createThemeProxy(rawPV, ctx => ctx.PV);

export function buildThemeContext(theme: PptxThemeTokens): ActiveThemeContext {
  const themeC: Record<string, string> = {
    ink:     theme.ink,
    ink2:    theme.ink2,
    ink3:    theme.ink3,
    slate:   theme.slate,
    body:    theme.body,
    mute:    theme.mute,
    mute2:   theme.mute2,
    line:    theme.line,
    line2:   theme.line2,
    bg:      theme.bg,
    tint:    theme.tint,
    brass:   theme.accent,
    brassD:  theme.accentD,
    brassL:  theme.accentL,
    brassT:  theme.accentT,
    brassS:  theme.accentSoft || theme.accentL,
    green:   theme.green,
    greenL:  theme.greenL,
    red:     theme.red,
    redL:    theme.redL,
    amber:   theme.amber,
    amberL:  theme.amberL,
    blue:    theme.blue,
    blueL:   theme.blueL,
    violet:  theme.violet,
    violetL: theme.violetL,
    brand:   theme.ink,
    navy:    theme.slate || '1E3A8A',
  };

  const themeCD: Record<string, string> = {
    card:          theme.darkCard,
    block:         theme.darkBlock,
    border:        theme.darkBorder,
    body:          theme.darkBody,
    mute:          theme.darkMute,
    faint:         theme.darkFaint,
    accentBg:      theme.darkAccentBg,
    accentBorder:  theme.darkAccentBorder,
    accentText:    theme.darkAccentText,
    brand:         'FFFFFF',
    navy:          theme.darkBorder || '475569',
  };

  const themeKR = theme.bodyFont || 'Pretendard';
  const themeTITLE_KR = theme.titleFont || themeKR;
  const themeNUM = theme.numFont || 'Inter';

  const themeMeta = {
    coverStyle:       theme.coverStyle,
    layoutStyle:      theme.layoutStyle,
    companyName:      theme.companyName,
    companyTagline:   theme.companyTagline,
    presetId:         theme.presetId,
    editorialEdition: resolveEditorialEditionId(theme.editorialEdition),
    dealRibbonText:   undefined as string | undefined,
  };

  const themePV: Record<ProvenanceKind, [string, string, string]> = {
    registry:               ['✓ 등기·대장',    themeC.green,  themeC.greenL ],
    public_api:             ['✓ 공공데이터',   themeC.green,  themeC.greenL ],
    public_api_identified:  ['✓ 공공+중개인',  themeC.green,  themeC.greenL ],
    broker_aug:             ['● 현장확인',     themeC.blue,   themeC.blueL  ],
    expert:                 ['★ 전문가검증',   themeC.amber,  themeC.amberL ],
    ledger:                 ['✓ 원장확인',     themeC.green,  themeC.greenL ],
    seller:                 ['▲ 매도인고지',   themeC.violet, themeC.violetL],
    broker:                 ['● 중개인입력',   themeC.blue,   themeC.blueL  ],
    derived:                ['◈ 파생계산',     themeC.mute,   themeC.line2  ],
    assumed:                ['◇ AI추정·가정',  themeC.mute,   themeC.line2  ],
  };

  return {
    theme,
    C: themeC,
    CD: themeCD,
    KR: themeKR,
    TITLE_KR: themeTITLE_KR,
    NUM: themeNUM,
    THEME_META: themeMeta,
    PV: themePV,
  };
}

/**
 * 활성 테마를 설정합니다.
 * pptx-renderer에서 렌더링 전에 호출하면,
 * 이후 모든 아키타입/imlib 함수가 해당 프리셋의 색상을 사용합니다.
 */
export function setActiveTheme(theme: PptxThemeTokens): void {
  const store = ActiveThemeStore.getStore();
  const targetC = store ? store.C : rawC;
  const targetCD = store ? store.CD : rawCD;
  const targetMeta = store ? store.THEME_META : rawTHEME_META;
  const targetPV = store ? store.PV : rawPV;

  // ── 라이트 팔레트 ──
  Object.assign(targetC, {
    ink:     theme.ink,
    ink2:    theme.ink2,
    ink3:    theme.ink3,
    slate:   theme.slate,
    body:    theme.body,
    mute:    theme.mute,
    mute2:   theme.mute2,
    line:    theme.line,
    line2:   theme.line2,
    bg:      theme.bg,
    tint:    theme.tint,
    brand:   theme.ink,
    navy:    theme.slate || '1E3A8A',
    // 액센트: theme.accent → C.brass (모든 아키타입이 brass로 참조)
    brass:   theme.accent,
    brassD:  theme.accentD,
    brassL:  theme.accentL,
    brassT:  theme.accentT,
    // 의미색
    green:   theme.green,
    greenL:  theme.greenL,
    red:     theme.red,
    redL:    theme.redL,
    amber:   theme.amber,
    amberL:  theme.amberL,
    blue:    theme.blue,
    blueL:   theme.blueL,
    violet:  theme.violet,
    violetL: theme.violetL,
  });

  // ── 다크 팔레트 ──
  Object.assign(targetCD, {
    card:          theme.darkCard,
    block:         theme.darkBlock,
    border:        theme.darkBorder,
    body:          theme.darkBody,
    mute:          theme.darkMute,
    faint:         theme.darkFaint,
    accentBg:      theme.darkAccentBg,
    accentBorder:  theme.darkAccentBorder,
    accentText:    theme.darkAccentText,
    brand:         'FFFFFF',
    navy:          theme.darkBorder || '475569',
  });

  // ── 타이포 ──
  const nextKR = theme.bodyFont || 'Pretendard';
  const nextTitleKR = theme.titleFont || nextKR;
  const nextNUM = theme.numFont || 'Inter';
  if (store) {
    store.KR = nextKR;
    store.TITLE_KR = nextTitleKR;
    store.NUM = nextNUM;
  } else {
    rawTypography.KR = nextKR;
    rawTypography.TITLE_KR = nextTitleKR;
    rawTypography.NUM = nextNUM;
  }

  // ── 메타 ──
  Object.assign(targetMeta, {
    coverStyle:       theme.coverStyle,
    layoutStyle:      theme.layoutStyle,
    companyName:      theme.companyName,
    companyTagline:   theme.companyTagline,
    presetId:         theme.presetId,
    editorialEdition: resolveEditorialEditionId(theme.editorialEdition),
  });

  // ── PV (provenance 배지) 색상 갱신 — D29 M-5 정본 9종 ──
  targetPV.registry              = ['✓ 등기·대장',    targetC.green,  targetC.greenL ];
  targetPV.public_api            = ['✓ 공공데이터',   targetC.green,  targetC.greenL ];
  targetPV.public_api_identified = ['✓ 공공+중개인',  targetC.green,  targetC.greenL ];
  targetPV.broker_aug            = ['● 현장확인',     targetC.blue,   targetC.blueL  ];
  targetPV.expert                = ['★ 전문가검증',   targetC.amber,  targetC.amberL ];
  targetPV.ledger                = ['✓ 원장확인',     targetC.green,  targetC.greenL ];
  targetPV.seller                = ['▲ 매도인고지',   targetC.violet, targetC.violetL];
  targetPV.broker                = ['● 중개인입력',   targetC.blue,   targetC.blueL  ];
  targetPV.derived               = ['◈ 파생계산',     targetC.mute,   targetC.line2  ];
  targetPV.assumed               = ['◇ AI추정·가정',  targetC.mute,   targetC.line2  ];
}

/**
 * 테마 격리 래퍼: 동시 렌더링 시 테마 오염을 방지합니다.
 * AsyncLocalStorage를 사용하여 비동기 실행 컨텍스트별로 테마를 완전 격리합니다.
 */
export async function withThemeIsolation<T>(theme: PptxThemeTokens, fn: () => Promise<T>): Promise<T> {
  const ctx = buildThemeContext(theme);
  return ActiveThemeStore.run(ctx, fn);
}

/** 활성 테마 토큰 반환 */
export function getActiveTheme(): PptxThemeTokens | undefined {
  return ActiveThemeStore.getStore()?.theme;
}

/** 활성 바디 폰트 반환 */
export function getActiveKR(): string {
  return ActiveThemeStore.getStore()?.KR ?? rawTypography.KR;
}

/** 활성 타이틀 폰트 반환 */
export function getActiveTitleKR(): string {
  return ActiveThemeStore.getStore()?.TITLE_KR ?? rawTypography.TITLE_KR;
}

// 레거시 코드 호환 매핑
/** @deprecated D29 M-5: 레거시 5종 → 정본 9종 */
export const LEGACY_PROVENANCE_MAP: Record<string, ProvenanceKind> = {
  pub: 'public_api',
  exp: 'expert',
  sel: 'seller',
  brk: 'broker',
  ai: 'assumed',
};


// ════════════════════════════════════════
// §8.1 구조 컴포넌트
// ════════════════════════════════════════

type Slide = ReturnType<PptxGenJS['addSlide']>;

/** 밝은 슬라이드 생성 — 순백 배경 (§7 스펙) */
export function light(pres: PptxGenJS): Slide {
  const s = pres.addSlide();
  s.background = { fill: C.bg };
  return s;
}

/** 어두운 슬라이드 생성 */
export function dark(pres: PptxGenJS): Slide {
  const s = pres.addSlide();
  s.background = { fill: isDarkCanvasEdition() ? C.bg : C.ink };
  return s;
}

/**
 * Fits slide header title within available width using fitTextToBox.
 * Fits down to 16pt on 1 line. If title cannot fit on 1 line, expands to 2 lines
 * and flags isTwoLine = true so subtitle (sub) and following elements can be pushed down.
 */
function fitTitleHeader(cleanTitle: string, titleW: number, initialFs: number, defaultH: number = 0.42) {
  let titleFit = fitTextToBox(cleanTitle, titleW, defaultH, {
    minFontSize: 16,
    maxFontSize: initialFs,
    targetLines: 1,
    allowTruncate: false,
  });
  let isTwoLine = false;
  if (titleFit.lines.length > 1 || titleFit.requiredHeight > defaultH + 0.02) {
    titleFit = fitTextToBox(cleanTitle, titleW, 0.85, {
      minFontSize: 14,
      maxFontSize: Math.min(initialFs, 18),
      targetLines: 2,
      allowTruncate: true,
    });
    isTwoLine = titleFit.lines.length > 1;
  }
  const titleH = isTwoLine ? Math.max(0.68, titleFit.requiredHeight) : defaultH;
  return { titleFit, isTwoLine, titleH };
}

/**
 * Basic IM(credeal_basic): 한글 소형 키커('요약'/'요약')의 동어 반복을 막으면서
 * CBRE/JLL 급 프라임 기관용 영문 섹션 마이크로 키커를 매핑한다.
 */
export function isKickerSuppressed(): boolean {
  return THEME_META.presetId === 'credeal_basic';
}

export function resolveInstitutionalMicroKicker(rawKicker: string, cleanTitle: string): string {
  const t = `${rawKicker || ''} ${cleanTitle || ''}`.trim();
  const pageFraction = cleanTitle.match(/\((\d+\/\d+)\)/)?.[1];
  const suffix = pageFraction ? ` (${pageFraction})` : '';

  if (/기대수익률\s*임대차|Expected\s*Rent\s*Roll/i.test(t)) return `PRO-FORMA RENT ROLL${suffix}`;
  if (/점유|인도|Occupancy|Handover/i.test(t)) return `OCCUPANCY & HANDOVER${suffix}`;
  if (/임대차|렌트롤|스태킹|Rent\s*Roll|Stacking/i.test(t)) return `RENT ROLL & TENANCY${suffix}`;
  if (/요약|핵심\s*투자\s*지표|Executive\s*Summary|Summary/i.test(t)) return 'EXECUTIVE SUMMARY';
  if (/물건\s*개요|건축물\s*개요|자산\s*개요|Property\s*Overview|Building/i.test(t)) return 'PROPERTY OVERVIEW';
  if (/입지|접근성|교통|Location/i.test(t)) return 'LOCATION & ACCESSIBILITY';
  if (/토지|용도지역|지적|Land|Zoning/i.test(t)) return 'LAND & ZONING REGULATION';
  if (/공실\s*현황|Vacancy\s*&\s*Occupancy/i.test(t)) return 'VACANCY & OCCUPANCY REVIEW';
  if (/매수[·/]임차|매입[·/]임차|비용\s*비교|Ownership\s*vs/i.test(t)) return 'OWNERSHIP COST REVIEW';
  if (/가격\s*근거|가치개선|Value-Add\s*&\s*Comps/i.test(t)) return 'VALUE-ADD & COMPS';
  if (/수익률|밸류에이션|재무|Yield|Valuation/i.test(t)) return 'YIELD & VALUATION';
  if (/실사|Inspection/i.test(t)) return `SITE INSPECTION${suffix}`;
  if (/사진|전경|갤러리|Gallery|Photo/i.test(t)) return `PROPERTY GALLERY${suffix}`;
  if (/문의|유의사항|면책|Closing|Disclaimer/i.test(t)) return 'INQUIRY & DISCLAIMER';
  if (/시세|거래\s*사례|실거래|Comparable|Market\s*Comps/i.test(t)) return 'MARKET COMPS';
  if (/매입\s*후|전략|밸류애드|Value/i.test(t)) return 'VALUE-ADD STRATEGY';

  const asciiOnly = String(rawKicker || '').trim();
  if (asciiOnly && /^[A-Za-z0-9\s&·/\-()]+$/.test(asciiOnly)) {
    return asciiOnly.toUpperCase();
  }
  return 'INVESTMENT MEMORANDUM';
}

export function resolveKoreanChapterLabel(numStr: string, rawKicker: string, cleanTitle: string): string {
  const t = `${rawKicker || ''} ${cleanTitle || ''}`.trim();
  const chNum = Number(numStr);
  const chPrefix = Number.isFinite(chNum) && chNum > 0 ? `제${chNum}장` : '';

  let korSection = '매각 브리핑';
  if (/요약|핵심\s*투자|Summary/i.test(t)) korSection = cleanTitle === '요약' ? '핵심 투자 개요' : '핵심 투자 요약';
  else if (/물건\s*개요|건축물|자산\s*개요|Overview/i.test(t)) korSection = '건축물 및 매매 개요';
  else if (/입지|접근성|교통|Location/i.test(t)) korSection = '입지 및 교통 여건';
  else if (/토지|용도지역|지적|Land/i.test(t)) korSection = '토지 및 공법 현황';
  else if (/점유|인도|Occupancy|Handover/i.test(t)) korSection = '사옥 점유 및 인도 조건';
  else if (/임대차|렌트롤|스태킹|Rent\s*Roll/i.test(t)) korSection = '층별 임대차 현황';
  else if (/공실\s*현황|Vacancy\s*&\s*Occupancy/i.test(t)) korSection = '공실 보유 및 활용 검토';
  else if (/매수[·/]임차|매입[·/]임차|비용\s*비교|임차\s*기준비용|사옥\s*매입\s*검토|Ownership\s*vs/i.test(t)) korSection = '자가 매입 · 임차 비용 비교';
  else if (/수익률|밸류에이션|재무|Yield/i.test(t)) korSection = '매매가 및 수익 구조';
  else if (/시세|거래\s*사례|실거래|Comparable/i.test(t)) korSection = '주변 시세 및 실거래 비교';
  else if (/사진|전경|갤러리|Gallery/i.test(t)) korSection = '현장 사진';
  else if (/문의|유의사항|면책|Closing/i.test(t)) korSection = '담당 중개사무소 안내';

  // H-06: 제목(cleanTitle)과 장(chapter) 라벨이 동일 문자열(또는 연속 페이지 접두 일치)이면 키커·제목 중복 출력 방지
  const trimmedTitle = String(cleanTitle || '').replace(/\s+/g, ' ').trim();
  const normKor = korSection.replace(/\s+/g, ' ').trim();
  if (trimmedTitle && (trimmedTitle === normKor || trimmedTitle.startsWith(normKor))) {
    if (trimmedTitle.startsWith('층별 임대차 현황')) korSection = '임대차 명세';
    else if (trimmedTitle.startsWith('현장 사진')) korSection = '자산 전경 사진';
    else if (trimmedTitle.startsWith('물건 개요')) korSection = '건축물 · 매매 개요';
    else korSection = `${korSection} 브리핑`;
  }

  return chPrefix ? `${chPrefix}  ·  ${korSection}` : korSection;
}

function renderNonStandardEditionHeader(
  s: Slide,
  numStr: string,
  cleanKicker: string,
  cleanTitle: string,
  sub?: string,
  onDark?: boolean,
): boolean {
  const editionId = getEditionId();
  if (editionId === 'institutional_standard') return false;

  const spec = getEditionSpec();
  const mx = getMarginX();
  const cw = getContentW();
  const scale = spec.scale;
  const microKicker = resolveInstitutionalMicroKicker(cleanKicker, cleanTitle);
  const titleColor = onDark && !spec.isDarkCanvas ? 'FFFFFF' : C.ink;
  const subColor = onDark && !spec.isDarkCanvas ? CD.mute : C.mute;

  switch (spec.headerGrammar) {
    case 'swiss_index': {
      const safeHeaderW = cw / 1.08;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, safeHeaderW, scale.L1_TITLE, 0.42);
      const indexLeft = numStr ? `${numStr}  —  ${microKicker}` : microKicker;
      s.addText(indexLeft, {
        x: mx, y: 0.38, w: cw * 0.72, h: 0.20,
        fontFace: NUM, fontSize: 9.2, bold: true, color: C.mute, charSpacing: 1.5, valign: 'middle', margin: 0,
      });
      s.addText('ARCHITECTURAL BRIEF', {
        x: mx + cw * 0.72, y: 0.38, w: cw * 0.28, h: 0.20,
        fontFace: NUM, fontSize: 8.8, bold: false, color: C.mute, charSpacing: 1.5, align: 'right', valign: 'middle', margin: 0,
      });
      const titleY = 0.60;
      s.addText(titleFit.displayText, {
        x: mx, y: titleY, w: cw, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: titleColor,
        fontFace: TITLE_KR, valign: 'middle', margin: 0, shrinkText: true,
      });
      const subY = isTwoLine ? Math.max(1.03, titleY + titleH + 0.03) : 1.03;
      if (sub) {
        s.addText(sub, {
          x: mx, y: subY, w: cw, h: 0.22,
          fontSize: 10.2, color: subColor, fontFace: KR, valign: 'middle', margin: 0,
        });
      }
      const ruleY = sub ? subY + 0.24 : (isTwoLine ? titleY + titleH + 0.06 : 1.08);
      s.addShape('line', {
        x: mx, y: ruleY, w: cw, h: 0,
        line: { color: onDark && !spec.isDarkCanvas ? CD.border : C.ink, width: 0.6 },
      });
      return true;
    }

    case 'korean_chapter': {
      const safeHeaderW = cw / 1.08;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, safeHeaderW, scale.L1_TITLE, 0.44);
      const chapterLabel = resolveKoreanChapterLabel(numStr, cleanKicker, cleanTitle);
      s.addText(chapterLabel, {
        x: mx, y: 0.36, w: cw, h: 0.24,
        fontFace: KR, fontSize: 10.5, bold: true,
        color: onDark ? (CD.accentText || 'F5EFE2') : C.brass,
        valign: 'middle', margin: 0,
      });
      const titleY = 0.62;
      s.addText(titleFit.displayText, {
        x: mx, y: titleY, w: cw, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: titleColor,
        fontFace: TITLE_KR, valign: 'middle', margin: 0, shrinkText: true,
      });
      const subY = isTwoLine ? Math.max(1.06, titleY + titleH + 0.03) : 1.06;
      if (sub) {
        s.addText(sub, {
          x: mx, y: subY, w: cw, h: 0.24,
          fontSize: 11.2, color: subColor, fontFace: KR, valign: 'middle', margin: 0,
        });
      }
      const ruleY = sub ? subY + 0.26 : (isTwoLine ? titleY + titleH + 0.05 : 1.10);
      s.addShape('line', {
        x: mx, y: ruleY, w: cw, h: 0,
        line: { color: onDark ? C.brass : C.brass, width: 1.2 },
      });
      s.addShape('line', {
        x: mx, y: ruleY + 0.035, w: cw, h: 0,
        line: { color: onDark ? CD.border : C.line, width: 0.5 },
      });
      return true;
    }

    case 'magazine_masthead': {
      const mastAccent = onDark && !spec.isDarkCanvas ? (CD.accentText || 'F4A261') : C.brass;
      s.addShape('line', {
        x: mx, y: 0.34, w: cw, h: 0,
        line: { color: onDark ? CD.border : C.ink, width: 0.85 },
      });
      const mastLeft = numStr ? `SECTION ${numStr}  ·  ${microKicker}` : microKicker;
      s.addText(mastLeft, {
        x: mx, y: 0.39, w: cw * 0.70, h: 0.20,
        fontFace: NUM, fontSize: 9.0, bold: true, color: mastAccent, charSpacing: 1.8, valign: 'middle', margin: 0,
      });
      s.addText('PROPERTY MONOGRAPH', {
        x: mx + cw * 0.70, y: 0.39, w: cw * 0.30, h: 0.20,
        fontFace: NUM, fontSize: 8.8, bold: true, color: onDark ? CD.mute : C.mute, charSpacing: 1.5, align: 'right', valign: 'middle', margin: 0,
      });
      const safeHeaderW = cw / 1.08;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, safeHeaderW, scale.L1_TITLE, 0.42);
      const titleY = 0.61;
      s.addText(titleFit.displayText, {
        x: mx, y: titleY, w: cw, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: titleColor,
        fontFace: TITLE_KR, valign: 'middle', margin: 0, shrinkText: true,
      });
      const ruleY = isTwoLine ? titleY + titleH + 0.05 : 1.08;
      s.addShape('line', {
        x: mx, y: ruleY, w: cw, h: 0,
        line: { color: onDark ? CD.border : C.line, width: 0.55 },
      });
      s.addShape('rect', {
        x: mx, y: ruleY - 0.015, w: 1.80, h: 0.03,
        fill: { color: mastAccent },
      });
      return true;
    }

    case 'dark_bento_header': {
      const pillW = numStr ? 0.48 : 0;
      if (numStr) {
        s.addShape('roundRect', {
          x: mx, y: 0.37, w: pillW, h: 0.22,
          rectRadius: 0.05,
          fill: { color: CD.accentBg || '262012' },
          line: { color: C.brass, width: 0.6 },
        });
        s.addText(numStr, {
          x: mx, y: 0.37, w: pillW, h: 0.22,
          fontFace: NUM, fontSize: 9.2, bold: true, color: C.brass, align: 'center', valign: 'middle', margin: 0,
        });
      }
      s.addText(microKicker, {
        x: mx + (numStr ? pillW + 0.12 : 0), y: 0.37, w: cw - pillW - 0.12, h: 0.22,
        fontFace: NUM, fontSize: 9.0, bold: true, color: C.brass, charSpacing: 2.0, valign: 'middle', margin: 0,
      });
      const safeHeaderW = cw / 1.08;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, safeHeaderW, scale.L1_TITLE, 0.42);
      const titleY = 0.62;
      s.addText(titleFit.displayText, {
        x: mx, y: titleY, w: cw, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: 'F8FAFC',
        fontFace: TITLE_KR, valign: 'middle', margin: 0, shrinkText: true,
      });
      const ruleY = isTwoLine ? titleY + titleH + 0.05 : 1.09;
      s.addShape('line', {
        x: mx, y: ruleY, w: cw, h: 0,
        line: { color: C.line, width: 0.6 },
      });
      s.addShape('line', {
        x: mx, y: ruleY, w: 1.60, h: 0,
        line: { color: C.brass, width: 1.6 },
      });
      return true;
    }

    case 'ic_deal_ribbon': {
      const ribbonText = THEME_META.dealRibbonText;
      const suppressOnThisSlide = /요약|Executive\s*Summary|Summary|물건\s*개요|Property\s*Overview|현장\s*사진|현장\s*실사|문의|유의사항|Gallery|Inspection|Closing/i.test(`${cleanKicker} ${cleanTitle}`);
      const hasRibbon = Boolean(ribbonText && !onDark && !suppressOnThisSlide);
      const ribbonW = hasRibbon ? 4.65 : 0;
      const availTitleW = hasRibbon ? cw - ribbonW - 0.22 : cw;
      const safeHeaderW = availTitleW / 1.08;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, safeHeaderW, scale.L1_TITLE, 0.40);

      const kickerLabel = numStr ? `${numStr}  |  ${microKicker}` : microKicker;
      s.addText(kickerLabel, {
        x: mx, y: 0.36, w: availTitleW, h: 0.20,
        fontFace: NUM, fontSize: 8.8, bold: true, color: onDark && !spec.isDarkCanvas ? (CD.accentText || 'E0F2FE') : C.brass, charSpacing: 1.6, valign: 'middle', margin: 0,
      });
      const titleY = 0.58;
      s.addText(titleFit.displayText, {
        x: mx, y: titleY, w: availTitleW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: titleColor,
        fontFace: TITLE_KR, valign: 'middle', margin: 0, shrinkText: true,
      });

      if (hasRibbon && ribbonText) {
        const rx = mx + cw - ribbonW;
        s.addShape('rect', {
          x: rx, y: 0.38, w: ribbonW, h: 0.56,
          fill: { color: C.brassT || 'F0F6FC' },
          line: { color: C.brass, width: 0.75 },
        });
        s.addShape('rect', {
          x: rx, y: 0.38, w: 0.05, h: 0.56,
          fill: { color: C.ink },
        });
        const [ribbonTopLine, ribbonBotLine] = ribbonText.includes('\n')
          ? ribbonText.split('\n', 2)
          : ['', ribbonText];
        if (ribbonTopLine) {
          s.addText('DEAL SUMMARY', {
            x: rx + 0.14, y: 0.41, w: 1.45, h: 0.18,
            fontFace: NUM, fontSize: 8.2, bold: true, color: C.brass, charSpacing: 1.2, valign: 'middle', margin: 0,
          });
          s.addText(ribbonTopLine, {
            x: rx + 1.60, y: 0.41, w: ribbonW - 1.68, h: 0.18,
            fontFace: KR, fontSize: 8.6, bold: true, color: C.ink, align: 'right', valign: 'middle', shrinkText: true, margin: 0,
          });
          s.addText(ribbonBotLine, {
            x: rx + 0.14, y: 0.60, w: ribbonW - 0.22, h: 0.30,
            fontFace: KR, fontSize: 9.5, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
          });
        } else {
          s.addText('DEAL SUMMARY', {
            x: rx + 0.14, y: 0.41, w: ribbonW - 0.22, h: 0.18,
            fontFace: NUM, fontSize: 8.2, bold: true, color: C.brass, charSpacing: 1.2, valign: 'middle', margin: 0,
          });
          s.addText(ribbonText, {
            x: rx + 0.14, y: 0.60, w: ribbonW - 0.22, h: 0.30,
            fontFace: KR, fontSize: 9.5, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
          });
        }
      }

      const ruleY = isTwoLine ? titleY + titleH + 0.05 : 1.06;
      s.addShape('line', {
        x: mx, y: ruleY, w: cw, h: 0,
        line: { color: onDark ? CD.border : C.ink, width: 1.2 },
      });
      return true;
    }

    default:
      return false;
  }
}

/** §5 밝은 슬라이드 제목 블록 — layoutStyle 분기 */
export function head(
  s: Slide,
  num: number | string,
  kicker: string,
  title: string,
  sub?: string,
): void {
  const numStr = typeof num === 'number' ? (num > 0 ? String(num).padStart(2, '0') : '') : num;
  const style = THEME_META.layoutStyle;

  // 프리미엄 템플릿 및 일반 템플릿 공통: 제목/키커에서 모든 이모지 및 Variation Selector, 깨진 기호 제거
  const sanitizeText = (txt: string) => (txt || '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u{FE00}-\u{FE0F}\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}🟢🔵🔶💡🚇🛣️🚗🏥🏢☕⚖️📋🔒⚠️🔍🛡️]/gu, '')
    .replace(/^[#\s•·\-*]+/g, '')
    .trim();

  const cleanTitle = sanitizeText(title) || '개요';
  const cleanKicker = sanitizeText(kicker) || kicker;
  const hideKicker = isKickerSuppressed();

  if (renderNonStandardEditionHeader(s, numStr, cleanKicker, cleanTitle, sub, false)) {
    return;
  }

  switch (style) {
    // ── modern: 좌측 액센트 세로 바 + 좌정렬 ──
    case 'modern': {
      const titleW = CW - 0.20;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 22, 0.42);
      const titleY = 0.62;
      const subY = isTwoLine ? Math.max(1.04, titleY + titleH + 0.04) : 1.04;
      const barH = sub ? (subY + 0.24 - 0.42) : (titleY + titleH - 0.42);

      // 좌측 액센트 세로 바 - sub 유무에 맞춘 완벽한 수직 정렬
      s.addShape('rect', {
        x: M, y: 0.42, w: 0.05, h: barH,
        fill: { color: C.brass },
      });
      s.addText(hideKicker ? numStr : `${numStr}  ${kicker}`, {
        x: M + 0.20, y: 0.42, w: titleW, h: 0.20,
        fontSize: 9.5, bold: true, color: C.brass,
        fontFace: NUM, charSpacing: 2, margin: 0,
      });
      s.addText(titleFit.displayText, {
        x: M + 0.20, y: titleY, w: titleW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: C.ink,
        fontFace: TITLE_KR, margin: 0, shrinkText: true,
      });
      if (sub) {
        s.addText(sub, {
          x: M + 0.20, y: subY, w: titleW, h: 0.24,
          fontSize: 10.5, color: C.mute, fontFace: KR, margin: 0,
        });
      }
      break;
    }

    // ── executive: 중앙 정렬 + 상하 골드 라인 ──
    case 'executive': {
      const titleW = CW;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 26, 0.46);
      const titleY = 0.68;
      const subY = isTwoLine ? Math.max(1.10, titleY + titleH + 0.04) : 1.10;
      const goldLineY = sub ? subY + 0.26 : titleY + titleH + 0.06;

      // 상단 가는 라인
      s.addShape('line', {
        x: M, y: 0.38, w: CW, h: 0,
        line: { color: C.brass, width: 0.5 },
      });
      // 중앙 정렬 kicker
      s.addText(hideKicker ? numStr : `${numStr}  ·  ${kicker}`, {
        x: M, y: 0.48, w: CW, h: 0.22,
        fontSize: 9, bold: true, color: C.brass,
        fontFace: NUM, charSpacing: 3, margin: 0, align: 'center',
      });
      // 중앙 정렬 title
      s.addText(titleFit.displayText, {
        x: M, y: titleY, w: CW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: C.ink,
        fontFace: TITLE_KR, margin: 0, align: 'center', shrinkText: true,
      });
      // 하단 골드 라인
      s.addShape('line', {
        x: M + CW * 0.3, y: goldLineY, w: CW * 0.4, h: 0,
        line: { color: C.brass, width: 1 },
      });
      if (sub) {
        s.addText(sub, {
          x: M, y: subY, w: CW, h: 0.22,
          fontSize: 11, color: C.mute, fontFace: KR, margin: 0, align: 'center',
        });
      }
      break;
    }

    // ── minimal: 깔끔한 좌정렬 + 얇은 구분선 ──
    case 'minimal': {
      const titleW = CW;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 21, 0.38);
      const titleY = 0.72;
      const subY = isTwoLine ? Math.max(1.08, titleY + titleH + 0.04) : 1.08;
      const lineY = sub ? subY + 0.26 : titleY + titleH + 0.06;

      if (numStr) {
        s.addText(numStr, {
          x: M, y: 0.48, w: 0.36, h: 0.24,
          fontSize: 10, bold: true, color: C.mute2,
          fontFace: NUM, margin: 0,
        });
      }
      if (!hideKicker) s.addText(kicker, {
        x: M + 0.40, y: 0.48, w: CW - 0.40, h: 0.20,
        fontSize: 8.5, bold: true, color: C.mute,
        fontFace: NUM, charSpacing: 1.5, margin: 0,
      });
      s.addText(titleFit.displayText, {
        x: M, y: titleY, w: CW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: C.ink,
        fontFace: TITLE_KR, margin: 0, shrinkText: true,
      });
      // 미니멀 구분선
      s.addShape('line', {
        x: M, y: lineY, w: 2.5, h: 0,
        line: { color: C.brass, width: 1.5 },
      });
      if (sub) {
        s.addText(sub, {
          x: M, y: subY, w: CW, h: 0.22,
          fontSize: 10.5, color: C.mute, fontFace: KR, margin: 0,
        });
      }
      break;
    }

    // ── dramatic: 전폭 액센트 그라데이션 스트립 ──
    case 'dramatic': {
      const titleW = CW - 0.70;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 24, 0.44);
      const titleY = 0.58;
      const subY = isTwoLine ? Math.max(1.02, titleY + titleH + 0.04) : 1.02;
      const stripH = Math.max(1.00, (sub ? subY + 0.24 : titleY + titleH + 0.08) - 0.30);

      // 전폭 다크 스트립
      s.addShape('rect', {
        x: 0, y: 0.30, w: W, h: stripH,
        fill: { color: C.ink },
      });
      // 좌측 액센트 블록
      s.addShape('rect', {
        x: 0, y: 0.30, w: 0.12, h: stripH,
        fill: { color: C.brass },
      });
      // 큰 번호
      if (numStr) {
        s.addText(numStr, {
          x: M, y: 0.36, w: 0.60, h: 0.50,
          fontSize: 28, bold: true, color: C.brass,
          fontFace: NUM, margin: 0,
        });
      }
      if (!hideKicker) s.addText(kicker, {
        x: M + 0.70, y: 0.36, w: CW - 0.70, h: 0.22,
        fontSize: 9, bold: true, color: C.brass,
        fontFace: NUM, charSpacing: 2.5, margin: 0,
      });
      s.addText(titleFit.displayText, {
        x: M + 0.70, y: titleY, w: titleW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF',
        fontFace: TITLE_KR, margin: 0, shrinkText: true,
      });
      if (sub) {
        s.addText(sub, {
          x: M + 0.70, y: subY, w: titleW, h: 0.22,
          fontSize: 10, color: CD.mute, fontFace: KR, margin: 0,
        });
      }
      break;
    }

    // ── open_frame: 미니멀 오픈 프레임 + 직각 라인 액센트 ──
    case 'open_frame': {
      const titleW = CW - 0.54;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 23, 0.40);
      const titleY = 0.70;
      const subY = isTwoLine ? Math.max(1.05, titleY + titleH + 0.04) : 1.05;
      const lineY = isTwoLine ? titleY + titleH + 0.04 : 1.12;

      if (numStr) {
        s.addShape('rect', {
          x: M, y: 0.48, w: 0.42, h: 0.24,
          fill: { color: C.tint },
          line: { color: C.brass, width: 0.5 },
        });
        s.addText(numStr, {
          x: M, y: 0.48, w: 0.42, h: 0.24,
          align: 'center', valign: 'middle',
          fontSize: 11, bold: true, color: C.brass,
          fontFace: NUM, margin: 0,
        });
      }
      if (!hideKicker) s.addText(kicker, {
        x: M + 0.54, y: 0.50, w: CW - 0.54, h: 0.20,
        fontSize: 9.5, bold: true, color: C.brass,
        fontFace: NUM, charSpacing: 2, margin: 0,
      });
      s.addText(titleFit.displayText, {
        x: M + 0.54, y: titleY, w: titleW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: C.ink,
        fontFace: TITLE_KR, margin: 0, shrinkText: true,
      });
      s.addShape('line', {
        x: M + 0.54, y: lineY, w: 2.0, h: 0,
        line: { color: C.brass, width: 0.5 },
      });
      if (sub) {
        s.addText(sub, {
          x: M + 0.54 + 2.15, y: isTwoLine ? lineY - 0.05 : 1.05, w: CW - 0.54 - 2.15, h: 0.24,
          fontSize: 10.5, color: C.mute,
          fontFace: KR, margin: 0,
        });
      }
      break;
    }

    // ── classic: credeal_basic 프라임 마이크로 키커 에디토리얼 헤더 / 기타 프리셋 클래식 헤더 ──
    case 'classic':
    default: {
      if (THEME_META.presetId === 'credeal_basic') {
        const titleW = CW;
        const safeHeaderW = titleW / 1.08;
        const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, safeHeaderW, IM_EDITORIAL_SCALE.L1_TITLE, 0.40);
        const microKicker = resolveInstitutionalMicroKicker(cleanKicker, cleanTitle);
        const kickerY = 0.38;
        const titleY = 0.60;
        const subY = isTwoLine ? Math.max(1.02, titleY + titleH + 0.03) : 1.02;
        const ruleY = sub ? subY + 0.24 : (isTwoLine ? titleY + titleH + 0.05 : 1.08);

        const kickerRuns = numStr
          ? [
              { text: numStr, options: { fontFace: NUM, fontSize: 9.0, bold: true, color: C.brassD || C.brass, charSpacing: 1.5 } },
              { text: '   |   ', options: { fontFace: NUM, fontSize: 8.5, bold: false, color: C.slate } },
              { text: microKicker, options: { fontFace: NUM, fontSize: 8.5, bold: true, color: C.slate, charSpacing: 2.0 } },
            ]
          : [
              { text: microKicker, options: { fontFace: NUM, fontSize: 8.5, bold: true, color: C.slate, charSpacing: 2.0 } },
            ];

        s.addText(kickerRuns as any, {
          x: M, y: kickerY, w: titleW, h: 0.20,
          valign: 'middle', margin: 0,
        });
        s.addText(titleFit.displayText, {
          x: M, y: titleY, w: titleW, h: titleH,
          fontSize: titleFit.fontSize, bold: true, color: C.ink,
          fontFace: TITLE_KR, valign: 'middle', margin: 0, shrinkText: true,
        });
        if (sub) {
          s.addText(sub, {
            x: M, y: subY, w: titleW, h: 0.22,
            fontSize: 10.2, color: C.mute,
            fontFace: KR, valign: 'middle', margin: 0,
          });
        }
        s.addShape('line', {
          x: M, y: ruleY, w: CW, h: 0,
          line: { color: C.line, width: 0.6 },
        });
        s.addShape('line', {
          x: M, y: ruleY, w: 1.35, h: 0,
          line: { color: C.brass, width: 1.6 },
        });
        break;
      }

      const titleW = CW - 0.62;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 23, 0.40);
      // 키커 미표시 시: 번호 원(중심 y=0.71)과 제목 중심을 일치
      const titleY = hideKicker ? Math.max(0.42, 0.71 - titleH / 2) : 0.70;
      const subY = hideKicker
        ? Math.max(1.02, titleY + titleH + 0.06)
        : (isTwoLine ? Math.max(1.10, titleY + titleH + 0.04) : 1.10);

      if (numStr) {
        s.addShape('ellipse', {
          x: M, y: 0.50, w: 0.42, h: 0.42,
          fill: { color: C.brass },
        });
        s.addText(numStr, {
          x: M, y: 0.50, w: 0.42, h: 0.42,
          align: 'center', valign: 'middle',
          fontSize: 13, bold: true, color: 'FFFFFF',
          fontFace: NUM, margin: 0,
        });
      }
      if (!hideKicker) s.addText(kicker, {
        x: M + 0.62, y: 0.50, w: CW - 0.62, h: 0.20,
        fontSize: 9.5, bold: true, color: C.brass,
        fontFace: NUM, charSpacing: 2, margin: 0,
      });
      s.addText(titleFit.displayText, {
        x: M + 0.62, y: titleY, w: titleW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: C.ink,
        fontFace: TITLE_KR, margin: 0, shrinkText: true,
      });
      if (sub) {
        s.addText(sub, {
          x: M + 0.62, y: subY, w: titleW, h: 0.26,
          fontSize: 11, color: C.mute,
          fontFace: KR, margin: 0,
        });
      }
      break;
    }
  }
}

/** §5 어두운 슬라이드 제목 블록 */
export function headD(
  s: Slide,
  num: number | string,
  kicker: string,
  title: string,
  sub?: string,
): void {
  const numStr = typeof num === 'number' ? (num > 0 ? String(num).padStart(2, '0') : '') : num;
  const style = THEME_META.layoutStyle;

  // 프리미엄 템플릿 및 일반 템플릿 공통: 제목/키커에서 모든 이모지 및 Variation Selector, 깨진 기호 제거
  const sanitizeText = (txt: string) => (txt || '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u{FE00}-\u{FE0F}\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}🟢🔵🔶💡🚇🛣️🚗🏥🏢☕⚖️📋🔒⚠️🔍🛡️]/gu, '')
    .replace(/^[#\s•·\-*]+/g, '')
    .trim();

  const cleanTitle = sanitizeText(title) || '개요';
  const cleanKicker = sanitizeText(kicker) || kicker;
  const hideKicker = isKickerSuppressed();

  if (renderNonStandardEditionHeader(s, numStr, cleanKicker, cleanTitle, sub, true)) {
    return;
  }

  switch (style) {
    case 'modern': {
      const titleW = CW - 0.20;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 22, 0.42);
      const titleY = 0.62;
      const subY = isTwoLine ? Math.max(1.04, titleY + titleH + 0.04) : 1.04;
      const barH = sub ? (subY + 0.24 - 0.42) : (titleY + titleH - 0.42);

      s.addShape('rect', { x: M, y: 0.42, w: 0.05, h: barH, fill: { color: C.brass } });
      s.addText(hideKicker ? numStr : `${numStr}  ${kicker}`, { x: M + 0.20, y: 0.42, w: titleW, h: 0.20, fontSize: 9.5, bold: true, color: C.brass, fontFace: NUM, charSpacing: 2, margin: 0 });
      s.addText(titleFit.displayText, { x: M + 0.20, y: titleY, w: titleW, h: titleH, fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF', fontFace: TITLE_KR, margin: 0, shrinkText: true });
      if (sub) s.addText(sub, { x: M + 0.20, y: subY, w: titleW, h: 0.24, fontSize: 10.5, color: CD.mute, fontFace: KR, margin: 0 });
      break;
    }
    case 'executive': {
      const titleW = CW;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 26, 0.46);
      const titleY = 0.68;
      const subY = isTwoLine ? Math.max(1.10, titleY + titleH + 0.04) : 1.10;
      const goldLineY = sub ? subY + 0.26 : titleY + titleH + 0.06;

      s.addShape('line', { x: M, y: 0.38, w: CW, h: 0, line: { color: C.brass, width: 0.5 } });
      s.addText(hideKicker ? numStr : `${numStr}  ·  ${kicker}`, { x: M, y: 0.48, w: CW, h: 0.22, fontSize: 9, bold: true, color: C.brass, fontFace: NUM, charSpacing: 3, margin: 0, align: 'center' });
      s.addText(titleFit.displayText, { x: M, y: titleY, w: CW, h: titleH, fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF', fontFace: TITLE_KR, margin: 0, align: 'center', shrinkText: true });
      s.addShape('line', { x: M + CW * 0.3, y: goldLineY, w: CW * 0.4, h: 0, line: { color: C.brass, width: 1 } });
      if (sub) s.addText(sub, { x: M, y: subY, w: CW, h: 0.22, fontSize: 11, color: CD.mute, fontFace: KR, margin: 0, align: 'center' });
      break;
    }
    case 'minimal': {
      const titleW = CW;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 24, 0.46);
      const titleY = 0.64;
      const subY = isTwoLine ? Math.max(1.08, titleY + titleH + 0.04) : 1.08;
      const lineY = sub ? subY + 0.26 : titleY + titleH + 0.06;

      if (numStr) s.addText(numStr, { x: M, y: 0.48, w: 0.36, h: 0.24, fontSize: 10, bold: true, color: CD.mute, fontFace: NUM, margin: 0 });
      if (!hideKicker) s.addText(kicker, { x: M + 0.40, y: 0.48, w: CW - 0.40, h: 0.20, fontSize: 8.5, bold: true, color: CD.mute, fontFace: NUM, charSpacing: 1.5, margin: 0 });
      s.addText(titleFit.displayText, { x: M, y: titleY, w: CW, h: titleH, fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF', fontFace: TITLE_KR, margin: 0, shrinkText: true });
      s.addShape('line', { x: M, y: lineY, w: 2.5, h: 0, line: { color: C.brass, width: 1.5 } });
      if (sub) s.addText(sub, { x: M, y: subY, w: CW, h: 0.22, fontSize: 10.5, color: CD.mute, fontFace: KR, margin: 0 });
      break;
    }
    case 'dramatic': {
      const titleW = CW - 0.70;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 24, 0.44);
      const titleY = 0.58;
      const subY = isTwoLine ? Math.max(1.02, titleY + titleH + 0.04) : 1.02;
      const stripH = Math.max(1.00, (sub ? subY + 0.24 : titleY + titleH + 0.08) - 0.30);

      s.addShape('rect', { x: 0, y: 0.30, w: W, h: stripH, fill: { color: CD.block } });
      s.addShape('rect', { x: 0, y: 0.30, w: 0.12, h: stripH, fill: { color: C.brass } });
      if (numStr) {
        s.addText(numStr, { x: M, y: 0.36, w: 0.60, h: 0.50, fontSize: 28, bold: true, color: C.brass, fontFace: NUM, margin: 0 });
      }
      if (!hideKicker) s.addText(kicker, { x: M + 0.70, y: 0.36, w: CW - 0.70, h: 0.22, fontSize: 9, bold: true, color: C.brass, fontFace: NUM, charSpacing: 2.5, margin: 0 });
      s.addText(titleFit.displayText, { x: M + 0.70, y: titleY, w: titleW, h: titleH, fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF', fontFace: TITLE_KR, margin: 0, shrinkText: true });
      if (sub) s.addText(sub, { x: M + 0.70, y: subY, w: titleW, h: 0.22, fontSize: 10, color: CD.mute, fontFace: KR, margin: 0 });
      break;
    }
    case 'open_frame': {
      const titleW = CW - 0.54;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 22, 0.42);
      const titleY = 0.68;
      const subY = isTwoLine ? Math.max(1.05, titleY + titleH + 0.04) : 1.05;
      const lineY = isTwoLine ? titleY + titleH + 0.04 : 1.12;

      if (numStr) {
        s.addShape('rect', {
          x: M, y: 0.46, w: 0.42, h: 0.26,
          fill: { color: CD.card },
          line: { color: C.brass, width: 0.5 },
        });
        s.addText(numStr, {
          x: M, y: 0.46, w: 0.42, h: 0.26,
          align: 'center', valign: 'middle',
          fontSize: 11, bold: true, color: C.brass,
          fontFace: NUM, margin: 0,
        });
      }
      if (!hideKicker) s.addText(kicker, {
        x: M + 0.54, y: 0.48, w: CW - 0.54, h: 0.20,
        fontSize: 9.5, bold: true, color: C.brass,
        fontFace: NUM, charSpacing: 2, margin: 0,
      });
      s.addText(titleFit.displayText, {
        x: M + 0.54, y: titleY, w: titleW, h: titleH,
        fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF',
        fontFace: TITLE_KR, margin: 0, shrinkText: true,
      });
      s.addShape('line', {
        x: M + 0.54, y: lineY, w: 2.2, h: 0,
        line: { color: C.brass, width: 0.5 },
      });
      if (sub) {
        s.addText(sub, {
          x: M + 0.54 + 2.35, y: isTwoLine ? lineY - 0.05 : 1.05, w: CW - 0.54 - 2.35, h: 0.24,
          fontSize: 10.5, color: CD.mute,
          fontFace: KR, margin: 0,
        });
      }
      break;
    }
    case 'classic':
    default: {
      if (THEME_META.presetId === 'credeal_basic') {
        const titleW = CW;
        const safeHeaderW = titleW / 1.08;
        const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, safeHeaderW, IM_EDITORIAL_SCALE.L1_TITLE, 0.42);
        const microKicker = resolveInstitutionalMicroKicker(cleanKicker, cleanTitle);
        const kickerY = 0.38;
        const titleY = 0.60;
        const subY = isTwoLine ? Math.max(1.04, titleY + titleH + 0.03) : 1.04;
        const ruleY = sub ? subY + 0.24 : (isTwoLine ? titleY + titleH + 0.05 : 1.08);

        const kickerRuns = numStr
          ? [
              { text: numStr, options: { fontFace: NUM, fontSize: 9.0, bold: true, color: C.brass, charSpacing: 1.5 } },
              { text: '   |   ', options: { fontFace: NUM, fontSize: 8.5, bold: false, color: CD.mute } },
              { text: microKicker, options: { fontFace: NUM, fontSize: 8.5, bold: true, color: CD.mute, charSpacing: 2.0 } },
            ]
          : [
              { text: microKicker, options: { fontFace: NUM, fontSize: 8.5, bold: true, color: CD.mute, charSpacing: 2.0 } },
            ];

        s.addText(kickerRuns as any, {
          x: M, y: kickerY, w: titleW, h: 0.20,
          valign: 'middle', margin: 0,
        });
        s.addText(titleFit.displayText, {
          x: M, y: titleY, w: titleW, h: titleH,
          fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF',
          fontFace: TITLE_KR, valign: 'middle', margin: 0, shrinkText: true,
        });
        if (sub) {
          s.addText(sub, {
            x: M, y: subY, w: titleW, h: 0.22,
            fontSize: 10.2, color: CD.mute,
            fontFace: KR, valign: 'middle', margin: 0,
          });
        }
        s.addShape('line', {
          x: M, y: ruleY, w: CW, h: 0,
          line: { color: CD.border, width: 0.6 },
        });
        s.addShape('line', {
          x: M, y: ruleY, w: 1.35, h: 0,
          line: { color: C.brass, width: 1.6 },
        });
        break;
      }

      const titleW = CW - 0.62;
      const { titleFit, isTwoLine, titleH } = fitTitleHeader(cleanTitle, titleW, 24, 0.46);
      const titleY = hideKicker ? Math.max(0.42, 0.71 - titleH / 2) : 0.72;
      const subY = hideKicker
        ? Math.max(1.02, titleY + titleH + 0.06)
        : (isTwoLine ? Math.max(1.10, titleY + titleH + 0.04) : 1.10);

      if (numStr) {
        s.addShape('ellipse', { x: M, y: 0.50, w: 0.42, h: 0.42, fill: { color: C.brass } });
        s.addText(numStr, { x: M, y: 0.50, w: 0.42, h: 0.42, align: 'center', valign: 'middle', fontSize: 13, bold: true, color: 'FFFFFF', fontFace: NUM, margin: 0 });
      }
      if (!hideKicker) s.addText(kicker, { x: M + 0.62, y: 0.50, w: CW - 0.62, h: 0.20, fontSize: 9.5, bold: true, color: C.brass, fontFace: NUM, charSpacing: 2, margin: 0 });
      s.addText(titleFit.displayText, { x: M + 0.62, y: titleY, w: titleW, h: titleH, fontSize: titleFit.fontSize, bold: true, color: 'FFFFFF', fontFace: TITLE_KR, margin: 0, shrinkText: true });
      if (sub) s.addText(sub, { x: M + 0.62, y: subY, w: titleW, h: 0.26, fontSize: 11, color: CD.mute, fontFace: KR, margin: 0 });
      break;
    }
  }
}

/** §5 푸터 — layoutStyle 분기 */
export function foot(
  s: Slide,
  page: number,
  docno: string,
  onDark?: boolean,
): void {
  // B9 Fix: docno 안전 가드 — undefined/null → 빈 문자열
  const safeDocno = (docno != null && docno !== 'undefined' && docno !== 'null') ? docno : '';
  const showPage = typeof page === 'number' && Number.isFinite(page) && page > 0;
  const pageText = showPage ? String(page) : '';
  const editionId = getEditionId();
  if (editionId !== 'institutional_standard') {
    const spec = getEditionSpec();
    const mx = getMarginX();
    const cw = getContentW();
    const footFs = editionId === 'heritage_comfort' ? 9.8 : Math.max(8.8, spec.scale.L5_CAPTION);
    const footColor = onDark && !spec.isDarkCanvas ? CD.mute : C.mute;
    const ruleColor = onDark && !spec.isDarkCanvas ? CD.border : C.line;

    if (!onDark || spec.isDarkCanvas) {
      s.addShape('line', {
        x: mx, y: 6.92, w: cw, h: 0,
        line: { color: ruleColor, width: 0.55 },
      });
    }
    const leftFootText = safeDocno
      ? `${THEME_META.companyName || 'CREDEAL'}   ·   ${safeDocno}`
      : `${THEME_META.companyName || 'CREDEAL'}`;
    s.addText(leftFootText, {
      x: mx, y: 6.98, w: cw - 1.2, h: 0.26,
      fontSize: footFs, color: footColor, fontFace: KR, valign: 'middle', margin: 0,
    });
    if (showPage) {
      const formattedPage =
        editionId === 'heritage_comfort'
          ? `${pageText}면`
          : pageText.padStart(2, '0');
      s.addText(formattedPage, {
        x: mx + cw - 1.1, y: 6.98, w: 1.1, h: 0.26,
        align: 'right', valign: 'middle',
        fontSize: editionId === 'heritage_comfort' ? 10.0 : footFs,
        bold: true,
        color: onDark && !spec.isDarkCanvas ? (CD.accentText || 'F8FAFC') : (C.brassD || C.brass),
        fontFace: editionId === 'heritage_comfort' ? KR : NUM,
        margin: 0,
      });
    }
    return;
  }

  const textColor = onDark ? CD.faint : C.mute;
  const style = THEME_META.layoutStyle;

  switch (style) {
    case 'modern': {
      // 중앙 도트 구분 + 액센트 페이지 번호 (표지 page<=0 시 번호 미표기)
      const footParts = [THEME_META.companyName, safeDocno, pageText].filter(Boolean);
      const footText = footParts.join('  ·  ');
      s.addText(footText, {
        x: M, y: 7.02, w: CW, h: 0.22,
        align: 'center', fontSize: 9, color: textColor, fontFace: KR, margin: 0,
      });
      // 하단 얇은 액센트 라인
      s.addShape('line', {
        x: M + CW * 0.35, y: 6.98, w: CW * 0.3, h: 0,
        line: { color: C.brass, width: 0.5 },
      });
      break;
    }
    case 'executive': {
      // 중앙 정렬 + 상단 라인 (인쇄 안전 ≥ 0.5pt)
      s.addShape('line', {
        x: M, y: 6.94, w: CW, h: 0,
        line: { color: C.brass, width: 0.5 },
      });
      s.addText(safeDocno, {
        x: M, y: 7.00, w: CW * 0.5, h: 0.22,
        fontSize: 9, color: textColor, fontFace: KR, margin: 0,
      });
      if (showPage) {
        s.addText(pageText, {
          x: W - M - 0.6, y: 7.00, w: 0.6, h: 0.22,
          align: 'right', fontSize: 8, bold: true, color: C.brass, fontFace: NUM, margin: 0,
        });
      }
      break;
    }
    case 'minimal': {
      // 페이지 번호만 우측
      if (showPage) {
        s.addText(pageText, {
          x: W - M - 0.6, y: 7.02, w: 0.6, h: 0.22,
          align: 'right', fontSize: 8, color: C.mute2, fontFace: NUM, margin: 0,
        });
      }
      break;
    }
    case 'dramatic': {
      // 전폭 액센트 바 + 흰 텍스트
      s.addShape('rect', {
        x: 0, y: 7.08, w: W, h: 0.42,
        fill: { color: C.ink },
      });
      s.addShape('rect', {
        x: 0, y: 7.08, w: 0.12, h: 0.42,
        fill: { color: C.brass },
      });
      s.addText(safeDocno, {
        x: M, y: 7.12, w: 8, h: 0.20,
        fontSize: 9, color: onDark ? CD.faint : CD.mute, fontFace: KR, margin: 0,
      });
      if (showPage) {
        s.addText(pageText, {
          x: W - M - 0.8, y: 7.12, w: 0.8, h: 0.20,
          align: 'right', fontSize: 9, bold: true, color: C.brass, fontFace: NUM, margin: 0,
        });
      }
      break;
    }
    case 'open_frame': {
      s.addShape('line', {
        x: M, y: 6.94, w: CW, h: 0,
        line: { color: C.line, width: 0.5 },
      });
      const openFrameText = safeDocno
        ? `${THEME_META.companyName || 'CREDEAL'}   |   ${safeDocno}`
        : `${THEME_META.companyName || 'CREDEAL'}`;
      s.addText(openFrameText, {
        x: M, y: 7.00, w: 8, h: 0.22,
        fontSize: 8.5, color: textColor, fontFace: KR, margin: 0,
      });
      if (showPage) {
        s.addText(pageText, {
          x: W - M - 0.8, y: 7.00, w: 0.8, h: 0.22,
          align: 'right', fontSize: 8.5, bold: true, color: C.brass, fontFace: NUM, margin: 0,
        });
      }
      break;
    }
    case 'classic':
    default: {
      if (THEME_META.presetId === 'credeal_basic' && !onDark) {
        s.addShape('line', {
          x: M, y: 6.92, w: CW, h: 0,
          line: { color: C.line, width: 0.5 },
        });
      }
      const classicText = safeDocno
        ? `${THEME_META.companyName || 'CREDEAL'}   |   ${safeDocno}`
        : `${THEME_META.companyName || 'CREDEAL'}`;
      s.addText(classicText, {
        x: M, y: 6.98, w: 8, h: 0.24,
        fontSize: 9.0, color: textColor, fontFace: KR, margin: 0,
      });
      if (showPage) {
        s.addText(pageText.padStart(2, '0'), {
          x: W - M - 1.0, y: 6.98, w: 1.0, h: 0.24,
          align: 'right', fontSize: 9, bold: true, color: onDark ? C.brass : (C.brassD || C.brass), fontFace: NUM, margin: 0,
        });
      }
      break;
    }
  }
}

/** 워터마크 (발행 차단 경고는 중앙 고시인성, 일반 수신자 워터마크는 차트·지도 침범을 막는 하단 여백 저간섭 배치) */
export function watermark(
  s: Slide,
  text: string,
  onDark?: boolean,
): void {
  const isBlockingAlert = String(text || '').trim().startsWith('⚠');
  if (isBlockingAlert) {
    s.addText(text, {
      x: 1.5, y: 2.5, w: 10, h: 2.5,
      align: 'center', valign: 'middle',
      fontSize: 32, bold: true,
      color: onDark ? 'FCA5A5' : 'DC2626',
      transparency: 76,
      rotate: -28,
      fontFace: KR, margin: 0,
    });
    return;
  }
  s.addText(text, {
    x: 2.6, y: 6.58, w: 8.1, h: 0.30,
    align: 'center', valign: 'middle',
    fontSize: 11, bold: true,
    color: onDark ? '334155' : 'CBD5E1',
    transparency: 88,
    rotate: -6,
    fontFace: KR, margin: 0,
  });
}

/**
 * 한글 조판 비분리 바인딩 헬퍼:
 * PowerPoint COM 렌더링에서 숫자+단위('도보 5\n분'), 복합 법령명('최고높이 제\n한지역'),
 * 확인 문구('인허가 확\n인 필요'), 도로명 번지('국제금융로\n10')가 음절 중간에서 끊기는 현상을 방지한다.
 */
export function bindKoreanDisplayTokens(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/(도보|차량|반경|직선|약|지상|지하|총|폭|연장)\s+(\d[\d,.~～\-]*\s*(?:분|시간|개월|년|km|m|평|㎡|층|대|필지|호실))/g, '$1\u00A0$2')
    .replace(/(\d[\d,.]*)\s+(분|시간|개월|년|층|대|실|호실|필지|km|m|평|㎡)(?=[\s),·/]|$)/g, '$1\u00A0$2')
    .replace(/(\d[\d,.]*\s*(?:개|곳|동|필지))\s+(단지|블록|구역|호실|건물)/g, '$1\u00A0$2')
    .replace(/(최고높이|행위|고도|개발행위)\s+(제한지역|허가구역)/g, '$1\u00A0$2')
    .replace(/(공적장부|인허가|실사|현장|원문|공부)\s+(확인|대조|점검)/g, '$1\u00A0$2')
    .replace(/(확인|대조)\s+(필요|중)/g, '$1\u00A0$2')
    .replace(/([가-힣0-9]+(?:로|길))\s+(\d+(?:-\d+)?)(?=[\s),·]|$)/g, '$1\u00A0$2');
}

/** §8.1 편집 디자인 5단계 타이포그래피 위계 정본 (IM_EDITORIAL_SCALE) */
export const IM_EDITORIAL_SCALE = {
  L1_TITLE: 22.0,
  L2_SUBHEAD: 13.0,
  L3_KPI_VALUE: 20,
  L3_HEADLINE: 12.2,
  L4_SPEC_LABEL: 11.0,
  L4_SPEC_VALUE: 11.5,
  L4_MIN_FLOOR: 10.2,
  L5_CAPTION: 9.4,
  L5_MIN_FLOOR: 9.0,
} as const;

/** §8.1 섹션 소제목 h=0.28 (관공서식 ■ 기호 자동 제거 + PDF .sec-sub-label 동일 브래스 세로 바) */
export function sub(
  s: Slide,
  x: number,
  y: number,
  w: number,
  text: string,
  onDark?: boolean,
): void {
  const cleanText = String(text || '').replace(/^[■▪□▶•·\s]+/u, '').trim();
  const editionId = getEditionId();
  const spec = getEditionSpec();
  const scale = spec.scale;
  const useDark = Boolean(onDark) && !spec.isDarkCanvas;
  const subH = editionId === 'heritage_comfort' ? 0.30 : 0.28;
  const barW = 0.045;
  const barH = 0.165;
  const barY = y + (subH - barH) / 2;

  s.addShape('rect', {
    x,
    y: barY,
    w: barW,
    h: barH,
    fill: { color: C.brass },
    line: { color: C.brass, width: 0 },
  });
  s.addText(cleanText, {
    x: x + 0.105,
    y,
    w: Math.max(0.2, w - 0.105),
    h: subH,
    fontSize: scale.L2_SUBHEAD, bold: true,
    color: useDark ? 'FFFFFF' : C.ink,
    fontFace: editionId === 'heritage_comfort' || editionId === 'editorial_monograph' ? TITLE_KR : KR,
    valign: 'middle', margin: 0,
  });
}

/** §8.1 주석 h=0.42 (최소 8.5pt 고대비 C.mute 보장) */
export function note(
  s: Slide,
  x: number,
  y: number,
  w: number,
  text: string,
  onDark?: boolean,
): void {
  const spec = getEditionSpec();
  const useDark = Boolean(onDark) && !spec.isDarkCanvas;
  s.addText(text, {
    x, y, w, h: 0.42,
    fontSize: spec.scale.L5_CAPTION, color: useDark ? CD.mute : C.mute,
    fontFace: KR, margin: 0, lineSpacingMultiple: 1.25,
  });
}

/**
 * 스탯 카드 복합 문자열 정규화:
 * "공실 2개 호실 · 191평 (25.3%)" 처럼 괄호 대표 비율과 부연 설명이 섞여 특정 카드만 12pt로 축소되는 현상을 방지한다.
 * 대표 값("공실 25.3%" / "만실 (0%)")은 20pt Bold 그리드 리듬을 유지하고, 호실·평수 내역은 subText로 보존한다.
 */
export function splitStatValueAndSub(
  rawValue: string,
  rawSub: string,
): { mainValue: string; mergedSub: string } {
  const val = String(rawValue ?? '').trim();
  const subTxt = String(rawSub ?? '').trim();
  if (!val || val.length <= 11) {
    return { mainValue: val, mergedSub: subTxt };
  }

  // 패턴 1: "공실 2개 호실 · 191평 (25.3%)" 또는 "임대중 8개 호실 (100%)"
  const prefixDetailPct = val.match(/^(공실|만실|임대중)\s+(.+?)\s*\((\d+(?:\.\d+)?%)\)$/);
  if (prefixDetailPct) {
    const [, stateWord, detailPart, pctPart] = prefixDetailPct;
    const mainValue = `${stateWord} ${pctPart}`;
    const detailClean = detailPart.trim();
    const mergedSub = subTxt
      ? (subTxt.includes(detailClean) ? subTxt : `${detailClean} · ${subTxt}`)
      : detailClean;
    return { mainValue, mergedSub };
  }

  // 패턴 2: "만실 운영 (공실 0%)" / "만실 운영 중 (0%)"
  const fullOccMatch = val.match(/^만실[^()]*\((?:공실\s*)?(0(?:\.0+)?%)\)$/);
  if (fullOccMatch) {
    return {
      mainValue: `만실 (${fullOccMatch[1]})`,
      mergedSub: subTxt || '전 호실 임대 운영 중',
    };
  }

  // 패턴 3: "25.3% (2/12호실)" → 메인 "25.3%", 보조 "2/12호실"
  const leadingValParen = val.match(/^(\d[\d,.]*\s*(?:%|억\s*원?|만\s*원?|평|㎡))\s*\(([^()]+)\)$/);
  if (leadingValParen && leadingValParen[1].length <= 10) {
    const [, headVal, parenDetail] = leadingValParen;
    const mergedSub = subTxt
      ? (subTxt.includes(parenDetail.trim()) ? subTxt : `${parenDetail.trim()} · ${subTxt}`)
      : parenDetail.trim();
    return { mainValue: headVal.trim(), mergedSub };
  }

  return { mainValue: val, mergedSub: subTxt };
}

// ════════════════════════════════════════
// §8.2 데이터 표시 컴포넌트
// ════════════════════════════════════════

export interface StatOpts {
  h?: number;
  vs?: number;      // 값 크기 (기본 25)
  fill?: string;
  lineCol?: string;
  valCol?: string;
  labCol?: string;
  subCol?: string;
  onDark?: boolean;
  labelFontSize?: number; // 라벨 폰트 크기 (기본 9.5, 긴 라벨 자동 축소용)
}

/** §8.2 스탯 카드 */
export function stat(
  s: Slide,
  x: number,
  y: number,
  w: number,
  label: string,
  value: string,
  unit: string,
  subText: string,
  opt: StatOpts = {},
): void {
  const editionId = getEditionId();
  const edSpec = getEditionSpec();
  const scale = edSpec.scale;
  const h = opt.h ?? 1.28;
  const useDark = Boolean(opt.onDark) && !edSpec.isDarkCanvas;
  const fill = opt.fill ?? (useDark ? CD.card : (editionId === 'heritage_comfort' || editionId === 'editorial_monograph' ? edSpec.surfaceHex : C.tint));
  const lineCol = opt.lineCol ?? (useDark ? CD.border : C.line);
  const valCol = opt.valCol ?? (useDark ? 'FFFFFF' : C.ink);
  const labCol = opt.labCol ?? (useDark ? CD.mute : C.mute);
  const subCol = opt.subCol ?? (useDark ? CD.faint : C.mute);
  const padX = editionId === 'swiss_minimal_modern' ? 0.04 : 0.18;

  // 에디션별 컨테이너 조형 분기 (No-Box 스위스 헤어라인 vs 프레스티지 원장 vs 다크 벤토 vs 표준 라운드 카드)
  if (editionId === 'swiss_minimal_modern' && !opt.onDark) {
    s.addShape('line', {
      x, y, w, h: 0,
      line: { color: lineCol, width: 0.55 },
    });
    s.addShape('rect', {
      x, y: y - 0.008, w: Math.min(w, 0.72), h: 0.025,
      fill: { color: C.brass },
    });
    s.addShape('line', {
      x, y: y + h, w, h: 0,
      line: { color: lineCol, width: 0.55 },
    });
  } else if (editionId === 'heritage_comfort' && !opt.onDark) {
    s.addShape('rect', {
      x, y, w, h,
      fill: { color: fill },
      line: { color: lineCol, width: 0.85 },
    });
    s.addShape('rect', {
      x, y, w, h: 0.045,
      fill: { color: C.brass },
    });
  } else if (editionId === 'deal_sheet_compact' && !opt.onDark) {
    s.addShape('rect', {
      x, y, w, h,
      fill: { color: fill },
      line: { color: lineCol, width: 0.6 },
    });
    s.addShape('rect', {
      x, y, w, h: 0.035,
      fill: { color: C.ink },
    });
  } else if (editionId === 'editorial_monograph' && !opt.onDark) {
    s.addShape('rect', {
      x, y, w, h,
      fill: { color: fill },
      line: { color: lineCol, width: 0.55 },
    });
    s.addShape('rect', {
      x, y: y + 0.08, w: 0.04, h: Math.max(0.20, h - 0.16),
      fill: { color: C.brass },
    });
  } else {
    s.addShape('roundRect', {
      x, y, w, h,
      rectRadius: 0.06,
      fill: { color: fill },
      line: { color: lineCol, width: edSpec.isDarkCanvas ? 0.7 : 0.5 },
    });
  }

  const { mainValue: normalizedVal, mergedSub: normalizedSub } = splitStatValueAndSub(value, subText);

  const labelLen = label?.length ?? 0;
  const labelW = w - padX * 2;
  const safeFitW = Math.max(0.60, labelW * 0.84);
  const labelMinFs = editionId === 'heritage_comfort' ? 10.5 : 8.5;
  const defaultLabelMaxFs =
    editionId === 'heritage_comfort'
      ? 11.5
      : labelLen <= 14 ? scale.L4_SPEC_LABEL : labelLen <= 20 ? 9.0 : 8.5;
  const labelFit = fitTextToBox(label, safeFitW, 0.38, {
    minFontSize: labelMinFs,
    maxFontSize: opt.labelFontSize ?? defaultLabelMaxFs,
    targetLines: 2,
    lineSpacingMultiple: 1.15,
  });
  const labelH = Math.max(0.22, Math.min(0.36, (labelFit.lines.length * labelFit.fontSize * 1.28) / 72));
  const labelY = y + (editionId === 'heritage_comfort' ? 0.11 : 0.09);

  s.addText(labelFit.displayText, {
    x: x + padX, y: labelY, w: labelW, h: labelH,
    fontSize: labelFit.fontSize, bold: true, color: useDark ? labCol : (C.slate || labCol), fontFace: KR, margin: 0,
    shrinkText: true,
  });

  const valY = labelY + labelH + 0.01;

  const safeValue = normalizedVal != null ? String(normalizedVal) : '';
  // CJK 호환 단위(㎡ U+33A1, ㎢ U+33A2 등)가 포함된 수치도 반드시 KR(Pretendard) 산세리프로 렌더링하여 세리프 폴백을 원천 차단
  const hasKoreanVal = /[\uAC00-\uD7AF\u3130-\u318F\u3200-\u33FF㎡㎢]/.test(safeValue);
  const valLen = safeValue.length;
  const dynamicVs =
    valLen <= 10
      ? scale.L3_KPI_VALUE
      : valLen <= 15
        ? Math.max(16, scale.L4_MIN_FLOOR + 4.5)
        : valLen <= 22
          ? Math.max(13, scale.L4_MIN_FLOOR + 2.0)
          : Math.max(11, scale.L4_MIN_FLOOR);
  const baseVs = opt.vs != null ? Math.min(opt.vs, dynamicVs) : dynamicVs;
  const minValSingle = editionId === 'heritage_comfort' ? 13.0 : 11;
  const minValTwoLine = editionId === 'heritage_comfort' ? 11.2 : 9.5;
  let valFit = fitTextToBox(safeValue || '-', safeFitW, 0.46, {
    minFontSize: minValSingle,
    maxFontSize: baseVs,
    targetLines: 1,
    lineSpacingMultiple: 1.0,
    allowTruncate: false,
  });
  let valTwoLine = false;
  if (valFit.lines.length > 1) {
    valFit = fitTextToBox(safeValue, safeFitW, 0.56, {
      minFontSize: minValTwoLine,
      maxFontSize: Math.min(baseVs, editionId === 'heritage_comfort' ? 16.0 : 14.0),
      targetLines: 2,
      lineSpacingMultiple: 1.0,
      allowTruncate: false,
    });
    valTwoLine = valFit.lines.length > 1;
  }
  const neededValH = ((valTwoLine ? 2 : 1) * valFit.fontSize * 1.30) / 72;
  const valH = valTwoLine
    ? Math.max(0.50, Math.min(0.58, neededValH))
    : Math.max(0.38, Math.min(0.48, neededValH));

  s.addText(valFit.displayText || '-', {
    x: x + padX, y: valY, w: labelW, h: valH,
    fontSize: valFit.fontSize, bold: true, color: valCol,
    fontFace: hasKoreanVal ? (ActiveThemeStore.getStore()?.KR ?? KR) : NUM, margin: 0,
    shrinkText: true, lineSpacingMultiple: 1.0,
  });

  if (unit) {
    s.addText(unit, {
      x: x + padX, y: y + 0.72, w: w - padX * 2, h: 0.20,
      fontSize: editionId === 'heritage_comfort' ? 9.8 : 8.8, color: labCol, fontFace: KR, margin: 0,
    });
  }

  if (normalizedSub) {
    const minSubOffset = h <= 1.12 ? 0.72 : 0.80;
    const subY = Math.max(y + minSubOffset, valY + valH + 0.01);
    const availableSubH = Math.max(0.28, h - (subY - y) - 0.03);
    const subOpts = {
      minFontSize: editionId === 'heritage_comfort' ? 9.6 : scale.L5_MIN_FLOOR,
      maxFontSize: editionId === 'heritage_comfort' ? 10.2 : Math.max(8.8, scale.L5_CAPTION),
      targetLines: 2,
      lineSpacingMultiple: 1.15,
    };
    let subFit = fitTextToBox(normalizedSub, safeFitW, availableSubH, { ...subOpts, allowTruncate: false });
    const subOverflow = (f: ReturnType<typeof fitTextToBox>) =>
      f.lines.length > 2 || f.requiredHeight > availableSubH + 0.02;
    if (subOverflow(subFit)) {
      const cuts: number[] = [];
      const re = /[·,;/。]\s*|\.(?=\s)|\s+[-–—]\s+/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(normalizedSub)) !== null) {
        const end = m.index;
        if (end > 0) cuts.push(end);
      }
      let picked: ReturnType<typeof fitTextToBox> | null = null;
      for (let i = cuts.length - 1; i >= 0; i--) {
        const cand = normalizedSub.slice(0, cuts[i]).replace(/[\s·,;/-]+$/, '');
        if (cand.length < 4) continue;
        const f = fitTextToBox(cand, safeFitW, availableSubH, { ...subOpts, allowTruncate: false });
        if (!subOverflow(f)) { picked = f; break; }
      }
      subFit = picked ?? fitTextToBox(normalizedSub, safeFitW, availableSubH, { ...subOpts, allowTruncate: false });
    }
    s.addText(subFit.displayText.replace(/…/g, ''), {
      x: x + padX, y: subY, w: w - padX * 2, h: availableSubH,
      fontSize: subFit.fontSize, color: subCol, fontFace: KR, margin: 0,
      lineSpacingMultiple: 1.15,
      shrinkText: true,
    });
  }
}

export type RowEntry = [string, string, string?, string?]; // [라벨, 값, 배지?, 값색?]

export interface RowOpts {
  rh?: number;
  rowHeights?: number[];
  fs?: number;
  onDark?: boolean;
  labRatio?: number; // 커스텀 라벨 컬럼 너비 비율 (기본: 배지 없음 0.28, 배지 있음 0.30)
  /** 상·하단 네이비 오픈 보더 + 좌측 라벨 컬럼 틴트 배경 (개요·입지·토지 표 통일 문법) */
  openTableStyle?: boolean;
}

/** §8.2 행 목록 — 반환: 다음 요소 y */
export function rows(
  s: Slide,
  x: number,
  y: number,
  w: number,
  list: RowEntry[],
  opt: RowOpts = {},
): number {
  const editionId = getEditionId();
  const edSpec = getEditionSpec();
  const scale = edSpec.scale;
  const rh = opt.rh ?? (editionId === 'heritage_comfort' ? 0.36 : 0.315);
  const fs = opt.fs ?? scale.L4_SPEC_VALUE;
  const useDark = Boolean(opt.onDark) && !edSpec.isDarkCanvas;
  const openStyle = opt.openTableStyle ?? (!useDark && THEME_META.presetId === 'credeal_basic');
  const isNoBoxSwiss = editionId === 'swiss_minimal_modern' && !useDark;
  const isFullLedger = editionId === 'heritage_comfort' && !useDark;
  const isDarkZebra = edSpec.isDarkCanvas;
  const isIcZebra = editionId === 'deal_sheet_compact' && !useDark;

  const labColor = useDark ? CD.mute : (isNoBoxSwiss ? C.mute : (openStyle ? C.ink2 : C.slate));
  const valColor = useDark ? 'FFFFFF' : C.ink;
  const minSpecFs =
    editionId === 'heritage_comfort'
      ? scale.L4_MIN_FLOOR
      : (rh >= 0.28 ? scale.L4_MIN_FLOOR : 8.8);

  let computedRowHeights: number[];
  if (Array.isArray(opt.rowHeights) && opt.rowHeights.length > 0) {
    computedRowHeights = list.map((_, idx) => opt.rowHeights![idx] ?? rh);
  } else {
    const isMulti = list.map(r => typeof r[1] === 'string' && r[1].includes('\n'));
    const multiCount = isMulti.filter(Boolean).length;
    const singleCount = list.length - multiCount;
    if (multiCount > 0) {
      const targetMultiRh = Math.max(rh, editionId === 'heritage_comfort' ? 0.46 : 0.42);
      const totalBudget = list.length * rh;
      if (singleCount > 0 && totalBudget >= 2.80) {
        const remainForSingles = totalBudget - multiCount * targetMultiRh;
        const singleFloor = editionId === 'heritage_comfort' ? 0.31 : 0.26;
        const singleRh = Math.max(singleFloor, remainForSingles / singleCount);
        const adjustedMultiRh = singleCount * singleRh + multiCount * targetMultiRh <= totalBudget + 0.001
          ? targetMultiRh
          : Math.max(rh, (totalBudget - singleCount * singleFloor) / multiCount);
        computedRowHeights = isMulti.map(m => (m ? adjustedMultiRh : singleRh));
      } else {
        computedRowHeights = isMulti.map(m => (m ? targetMultiRh : rh));
      }
    } else {
      computedRowHeights = list.map(() => rh);
    }
  }

  const hasBadge = list.some(r => r[2]);
  const labRatio = opt.labRatio ?? (hasBadge ? 0.30 : (editionId === 'heritage_comfort' ? 0.30 : 0.28));
  const labW = w * labRatio;
  const valW = hasBadge ? w * (0.78 - labRatio) : w * (1.0 - labRatio);
  const totalHeight = computedRowHeights.reduce((acc, hVal) => acc + hVal, 0);

  if (isFullLedger && list.length > 0) {
    // 정통 4면 격자 외곽 테두리
    s.addShape('rect', {
      x, y, w, h: totalHeight,
      fill: { color: edSpec.surfaceHex },
      line: { color: C.line, width: 0.8 },
    });
  }

  let currentY = y;

  list.forEach((row, i) => {
    const ry = currentY;
    const rowH = computedRowHeights[i] ?? rh;
    const [label, value, badge, valCol] = row;

    if (!value || value.trim() === '') {
      const labelW = hasBadge ? w * 0.78 : w;
      const labelFit = fitTextToBox(label, labelW - 0.05, rowH, {
        minFontSize: minSpecFs,
        maxFontSize: fs,
        targetLines: 1,
        allowTruncate: true,
      });
      s.addText(labelFit.displayText, {
        x, y: ry, w: labelW, h: rowH,
        fontSize: labelFit.fontSize, color: useDark ? 'FFFFFF' : C.ink, fontFace: KR,
        valign: 'middle', margin: 0, lineSpacingMultiple: 1.15,
        shrinkText: true,
      });
    } else {
      if (isDarkZebra) {
        const zFill = i % 2 === 0 ? edSpec.tableEvenRowBg : edSpec.tableOddRowBg;
        s.addShape('rect', {
          x, y: ry, w, h: rowH,
          fill: { color: zFill },
          line: { color: zFill, width: 0 },
        });
      } else if (isIcZebra) {
        const zFill = i % 2 === 0 ? edSpec.tableEvenRowBg : edSpec.tableOddRowBg;
        s.addShape('rect', {
          x, y: ry, w, h: rowH,
          fill: { color: zFill },
          line: { color: zFill, width: 0 },
        });
      } else if (isFullLedger) {
        s.addShape('rect', {
          x, y: ry, w: labW, h: rowH,
          fill: { color: C.tint },
          line: { color: C.line, width: 0.65 },
        });
      } else if (openStyle && !isNoBoxSwiss) {
        s.addShape('rect', {
          x, y: ry, w: labW, h: rowH,
          fill: { color: C.tint },
          line: { color: C.tint, width: 0 },
        });
      }

      const useInset = openStyle && !isNoBoxSwiss;
      const labelPadX = useInset ? 0.13 : 0;
      const labelMaxFs = Math.min(fs, scale.L4_SPEC_LABEL + 0.5);
      const labelMinFs = editionId === 'heritage_comfort' ? scale.L4_MIN_FLOOR : Math.min(minSpecFs, 9.0);
      const labelFit = fitTextToBox(label, labW - (useInset ? 0.22 : 0.06), rowH, {
        minFontSize: labelMinFs,
        maxFontSize: labelMaxFs,
        targetLines: 1,
        allowTruncate: true,
      });
      s.addText(labelFit.displayText, {
        x: x + labelPadX, y: ry, w: useInset ? labW - 0.18 : labW, h: rowH,
        fontSize: labelFit.fontSize, bold: openStyle, color: labColor, fontFace: KR,
        valign: 'middle', margin: 0, lineSpacingMultiple: 1.15,
        shrinkText: true,
      });

      const boundValue = bindKoreanDisplayTokens(value);
      const isPendingPlaceholderVal = /^(?:공적장부[\s\u00A0]*)?확인[\s\u00A0]*(?:필요|중)$/.test(boundValue.trim());
      const hasExplicitNewline = boundValue.includes('\n');
      const valMaxFs = hasExplicitNewline
        ? Math.min(fs, editionId === 'heritage_comfort' ? 11.4 : 10.8)
        : Math.min(fs, scale.L4_SPEC_VALUE + 0.5);
      const valLineSpacing = hasExplicitNewline ? 1.15 : (editionId === 'heritage_comfort' ? 1.15 : 1.18);
      const valPadX = useInset ? 0.12 : 0.06;
      const valEffectiveW = valW - valPadX - 0.06;
      const valOpts = { minFontSize: minSpecFs, maxFontSize: valMaxFs, targetLines: 2, lineSpacingMultiple: valLineSpacing };
      let valFit = fitTextToBox(boundValue, valEffectiveW, rowH, { ...valOpts, allowTruncate: true });
      if (valFit.wasTruncated) {
        for (let budget = boundValue.length - 1; budget >= 8; budget -= 4) {
          const cand = shortenWithoutEllipsis(boundValue, budget);
          if (!cand) continue;
          const f = fitTextToBox(cand, valEffectiveW, rowH, { ...valOpts, allowTruncate: false });
          if (f.lines.length <= 2 && f.requiredHeight <= rowH + 0.01) { valFit = f; break; }
        }
        const financialTokens = boundValue.match(/(?:월\s*[\d,]+(?:\.\d+)?\s*(?:만\s*원|억)|보증금\s*[\d,]+(?:\.\d+)?\s*(?:만\s*원|억)|[\d,]+(?:\.\d+)?\s*억(?:\s*원)?|[\d,]+(?:\.\d+)?\s*만\s*원)/g);
        if (financialTokens && valFit.displayText.length < boundValue.length) {
          const dropped = financialTokens.filter((tok) => !valFit.displayText.includes(tok.trim()));
          if (dropped.length > 0) {
            console.warn(`[IMLIB-TRUNCATED] label="${label}" dropped financial token(s): ${dropped.join(', ')} -> "${valFit.displayText}"`);
          }
        }
      }
      const alignRight = isNoBoxSwiss || isIcZebra;
      s.addText(valFit.displayText, {
        x: x + labW + valPadX, y: ry, w: valW - valPadX - (alignRight ? 0.06 : 0), h: rowH,
        fontSize: valFit.fontSize,
        bold: !isPendingPlaceholderVal,
        color: valCol ?? (isPendingPlaceholderVal ? (useDark ? CD.mute : C.mute) : valColor),
        fontFace: KR,
        align: alignRight && !hasExplicitNewline && boundValue.length <= 26 ? 'right' : 'left',
        valign: 'middle', margin: 0, lineSpacingMultiple: valLineSpacing,
        shrinkText: true,
      });

      if (isIcZebra) {
        s.addShape('line', {
          x: x + labW, y: ry, w: 0, h: rowH,
          line: { color: C.line, width: 0.5 },
        });
      }
    }

    if (badge) {
      const pvKey = badge.startsWith('✓') ? 'registry'
        : badge.startsWith('★') ? 'expert'
        : badge.startsWith('▲') ? 'seller'
        : badge.startsWith('●') ? 'broker'
        : badge.startsWith('◈') ? 'derived'
        : 'assumed';
      const [, fg, bg] = PV[pvKey as ProvenanceKind] ?? PV.assumed;
      s.addText(badge, {
        x: x + w * 0.80, y: ry + 0.04, w: w * 0.20, h: rowH - 0.08,
        fontSize: editionId === 'heritage_comfort' ? 9.6 : 9, bold: true, color: fg, fontFace: KR,
        fill: { color: bg },
        valign: 'middle', align: 'center', margin: 0,
      });
    }

    if (i < list.length - 1) {
      s.addShape('line', {
        x, y: ry + rowH, w, h: 0,
        line: {
          color: useDark ? CD.border : C.line,
          width: isFullLedger ? 0.70 : (openStyle ? 0.55 : 0.5),
        },
      });
    }

    currentY += rowH;
  });

  // Draw top & bottom open-style rules AFTER all row rects so C.tint never obscures the left top border (Z-order fix).
  if (openStyle && !isFullLedger && list.length > 0) {
    s.addShape('line', {
      x, y, w, h: 0,
      line: {
        color: isDarkZebra || editionId === 'editorial_monograph' ? C.brass : C.ink,
        width: isIcZebra ? 1.4 : 1.1,
      },
    });
    s.addShape('line', {
      x, y: currentY, w, h: 0,
      line: { color: isDarkZebra ? C.line : C.ink, width: isIcZebra ? 1.1 : 0.85 },
    });
  }

  return currentY;
}

export const UNIFIED_TABLE_STYLE = {
  headerFontSize: 10.5,
  bodyFontSize: 10.5,
  compactBodyFontSize: 9.5,
  rowH: 0.30,
} as const;

export type CellValue = string | {
  t: string;
  b?: boolean;
  c?: string;
  fill?: string;
  num?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  margin?: [number, number, number, number];
};

export interface TableOpts {
  rh?: number;
  bfs?: number;  // body font size
  hfs?: number;  // header font size
  onDark?: boolean;
  colAlign?: ('left' | 'center' | 'right')[];
  autoPage?: boolean;
  summaryRowIndex?: number;
  borderPt?: number;
}

export type StyledTableOpts = TableOpts;

/** 동적 셀 패딩 스케일링: 행 높이에 맞춰 여백 자동 조절 (텍스트 수직 클리핑 방지) */
export function getDynamicTableMargin(rowH: number): [number, number, number, number] {
  if (rowH < 0.16) {
    return [1, 2, 1, 2];
  }
  if (rowH < 0.22) {
    return [1.5, 3, 1.5, 3];
  }
  if (rowH >= 0.34) {
    return [3.5, 6, 3.5, 6];
  }
  return [2, 4, 2, 4];
}

/** 요약/합계 행 판정 (합계, 소계, 총계 등 키워드 감지) */
export function isSummaryRow(
  row: CellValue[],
  rIdx: number,
  totalRows: number,
  optSummaryIndex?: number
): boolean {
  if (optSummaryIndex !== undefined) {
    return rIdx === optSummaryIndex;
  }
  const summaryKeywords = ['합계', '소계', '총계', '계', '총합', '총액', '소 합계', '총 합계'];
  const summaryEnRegex = /^(?:Total|Subtotal|Sum)\b/i;
  return row.some(cell => {
    const raw = typeof cell === 'string' ? cell : (cell?.t ?? '');
    const clean = raw.trim().replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1');
    return summaryKeywords.some(k => (
      clean === k ||
      clean.startsWith(k + ' ') ||
      clean.startsWith(k + ':') ||
      clean.startsWith(k + '：') ||
      clean.startsWith(k + '(') ||
      clean.startsWith(k + '[')
    )) || summaryEnRegex.test(clean);
  });
}

/**
 * §8.2 스타일 표 (L.styledTable)
 * - 컬럼별 정렬(colAlign) 지원 (금액/면적 우측, 코드/날짜 중앙, 명칭 좌측)
 * - 행 높이에 따른 동적 패딩 (rh < 0.16" -> [1,2,1,2], rh < 0.22" -> [1.5,3,1.5,3], 기타 -> [2,4,2,4])
 * - 0.3pt 표준 테두리 (C.line / CD.border)
 * - 합계/요약 행 감지 및 하이라이트 (#F1F5F9 / #2A303C, bold, 상단 0.5pt 테두리)
 * - 모든 셀 fitTableCell 통과로 행 높이 팽창 방지
 */
export function styledTable(
  s: Slide,
  x: number,
  y: number,
  w: number,
  headRow: string[],
  bodyRows: CellValue[][],
  colW: number[],
  opt: StyledTableOpts = {},
): number {
  const editionId = getEditionId();
  const edSpec = getEditionSpec();
  const rh = opt.rh ?? (editionId === 'heritage_comfort' ? 0.34 : 0.28);
  const bfs = opt.bfs ?? (editionId === 'heritage_comfort' ? 11.0 : UNIFIED_TABLE_STYLE.bodyFontSize);
  const hfs = opt.hfs ?? (editionId === 'heritage_comfort' ? 11.0 : UNIFIED_TABLE_STYLE.headerFontSize);
  const isDark = Boolean(opt.onDark) && !edSpec.isDarkCanvas;
  const cellMargin = getDynamicTableMargin(rh);

  const headerBg =
    editionId !== 'institutional_standard' && !isDark
      ? edSpec.tableHeaderBg
      : (isDark ? CD.block : C.ink);
  const headerFg =
    editionId !== 'institutional_standard' && !isDark
      ? edSpec.tableHeaderFg
      : (isDark ? CD.mute : 'FFFFFF');
  const cellBg =
    editionId !== 'institutional_standard' && !isDark
      ? edSpec.tableEvenRowBg
      : (isDark ? C.ink2 : C.bg);
  const oddRowBg =
    editionId !== 'institutional_standard' && !isDark
      ? edSpec.tableOddRowBg
      : (isDark ? CD.block : C.tint);
  const cellFg = isDark ? CD.body : C.body;
  const borderColor = isDark ? CD.border : C.line;
  const borderPt = opt.borderPt ?? (editionId === 'heritage_comfort' ? 0.75 : 0.5);

  const regularBorder = { type: 'solid' as const, pt: borderPt, color: borderColor };
  const summaryBorder: [any, any, any, any] = [
    { type: 'solid', pt: Math.max(0.5, borderPt), color: borderColor },
    { type: 'solid', pt: borderPt, color: borderColor },
    { type: 'solid', pt: borderPt, color: borderColor },
    { type: 'solid', pt: borderPt, color: borderColor },
  ];

  const tableRows: any[][] = [];

  // 헤더
  if (headRow && headRow.length > 0) {
    tableRows.push(headRow.map((h, cIdx) => {
      const cWidth = colW[cIdx] ?? (w / Math.max(1, headRow.length));
      const cleanHeader = String(h || '').replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1');
      const fitted = fitTableCell(cleanHeader, cWidth, rh, hfs);
      const align = opt.colAlign ? opt.colAlign[cIdx] : undefined;
      return {
        text: fitted.text,
        options: {
          fontSize: Math.max(editionId === 'heritage_comfort' ? 9.8 : 7.5, fitted.fontSize),
          bold: true, color: headerFg, fontFace: KR,
          fill: { color: headerBg },
          border: regularBorder,
          valign: 'middle' as const, margin: cellMargin,
          ...(align ? { align } : {}),
        },
      };
    }));
  }

  // 본문
  const totalRows = bodyRows.length;
  bodyRows.forEach((row, rIdx) => {
    const isSummary = isSummaryRow(row, rIdx, totalRows, opt.summaryRowIndex);
    tableRows.push(row.map((cell, cIdx) => {
      const isStr = typeof cell === 'string';
      const rawText = isStr ? cell : cell.t;
      // F-12: Strip paired markdown bold (**text**) while preserving MOLIT masked jibun (e.g. 내발산동 6**)
      const cleanText = String(rawText || '').replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1');
      const isBold = isSummary || (isStr ? cIdx === 0 : (cell.b ?? cIdx === 0));
      const color = isStr
        ? (isSummary ? (isDark ? CD.body : C.ink) : (cIdx === 0 ? (isDark ? 'FFFFFF' : C.ink) : cellFg))
        : (cell.c ?? (isSummary ? (isDark ? CD.body : C.ink) : (cIdx === 0 ? (isDark ? 'FFFFFF' : C.ink) : cellFg)));
      const defaultBg = rIdx % 2 === 0 ? cellBg : oddRowBg;
      let fillColor = isStr ? defaultBg : (cell.fill ?? defaultBg);
      if (isSummary) {
        fillColor = (!isStr && cell.fill && cell.fill !== 'F1F5F9' && cell.fill !== '#F1F5F9')
          ? cell.fill
          : (edSpec.isDarkCanvas ? '1E2D4A' : (isDark ? '2A303C' : (editionId === 'heritage_comfort' ? 'ECE4D4' : 'F1F5F9')));
      }
      const ff = (isStr ? false : cell.num) ? NUM : KR;

      const cWidth = colW[cIdx] ?? (w / Math.max(1, row.length));
      const fitted = fitTableCell(cleanText, cWidth, rh, bfs);
      const cellAlign = (!isStr && cell.align) ? cell.align : (opt.colAlign ? opt.colAlign[cIdx] : undefined);
      const cellMarginToUse = (!isStr && cell.margin) ? cell.margin : cellMargin;

      return {
        text: fitted.text,
        options: {
          fontSize: Math.max(editionId === 'heritage_comfort' ? 9.8 : 7.5, fitted.fontSize),
          bold: isBold, color, fontFace: ff,
          fill: { color: fillColor.replace(/^#/, '') },
          border: isSummary ? summaryBorder : regularBorder,
          valign: 'middle' as const, margin: cellMarginToUse,
          ...(cellAlign ? { align: cellAlign } : {}),
        },
      };
    }));
  });

  s.addTable(tableRows, {
    x, y, w, colW, rowH: rh,
    autoPage: opt.autoPage ?? true,
    autoPageRepeatHeader: true,
    autoPageLineWeight: 0.5,
  });

  return y + (bodyRows.length + (headRow && headRow.length > 0 ? 1 : 0)) * rh;
}

/** §8.2 표 — 레거시 호환 래퍼 */
export function table(
  s: Slide,
  x: number,
  y: number,
  w: number,
  headRow: string[],
  bodyRows: CellValue[][],
  colW: number[],
  opt: TableOpts = {},
): number {
  return styledTable(s, x, y, w, headRow, bodyRows, colW, opt);
}

export type CalloutKind = 'info' | 'good' | 'warn' | 'bad' | 'brass';

/** §8.2 콜아웃 */
export function callout(
  s: Slide,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: CalloutKind,
  title: string,
  body: string,
): void {
  const colors: Record<CalloutKind, [string, string, string]> = {
    info:  [C.blue,   C.blueL,   C.blue],
    good:  [C.green,  C.greenL,  C.green],
    warn:  [C.amber,  C.amberL,  C.amber],
    bad:   [C.red,    C.redL,    C.red],
    brass: [C.brassD, C.brassT,  C.brassD],
  };
  const [titleColor, bgColor, barColor] = colors[kind] ?? colors.info;

  // 배경
  s.addShape('roundRect', {
    x, y, w, h,
    rectRadius: 0.06,
    fill: { color: bgColor },
  });

  // 좌측 바
  s.addShape('rect', {
    x, y: y + 0.06, w: 0.04, h: h - 0.12,
    fill: { color: barColor },
  });

  // 제목 (이모지 정제)
  const cleanCalloutTitle = (title || '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u{FE00}-\u{FE0F}\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}🟢🔵🔶💡🚇🛣️🚗🏥🏢☕⚖️📋🔒⚠️🔍🛡️]/gu, '')
    .replace(/^[#\s•·\-*]+/g, '')
    .trim();

  if (cleanCalloutTitle) {
    s.addText(cleanCalloutTitle, {
      x: x + 0.16, y: y + 0.10, w: w - 0.28, h: 0.22,
      fontSize: 10.5, bold: true, color: titleColor,
      fontFace: KR, margin: 0,
    });
  }

  // 본문 (불릿 분리 및 행잉 인덴트 렌더링 — 박스 충전율 및 불릿 간격 최적화)
  const bodyLines = (body || '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length > 0);
  const textRuns = bodyLines.map((line: string, lineIdx: number) => {
    const cleanLine = line
      .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u{FE00}-\u{FE0F}\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}🟢🔵🔶💡🚇🛣️🚗🏥🏢☕⚖️📋🔒⚠️🔍🛡️]/gu, '')
      .replace(/^[•·\-*]+\s*/, '')
      .trim();
    const isBullet = /^[•·\-*]/.test(line) || bodyLines.length > 1;
    return {
      text: cleanLine,
      options: {
        bullet: isBullet ? { characterCode: '2022' } : undefined,
        fontSize: 9.8,
        color: C.body,
        fontFace: KR,
        breakLine: true,
        indentLevel: 0,
        paraSpaceBefore: lineIdx > 0 ? 3 : 0,
        margin: [0, 0, 0, 0] as [number, number, number, number],
      }
    };
  });

  if (textRuns.length > 0) {
    const bodyY = cleanCalloutTitle ? y + 0.32 : y + 0.12;
    const bodyH = cleanCalloutTitle ? Math.max(0.24, h - 0.36) : Math.max(0.24, h - 0.20);
    s.addText(textRuns, {
      x: x + 0.16, y: bodyY, w: w - 0.28, h: bodyH,
      valign: 'top', margin: 0, lineSpacingMultiple: 1.08,
    });
  }
}

/** §10 provenance 알약 배지 */
export function chip(
  s: Slide,
  x: number,
  y: number,
  kind: ProvenanceKind,
  opt?: { onDark?: boolean },
): void {
  const [label, fg, bg] = PV[kind];
  s.addShape('roundRect', {
    x, y, w: 1.02, h: 0.21,
    rectRadius: 0.10,
    fill: { color: bg },
  });
  s.addText(label, {
    x, y, w: 1.02, h: 0.21,
    align: 'center', valign: 'middle',
    fontSize: 9, bold: true, color: fg,
    fontFace: KR, margin: 0,
  });
}

/** 임의 알약 태그 */
export function tag(
  s: Slide,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  fg: string,
  bg: string,
  fs?: number,
): void {
  s.addShape('roundRect', {
    x, y, w, h,
    rectRadius: h / 2,
    fill: { color: bg },
  });
  s.addText(text, {
    x, y, w, h,
    align: 'center', valign: 'middle',
    fontSize: fs ?? 8, bold: true, color: fg,
    fontFace: KR, margin: 0,
  });
}

/** 빈 카드 (직접 채울 때) — layoutStyle 분기 */
export function card(
  s: Slide,
  x: number,
  y: number,
  w: number,
  h: number,
  opt?: { fill?: string; lineCol?: string; radius?: number; onDark?: boolean },
): void {
  const fill = opt?.fill ?? (opt?.onDark ? CD.card : C.tint);
  const lineCol = opt?.lineCol ?? (opt?.onDark ? CD.border : C.line);
  const style = THEME_META.layoutStyle;

  switch (style) {
    case 'modern': {
      // 직각 + 상단 액센트 바
      s.addShape('rect', {
        x, y, w, h,
        fill: { color: fill },
        line: { color: lineCol, width: 0.55 },
      });
      s.addShape('rect', {
        x, y, w, h: 0.04,
        fill: { color: C.brass },
      });
      break;
    }
    case 'executive': {
      // 큰 라운드 + 두꺼운 보더
      s.addShape('roundRect', {
        x, y, w, h,
        rectRadius: 0.10,
        fill: { color: fill },
        line: { color: lineCol, width: 1 },
      });
      break;
    }
    case 'minimal': {
      // 보더 없음 + 미묘한 배경
      s.addShape('rect', {
        x, y, w, h,
        fill: { color: fill },
      });
      break;
    }
    case 'dramatic': {
      // 직각 + 좌측 액센트 바
      s.addShape('rect', {
        x, y, w, h,
        fill: { color: fill },
        line: { color: lineCol, width: 0.55 },
      });
      s.addShape('rect', {
        x, y, w: 0.05, h,
        fill: { color: C.brass },
      });
      break;
    }
    case 'open_frame': {
      // 오픈 프레임: 미니멀 직각 지오메트리 + 정밀 0.5pt 라인 프레임
      s.addShape('rect', {
        x, y, w, h,
        fill: { color: fill },
        line: { color: lineCol, width: 0.5 },
      });
      break;
    }
    case 'classic':
    default: {
      s.addShape('roundRect', {
        x, y, w, h,
        rectRadius: opt?.radius ?? 0.06,
        fill: { color: fill },
        line: { color: lineCol, width: 0.5 },
      });
      break;
    }
  }
}

// ════════════════════════════════════════
// §8.3 다이어그램
// ════════════════════════════════════════

export interface WaterfallStep {
  type?: 'total';
  v: number;
  lab: string;
  val: string;
  col?: string;
}

/** §8.3 워터폴 다이어그램 */
export function waterfall(
  s: Slide,
  x: number,
  y: number,
  w: number,
  h: number,
  steps: WaterfallStep[],
  maxV: number,
): void {
  const barW = (w - 0.4) / steps.length;
  const gap = 0.06;
  let runningTop = 0;

  steps.forEach((step, i) => {
    const bx = x + 0.2 + i * barW;
    const absV = Math.abs(step.v);
    const barH = (absV / maxV) * (h - 0.8);

    let barY: number;
    if (step.type === 'total') {
      barY = y + h - 0.4 - barH;
      runningTop = barY;
    } else if (step.v < 0) {
      barY = runningTop;
      runningTop += barH;
    } else {
      runningTop -= barH;
      barY = runningTop;
    }

    const barColor = step.col ?? (step.v < 0 ? C.red : C.green);

    s.addShape('rect', {
      x: bx + gap / 2, y: barY,
      w: barW - gap, h: barH,
      fill: { color: barColor },
    });

    // 라벨 (하단)
    s.addText(step.lab, {
      x: bx, y: y + h - 0.34, w: barW, h: 0.22,
      fontSize: 9, color: C.mute, fontFace: KR,
      align: 'center', margin: 0,
    });

    // 값 (막대 상단)
    s.addText(step.val, {
      x: bx, y: barY - 0.28, w: barW, h: 0.22,
      fontSize: 8, bold: true, color: C.ink, fontFace: NUM,
      align: 'center', margin: 0,
    });
  });
}

export interface FloorEntry {
  fl: string;
  use: string;
  area: string;
  rent: string;
  vacant?: boolean;
}

/** §8.3 층 스택 다이어그램 */
export function stack(
  s: Slide,
  x: number,
  y: number,
  w: number,
  h: number,
  floors: FloorEntry[],
): void {
  const floorH = Math.min((h - 0.2) / floors.length, 0.50);
  const startY = y + (h - floors.length * floorH) / 2;

  floors.forEach((floor, i) => {
    const fy = startY + i * floorH;
    const bgColor = floor.vacant ? C.redL : C.tint;
    const borderColor = floor.vacant ? C.red : C.line;

    s.addShape('rect', {
      x: x + 0.6, y: fy, w: w - 0.8, h: floorH - 0.04,
      fill: { color: bgColor },
      line: {
        color: borderColor, width: 0.5,
        dashType: floor.vacant ? 'dash' : undefined,
      },
    });

    // 층 라벨
    s.addText(floor.fl, {
      x, y: fy, w: 0.55, h: floorH - 0.04,
      fontSize: 9, bold: true, color: C.ink, fontFace: KR,
      align: 'right', valign: 'middle', margin: 0,
    });

    // 용도
    s.addText(floor.use, {
      x: x + 0.7, y: fy, w: (w - 0.8) * 0.3, h: floorH - 0.04,
      fontSize: 9, color: floor.vacant ? C.red : C.body, fontFace: KR,
      valign: 'middle', margin: [0, 4, 0, 4],
    });

    // 면적
    s.addText(floor.area, {
      x: x + 0.7 + (w - 0.8) * 0.3, y: fy, w: (w - 0.8) * 0.3, h: floorH - 0.04,
      fontSize: 9, color: C.mute, fontFace: KR,
      valign: 'middle', margin: [0, 4, 0, 4],
    });

    // 임대료
    s.addText(floor.rent, {
      x: x + 0.7 + (w - 0.8) * 0.6, y: fy, w: (w - 0.8) * 0.4, h: floorH - 0.04,
      fontSize: 9, bold: true, color: C.ink, fontFace: KR,
      align: 'right', valign: 'middle', margin: [0, 4, 0, 4],
    });
  });
}

/** §8.3 반경 개념도 (재식별 게이트용) — 위치 텍스트 플레이스홀더 */
export function locmap(
  s: Slide,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  s.addShape('roundRect', {
    x, y, w, h,
    rectRadius: 0.08,
    fill: { color: C.tint },
    line: { color: C.line, width: 0.5 },
  });
  s.addText('📍 위치 개념도\n(재식별 방지를 위해 반경 표시)', {
    x, y, w, h,
    align: 'center', valign: 'middle',
    fontSize: 10, color: C.mute, fontFace: KR, margin: 0,
  });
}

export interface FallbackCardOpts {
  badge: string;            // e.g. '공적장부 열람 대상', '현장 실사 예정', '임대차 실사 안내'
  badgeKind?: CalloutKind;  // 'info' | 'brass' | 'warn'
  title: string;            // Component heading
  leadText: string;         // Explanatory sentence (NO defensive excuses)
  checklist: string[];      // 3~4 actionable due-diligence bullet points
  onDark?: boolean;
  icon?: 'map' | 'photo' | 'chart' | 'document' | 'building';
}

/**
 * §8.5 제도권 실사 대체 UI 카드 (L.fallbackCard)
 * - 데이터 결손 시 기술적 변명(Rule G54) 대신 구조화된 실사/검증 프로토콜을 렌더링
 * - 0.5pt 미세 테두리와 테마 틴트 배경, 상태 배지, 리드문, 체크리스트 제공
 * - 바운딩 박스(x, y, w, h) 내 완벽한 여백 물리 보장 (지면 이탈/블리드 0건)
 */
export function fallbackCard(
  s: any,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: FallbackCardOpts,
): void {
  const isDark = opts.onDark ?? false;
  const bgCol = isDark ? CD.block : C.tint;
  const borderCol = isDark ? CD.border : C.line;

  // 1. 외곽 컨테이너
  s.addShape('roundRect', {
    x, y, w, h,
    rectRadius: 0.06,
    fill: { color: bgCol },
    line: { color: borderCol, width: 0.5 },
  });

  const padX = Math.min(0.28, w * 0.05);
  const padY = Math.min(0.24, h * 0.06);
  const innerW = w - padX * 2;

  // 2. 상태 배지 알약
  const kind = opts.badgeKind ?? 'brass';
  const badgeColors: Record<CalloutKind, [string, string, string]> = {
    info:  [C.blue,   C.blueL,   C.blue],
    good:  [C.green,  C.greenL,  C.green],
    warn:  [C.amber,  C.amberL,  C.amber],
    bad:   [C.red,    C.redL,    C.red],
    brass: [C.brassD, C.brassT,  C.brassD],
  };
  const [badgeFg, badgeBg, badgeLine] = badgeColors[kind] ?? badgeColors.brass;

  const rawBadge = (opts.badge || '실사 확인 안내').replace(/^\[\s*|\s*\]$/g, '').trim();
  const badgeText = `[ ${rawBadge} ]`;
  const badgeW = Math.min(innerW * 0.6, Math.max(1.30, rawBadge.length * 0.13 + 0.40));
  const badgeH = 0.24;

  s.addShape('roundRect', {
    x: x + padX, y: y + padY, w: badgeW, h: badgeH,
    rectRadius: 0.12,
    fill: { color: badgeBg },
    line: { color: badgeLine, width: 0.5 },
  });

  s.addText(badgeText, {
    x: x + padX, y: y + padY, w: badgeW, h: badgeH,
    align: 'center', valign: 'middle',
    fontSize: getEditionId() === 'heritage_comfort' ? 10.0 : 9.2, bold: true, color: badgeFg,
    fontFace: KR, margin: 0,
  });

  // 3. 타이틀
  const titleY = y + padY + badgeH + 0.08;
  const titleH = 0.32;
  const cleanTitle = (opts.title || '').trim();
  s.addText(cleanTitle, {
    x: x + padX, y: titleY, w: innerW, h: titleH,
    fontSize: getEditionId() === 'heritage_comfort' ? 14 : 13.2, bold: true, color: isDark && !isDarkCanvasEdition() ? 'FFFFFF' : C.ink,
    fontFace: TITLE_KR, margin: 0, valign: 'middle',
  });

  // 4. 설명 리드문
  const leadY = titleY + titleH + 0.04;
  const leadH = Math.min(0.52, Math.max(0.32, h * 0.11));
  const cleanLead = bindKoreanDisplayTokens((opts.leadText || '').trim());
  s.addText(cleanLead, {
    x: x + padX, y: leadY, w: innerW, h: leadH,
    fontSize: getEditionId() === 'heritage_comfort' ? 10.8 : 10.4, color: isDark && !isDarkCanvasEdition() ? CD.mute : C.slate,
    fontFace: KR, margin: 0, valign: 'top', lineSpacingMultiple: 1.22,
  });

  // 5. 구분선 (인쇄 안전 ≥ 0.5pt)
  const divY = leadY + leadH + 0.06;
  s.addShape('line', {
    x: x + padX, y: divY, w: innerW, h: 0,
    line: { color: borderCol, width: 0.55 },
  });

  // 6. 실사 점검 체크리스트
  const listStartY = divY + 0.10;
  const listAvailH = Math.max(0.5, (y + h) - listStartY - padY);
  const items = (opts.checklist || []).slice(0, 4);
  const numItems = Math.max(1, items.length);
  const itemSlotH = listAvailH / numItems;

  items.forEach((itemText, i) => {
    const itemY = listStartY + i * itemSlotH;
    const cleanItem = String(itemText || '').replace(/^[•·\-*✓\s]+/, '').trim();

    // 불릿 마커
    s.addShape('rect', {
      x: x + padX + 0.04, y: itemY + 0.06, w: 0.07, h: 0.07,
      fill: { color: C.brass },
    });

    // 항목 텍스트
    const textW = innerW - 0.24;
    const itemBoxH = Math.max(0.24, itemSlotH - 0.04);
    s.addText(bindKoreanDisplayTokens(cleanItem), {
      x: x + padX + 0.18, y: itemY, w: textW, h: itemBoxH,
      fontSize: getEditionId() === 'heritage_comfort' ? 10.6 : 10.2, color: isDark && !isDarkCanvasEdition() ? CD.body : C.body,
      fontFace: KR, margin: 0, valign: 'top', lineSpacingMultiple: 1.18,
    });
  });
}


// ════════════════════════════════════════
// §8.4 차트 옵션
// ════════════════════════════════════════

export function chartOpts(overrides?: Record<string, any>): Record<string, any> {
  return {
    showValue: true,
    catAxisLabelColor: C.mute,
    catAxisLabelFontSize: 8,
    catAxisLabelFontFace: KR,
    valAxisLabelColor: C.mute,
    valAxisLabelFontSize: 8,
    valAxisLabelFontFace: NUM,
    catGridLine: { color: C.line2, size: 0.3 },
    valGridLine: { color: C.line2, size: 0.3 },
    dataLabelColor: C.ink,
    dataLabelFontSize: 8,
    dataLabelFontFace: NUM,
    chartColors: [C.brass, C.blue, C.green, C.amber, C.red, C.slate],
    ...overrides,
  };
}

// ════════════════════════════════════════
export { textH, fitBox, gridFit, fitTextToBox, fitTableCell, getCharWidthInches, simulateTextWrap } from './layout-physics';
export type { FitTextOptions, FitTextResult } from './layout-physics';
