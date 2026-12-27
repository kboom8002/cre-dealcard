import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('pptx-theme');

export const EDITORIAL_EDITION_IDS = [
  'institutional_standard',
  'swiss_minimal_modern',
  'heritage_comfort',
  'editorial_monograph',
  'sovereign_dark_prestige',
  'deal_sheet_compact',
] as const;

export type EditorialEditionId = (typeof EDITORIAL_EDITION_IDS)[number];

export interface EditorialEditionScale {
  L1_TITLE: number;
  L2_SUBHEAD: number;
  L3_KPI_VALUE: number;
  L3_HEADLINE: number;
  L4_SPEC_LABEL: number;
  L4_SPEC_VALUE: number;
  L4_MIN_FLOOR: number;
  L5_CAPTION: number;
  L5_MIN_FLOOR: number;
}

export interface EditorialEditionSpec {
  id: EditorialEditionId;
  label: string;
  englishSubLabel: string;
  /** 중개사 전용 스튜디오 추천 맥락 (Rule 1: 슬라이드 본문·매수자 뷰에는 절대 미노출) */
  brokerGuidance: string;
  badgeSummary: string;
  isDarkCanvas: boolean;
  marginX: number;
  surfaceHex: string;
  tableHeaderBg: string;
  tableHeaderFg: string;
  tableEvenRowBg: string;
  tableOddRowBg: string;
  headerGrammar:
    | 'prime_kicker'
    | 'swiss_index'
    | 'korean_chapter'
    | 'magazine_masthead'
    | 'dark_bento_header'
    | 'ic_deal_ribbon';
  summaryTopology:
    | 'grid_3x2_cards'
    | 'hairline_strip_3col'
    | 'hero_2x2_ledger'
    | 'rail_pullquote_split'
    | 'dark_bento_asymmetric'
    | 'compact_1x6_matrix';
  tableGrammar:
    | 'tinted_label_open'
    | 'hairline_no_box'
    | 'full_grid_ledger'
    | 'editorial_ruled'
    | 'dark_terminal_zebra'
    | 'ic_navy_financial';
  scale: EditorialEditionScale;
  themePatch: Partial<PptxThemeTokens>;
}

export interface PptxThemeTokens {
  presetId: string;
  presetName: string;
  /** 6종 SOTA 지면 편집 디자인+레이아웃 에디션 (미지정 시 institutional_standard) */
  editorialEdition?: EditorialEditionId;

  // 무체색
  ink: string;
  ink2: string;
  ink3: string;
  slate: string;
  body: string;
  mute: string;
  mute2: string;
  line: string;
  line2: string;
  bg: string;
  tint: string;

  // 액센트
  accent: string;
  accentD: string;
  accentL: string;
  accentT: string;
  /** 틴트 박스 테두리용 소프트 액센트 (선택, 없으면 accentL) */
  accentSoft?: string;

  // 의미색
  green: string;
  greenL: string;
  red: string;
  redL: string;
  amber: string;
  amberL: string;
  blue: string;
  blueL: string;
  violet: string;
  violetL: string;

  // 다크 전용
  darkCard: string;
  darkBlock: string;
  darkBorder: string;
  darkBody: string;
  darkMute: string;
  darkFaint: string;
  darkAccentBg: string;
  darkAccentBorder: string;
  darkAccentText: string;

  // 타이포
  titleFont: string;
  bodyFont: string;
  numFont?: string;

  // 커버
  coverStyle: 'institutional_masses' | 'split' | 'hero_dark' | 'corporate_card' | 'obsidian_glow';

  // 본문 레이아웃 스타일 (프리셋별 슬라이드 레이아웃 차별화)
  layoutStyle: 'classic' | 'modern' | 'executive' | 'minimal' | 'dramatic' | 'open_frame';

  // 브랜딩
  companyName: string;
  companyTagline: string;
  logoUrl?: string;
}

export const PPTX_PRESET_TEMPLATES: Record<string, PptxThemeTokens> = {
  // ── 4대 핵심 완성형 프라임 템플릿 ──
  // 1. 기관투자자 프라임 (Institutional Dark/Gold)
  institutional_dark_gold: {
    presetId: 'institutional_dark_gold',
    presetName: '기관투자자 프라임 (Institutional Dark/Gold)',
    ink: '10161F',
    ink2: '1C2433',
    ink3: '2D3748',
    slate: '4A5568',
    body: '10161F',
    mute: '718096',
    mute2: 'A0AEC0',
    line: 'CBD5E0',
    line2: 'E2E8F0',
    bg: 'FFFFFF',
    tint: 'F7FAFC',

    accent: 'B98A2E',
    accentD: '977024',
    accentL: 'D9B668',
    accentT: 'F3EBDA',

    green: '276749',
    greenL: 'C6F6D5',
    red: '9B2C2C',
    redL: 'FED7D7',
    amber: '9C4221',
    amberL: 'FEEBC8',
    blue: '2B6CB0',
    blueL: 'BEE3F8',
    violet: '553C9A',
    violetL: 'E9D8FD',

    darkCard: '1A202C',
    darkBlock: '2D3748',
    darkBorder: '4A5568',
    darkBody: 'E2E8F0',
    darkMute: 'A0AEC0',
    darkFaint: '718096',
    darkAccentBg: '977024',
    darkAccentBorder: 'B98A2E',
    darkAccentText: 'F3EBDA',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'institutional_masses',
    layoutStyle: 'classic',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },

  // 2. 기업 사옥용 모던 (Corporate Clean White)
  corporate_clean_white: {
    presetId: 'corporate_clean_white',
    presetName: '기업 사옥용 모던 (Corporate Clean White)',
    ink: '1E293B',
    ink2: '334155',
    ink3: '475569',
    slate: '64748B',
    body: '1E293B',
    mute: '94A3B8',
    mute2: 'CBD5E1',
    line: 'E2E8F0',
    line2: 'F1F5F9',
    bg: 'FFFFFF',
    tint: 'F8FAFC',

    accent: '059669',
    accentD: '047857',
    accentL: '34D399',
    accentT: 'D1FAE5',

    green: '16A34A',
    greenL: 'DCFCE7',
    red: 'EF4444',
    redL: 'FEE2E2',
    amber: 'F59E0B',
    amberL: 'FEF3C7',
    blue: '3B82F6',
    blueL: 'DBEAFE',
    violet: '8B5CF6',
    violetL: 'EDE9FE',

    darkCard: '334155',
    darkBlock: '475569',
    darkBorder: '64748B',
    darkBody: 'F8FAFC',
    darkMute: 'CBD5E1',
    darkFaint: '94A3B8',
    darkAccentBg: '047857',
    darkAccentBorder: '059669',
    darkAccentText: 'D1FAE5',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'corporate_card',
    layoutStyle: 'minimal',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },

  // 3. 메디컬/근생형 비주얼 (Commercial Visual Grid)
  commercial_visual_grid: {
    presetId: 'commercial_visual_grid',
    presetName: '메디컬/근생형 비주얼 (Commercial Visual Grid)',
    ink: '0F172A',
    ink2: '1E293B',
    ink3: '334155',
    slate: '475569',
    body: '0F172A',
    mute: '64748B',
    mute2: '94A3B8',
    line: 'CBD5E1',
    line2: 'E2E8F0',
    bg: 'FFFFFF',
    tint: 'F8FAFC',

    accent: '1D4ED8',
    accentD: '1E40AF',
    accentL: '3B82F6',
    accentT: 'EFF6FF',

    green: '15803D',
    greenL: 'DCFCE7',
    red: 'B91C1C',
    redL: 'FEE2E2',
    amber: 'B45309',
    amberL: 'FEF3C7',
    blue: '1D4ED8',
    blueL: 'DBEAFE',
    violet: '6D28D9',
    violetL: 'EDE9FE',

    darkCard: '1E293B',
    darkBlock: '334155',
    darkBorder: '475569',
    darkBody: 'F8FAFC',
    darkMute: '94A3B8',
    darkFaint: '64748B',
    darkAccentBg: '1E40AF',
    darkAccentBorder: '1D4ED8',
    darkAccentText: 'DBEAFE',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'split',
    layoutStyle: 'modern',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },

  // 4. 개발부지형 테크니컬 (Development Technical Blueprint)
  development_technical_blueprint: {
    presetId: 'development_technical_blueprint',
    presetName: '개발부지형 테크니컬 (Development Technical Blueprint)',
    ink: '0F172A',
    ink2: '1E293B',
    ink3: '334155',
    slate: '475569',
    body: '0F172A',
    mute: '64748B',
    mute2: '94A3B8',
    line: 'CBD5E1',
    line2: 'E2E8F0',
    bg: 'FFFFFF',
    tint: 'F1F5F9',

    accent: '0284C7',
    accentD: '0369A1',
    accentL: '38BDF8',
    accentT: 'E0F2FE',

    green: '059669',
    greenL: 'D1FAE5',
    red: 'DC2626',
    redL: 'FEE2E2',
    amber: 'D97706',
    amberL: 'FEF3C7',
    blue: '0284C7',
    blueL: 'E0F2FE',
    violet: '7C3AED',
    violetL: 'EDE9FE',

    darkCard: '0F172A',
    darkBlock: '1E293B',
    darkBorder: '334155',
    darkBody: 'F8FAFC',
    darkMute: '94A3B8',
    darkFaint: '64748B',
    darkAccentBg: '0369A1',
    darkAccentBorder: '0284C7',
    darkAccentText: 'E0F2FE',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'hero_dark',
    layoutStyle: 'executive',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },

  // 5. 기관투자자 슬레이트 (Institutional Slate/Gold)
  institutional_slate: {
    presetId: 'institutional_slate',
    presetName: '기관투자자 슬레이트 (Institutional Slate/Gold)',
    ink: 'FFFFFF',
    ink2: 'F1F5F9',
    ink3: 'E2E8F0',
    slate: '94A3B8',
    body: 'CBD5E1',
    mute: '64748B',
    mute2: '475569',
    line: '3D4356',
    line2: '4A5268',
    bg: '2B2F3E',
    tint: '232733',

    accent: 'E8DEC8',
    accentD: 'C4B598',
    accentL: 'F5F0E6',
    accentT: '1A1813',

    green: '10B981',
    greenL: '064E3B',
    red: 'F43F5E',
    redL: '881337',
    amber: 'F59E0B',
    amberL: '78350F',
    blue: '38BDF8',
    blueL: '0C4A6E',
    violet: 'A78BFA',
    violetL: '4C1D95',

    darkCard: '232733',
    darkBlock: '1E222D',
    darkBorder: '3D4356',
    darkBody: 'E2E8F0',
    darkMute: '94A3B8',
    darkFaint: '1E222D',
    darkAccentBg: '383428',
    darkAccentBorder: '665D46',
    darkAccentText: 'E8DEC8',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'institutional_masses',
    layoutStyle: 'open_frame',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },

  // ── 하위 호환 레거시 프리셋 및 별칭 (Backward Compatibility) ──
  golden_institutional: {
    presetId: 'golden_institutional',
    presetName: 'Golden Institutional',
    ink: '10161F',
    ink2: '1C2433',
    ink3: '2D3748',
    slate: '4A5568',
    body: '10161F',
    mute: '718096',
    mute2: 'A0AEC0',
    line: 'CBD5E0',
    line2: 'E2E8F0',
    bg: 'FFFFFF',
    tint: 'F7FAFC',

    accent: 'B98A2E',
    accentD: '977024',
    accentL: 'D9B668',
    accentT: 'F3EBDA',

    green: '276749',
    greenL: 'C6F6D5',
    red: '9B2C2C',
    redL: 'FED7D7',
    amber: '9C4221',
    amberL: 'FEEBC8',
    blue: '2B6CB0',
    blueL: 'BEE3F8',
    violet: '553C9A',
    violetL: 'E9D8FD',

    darkCard: '1A202C',
    darkBlock: '2D3748',
    darkBorder: '4A5568',
    darkBody: 'E2E8F0',
    darkMute: 'A0AEC0',
    darkFaint: '718096',
    darkAccentBg: '977024',
    darkAccentBorder: 'B98A2E',
    darkAccentText: 'F3EBDA',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'institutional_masses',
    layoutStyle: 'classic',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  corporate_clean: {
    presetId: 'corporate_clean',
    presetName: 'Corporate Clean',
    ink: '0F3D33',
    ink2: '165244',
    ink3: '2C6B58',
    slate: '64748B',
    body: '1E293B',
    mute: '94A3B8',
    mute2: 'CBD5E1',
    line: 'E2E8F0',
    line2: 'F1F5F9',
    bg: 'FFFFFF',
    tint: 'F8FAFC',

    accent: '059669',
    accentD: '047857',
    accentL: '34D399',
    accentT: 'D1FAE5',
    accentSoft: 'A8D8C4',

    green: '16A34A',
    greenL: 'DCFCE7',
    red: 'EF4444',
    redL: 'FEE2E2',
    amber: 'F59E0B',
    amberL: 'FEF3C7',
    blue: '3B82F6',
    blueL: 'DBEAFE',
    violet: '8B5CF6',
    violetL: 'EDE9FE',

    darkCard: '0A2A23',
    darkBlock: '2C6B58',
    darkBorder: '3F8A72',
    darkBody: 'F8FAFC',
    darkMute: 'CBD5E1',
    darkFaint: 'A7C4BA',
    darkAccentBg: '047857',
    darkAccentBorder: '059669',
    darkAccentText: 'D1FAE5',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'corporate_card',
    layoutStyle: 'minimal',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  // 미니멀 클린 — 그레이스케일 + 절제된 단일 액센트 (뷰어 PPTX 프리셋 드롭다운 '심플하고 단정한 스타일')
  minimal_clean: {
    presetId: 'minimal_clean',
    presetName: 'Minimal Clean',
    ink: '1C1F26',
    ink2: '2A2E37',
    ink3: '454B57',
    slate: '6B7280',
    body: '1F2937',
    mute: '6B7280',
    mute2: '9CA3AF',
    line: 'D1D5DB',
    line2: 'E5E7EB',
    bg: 'FFFFFF',
    tint: 'F9FAFB',

    accent: '3B5B8C',
    accentD: '2C4670',
    accentL: '7F9CC4',
    accentT: 'E8EEF6',
    accentSoft: 'BCCADF',

    green: '3F6F5A',
    greenL: 'E6F0EB',
    red: 'A8472F',
    redL: 'F8EAE5',
    amber: '9A6B16',
    amberL: 'FAF1DC',
    blue: '3B5B8C',
    blueL: 'E8EEF6',
    violet: '5B5B8C',
    violetL: 'EEEEF6',

    darkCard: '14161B',
    darkBlock: '454B57',
    darkBorder: '5B6270',
    darkBody: 'F3F4F6',
    darkMute: 'C3C7CF',
    darkFaint: '9CA3AF',
    darkAccentBg: '2C4670',
    darkAccentBorder: '3B5B8C',
    darkAccentText: 'E8EEF6',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'corporate_card',
    layoutStyle: 'minimal',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  // 웜 베이지·브라운 — 상가주택·다가구 등 따뜻하고 안정적인 인상이 필요한 소형 매물
  warm_beige: {
    presetId: 'warm_beige',
    presetName: 'Warm Beige',
    ink: '3A2A20',
    ink2: '4A372B',
    ink3: '6B5444',
    slate: '6B5E55',
    body: '2E2A27',
    mute: '6B5E55',
    mute2: '9A8D82',
    line: 'D9CFC4',
    line2: 'EBE4DA',
    bg: 'FFFFFF',
    tint: 'FAF6F0',

    accent: '8C5A2B',
    accentD: '6F4520',
    accentL: 'B07A45',
    accentT: 'F6EEE3',
    accentSoft: 'D9C3A5',

    green: '4F7A5A',
    greenL: 'E8F0EA',
    red: 'A8472F',
    redL: 'F8EAE5',
    amber: '9A6B16',
    amberL: 'FAF1DC',
    blue: '8C5A2B',
    blueL: 'F6EEE3',
    violet: '7A5B7A',
    violetL: 'F3ECF3',

    darkCard: '241913',
    darkBlock: '4A372B',
    darkBorder: '6B5444',
    darkBody: 'F6EEE3',
    darkMute: 'D3C3B3',
    darkFaint: 'A8957F',
    darkAccentBg: '6F4520',
    darkAccentBorder: '8C5A2B',
    darkAccentText: 'F6EEE3',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'corporate_card',
    layoutStyle: 'minimal',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  // 와인·버건디 — 강남권 꼬마빌딩 등 프리미엄 매각 자료
  wine_burgundy: {
    presetId: 'wine_burgundy',
    presetName: 'Wine Burgundy',
    ink: '2A1A20',
    ink2: '3A242C',
    ink3: '5A3D47',
    slate: '6B5B62',
    body: '2B2326',
    mute: '6B5B62',
    mute2: '9A8A91',
    line: 'DDD0D3',
    line2: 'EEE6E8',
    bg: 'FFFFFF',
    tint: 'FAF6F7',

    accent: '8E2B3C',
    accentD: '6E1F2D',
    accentL: 'B5485A',
    accentT: 'F8ECEE',
    accentSoft: 'DDB8BF',

    green: '3F6F5A',
    greenL: 'E6F0EB',
    red: 'B3261E',
    redL: 'FBE9E7',
    amber: '9A6B16',
    amberL: 'FAF1DC',
    blue: '8E2B3C',
    blueL: 'F8ECEE',
    violet: '6B4B7A',
    violetL: 'F1ECF4',

    darkCard: '1A0F13',
    darkBlock: '3A242C',
    darkBorder: '5A3D47',
    darkBody: 'F8ECEE',
    darkMute: 'D7C3C8',
    darkFaint: 'A58A92',
    darkAccentBg: '6E1F2D',
    darkAccentBorder: '8E2B3C',
    darkAccentText: 'F8ECEE',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'corporate_card',
    layoutStyle: 'minimal',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  // 모노 고대비 — 인쇄·팩스·메신저 캡처용. 액센트를 중간 회색으로 두어 흑백 출력에서도 위계가 유지된다 (상태색 적/녹은 의미 보존을 위해 유지)
  mono_contrast: {
    presetId: 'mono_contrast',
    presetName: 'Mono High Contrast',
    ink: '1F1F1F',
    ink2: '333333',
    ink3: '4D4D4D',
    slate: '555555',
    body: '111111',
    mute: '555555',
    mute2: '8C8C8C',
    line: 'BFBFBF',
    line2: 'E0E0E0',
    bg: 'FFFFFF',
    tint: 'F5F5F5',

    accent: '595959',
    accentD: '333333',
    accentL: '808080',
    accentT: 'F2F2F2',
    accentSoft: 'BFBFBF',

    green: '1B6E3C',
    greenL: 'E6F2EA',
    red: 'B3261E',
    redL: 'FBE9E7',
    amber: '8A6A00',
    amberL: 'F7F1D8',
    blue: '333333',
    blueL: 'F2F2F2',
    violet: '555555',
    violetL: 'EFEFEF',

    darkCard: '000000',
    darkBlock: '2A2A2A',
    darkBorder: '666666',
    darkBody: 'FFFFFF',
    darkMute: 'D0D0D0',
    darkFaint: 'A0A0A0',
    darkAccentBg: '333333',
    darkAccentBorder: 'BFBFBF',
    darkAccentText: 'FFFFFF',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'corporate_card',
    layoutStyle: 'minimal',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  credeal_signature: {
    presetId: 'credeal_signature',
    presetName: 'CREDEAL Signature',
    ink: '0F172A',
    ink2: '1E293B',
    ink3: '334155',
    slate: '475569',
    body: '0F172A',
    mute: '64748B',
    mute2: '94A3B8',
    line: 'CBD5E1',
    line2: 'E2E8F0',
    bg: 'FFFFFF',
    tint: 'F8FAFC',

    accent: '6B8E00',
    accentD: '4F6A00',
    accentL: 'A3D900',
    accentT: 'E8F5CC',

    green: '15803D',
    greenL: 'DCFCE7',
    red: 'B91C1C',
    redL: 'FEE2E2',
    amber: 'B45309',
    amberL: 'FEF3C7',
    blue: '1D4ED8',
    blueL: 'DBEAFE',
    violet: '6D28D9',
    violetL: 'EDE9FE',

    darkCard: '1E293B',
    darkBlock: '334155',
    darkBorder: '475569',
    darkBody: 'F1F5F9',
    darkMute: '94A3B8',
    darkFaint: '64748B',
    darkAccentBg: '4F6A00',
    darkAccentBorder: '6B8E00',
    darkAccentText: 'E8F5CC',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'split',
    layoutStyle: 'modern',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  executive_gold: {
    presetId: 'executive_gold',
    presetName: 'Executive Gold',
    ink: '0A1128',
    ink2: '121F45',
    ink3: '1C2541',
    slate: '3A506B',
    body: '0A1128',
    mute: '5B6B8A',
    mute2: '90A0C0',
    line: 'D1D8E6',
    line2: 'E5EAF2',
    bg: 'FFFFFF',
    tint: 'F4F6F9',

    accent: 'B8862D',
    accentD: '8B6914',
    accentL: 'D4A853',
    accentT: 'F5EDDC',

    green: '047857',
    greenL: 'D1FAE5',
    red: 'DC2626',
    redL: 'FEE2E2',
    amber: 'D97706',
    amberL: 'FEF3C7',
    blue: '2563EB',
    blueL: 'DBEAFE',
    violet: '7C3AED',
    violetL: 'EDE9FE',

    darkCard: '121F45',
    darkBlock: '1C2541',
    darkBorder: '3A506B',
    darkBody: 'F4F6F9',
    darkMute: '90A0C0',
    darkFaint: '5B6B8A',
    darkAccentBg: '8B6914',
    darkAccentBorder: 'B8862D',
    darkAccentText: 'F5EDDC',

    titleFont: 'Noto Serif KR',
    bodyFont: 'Pretendard',
    coverStyle: 'hero_dark',
    layoutStyle: 'executive',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  pro_dark_obsidian: {
    presetId: 'pro_dark_obsidian',
    presetName: 'Pro Dark Obsidian',
    ink: '09090B',
    ink2: '18181B',
    ink3: '27272A',
    slate: '3F3F46',
    body: '09090B',
    mute: '71717A',
    mute2: 'A1A1AA',
    line: 'E4E4E7',
    line2: 'F4F4F5',
    bg: 'FFFFFF',
    tint: 'FAFAFA',

    accent: '0284A8',
    accentD: '016687',
    accentL: '22D3EE',
    accentT: 'CFFAFE',

    green: '10B981',
    greenL: 'D1FAE5',
    red: 'F43F5E',
    redL: 'FFE4E6',
    amber: 'F59E0B',
    amberL: 'FEF3C7',
    blue: '3B82F6',
    blueL: 'DBEAFE',
    violet: '8B5CF6',
    violetL: 'EDE9FE',

    darkCard: '18181B',
    darkBlock: '27272A',
    darkBorder: '3F3F46',
    darkBody: 'FAFAFA',
    darkMute: 'A1A1AA',
    darkFaint: '71717A',
    darkAccentBg: '016687',
    darkAccentBorder: '0284A8',
    darkAccentText: 'CFFAFE',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    coverStyle: 'obsidian_glow',
    layoutStyle: 'dramatic',
    companyName: '크리딜',
    companyTagline: '상업용 부동산 투자 플랫폼'
  },
  // Basic IM 전용 프리셋 — basic-im-guide.md §4 디자인 시스템 준수
  credeal_basic: {
    presetId: 'credeal_basic',
    presetName: 'CREDEAL Basic IM (표준 매각자료)',
    ink: '132A3A',
    ink2: '1A3347',
    ink3: '2B4A5E',
    slate: '5B6B73',
    body: '2B2B2B',
    mute: '5B6B73',
    mute2: '8A9AA3',
    line: 'CBD5E0',
    line2: 'E2E8F0',
    bg: 'FFFFFF',
    tint: 'F3F6F7',

    accent: 'B8860B',
    accentD: '8B6508',
    accentL: 'C9A24B',
    accentT: 'F6F1E4',
    accentSoft: 'D4C89A',

    green: '2E6E82',
    greenL: 'E8F4F8',
    red: 'B05A2E',
    redL: 'FBEFE8',
    amber: 'B8860B',
    amberL: 'FFF8E7',
    blue: '2E6E82',
    blueL: 'E8F4F8',
    violet: '6B5B95',
    violetL: 'F0EDF5',

    darkCard: '0A1620',
    darkBlock: '132A3A',
    darkBorder: '2E6E82',
    darkBody: 'E2E8F0',
    darkMute: '94A3B8',
    darkFaint: '94A3B8',
    darkAccentBg: '8B6508',
    darkAccentBorder: 'B8860B',
    darkAccentText: 'F6F1E4',

    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    numFont: 'Inter',
    coverStyle: 'institutional_masses',
    layoutStyle: 'classic',
    companyName: 'CRE DEAL',
    companyTagline: 'Commercial Real Estate Intelligence'
  }
};

export const PRIME_TEMPLATE_ALIASES: Record<string, string> = {
  golden_institutional: 'institutional_dark_gold',
  corporate_clean: 'corporate_clean_white',
  commercial_visual: 'commercial_visual_grid',
  development_blueprint: 'development_technical_blueprint',
  institutional_slate_gold: 'institutional_slate',
  slate_institutional: 'institutional_slate',
};

export const CORE_PRIME_TEMPLATES = [
  'institutional_dark_gold',
  'corporate_clean_white',
  'commercial_visual_grid',
  'development_technical_blueprint',
  'institutional_slate',
] as const;

export const INSTITUTIONAL_SLATE_PRESET = 'institutional_slate';

export type CorePrimeTemplateId = typeof CORE_PRIME_TEMPLATES[number];

export const DEFAULT_PPTX_PRESET = 'golden_institutional';

export function getPptxTheme(presetId?: string): PptxThemeTokens {
  if (presetId) {
    if (PPTX_PRESET_TEMPLATES[presetId]) {
      return PPTX_PRESET_TEMPLATES[presetId];
    }
    const resolvedAlias = PRIME_TEMPLATE_ALIASES[presetId];
    if (resolvedAlias && PPTX_PRESET_TEMPLATES[resolvedAlias]) {
      return PPTX_PRESET_TEMPLATES[resolvedAlias];
    }
  }
  return PPTX_PRESET_TEMPLATES[DEFAULT_PPTX_PRESET];
}

export const CREDEAL_PPTX_THEME = PPTX_PRESET_TEMPLATES.credeal_signature;

/**
 * Basic IM 시각 스킨 (뷰어 프리셋 드롭다운의 Basic 3종).
 * 시퀀스·레이아웃 규칙(Rule 47 9면, 키커, 표지, 스태킹)은 항상 credeal_basic 이며, 스킨은 **색상 팔레트만** 교체한다.
 * 글꼴(맑은 고딕)·coverStyle·layoutStyle·presetId·회사 브랜딩은 유지 — 텍스트 맞춤 지표가 바뀌면 레이아웃 게이트가 무효가 되므로.
 */
export const BASIC_SKIN_IDS = ['credeal_basic', 'minimal_clean', 'corporate_clean', 'warm_beige', 'wine_burgundy', 'mono_contrast'] as const;
export type BasicSkinId = typeof BASIC_SKIN_IDS[number];

export function isBasicSkinId(id: unknown): id is BasicSkinId {
  return typeof id === 'string' && (BASIC_SKIN_IDS as readonly string[]).includes(id);
}

// 텍스트 중립색(slate/mute/mute2)은 라벨·출처 글자에 쓰이므로 Basic 값을 유지한다 (스킨별 옅은 회색이면 시인성 저하).
const PALETTE_KEYS: ReadonlyArray<keyof PptxThemeTokens> = [
  'ink', 'ink2', 'ink3', 'body', 'line', 'line2', 'bg', 'tint',
  'accent', 'accentD', 'accentL', 'accentT', 'accentSoft',
  'green', 'greenL', 'red', 'redL', 'amber', 'amberL', 'blue', 'blueL', 'violet', 'violetL',
  'darkCard', 'darkBlock', 'darkBorder', 'darkBody', 'darkMute', 'darkFaint',
  'darkAccentBg', 'darkAccentBorder', 'darkAccentText',
];

/**
 * 밝은 배경 위 라벨 글자(accentL)로 쓰일 때의 시인성 보정. Pro 의 어두운 배경용 원본 값은 건드리지 않는다.
 * (corporate_clean 의 34D399 는 흰 배경 대비 ≈1.9:1 → 0EA474 ≈3.1:1, Basic 기본 C9A24B ≈2.4:1 이상)
 */
const BASIC_SKIN_LEGIBILITY: Partial<Record<BasicSkinId, Partial<PptxThemeTokens>>> = {
  corporate_clean: { accentL: '0EA474', blue: '0F766E', blueL: 'E3F4EE' },
};

export function applyBasicSkin(base: PptxThemeTokens, skinId: string | undefined | null): PptxThemeTokens {
  if (!isBasicSkinId(skinId) || skinId === 'credeal_basic' || base.presetId !== 'credeal_basic') return base;
  const skin = PPTX_PRESET_TEMPLATES[skinId];
  if (!skin) return base;
  const out: PptxThemeTokens = { ...base, presetName: `${base.presetName} · ${skin.presetName}` };
  for (const k of PALETTE_KEYS) (out as any)[k] = (skin as any)[k];
  Object.assign(out, BASIC_SKIN_LEGIBILITY[skinId]);
  return out;
}
/**
 * DB 조회를 위한 경량 인터페이스 (도메인 계층 Supabase 직접 의존 제거 — Rule 12)
 */
export interface ThemePresetDbReader {
  from(table: string): any;
}

/**
 * 커스텀 프리셋을 포함한 비동기 테마 조회.
 * 1차: 내장 프리셋 확인 (4대 프라임 템플릿 + 레거시 별칭)
 * 2차: UUID 형식이면 DB에서 커스텀 프리셋 조회
 * 3차: 기본값(golden_institutional) 반환
 */
export async function getPptxThemeAsync(
  presetId?: string,
  supabase?: ThemePresetDbReader,
): Promise<PptxThemeTokens> {
  // 1. 내장 프리셋 (빠른 경로 및 별칭 해석)
  if (presetId) {
    if (PPTX_PRESET_TEMPLATES[presetId]) {
      return PPTX_PRESET_TEMPLATES[presetId];
    }
    const resolvedAlias = PRIME_TEMPLATE_ALIASES[presetId];
    if (resolvedAlias && PPTX_PRESET_TEMPLATES[resolvedAlias]) {
      return PPTX_PRESET_TEMPLATES[resolvedAlias];
    }
  }

  // 2. UUID 형식 → DB에서 커스텀 프리셋 조회
  if (presetId && supabase && /^[0-9a-f-]{36}$/.test(presetId)) {
    try {
      const { data } = await supabase
        .from('pptx_custom_presets')
        .select('tokens, cover_style, layout_style, company_name, company_tagline, logo_url')
        .eq('id', presetId)
        .maybeSingle();

      if (data?.tokens) {
        // 내장 기본값 위에 커스텀 토큰을 머지
        const base = PPTX_PRESET_TEMPLATES[DEFAULT_PPTX_PRESET];
        const merged = {
          ...base,
          ...(data.tokens as Partial<PptxThemeTokens>),
          presetId,
          coverStyle: (data.cover_style as PptxThemeTokens['coverStyle']) ?? base.coverStyle,
          layoutStyle: (data.layout_style as PptxThemeTokens['layoutStyle']) ?? base.layoutStyle,
          companyName: data.company_name ?? base.companyName,
          companyTagline: data.company_tagline ?? base.companyTagline,
        } as PptxThemeTokens;
        // G1: logo_url을 별도 속성으로 전달 (PptxThemeTokens 인터페이스 외)
        if (data.logo_url) merged.logoUrl = data.logo_url;
        return merged;
      }
    } catch (err) {
      log.warn('[getPptxThemeAsync] DB lookup failed, using default:', err);
    }
  }

  return PPTX_PRESET_TEMPLATES[DEFAULT_PPTX_PRESET];
}

// ══════════════════════════════════════════
// §C-4: 프리셋 접근성 자동 검증 유틸리티
// ══════════════════════════════════════════

function _relativeLuminance(hex: string): number {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function _contrastRatio(hex1: string, hex2: string): number {
  const l1 = _relativeLuminance(hex1);
  const l2 = _relativeLuminance(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * 프리셋의 접근성 기준 준수 여부를 검증합니다.
 * - body vs bg: WCAG AA 4.5:1
 * - ink vs bg: WCAG AA 4.5:1
 * - accent vs bg: 최소 3:1 (장식용)
 * - darkBody vs darkCard: WCAG AA 3:1 (반전 배경)
 * @returns 위반 사항 문자열 배열 (빈 배열이면 통과)
 */
export function validatePresetAccessibility(preset: PptxThemeTokens): string[] {
  const issues: string[] = [];
  const checks: [string, string, string, string, number][] = [
    ['body', preset.body, 'bg', preset.bg, 4.5],
    ['ink', preset.ink, 'bg', preset.bg, 4.5],
    ['ink2', preset.ink2, 'bg', preset.bg, 4.5],
    ['accent', preset.accent, 'bg', preset.bg, 3.0],
    ['mute', preset.mute, 'bg', preset.bg, 2.5],
    ['darkBody', preset.darkBody, 'darkCard', preset.darkCard, 3.0],
  ];
  for (const [name1, hex1, name2, hex2, minRatio] of checks) {
    const ratio = _contrastRatio(hex1, hex2);
    if (ratio < minRatio) {
      issues.push(
        `[${preset.presetId}] ${name1}(${hex1}) vs ${name2}(${hex2}): ${ratio.toFixed(2)} < ${minRatio}:1`
      );
    }
  }
  return issues;
}

// ══════════════════════════════════════════════════════════════════════
// §E: 6종 SOTA 지면 편집 디자인 + 레이아웃 에디션 레지스트리 (VMP-SOTA-20261204)
// ══════════════════════════════════════════════════════════════════════

export const EDITORIAL_EDITION_SPECS: Record<EditorialEditionId, EditorialEditionSpec> = {
  institutional_standard: {
    id: 'institutional_standard',
    label: '기관 표준 프라임',
    englishSubLabel: 'Institutional Prime',
    brokerGuidance: '일반 법인·자산운용사·수익형 빌딩 정석 브리핑 (CBRE·JLL 표준 6-KPI · 비대칭 구성)',
    badgeSummary: '정석 6-KPI · 표준 여백',
    isDarkCanvas: false,
    marginX: 0.62,
    surfaceHex: 'FFFFFF',
    tableHeaderBg: '132A3A',
    tableHeaderFg: 'FFFFFF',
    tableEvenRowBg: 'FFFFFF',
    tableOddRowBg: 'F3F6F7',
    headerGrammar: 'prime_kicker',
    summaryTopology: 'grid_3x2_cards',
    tableGrammar: 'tinted_label_open',
    scale: {
      L1_TITLE: 22.0,
      L2_SUBHEAD: 13.0,
      L3_KPI_VALUE: 20.0,
      L3_HEADLINE: 12.2,
      L4_SPEC_LABEL: 10.8,
      L4_SPEC_VALUE: 11.4,
      L4_MIN_FLOOR: 10.0,
      L5_CAPTION: 9.4,
      L5_MIN_FLOOR: 9.0,
    },
    themePatch: {
      editorialEdition: 'institutional_standard',
      titleFont: 'Pretendard',
      bodyFont: 'Pretendard',
      numFont: 'Inter',
    },
  },

  swiss_minimal_modern: {
    id: 'swiss_minimal_modern',
    label: '스위스 미니멀 모던',
    englishSubLabel: 'Architectural Minimal',
    brokerGuidance: '신축·리모델링 꼬마빌딩·디자인 사옥·패밀리오피스 추천 (광폭 여백 · 무박스 헤어라인 · 3단 칼럼)',
    badgeSummary: '광폭 여백 · 무박스 헤어라인',
    isDarkCanvas: false,
    marginX: 0.80,
    surfaceHex: 'FAFAFA',
    tableHeaderBg: '111827',
    tableHeaderFg: 'FAFAFA',
    tableEvenRowBg: 'FAFAFA',
    tableOddRowBg: 'F4F4F5',
    headerGrammar: 'swiss_index',
    summaryTopology: 'hairline_strip_3col',
    tableGrammar: 'hairline_no_box',
    scale: {
      L1_TITLE: 23.5,
      L2_SUBHEAD: 11.5,
      L3_KPI_VALUE: 27.0,
      L3_HEADLINE: 11.5,
      L4_SPEC_LABEL: 9.8,
      L4_SPEC_VALUE: 10.5,
      L4_MIN_FLOOR: 9.5,
      L5_CAPTION: 9.5,
      L5_MIN_FLOOR: 8.8,
    },
    themePatch: {
      editorialEdition: 'swiss_minimal_modern',
      ink: '111827',
      ink2: '1F2937',
      ink3: '374151',
      slate: '3F3F46',
      body: '27272A',
      mute: '52525B',
      mute2: '52525B',
      line: 'D4D4D8',
      line2: 'E4E4E7',
      bg: 'FAFAFA',
      tint: 'F4F4F5',
      accent: '1D4ED8',
      accentD: '1E40AF',
      accentL: 'DBEAFE',
      accentT: 'EFF6FF',
      accentSoft: 'BFDBFE',
      green: '0F766E',
      greenL: 'CCFBF1',
      red: 'B91C1C',
      redL: 'FEE2E2',
      amber: 'B45309',
      amberL: 'FEF3C7',
      blue: '1D4ED8',
      blueL: 'DBEAFE',
      violet: '4F46E5',
      violetL: 'E0E7FF',
      darkCard: '111827',
      darkBlock: '1F2937',
      darkBorder: '374151',
      darkBody: 'F4F4F5',
      darkMute: 'A1A1AA',
      darkFaint: 'A1A1AA',
      darkAccentBg: '1E3A8A',
      darkAccentBorder: '3B82F6',
      darkAccentText: 'DBEAFE',
      titleFont: 'Pretendard',
      bodyFont: 'Pretendard',
      numFont: 'Inter',
      coverStyle: 'split',
      layoutStyle: 'minimal',
    },
  },

  heritage_comfort: {
    id: 'heritage_comfort',
    label: '프레스티지 컴포트',
    englishSubLabel: 'Heritage Private Comfort',
    brokerGuidance: '개인 고액자산가 대면 A4 인쇄 브리핑 최적화 (저눈부심 한지 미색 · 큰 활자 11.5pt+ · 정통 4면 격자 원장)',
    badgeSummary: '고배율 11.5pt+ · 한지 미색 · AAA 대비',
    isDarkCanvas: false,
    marginX: 0.62,
    surfaceHex: 'FFFDF9',
    tableHeaderBg: '222D3D',
    tableHeaderFg: 'FAF7F0',
    tableEvenRowBg: 'FFFDF9',
    tableOddRowBg: 'F4EFE4',
    headerGrammar: 'korean_chapter',
    summaryTopology: 'hero_2x2_ledger',
    tableGrammar: 'full_grid_ledger',
    scale: {
      L1_TITLE: 24.0,
      L2_SUBHEAD: 13.0,
      L3_KPI_VALUE: 24.5,
      L3_HEADLINE: 12.2,
      L4_SPEC_LABEL: 11.2,
      L4_SPEC_VALUE: 11.5,
      L4_MIN_FLOOR: 11.0,
      L5_CAPTION: 9.8,
      L5_MIN_FLOOR: 9.5,
    },
    themePatch: {
      editorialEdition: 'heritage_comfort',
      ink: '18202C',
      ink2: '222D3D',
      ink3: '2D3B4E',
      slate: '334155',
      body: '1E293B',
      mute: '3F4B5B',
      mute2: '475569',
      line: 'B8AFA0',
      line2: 'DDD5C7',
      bg: 'FAF7F0',
      tint: 'F2ECE1',
      accent: '6B4415',
      accentD: '54340E',
      accentL: 'E8DEC8',
      accentT: 'F5EFE2',
      accentSoft: 'C8B89A',
      green: '1B4D3E',
      greenL: 'E2EFEA',
      red: '8B2626',
      redL: 'F8E6E6',
      amber: '6E470B',
      amberL: 'F6ECD9',
      blue: '1E3A5F',
      blueL: 'E4ECF5',
      violet: '4C336E',
      violetL: 'EDE6F5',
      darkCard: '18202C',
      darkBlock: '222D3D',
      darkBorder: '3D4B5E',
      darkBody: 'FAF7F0',
      darkMute: 'CBD5E1',
      darkFaint: 'CBD5E1',
      darkAccentBg: '3B2A14',
      darkAccentBorder: 'B89158',
      darkAccentText: 'F5EFE2',
      titleFont: 'Gowun Batang',
      bodyFont: 'Pretendard',
      numFont: 'Inter',
      coverStyle: 'institutional_masses',
      layoutStyle: 'executive',
    },
  },

  editorial_monograph: {
    id: 'editorial_monograph',
    label: '아키텍처 매거진',
    englishSubLabel: 'Editorial Monograph',
    brokerGuidance: '코너 상가·리테일 플래그십·부티크·문화복합 자산 추천 (웜 스톤 지면 · 인덱스 레일 · 비주얼 화보형)',
    badgeSummary: '매거진 레일 · 세리프+고딕',
    isDarkCanvas: false,
    marginX: 0.68,
    surfaceHex: 'FAF9F5',
    tableHeaderBg: '292724',
    tableHeaderFg: 'F6F4EF',
    tableEvenRowBg: 'FAF9F5',
    tableOddRowBg: 'EFECE4',
    headerGrammar: 'magazine_masthead',
    summaryTopology: 'rail_pullquote_split',
    tableGrammar: 'editorial_ruled',
    scale: {
      L1_TITLE: 23.0,
      L2_SUBHEAD: 12.0,
      L3_KPI_VALUE: 22.0,
      L3_HEADLINE: 11.8,
      L4_SPEC_LABEL: 10.0,
      L4_SPEC_VALUE: 10.6,
      L4_MIN_FLOOR: 9.5,
      L5_CAPTION: 9.5,
      L5_MIN_FLOOR: 8.8,
    },
    themePatch: {
      editorialEdition: 'editorial_monograph',
      ink: '171614',
      ink2: '292724',
      ink3: '3D3A36',
      slate: '4A453E',
      body: '262421',
      mute: '57524A',
      mute2: '57524A',
      line: 'CFC8BA',
      line2: 'E2DDD2',
      bg: 'F6F4EF',
      tint: 'EBE7DD',
      accent: '8C2D19',
      accentD: '6E2111',
      accentL: 'F2DBD5',
      accentT: 'F9EFEA',
      accentSoft: 'DFB8AE',
      green: '2D5A43',
      greenL: 'E3EFE8',
      red: '8C2D19',
      redL: 'F7E4DF',
      amber: '8A5A19',
      amberL: 'F6ECDC',
      blue: '2C4C66',
      blueL: 'E4ECF2',
      violet: '5C3D6E',
      violetL: 'EFE6F4',
      darkCard: '1C1A17',
      darkBlock: '292724',
      darkBorder: '4A453E',
      darkBody: 'F6F4EF',
      darkMute: 'CBC4B8',
      darkFaint: 'CBC4B8',
      darkAccentBg: '4A1D13',
      darkAccentBorder: 'B85D43',
      darkAccentText: 'F9EFEA',
      titleFont: 'Gowun Batang',
      bodyFont: 'Pretendard',
      numFont: 'Inter',
      coverStyle: 'split',
      layoutStyle: 'open_frame',
    },
  },

  sovereign_dark_prestige: {
    id: 'sovereign_dark_prestige',
    label: '소버린 다크 프라이빗',
    englishSubLabel: 'Sovereign Dark Bento',
    brokerGuidance: '회의실 대형 TV·아이패드 디지털 피칭 및 프라임 오피스·클럽딜 VVIP 브리핑 (옵시디언 다크 벤토)',
    badgeSummary: '다크 옵시디언 · 벤토 대시보드',
    isDarkCanvas: true,
    marginX: 0.62,
    surfaceHex: '131C31',
    tableHeaderBg: '1E2D4A',
    tableHeaderFg: 'F8FAFC',
    tableEvenRowBg: '131C31',
    tableOddRowBg: '18243E',
    headerGrammar: 'dark_bento_header',
    summaryTopology: 'dark_bento_asymmetric',
    tableGrammar: 'dark_terminal_zebra',
    scale: {
      L1_TITLE: 22.5,
      L2_SUBHEAD: 12.0,
      L3_KPI_VALUE: 24.0,
      L3_HEADLINE: 11.5,
      L4_SPEC_LABEL: 10.0,
      L4_SPEC_VALUE: 10.5,
      L4_MIN_FLOOR: 9.5,
      L5_CAPTION: 9.5,
      L5_MIN_FLOOR: 8.8,
    },
    themePatch: {
      editorialEdition: 'sovereign_dark_prestige',
      ink: 'F8FAFC',
      ink2: 'E2E8F0',
      ink3: 'CBD5E1',
      slate: 'CBD5E1',
      body: 'E2E8F0',
      mute: 'CBD5E1',
      mute2: 'CBD5E1',
      line: '263554',
      line2: '1E293B',
      bg: '0B1120',
      tint: '131C31',
      accent: 'D4AF37',
      accentD: 'EAB308',
      accentL: '3B3216',
      accentT: '1A243B',
      accentSoft: '5C4B1E',
      green: '34D399',
      greenL: '102C26',
      red: 'F87171',
      redL: '31181E',
      amber: 'FBBF24',
      amberL: '2F2412',
      blue: '60A5FA',
      blueL: '152642',
      violet: 'A78BFA',
      violetL: '251D3D',
      darkCard: '131C31',
      darkBlock: '18243E',
      darkBorder: '2B3D63',
      darkBody: 'E2E8F0',
      darkMute: '94A3B8',
      darkFaint: '94A3B8',
      darkAccentBg: '262012',
      darkAccentBorder: 'D4AF37',
      darkAccentText: 'FDE68A',
      titleFont: 'Pretendard',
      bodyFont: 'Pretendard',
      numFont: 'Inter',
      coverStyle: 'hero_dark',
      layoutStyle: 'modern',
    },
  },

  deal_sheet_compact: {
    id: 'deal_sheet_compact',
    label: '투자심의 팩트시트',
    englishSubLabel: 'IC Deal-Sheet Compact',
    brokerGuidance: '사옥 매입 법인 재무팀·자산운용사·금융권 투자심의위원회(IC) 보고 최적화 (상단 딜 리본 · 고밀도 원장)',
    badgeSummary: '상단 딜 리본 · 고밀도 심의표',
    isDarkCanvas: false,
    marginX: 0.52,
    surfaceHex: 'F8FAFC',
    tableHeaderBg: '0F2942',
    tableHeaderFg: 'FFFFFF',
    tableEvenRowBg: 'FFFFFF',
    tableOddRowBg: 'F1F5F9',
    headerGrammar: 'ic_deal_ribbon',
    summaryTopology: 'compact_1x6_matrix',
    tableGrammar: 'ic_navy_financial',
    scale: {
      L1_TITLE: 21.0,
      L2_SUBHEAD: 11.5,
      L3_KPI_VALUE: 18.5,
      L3_HEADLINE: 11.0,
      L4_SPEC_LABEL: 9.8,
      L4_SPEC_VALUE: 10.2,
      L4_MIN_FLOOR: 9.5,
      L5_CAPTION: 8.5,
      L5_MIN_FLOOR: 8.0,
    },
    themePatch: {
      editorialEdition: 'deal_sheet_compact',
      ink: '0F2942',
      ink2: '1E3A5F',
      ink3: '334E68',
      slate: '334155',
      body: '1E293B',
      mute: '475569',
      mute2: '475569',
      line: 'CBD5E1',
      line2: 'E2E8F0',
      bg: 'FFFFFF',
      tint: 'F1F5F9',
      accent: '0F4C81',
      accentD: '0A365C',
      accentL: 'DBEAFE',
      accentT: 'F0F6FC',
      accentSoft: '93C5FD',
      green: '0F766E',
      greenL: 'E6FFFA',
      red: 'B91C1C',
      redL: 'FEF2F2',
      amber: 'B45309',
      amberL: 'FFFBEB',
      blue: '0F4C81',
      blueL: 'EFF6FF',
      violet: '4338CA',
      violetL: 'EEF2FF',
      darkCard: '0F2942',
      darkBlock: '163554',
      darkBorder: '2B4C7E',
      darkBody: 'F1F5F9',
      darkMute: 'CBD5E1',
      darkFaint: 'CBD5E1',
      darkAccentBg: '0A365C',
      darkAccentBorder: '38BDF8',
      darkAccentText: 'E0F2FE',
      titleFont: 'Pretendard',
      bodyFont: 'Pretendard',
      numFont: 'Inter',
      coverStyle: 'corporate_card',
      layoutStyle: 'classic',
    },
  },
};

export function isEditorialEditionId(value: unknown): value is EditorialEditionId {
  return (
    typeof value === 'string' &&
    (EDITORIAL_EDITION_IDS as readonly string[]).includes(value)
  );
}

export function resolveEditorialEditionId(value: unknown): EditorialEditionId {
  return isEditorialEditionId(value) ? value : 'institutional_standard';
}

export function getEditorialEditionSpec(value?: unknown): EditorialEditionSpec {
  return EDITORIAL_EDITION_SPECS[resolveEditorialEditionId(value)];
}

export function applyEditorialEdition(
  base: PptxThemeTokens,
  editionInput: unknown,
): PptxThemeTokens {
  const editionId = resolveEditorialEditionId(editionInput);
  if (editionId === 'institutional_standard') {
    return {
      ...base,
      editorialEdition: 'institutional_standard',
    };
  }
  const spec = EDITORIAL_EDITION_SPECS[editionId];
  return {
    ...base,
    ...spec.themePatch,
    presetId: base.presetId,
    presetName: `${base.presetName} · ${spec.label}`,
    companyName: base.companyName,
    companyTagline: base.companyTagline,
    logoUrl: base.logoUrl,
    editorialEdition: editionId,
  };
}
