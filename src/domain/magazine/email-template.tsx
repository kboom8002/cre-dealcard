/**
 * src/domain/magazine/email-template.tsx — 주간 매거진 이메일/알림톡 렌더러 (G-05 재작성)
 *
 * 결함 대응: M2-10(이스케이프·세무 계약·(광고)·프리헤더/해지/텍스트·Outlook·NaN억·엔티티), S2-09(구독자 이름 피싱),
 *           S2-22(전 보간 이스케이프), M2-26(발신자명 폴백 금지), U2-21(프리헤더·링크 목적 분리·전화 CTA·거래일·대비),
 *           T2-03(해지 링크), M2-02(공개 지번 마스킹).
 *
 * 설계
 *  - 테이블 레이아웃 + 인라인 스타일, **단색 배경**(그라디언트·rgba·CSS 변수 금지), Outlook 조건부 주석, 프리헤더, 이미지 없음(차단 대비).
 *  - 라이트 단일 테마, 모든 텍스트/배경 조합 WCAG 4.5:1 이상(COLORS 주석 참조).
 *  - 모든 보간은 escapeHtml(decodeEntities(...)) 또는 safeTemplateVar/safePersonName을 거친다.
 *  - 링크는 https 절대 URL만(localhost·undefined 포함 시 throw), 목적별로 분리: 매거진 보기 / 전화 상담(tel:) / 수신거부.
 *  - 전송자 명칭이 없으면 throw(MISSING_SENDER) → 호출측(sendGate)이 발송을 차단한다.
 */
import { MARKET_TEMP_CONFIG, formatReaderMarketStatusLabel, type MarketTemperature } from './types';
import { formatShortIssueSource, parseMarketBriefingBullets } from './issue-clustering';
import { buildMobileLead60CharHook, glossStandardReaderCopy } from './editorial-copy-contract';
import { decodeEntities, escapeHtml, safePersonName, safeTemplateVar, stripTags } from '@/lib/magazine/escape';
import { sanitizeStatutoryField } from '@/lib/legal/broker-statutory-disclosure';
import { maskAddress } from '@/lib/magazine/pii-mask';
import { parseIssueDate } from '@/lib/magazine/kst';
import { resolveEditionPublicDateAndHeader } from '@/lib/magazine/edition-public-date';
import { clip, formatDateDots, formatDateKo, formatKrwAmount } from './templates/format';
import { renderMagazineKakaoText } from './templates/kakao-text';
export { renderStaticEmailHtmlV115 } from './v11/static-email-renderer';
import {
  MagazineRenderError,
  type MagazineDealInput,
  type MagazineEmailInput as BaseMagazineEmailInput,
  type MagazineEmailRendered,
  type MagazineKakaoRendered,
  type MagazineTaxClinicInput,
} from './templates/types';
import { assertAbsoluteHttpsUrl, toTelHref } from './templates/url-guard';
import { sanitizeBlindDealTitleV9 } from './visual-budget-v9';

export type MagazineCadenceKind = 'daily' | 'weekly' | 'monthly' | 'special';

export interface MagazineEmailDealInput extends MagazineDealInput {
  areaLabel?: string;
  investmentPoint?: string;
  dealUrl?: string;
}

export interface MagazineEmailNewsInput {
  id?: string;
  isCuratedFallback?: boolean;
  title?: string;
  source?: string;
  sources?: string[];
  brief?: string;
  url?: string;
  publishedAt?: string;
  publishedAtYmd?: string;
}

export interface MagazineEmailMonthlyChartInput {
  title: string;
  value?: string;
  label?: string;
  deltaText?: string;
  authorityLabel?: string;
  asOf?: string;
  readingGuide?: string;
  sourceMode?: string;
  includeReportingLagNotice?: boolean;
  series?: Array<{ label: string; value: string; secondary?: string }>;
}

export interface MagazineEmailMonthlyDashboardRow {
  categoryLabel?: string;
  status?: string;
  summaryText?: string;
  metricValue?: string;
}

export interface MagazineEmailInput extends Omit<BaseMagazineEmailInput, 'edition'> {
  edition: Omit<BaseMagazineEmailInput['edition'], 'deals' | 'topNews'> & {
    /** 발행 주기 ('daily' | 'weekly' | 'monthly' | 'special') */
    cadence?: MagazineCadenceKind | string;
    /** 중개사 누적 발행 호수 — 설정 시 [자문 제N호] 말머리 부여 (WP-M3: M3.3) */
    issueSerialNumber?: number;
    showMarketTempBadge?: boolean;
    monthlyCharts?: MagazineEmailMonthlyChartInput[];
    monthlyDashboard?: {
      checklistRows?: MagazineEmailMonthlyDashboardRow[];
    };
    deals?: MagazineEmailDealInput[];
    topNews?: MagazineEmailNewsInput[];
  };
  /** 공인중개사법 제18조의2 법정 표시사항: 중개사무소 등록번호 */
  officeRegNumber?: string | null;
  /** 공인중개사법 제18조의2 법정 표시사항: 대표자 성명 */
  representativeName?: string | null;
  /** 메일 수신 주기 하향 링크 (미지정 시 unsubscribeUrl에 action=downgrade_monthly 연결) */
  downgradeFrequencyUrl?: string | null;
  /** WP-P1-3: 세그먼트 캐시 기반 구독자 맞춤 권역 인사이트 (없으면 생략) */
  personalizedInsert?: string | null;
  /** S-D1 시니어 큰글씨 이메일 옵션 ('normal' | 'xlarge') */
  fontScale?: 'normal' | 'xlarge';
}

/**
 * 이메일 클라이언트(Gmail·Naver Mail·Outlook 등 `word-break:keep-all` 미지원 환경)에서
 * 한국어 숫자·단위(예: `2,700억 원`, `3.25%`, `0.25%p`, `1,289㎡`, `52평`)가 행 끝에서 분단되지 않도록
 * 인라인 `<span style="white-space:nowrap;">`로 보호한다. 반드시 `escapeHtml` 이후 텍스트에 적용한다.
 */
export function wrapKoreanUnitsNowrapHtml(escapedHtml: string): string {
  if (!escapedHtml) return '';
  return escapedHtml.replace(
    /(?:(?:서울|전국|강남|서초|성수|여의도|분당·판교)\s+\d[\d,.]*\s*(?:%p|%포인트|%)(?:였습니다\.?|입니다\.?|있습니다\.?)?|(?:분당·판교|송파·강동|여의도·송파|홍대·합정|잠실·송파|논현·도산|성수·성동|인수\s+금융|세\s+차례|두\s+차례)|(?:넉|한)\s+달(?:여)?(?:\s+새)?|전\s+층|\d[\d,.]*(?:\s*(?:~|-|∼)\s*\d[\d,.]*)?\s*(?:조\s*원|억\s*원|만\s*원|조|억|만|원|%p|%포인트|%|bp|㎡|평|층|가구|건|배|곳|대|분|위)(?:였습니다\.?|입니다\.?|있습니다\.?|의|은|는|이|가|을|를|에|로|과|와|도|만)?)/g,
    '<span style="white-space:nowrap;">$&</span>',
  );
}

/** 이메일 제목·표지·요약 행 앞머리 고립('분당·판교') 및 말미 1어절 고아 개행('인상', '12위', '9.90%' 단독 낙하) 방지 */
function wrapEmailTitleNoOrphanHtml(rawText: string, opts: { isCover?: boolean } = {}): string {
  const escaped = escapeHtml(rawText);
  let withUnits = wrapKoreanUnitsNowrapHtml(escaped);
  // 표지(cover) 1행 짧은 권역명 고립 방지 ('분당·판교 오피스' -> '분당·판교&nbsp;오피스')
  if (opts.isCover) {
    withUnits = withUnits.replace(
      /^([^\s<>]{1,6})\s+([^\s<>]{1,5})(?=\s)/,
      '$1&nbsp;$2',
    );
  }
  // 말미 공백 뒤 마지막 짧은 어절(또는 nowrap span)을 직전 어절과 &nbsp;로 묶음
  return withUnits.replace(
    /([^\s<>]+|<span style="white-space:nowrap;">[^<]{1,22}<\/span>)\s+(<span style="white-space:nowrap;">[^<]{1,18}<\/span>|[^\s<>]{1,6})$/,
    '$1&nbsp;$2',
  );
}

export function resolveCadenceSubtitle(cadence?: string | null): string {
  const norm = typeof cadence === 'string' ? cadence.trim().toLowerCase() : '';
  if (norm === 'daily') return '일간 부동산 브리핑';
  if (norm === 'monthly') return '월간 부동산 브리핑';
  if (norm === 'special' || norm === 'flash') return '호외 부동산 브리핑';
  return '주간 부동산 브리핑';
}

export function measureMobileSubjectFit(subject: string, maxChars = 28): {
  length: number;
  maxChars: number;
  fitsFirstLine: boolean;
  previewText: string;
} {
  const clean = (subject ?? '').trim();
  const chars = Array.from(clean);
  return {
    length: chars.length,
    maxChars,
    fitsFirstLine: chars.length <= maxChars,
    previewText: chars.slice(0, maxChars).join(''),
  };
}

export { renderMagazineKakaoText, MagazineRenderError };
export type { MagazineEmailRendered, MagazineKakaoRendered };

/**
 * 색 토큰(모두 지정 배경 대비 4.5:1 이상)
 *  본문 #0f172a/#ffffff 17.9 · 보조 #475569/#ffffff 7.6 · 링크/CTA #1d4ed8 on #fff 6.7, #ffffff on #1d4ed8 6.7
 *  프리헤더·푸터 #475569 on #f1f5f9 6.9 · 배지 텍스트는 아래 TEMP_COLOR (모두 #ffffff 배경 4.5 이상)
 */
const COLORS = {
  pageBg: '#f1f5f9',
  cardBg: '#ffffff',
  panelBg: '#f8fafc',
  border: '#e2e8f0',
  text: '#0f172a',
  muted: '#475569',
  link: '#1d4ed8',
  ctaBg: '#1d4ed8',
  ctaText: '#ffffff',
} as const;

const TEMP_COLOR: Record<MarketTemperature, string> = {
  '적극 매수': '#b91c1c',
  '선별 매수': '#b45309',
  '관망': '#475569',
  '조정 대기': '#1d4ed8',
  '위기 경계': '#991b1b',
};

const FONT = "'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',Arial,sans-serif";

/** 줄바꿈을 보존하는 본문 정제: 엔티티 디코드 → 태그 제거 → 제어문자 제거(개행 제외) → 공백 정리 → 길이 제한 (이스케이프는 출력 시점) */
function body(s: unknown, max: number): string {
  const raw = typeof s === 'string' ? s : '';
  const cleaned = stripTags(decodeEntities(raw))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return clip(cleaned, max);
}

/** 정제된 문단 → HTML (이스케이프 + 줄바꿈 <br>) */
function hp(cleaned: string): string {
  return escapeHtml(cleaned).replace(/\n/g, '<br>');
}

/** 플레인 텍스트(제목·텍스트 대체본)용 정제: 엔티티 디코드, 태그/제어문자 제거 */
function pt(s: unknown, max: number): string {
  return clip(safeTemplateVar(stripTags(decodeEntities(typeof s === 'string' ? s : '')), { max: max * 2 }), max);
}

/** 한국어 문장 경계 안전 정제: 어절 중간 말줄임(…) 절단 방지 */
function ptSentenceSafe(s: unknown, max: number): string {
  const cleaned = safeTemplateVar(stripTags(decodeEntities(typeof s === 'string' ? s : '')), {
    max: Math.max(max * 2, 400),
  }).trim();
  const chars = Array.from(cleaned);
  if (chars.length <= max) return cleaned;
  const slice = chars.slice(0, max).join('');
  const lastEnd = Math.max(slice.lastIndexOf('.'), slice.lastIndexOf('!'), slice.lastIndexOf('?'));
  if (lastEnd >= Math.floor(max * 0.4)) {
    return slice.slice(0, lastEnd + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace >= Math.floor(max * 0.6)) {
    return slice.slice(0, lastSpace).trim();
  }
  return clip(cleaned, max);
}

function wrapUrl(url: unknown, label: string): string {
  try {
    return assertAbsoluteHttpsUrl(url, label);
  } catch (e) {
    throw new MagazineRenderError('INVALID_URL', e instanceof Error ? e.message : `${label} invalid`);
  }
}

function isSupportedTemp(v: string): v is MarketTemperature {
  return Object.prototype.hasOwnProperty.call(MARKET_TEMP_CONFIG, v);
}

/** 영문 CRE 약어(Cap Rate, NOI, LTV, DSCR 등) 첫 등장 시 한글 병기 자동 확장 (C-13 · R1-NL-COPY-04) */
export function expandCreTermsFirstOccurrence(text: string): string {
  return glossStandardReaderCopy(text);
}

// ───────────────────────── 섹션 빌더 ─────────────────────────

function sectionTitle(label: string): string {
  return `<tr><td class="mag-pad" style="padding:20px 28px 8px;font-family:${FONT};font-size:20px;font-weight:bold;line-height:1.5;color:${COLORS.text};word-break:keep-all;">${escapeHtml(label)}</td></tr>`;
}

function resolveDealHref(rawUrl: unknown, viewOrigin: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const candidate = trimmed.startsWith('/') ? `${viewOrigin}${trimmed}` : trimmed;
    return assertAbsoluteHttpsUrl(candidate, 'dealUrl');
  } catch {
    return null;
  }
}

function dealsHtml(
  deals: MagazineEmailDealInput[] | undefined,
  viewOrigin: string,
): { html: string; lines: string[]; heading: string } {
  const rows: string[] = [];
  const lines: string[] = [];
  let hasDates = false;
  let hasListings = false;
  for (const d of (deals ?? []).slice(0, 3)) {
    const rawTitle = pt(d.title, 60);
    if (!rawTitle) continue;
    // 공개 지번은 동 단위까지만(maskAddress) + 이메일 매물 제목 임차인 추정 단서('대형 브랜드' 등) 차단
    const addr = d.address ? pt(maskAddress(d.address), 60) : '';
    const title = sanitizeBlindDealTitleV9(rawTitle, {
      regionBand: addr || '주요 권역',
      usageOrScale: '상업용 빌딩',
    });
    const areaLabel = d.areaLabel ? pt(d.areaLabel, 40) : '';
    const price = formatKrwAmount(d.price);
    const date = formatDateDots(d.date);
    if (date) hasDates = true;
    else hasListings = true;
    const kindBadge = date ? '최근 실거래 사례' : '이번 호 추천 매물';
    const meta = [kindBadge, addr, areaLabel, price, date ? `거래일 ${date}` : ''].filter(Boolean);
    const investmentPoint = d.investmentPoint
      ? expandCreTermsFirstOccurrence(pt(d.investmentPoint, 160))
      : '';
    const dealHref = resolveDealHref(d.dealUrl, viewOrigin);
    rows.push(
      `<tr><td style="padding:12px 16px;border-bottom:1px solid ${COLORS.border};font-family:${FONT};word-break:keep-all;overflow-wrap:break-word;">` +
        `<div data-testid="email-deal-title" style="font-size:16px;font-weight:bold;line-height:1.55;color:${COLORS.text};">${escapeHtml(title)}</div>` +
        (meta.length
          ? `<div style="font-size:14px;line-height:1.65;color:${COLORS.muted};">${meta.map((m) => escapeHtml(m)).join(' · ')}</div>`
          : '') +
        (investmentPoint
          ? `<div style="font-size:14px;line-height:1.65;color:${COLORS.text};padding-top:4px;">${escapeHtml(investmentPoint)}</div>`
          : '') +
        (dealHref
          ? `<div style="padding-top:6px;"><a href="${escapeHtml(dealHref)}" target="_blank" style="font-size:14px;font-weight:bold;color:${COLORS.link};text-decoration:underline;">매물 상세(딜카드) 보기 →</a></div>`
          : '') +
        `</td></tr>`,
    );
    lines.push(
      `- ${title}${meta.length ? ` (${meta.join(' · ')})` : ''}${investmentPoint ? ` — ${investmentPoint}` : ''}${dealHref ? ` [${dealHref}]` : ''}`,
    );
  }
  if (!rows.length) return { html: '', lines: [], heading: '' };
  const heading =
    hasDates && !hasListings
      ? '최근 실거래 사례'
      : !hasDates && hasListings
        ? '이번 호 추천 매물 (의뢰 매물 안내)'
        : '이번 호 주목 매물 · 최근 실거래 사례';
  const html =
    sectionTitle(heading) +
    `<tr><td class="mag-pad" style="padding:0 28px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panelBg}" style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};">${rows.join('')}</table></td></tr>`;
  return { html, lines, heading };
}

function monthlyChartsHtml(
  charts: MagazineEmailMonthlyChartInput[] | undefined,
  isXlarge = false,
): { html: string; lines: string[] } {
  const valid = (charts ?? [])
    .slice(0, 2)
    .map((c) => {
      const sourceMode = pt(c?.sourceMode, 40);
      const isRef = sourceMode === 'reference_benchmark';
      const rawAuth = pt(c?.authorityLabel, 180);
      const authorityLabel = isRef
        ? rawAuth && !/공공통계|실시간\s*연동\s*대기|표본\s*부족/.test(rawAuth)
          ? rawAuth
          : '시장 기준 참고치 (공식 통계 아님)'
        : rawAuth || '공공통계';
      const rawAsOf = pt(c?.asOf, 50);
      const asOf = /연동\s*대기|표본\s*부족/.test(rawAsOf) ? '시장 기준 참고치 기준' : rawAsOf;
      return {
        title: pt(c?.title, 80),
        value: pt(c?.value, 40),
        label: pt(c?.label, 40),
        deltaText: pt(c?.deltaText, 120),
        authorityLabel,
        asOf,
        sourceMode,
        readingGuide: ptSentenceSafe(c?.readingGuide, 260),
        includeReportingLagNotice:
          c?.includeReportingLagNotice !== undefined
            ? c.includeReportingLagNotice === true
            : !isRef && /국토|실거래|거래량/.test(`${rawAuth} ${pt(c?.title, 80)}`),
        series: Array.isArray(c?.series) ? c.series.slice(0, 13) : [],
      };
    })
    .filter((c) => c.title);
  if (!valid.length) return { html: '', lines: [] };

  const fsTbl = isXlarge ? 17 : 14;
  const fsNote = isXlarge ? 16 : 14;
  const fsGuide = isXlarge ? 17 : 15;
  const fsChTitle = isXlarge ? 19 : 16;
  const fsChVal = isXlarge ? 21 : 18;
  const fsChDelta = isXlarge ? 17 : 15;

  const rows = valid.map((c) => {
    const lowSampleRowsCount = c.series.filter((ptItem) =>
      /표본\s*(?:부족|없음)/.test(`${ptItem.value ?? ''} ${ptItem.secondary ?? ''}`),
    ).length;
    const isEmailLowSampleCompact = isXlarge && c.series.length >= 4 && lowSampleRowsCount >= 4;
    const compactReadingGuide = isEmailLowSampleCompact
      ? (c.readingGuide.split(/(?<=[.!?])\s+/)[0] ?? c.readingGuide)
      : c.readingGuide;
    const seriesTable = isEmailLowSampleCompact
      ? `<div style="margin-top:8px;padding:10px 12px;background-color:#ffffff;border:1px solid ${COLORS.border};font-size:${fsTbl}px;line-height:1.55;color:${COLORS.text};">` +
        `<strong>표본 부족 (월 3건 미만 다수)</strong><br>` +
        `${wrapKoreanUnitsNowrapHtml(escapeHtml(c.deltaText || '최근 3개월 거래 표본이 적어 단월 시세 단정은 어렵습니다.'))}` +
        `</div>`
      : c.series.length > 0
        ? `<table role="table" width="100%" cellpadding="4" cellspacing="0" border="0" style="margin-top:8px;border-collapse:collapse;font-size:${fsTbl}px;color:${COLORS.text};">` +
          `<thead><tr style="border-bottom:1px solid ${COLORS.border};"><th align="left" style="color:${COLORS.muted};">기준</th><th align="right" style="color:${COLORS.muted};">수치</th></tr></thead>` +
          `<tbody>${c.series
            .map(
              (ptItem) =>
                `<tr style="border-bottom:1px solid ${COLORS.border};"><td>${escapeHtml(pt(ptItem.label, 30))}</td><td align="right"><strong>${escapeHtml(pt(ptItem.value, 30))}</strong>${ptItem.secondary ? ` (${escapeHtml(pt(ptItem.secondary, 30))})` : ''}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '';
    const lagNotice = c.includeReportingLagNotice
      ? `<div style="font-size:${fsNote}px;line-height:1.5;color:${COLORS.muted};padding-top:4px;">주의: 최근 달은 실거래 신고 기한(계약 후 30일) 전이라 추후 건수가 늘어날 수 있습니다.</div>`
      : '';
    return (
      `<tr><td style="padding:12px 16px;border-bottom:1px solid ${COLORS.border};font-family:${FONT};word-break:keep-all;">` +
      `<div style="font-size:${fsChTitle}px;font-weight:bold;color:${COLORS.text};">${escapeHtml(c.title)}</div>` +
      (c.value
        ? `<div style="font-size:${fsChVal}px;font-weight:bold;line-height:1.5;color:${COLORS.link};padding-top:2px;">${c.label ? `${escapeHtml(c.label)}: ` : ''}${wrapKoreanUnitsNowrapHtml(escapeHtml(c.value))}</div>`
        : '') +
      (c.deltaText && !isEmailLowSampleCompact
        ? `<div style="font-size:${fsChDelta}px;line-height:1.55;color:${COLORS.muted};">${wrapKoreanUnitsNowrapHtml(escapeHtml(c.deltaText))}</div>`
        : '') +
      (compactReadingGuide
        ? `<div style="font-size:${fsGuide}px;line-height:1.5;color:${COLORS.text};padding-top:4px;">읽는 법: ${wrapKoreanUnitsNowrapHtml(escapeHtml(compactReadingGuide))}</div>`
        : '') +
      seriesTable +
      (c.authorityLabel || c.asOf
        ? `<div style="font-size:${fsNote}px;line-height:1.5;color:${COLORS.muted};padding-top:4px;">자료: ${escapeHtml(c.authorityLabel)}${c.asOf ? ` (${escapeHtml(c.asOf)})` : ''}</div>`
        : '') +
      lagNotice +
      `</td></tr>`
    );
  });
  const lines = valid.map(
    (c) => `- ${c.title}${c.value ? `: ${c.value}` : ''}${c.deltaText ? ` (${c.deltaText})` : ''}`,
  );
  const html =
    sectionTitle('이달의 주요 시장 지표') +
    `<tr><td class="mag-pad" style="padding:0 28px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panelBg}" style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};">${rows.join('')}</table></td></tr>`;
  return { html, lines };
}

function formatReaderDashboardCategory(raw: string): string {
  const bracketed = raw.match(/^\[([^\]]+)\]/);
  if (bracketed?.[1]) return bracketed[1].trim();
  return raw.trim();
}

function monthlyDashboardHtml(
  dash: MagazineEmailInput['edition']['monthlyDashboard'],
  fontSizePx = 13,
): { html: string; lines: string[] } {
  const rawRows = Array.isArray(dash?.checklistRows) ? dash!.checklistRows : [];
  if (rawRows.length === 0) return { html: '', lines: [] };
  const activeRows = rawRows.filter((r) => pt(r.status, 24) !== '소식 없음');
  if (activeRows.length === 0) return { html: '', lines: [] };
  const isStackedSenior = fontSizePx >= 17;
  const formatMetricTail = (sum: string, mv: string): string => {
    if (!mv) return '';
    // 이중 괄호 방지 및 요약문과 중복되는 저표본 문구 생략
    const flatMv = mv.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!flatMv) return '';
    if (sum.includes(flatMv) || (/표본\s*부족|미산출/.test(flatMv) && /산출/.test(sum))) {
      return '';
    }
    return ` · ${wrapKoreanUnitsNowrapHtml(escapeHtml(flatMv))}`;
  };
  const lines = activeRows.map(
    (r) => `- ${formatReaderDashboardCategory(pt(r.categoryLabel, 40))} | ${pt(r.status, 24)} | ${ptSentenceSafe(r.summaryText, 180)}`,
  );
  if (isStackedSenior) {
    const stackedCards = activeRows
      .map((r) => {
        const cat = formatReaderDashboardCategory(pt(r.categoryLabel, 40));
        const st = pt(r.status, 24);
        const sum = ptSentenceSafe(r.summaryText, 180);
        const mv = pt(r.metricValue, 60);
        return (
          `<tr><td style="padding:12px 14px;border-bottom:1px solid ${COLORS.border};font-family:${FONT};word-break:keep-all;overflow-wrap:break-word;">` +
          `<div style="font-size:${fontSizePx}px;line-height:1.45;margin-bottom:4px;">` +
          `<strong style="color:${COLORS.text};">${escapeHtml(cat)}</strong>` +
          ` <span style="color:${COLORS.link};font-weight:bold;">· ${escapeHtml(st)}</span>` +
          `</div>` +
          `<div data-testid="email-summary-item" style="font-size:${fontSizePx}px;line-height:1.65;color:${COLORS.text};">${wrapEmailTitleNoOrphanHtml(sum)}${formatMetricTail(sum, mv)}</div>` +
          `</td></tr>`
        );
      })
      .join('');
    const html =
      sectionTitle('이달의 핵심 분야 요약') +
      `<tr><td class="mag-pad" style="padding:0 28px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panelBg}" style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};">${stackedCards}</table></td></tr>`;
    return { html, lines };
  }
  const rowsHtml = activeRows
    .map((r) => {
      const cat = formatReaderDashboardCategory(pt(r.categoryLabel, 40));
      const st = pt(r.status, 24);
      const sum = ptSentenceSafe(r.summaryText, 180);
      const mv = pt(r.metricValue, 60);
      return `<tr style="border-bottom:1px solid ${COLORS.border};"><td style="padding:6px 8px;font-weight:bold;color:${COLORS.text};white-space:nowrap;">${escapeHtml(cat)}</td><td style="padding:6px 8px;font-weight:bold;color:${COLORS.link};white-space:nowrap;">${escapeHtml(st)}</td><td style="padding:6px 8px;color:${COLORS.text};word-break:keep-all;">${wrapKoreanUnitsNowrapHtml(escapeHtml(sum))}${formatMetricTail(sum, mv)}</td></tr>`;
    })
    .join('');
  const html =
    sectionTitle('이달의 핵심 분야 요약') +
    `<tr><td class="mag-pad" style="padding:0 28px 8px;"><table role="table" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panelBg}" style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};border-collapse:collapse;font-family:${FONT};font-size:${fontSizePx}px;line-height:1.5;"><thead><tr style="border-bottom:1px solid ${COLORS.border};background-color:${COLORS.cardBg};"><th align="left" style="padding:6px 8px;white-space:nowrap;">분야</th><th align="left" style="padding:6px 8px;white-space:nowrap;">흐름</th><th align="left" style="padding:6px 8px;">핵심 요약</th></tr></thead><tbody>${rowsHtml}</tbody></table></td></tr>`;
  return { html, lines };
}

function taxClinicHtml(t: MagazineTaxClinicInput | null | undefined): { html: string; lines: string[] } {
  if (!t) return { html: '', lines: [] };
  const title = pt(t.title, 80);
  const scenario = pt(t.scenario, 220);
  const conclusion = pt(t.conclusion, 220);
  const optA = pt(t.comparison?.optionA?.name, 50);
  const optB = pt(t.comparison?.optionB?.name, 50);
  if (!title && !scenario && !conclusion) return { html: '', lines: [] };

  const parts: string[] = [];
  const lines: string[] = ['[세무 클리닉]'];
  if (title) {
    parts.push(`<div style="font-size:16px;font-weight:bold;line-height:1.55;color:${COLORS.text};padding-bottom:6px;word-break:keep-all;">${escapeHtml(title)}</div>`);
    lines.push(title);
  }
  if (scenario) {
    parts.push(`<div style="font-size:16px;line-height:1.8;color:${COLORS.text};padding-bottom:6px;word-break:keep-all;">${escapeHtml(scenario)}</div>`);
    lines.push(scenario);
  }
  if (optA || optB) {
    const opts = [optA, optB].filter(Boolean).join(' / ');
    parts.push(`<div style="font-size:14px;line-height:1.75;color:${COLORS.muted};padding-bottom:6px;word-break:keep-all;">비교 대안: ${escapeHtml(opts)}</div>`);
    lines.push(`비교 대안: ${opts}`);
  }
  if (conclusion) {
    parts.push(`<div style="font-size:16px;line-height:1.8;color:${COLORS.text};padding-bottom:6px;word-break:keep-all;">${escapeHtml(conclusion)}</div>`);
    lines.push(conclusion);
  }
  // 면책(14px 이상·4.5:1 이상). '감수/제휴 세무법인' 등 사칭 문구는 렌더하지 않는다(DC-13)
  const disclaimer = '일반 정보이며 세무 자문이 아닙니다. 구체적인 사항은 세무 전문가와 상담해 주세요.';
  parts.push(`<div style="font-size:14px;line-height:1.7;color:${COLORS.muted};word-break:keep-all;">${escapeHtml(disclaimer)}</div>`);
  lines.push(disclaimer);

  const html =
    sectionTitle('세무·법률 클리닉') +
    `<tr><td class="mag-pad" style="padding:0 28px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panelBg}" style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};"><tr><td style="padding:14px 16px;font-family:${FONT};">${parts.join('')}</td></tr></table></td></tr>`;
  return { html, lines };
}

function button(href: string, label: string, bg: string, fg: string, border?: string): string {
  // 불릿프루프: td bgcolor + a 인라인 블록 (Outlook은 td 배경 사용, 그라디언트 없음, 시니어 56px+ 터치 높이)
  const tdStyle = `background-color:${bg};height:56px;min-height:56px;${border ? `border:2px solid ${border};` : ''}`;
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-block;margin:0 4px 8px;"><tr>` +
    `<td align="center" bgcolor="${bg}" style="${tdStyle}">` +
    `<a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:16px 26px;font-family:${FONT};font-size:17px;font-weight:bold;line-height:1.3;color:${fg};text-decoration:none;">${escapeHtml(label)}</a>` +
    `</td></tr></table>`
  );
}

// ───────────────────────── 메인 렌더 ─────────────────────────

export function renderMagazineEmail(input: MagazineEmailInput): MagazineEmailRendered {
  if (input.isAd !== true) throw new MagazineRenderError('MISSING_AD_FLAG', '광고성 메일은 isAd=true 가 필요합니다');
  const broker = safeTemplateVar(input.brokerName, { max: 40 });
  if (!broker) throw new MagazineRenderError('MISSING_SENDER', '전송자 명칭(중개사 표시명)이 없어 렌더할 수 없습니다');

  const viewUrl = wrapUrl(input.edition.url, 'edition.url');
  const unsubUrl = wrapUrl(input.unsubscribeUrl, 'unsubscribeUrl');

  const who = safePersonName(input.subscriberName);
  const officeName = pt(sanitizeStatutoryField(input.officeName, 'officeName'), 50);
  const contact = safeTemplateVar(input.brokerContact, { max: 40 });
  const telHref = contact ? toTelHref(contact) : null;
  const address = pt(input.senderAddress, 80);
  const email = pt(input.senderEmail, 80);
  const repName = pt(sanitizeStatutoryField(input.representativeName, 'name'), 40);
  const regNo = pt(sanitizeStatutoryField(input.officeRegNumber, 'regNo'), 40);
  const consentDateKo = formatDateKo(input.consentDate);
  const cadenceSubtitle = resolveCadenceSubtitle(input.edition.cadence);

  const title = pt(input.edition.title, 80);
  const headlineText = expandCreTermsFirstOccurrence(body(input.edition.headline, 600));
  const parsedBriefing = parseMarketBriefingBullets(headlineText);
  const showAsBullets = parsedBriefing.isBulleted && parsedBriefing.items.length > 0;
  const dateKo = formatDateKo(input.edition.date);
  const rawIssueDate = typeof input.edition.date === 'string' ? input.edition.date.trim() : '';
  const resolvedDateHeader = parseIssueDate(rawIssueDate)
    ? resolveEditionPublicDateAndHeader({
        cadence: input.edition.cadence,
        issueDate: rawIssueDate,
      })
    : null;
  const headerDateLine = resolvedDateHeader
    ? resolvedDateHeader.cadence === 'daily'
      ? `${resolvedDateHeader.displayDateLabel} 발행`
      : resolvedDateHeader.displayDateLabel
    : dateKo
      ? `${dateKo} 발행`
      : '';
  const temp = typeof input.edition.marketTemp === 'string' ? input.edition.marketTemp.trim() : '';
  const tempKey: MarketTemperature | null = isSupportedTemp(temp) ? temp : null; // 미지원 라벨은 숨김
  const readerMarketLabel = tempKey ? formatReaderMarketStatusLabel(tempKey) : '';
  const showTempBadge = Boolean(tempKey && readerMarketLabel) && input.edition.showMarketTempBadge === true;

  // 제목: (광고) + 핵심 제목(모바일 28자 안에 핵심 숫자·지역 보존) · [자문 제N호] | 중개사명
  const serialSuffix =
    typeof input.edition.issueSerialNumber === 'number' &&
    Number.isFinite(input.edition.issueSerialNumber) &&
    input.edition.issueSerialNumber > 0
      ? `[자문 제${Math.floor(input.edition.issueSerialNumber)}호]`
      : '';
  const coreSubject = title || cadenceSubtitle;
  const tailMeta = [serialSuffix, broker].filter(Boolean).join(' · ');
  const subject = `(광고) ${coreSubject}${tailMeta ? ` | ${tailMeta}` : ''}`;
  const preheaderSource = (headlineText || title)
    .replace(/^\s*[•·▪▸\-*]\s+/gm, '')
    .replace(/\n+/g, ' ')
    .trim();
  const preheaderHook =
    preheaderSource.length > 56
      ? buildMobileLead60CharHook({
          headline: title,
          briefing: headlineText,
          marketTemp: tempKey,
          maxChars: 54,
        })
      : pt(preheaderSource, 56);
  const preheaderRaw = pt(preheaderHook || preheaderSource, 90);
  const preheader = `(광고) ${preheaderRaw}`.trim();

  const viewOrigin = new URL(viewUrl).origin;
  const deals = dealsHtml(input.edition.deals, viewOrigin);
  const charts = monthlyChartsHtml(input.edition.monthlyCharts, input.fontScale === 'xlarge');
  const dashboard = monthlyDashboardHtml(
    input.edition.monthlyDashboard,
    input.fontScale === 'xlarge' ? 17 : 13,
  );
  const tax = taxClinicHtml(input.edition.taxClinic);

  const fieldComment = expandCreTermsFirstOccurrence(pt(input.edition.fieldNote?.comment, 300));
  const fieldQ = pt(input.edition.fieldNote?.question, 120);
  const news = (input.edition.topNews ?? [])
    .slice(0, 5)
    .map((n) => {
      const titleText = pt(n?.title, 100);
      const resolvedSource = formatShortIssueSource({
        id: n?.id,
        isCuratedFallback: n?.isCuratedFallback,
        sources: Array.isArray(n?.sources) ? n.sources : undefined,
        source: n?.source,
        url: n?.url,
      });
      const sourceText = pt(resolvedSource || n?.source, 30);
      const briefText = n?.brief ? expandCreTermsFirstOccurrence(pt(n.brief, 180)) : '';
      const rawUrl = typeof n?.url === 'string' && /^https?:\/\//i.test(n.url.trim()) ? n.url.trim() : '';
      const pubRaw = n?.publishedAtYmd || n?.publishedAt || '';
      const pubDate = formatDateDots(pubRaw);
      return { title: titleText, source: sourceText, brief: briefText, url: rawUrl, pubDate };
    })
    .filter((n) => n.title);

  // ── 본문 HTML 조립 ──
  const isXlargeEmail = input.fontScale === 'xlarge';
  const fsH1 = isXlargeEmail ? 26 : 23;
  const fsBody = isXlargeEmail ? 19 : 16;
  const fsNewsTitle = isXlargeEmail ? 21 : 18;
  const fsNewsBrief = isXlargeEmail ? 18 : 16;
  const fsMeta = isXlargeEmail ? 16 : 14;
  const blocks: string[] = [];

  // 헤더
  blocks.push(
    `<tr><td class="mag-pad" style="padding:24px 28px 8px;font-family:${FONT};word-break:keep-all;">` +
      `<div style="font-size:${fsMeta}px;font-weight:bold;line-height:1.5;color:${COLORS.muted};letter-spacing:0.5px;">(광고) ${escapeHtml(broker)} ${escapeHtml(cadenceSubtitle)}</div>` +
      `<h1 data-testid="email-cover-title" style="margin:8px 0 6px;font-size:${fsH1}px;line-height:1.4;color:${COLORS.text};font-weight:bold;word-break:keep-all;text-wrap:balance;">${wrapEmailTitleNoOrphanHtml(title || cadenceSubtitle, { isCover: true })}</h1>` +
      (headerDateLine ? `<div style="font-size:${fsMeta}px;line-height:1.5;color:${COLORS.muted};">${escapeHtml(headerDateLine)}</div>` : '') +
      (showTempBadge && tempKey
        ? `<div style="padding-top:10px;"><span style="display:inline-block;padding:5px 14px;border:1px solid ${TEMP_COLOR[tempKey]};font-size:${fsMeta}px;font-weight:bold;line-height:1.4;color:${TEMP_COLOR[tempKey]};background-color:${COLORS.cardBg};">시장 상태: ${escapeHtml(readerMarketLabel)}</span></div>`
        : '') +
      `</td></tr>`,
  );

  // 인사 + 브리핑
  const briefingHtml = showAsBullets
    ? `<ul style="margin:6px 0 0;padding-left:20px;list-style-type:disc;">${parsedBriefing.items
        .map(
          (item) =>
            `<li style="margin-bottom:6px;line-height:1.75;color:${COLORS.text};">${wrapKoreanUnitsNowrapHtml(escapeHtml(item))}</li>`,
        )
        .join('')}</ul>`
    : headlineText
      ? `<div>${wrapKoreanUnitsNowrapHtml(hp(headlineText))}</div>`
      : '';
  blocks.push(
    `<tr><td class="mag-pad" style="padding:12px 28px 4px;font-family:${FONT};font-size:${fsBody}px;line-height:1.85;color:${COLORS.text};word-break:keep-all;overflow-wrap:break-word;">` +
      (who ? `<div style="padding-bottom:6px;font-weight:bold;">${escapeHtml(who)}님, 안녕하세요.</div>` : '') +
      briefingHtml +
      `</td></tr>`,
  );

  const personalizedClean = input.personalizedInsert
    ? expandCreTermsFirstOccurrence(body(maskAddress(input.personalizedInsert), 380))
    : '';
  if (personalizedClean) {
    blocks.push(
      `<tr><td class="mag-pad" style="padding:8px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panelBg}" style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};border-left:4px solid ${COLORS.ctaBg};">` +
        `<tr><td style="padding:12px 16px;font-family:${FONT};font-size:15px;line-height:1.75;color:${COLORS.text};word-break:keep-all;">` +
        `<div style="font-size:14px;font-weight:bold;color:${COLORS.link};padding-bottom:4px;">맞춤 권역 브리핑</div>` +
        `<div>${hp(personalizedClean)}</div>` +
        `</td></tr></table></td></tr>`,
    );
  }

  // CTA: 매거진 보기 / 전화 상담 (링크 목적 분리)
  blocks.push(
    `<tr><td class="mag-pad" align="center" style="padding:16px 28px 8px;">` +
      button(viewUrl, '매거진 전체 보기', COLORS.ctaBg, COLORS.ctaText) +
      (telHref ? button(telHref, `전화 상담 ${contact}`, COLORS.cardBg, COLORS.link, COLORS.link) : '') +
      `</td></tr>`,
  );

  if (charts.html) blocks.push(charts.html);

  if (dashboard.html) blocks.push(dashboard.html);

  if (fieldComment) {
    blocks.push(
      sectionTitle('현장 노트') +
        `<tr><td class="mag-pad" style="padding:0 28px 8px;font-family:${FONT};font-size:16px;line-height:1.8;color:${COLORS.text};word-break:keep-all;overflow-wrap:break-word;">` +
        (fieldQ ? `<div style="color:${COLORS.muted};padding-bottom:4px;font-weight:bold;">Q. ${escapeHtml(fieldQ)}</div>` : '') +
        `<div>${escapeHtml(fieldComment)}</div></td></tr>`,
    );
  }

  if (deals.html) blocks.push(deals.html);

  if (news.length) {
    blocks.push(
      sectionTitle('주요 뉴스') +
        `<tr><td class="mag-pad" style="padding:0 28px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panelBg}" style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};">` +
        news
          .map(
            (n) =>
              `<tr><td style="padding:12px 14px;border-bottom:1px solid ${COLORS.border};font-family:${FONT};word-break:keep-all;overflow-wrap:break-word;">` +
              `<div data-testid="email-issue-title" style="font-size:${fsNewsTitle}px;font-weight:bold;line-height:1.5;color:#111111;text-wrap:balance;">• ${wrapEmailTitleNoOrphanHtml(n.title)}</div>` +
              (n.source
                ? `<div style="padding-top:3px;"><span style="display:inline-block;padding:1px 6px;border:1px solid ${COLORS.border};background-color:${COLORS.cardBg};font-size:${fsMeta}px;font-weight:bold;color:${COLORS.muted};">${escapeHtml(n.source)}${n.pubDate ? ` · ${escapeHtml(n.pubDate)}` : ''}</span></div>`
                : '') +
              (n.brief
                ? `<div style="font-size:${fsNewsBrief}px;line-height:1.65;color:#111111;padding-top:4px;">${wrapKoreanUnitsNowrapHtml(escapeHtml(n.brief))}</div>`
                : '') +
              (n.url
                ? `<div style="padding-top:4px;"><a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer" style="font-size:13px;font-weight:bold;color:${COLORS.link};text-decoration:underline;">원문 보기 →</a></div>`
                : '') +
              `</td></tr>`,
          )
          .join('') +
        `</table></td></tr>`,
    );
  }

  if (tax.html) blocks.push(tax.html);

  // 푸터: 어드바이저 시그니처 카드 + 수신동의 안내 + 수신거부 버튼(48px 이상 터치 영역)
  const senderSignatureHtml =
    `<div style="background-color:${COLORS.panelBg};border:1px solid ${COLORS.border};border-top:3px solid ${COLORS.text};padding:14px 16px;margin-bottom:12px;font-variant-numeric:tabular-nums;">` +
    `<div style="font-size:15px;font-weight:bold;color:${COLORS.text};margin-bottom:4px;">중개사무소 법정 표시사항 · 전담 자문</div>` +
    `<div style="font-size:14px;line-height:1.75;color:${COLORS.text};font-variant-numeric:tabular-nums;">` +
    `전송자: ${escapeHtml(broker)}${officeName && officeName !== broker ? ` · 상호 ${escapeHtml(officeName)}` : ''}${repName ? ` · 대표자 ${escapeHtml(repName)}` : ''}${regNo ? ` · 중개사무소 등록번호 ${escapeHtml(regNo)}` : ''}${contact ? ` · 연락처 ${escapeHtml(contact)}` : ''}${address ? ` · 소재지 ${escapeHtml(address)}` : ''}${email ? ` · 전자우편 ${escapeHtml(email)}` : ''}` +
    `</div></div>`;

  const downgradeUrl =
    typeof input.downgradeFrequencyUrl === 'string' && /^https:\/\//i.test(input.downgradeFrequencyUrl.trim())
      ? input.downgradeFrequencyUrl.trim()
      : `${unsubUrl}${unsubUrl.includes('?') ? '&' : '?'}action=downgrade_monthly`;

  const normalizedCadence = String(input.edition.cadence ?? '').trim().toLowerCase();
  const isMonthlyCadence = normalizedCadence === 'monthly';

  const footerLines: string[] = [];
  footerLines.push(
    '본 소식지는 정보 제공 목적이며, 개별 투자·세무 자문이 아닙니다. 거래 전 전문가와 확인하시기 바랍니다.',
  );
  footerLines.push(
    consentDateKo
      ? `이 메일은 ${escapeHtml(consentDateKo)} 광고성 정보 수신에 동의하신 분께 발송되었습니다.`
      : '이 메일은 광고성 정보 수신에 동의하신 분께 발송되었습니다.',
  );
  const frequencyActionHtml = isMonthlyCadence
    ? ''
    : `<a href="${escapeHtml(downgradeUrl)}" target="_blank" style="display:inline-block;margin-top:8px;padding:12px 16px;border:1px solid ${COLORS.border};background-color:${COLORS.panelBg};color:${COLORS.text};font-family:${FONT};font-size:14px;font-weight:bold;line-height:1.4;text-decoration:underline;">메일이 잦으신가요? 월 1회 핵심 요약만 받기</a>`;
  footerLines.push(
    `${isMonthlyCadence ? '월간 권역 결산호를 구독 중입니다. ' : ''}더 이상 받고 싶지 않으시면 아래 버튼을 눌러 주세요. 즉시 처리됩니다.<br>` +
      `<a href="${escapeHtml(unsubUrl)}" target="_blank" style="display:inline-block;margin-top:8px;margin-right:8px;padding:12px 20px;border:1px solid ${COLORS.muted};background-color:${COLORS.cardBg};color:${COLORS.link};font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.4;text-decoration:underline;">수신거부 (Unsubscribe)</a>` +
      frequencyActionHtml,
  );
  blocks.push(
    `<tr><td data-testid="email-footer" data-cadence="${escapeHtml(normalizedCadence || 'weekly')}" class="mag-pad" style="padding:20px 28px 24px;border-top:1px solid ${COLORS.border};font-family:${FONT};font-size:14px;line-height:1.8;color:${COLORS.muted};word-break:keep-all;font-variant-numeric:tabular-nums;">${senderSignatureHtml}${footerLines.join('<br>')}</td></tr>`,
  );

  const html = `<!DOCTYPE html>
<html lang="ko" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
<style type="text/css">
  body, table, td, div, p, a { word-break: keep-all; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  @media only screen and (max-width: 600px) {
    .mag-container { width: 100% !important; max-width: 100% !important; }
    .mag-pad { padding-left: 18px !important; padding-right: 18px !important; }
  }
</style>
<!--[if mso]>
<xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>
<style type="text/css">table, td, div, h1, p, a { font-family: 'Malgun Gothic', Arial, sans-serif !important; }</style>
<![endif]-->
</head>
<body style="margin:0;padding:0;background-color:${COLORS.pageBg};color:${COLORS.text};-webkit-text-size-adjust:100%;" bgcolor="${COLORS.pageBg}">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${COLORS.pageBg};">${escapeHtml(preheader)}${'&#8204;&nbsp;'.repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.pageBg}" style="background-color:${COLORS.pageBg};">
<tr><td align="center" style="padding:20px 10px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" class="mag-container" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.cardBg}" style="width:100%;max-width:600px;background-color:${COLORS.cardBg};border:1px solid ${COLORS.border};">
${blocks.join('\n')}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  // ── 텍스트 대체본 ──
  const textParts: string[] = [];
  textParts.push(`(광고) ${broker} ${cadenceSubtitle}`);
  textParts.push(title || cadenceSubtitle);
  if (headerDateLine) textParts.push(headerDateLine);
  if (showTempBadge && tempKey) textParts.push(`시장 상태: ${readerMarketLabel}`);
  textParts.push('');
  if (who) textParts.push(`${who}님, 안녕하세요.`);
  if (showAsBullets) {
    textParts.push(...parsedBriefing.items.map((item) => `- ${item}`));
  } else if (headlineText) {
    textParts.push(headlineText);
  }
  if (personalizedClean) {
    textParts.push('', '[맞춤 권역 브리핑]', personalizedClean);
  }
  textParts.push('', `▶ 매거진 전체 보기: ${viewUrl}`);
  if (telHref && contact) textParts.push(`▶ 전화 상담: ${contact}`);
  if (charts.lines.length) textParts.push('', '[이달의 주요 시장 지표]', ...charts.lines);
  if (dashboard.lines.length) textParts.push('', '[이달의 핵심 분야 요약]', ...dashboard.lines);
  if (fieldComment) textParts.push('', '[현장 노트]', ...(fieldQ ? [`Q. ${fieldQ}`] : []), fieldComment);
  if (deals.lines.length) textParts.push('', `[${deals.heading}]`, ...deals.lines);
  if (news.length) {
    textParts.push(
      '',
      '[주요 뉴스]',
      ...news.map((n) => `- ${n.title}${n.source ? ` (${n.source}${n.pubDate ? ` · ${n.pubDate}` : ''})` : ''}${n.brief ? `\n  ${n.brief}` : ''}${n.url ? `\n  ${n.url}` : ''}`),
    );
  }
  if (tax.lines.length) textParts.push('', ...tax.lines);
  textParts.push(
    '',
    '----',
    '본 소식지는 정보 제공 목적이며, 개별 투자·세무 자문이 아닙니다. 거래 전 전문가와 확인하시기 바랍니다.',
    `전송자: ${broker}${officeName && officeName !== broker ? ` · 상호 ${officeName}` : ''}${contact ? ` · 연락처 ${contact}` : ''}${address ? ` · ${address}` : ''}${email ? ` · 전자우편 ${email}` : ''}${repName ? ` · 대표자 ${repName}` : ''}${regNo ? ` · 중개사무소 등록번호 ${regNo}` : ''}`,
    consentDateKo ? `이 메일은 ${consentDateKo} 광고성 정보 수신에 동의하신 분께 발송되었습니다.` : '이 메일은 광고성 정보 수신에 동의하신 분께 발송되었습니다.',
    ...(isMonthlyCadence ? [] : [`월 1회 핵심 요약만 받기: ${downgradeUrl}`]),
    `Unsubscribe / 수신거부: ${unsubUrl}`,
  );
  const text = textParts.join('\n');

  return {
    subject,
    html,
    text,
    hasUnsubscribeLink: html.includes(escapeHtml(unsubUrl)) && text.includes(unsubUrl),
    hasAdLabel: subject.startsWith('(광고)') && html.includes('(광고)') && text.startsWith('(광고)'),
    hasSenderContact: !!contact && html.includes(escapeHtml(contact)),
  };
}

// ───────────────────────── 레거시 호환(B1 교체 전까지) ─────────────────────────

/**
 * @deprecated 구 시그니처. B1(distribute-*)이 renderMagazineEmail로 교체하면 삭제된다.
 * 해지 링크(unsubscribeUrl)·전송자 연락처 없이는 렌더하지 않는다(fail-closed): 누락 시 throw.
 */
export interface MagazineEmailPayload {
  to: string;
  brokerName: string;
  subscriberName: string;
  magazineTitle: string;
  headline: string;
  magazineUrl: string;
  imageUrl: string;
  marketTemp?: MarketTemperature | string;
  customInsert?: string;
  fieldNote?: { question?: string; comment?: string } | null;
  featuredDeals?: { address?: string; assetType?: string; price?: number | string }[];
  topNews?: { title?: string; sentiment?: string; source?: string }[];
  recentTransactions?: { address?: string; transaction_price?: number | string; transaction_date?: string }[];
  poll?: { question?: string; choices?: string[] } | null;
  taxClinic?: MagazineTaxClinicInput | { question?: string; answer?: string; source?: string } | null;
  // ── 신규 필수(레거시 호출처는 아직 미제공 → throw) ──
  unsubscribeUrl?: string;
  brokerContact?: string;
  senderAddress?: string;
  editionDate?: string;
}

/** @deprecated renderMagazineEmail 사용 */
export function buildMagazineHtml(p: MagazineEmailPayload): string {
  if (!p.unsubscribeUrl) throw new MagazineRenderError('MISSING_UNSUB_LINK', '수신거부 링크 없이는 매거진 이메일을 렌더할 수 없습니다');
  const tax = p.taxClinic && ('scenario' in p.taxClinic || 'conclusion' in p.taxClinic || 'comparison' in p.taxClinic)
    ? (p.taxClinic as MagazineTaxClinicInput)
    : null;
  const featured = (p.featuredDeals ?? []).map((d) => ({ title: d.assetType || '이번 호 주목 매물', address: d.address, price: d.price }));
  const recentTx = (p.recentTransactions ?? []).map((t) => ({
    title: '최근 실거래 사례',
    address: t.address,
    price: t.transaction_price,
    date: t.transaction_date,
  }));
  return renderMagazineEmail({
    brokerName: p.brokerName,
    brokerContact: p.brokerContact,
    subscriberName: p.subscriberName,
    edition: {
      title: p.magazineTitle,
      headline: p.headline,
      marketTemp: String(p.marketTemp ?? ''),
      date: p.editionDate ?? '',
      url: p.magazineUrl,
      deals: [...featured, ...recentTx],
      fieldNote: p.fieldNote,
      topNews: p.topNews,
      taxClinic: tax,
    },
    unsubscribeUrl: p.unsubscribeUrl,
    senderAddress: p.senderAddress,
    isAd: true,
  }).html;
}
