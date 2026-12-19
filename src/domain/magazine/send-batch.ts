/**
 * @module send-batch
 * @description distributeMagazine / distributeSpecialEdition 공용 배치 엔진.
 * 구독자 조회(에러 throw) → 채널 타깃 확장 → 수신거부 링크·렌더 → sendGate 경유 발송 → 정직한 집계.
 * provider는 여기서 직접 호출하지 않는다(전부 sendGate 경유).
 */
import { isUuid } from '@/lib/magazine/slug';
import { addDays, todayKst } from '@/lib/magazine/kst';
import { createModuleLogger } from '@/lib/logger';
import { sanitizeStatutoryField } from '@/lib/legal/broker-statutory-disclosure';
import { hashEmailForSuppression, loadSuppressedEmailHashesForBroker } from '@/lib/legal/email-suppression';
import { maskAddress, redactPiiInText } from '@/lib/magazine/pii';
import type { MagazineDbClient } from './types';
import { formatShortIssueSource } from './issue-clustering';
import {
  buildSegmentCacheKey,
  extractSubscriberInterestTags,
  generatePersonalizedInsert,
  isPersonalizedInsertEnabled,
} from './personalized-insert';
import { renderMagazineEmail, renderMagazineKakaoText, type MagazineEmailInput } from './email-template';
import { isV11NewsroomEnabled } from '@/lib/magazine/send-flags';
import { renderStaticEmailHtmlV115 } from './v11/static-email-renderer';
import { renderKakaoL1TeaserV115 } from './v11/kakao-l1-renderer';
import type { EditionArtifactV115 } from './v11/types';
import type { MagazineDealInput } from './templates/types';
import { buildListUnsubscribeHeaders, buildUnsubscribeUrl, issueUnsubToken } from './unsub-token';
import { issueSidToken } from './sid-token';
import {
  sendGate,
  buildIdempotencyKey,
  hashRecipient,
  normalizeRecipient,
  type GateBlockReason,
  type GateChannel,
  type GateDeps,
  type GateKind,
  type GateRendered,
  type GateSubscriber,
} from './send-gate';
import { createResendBatchCoalescer } from './send-providers';

const log = createModuleLogger('magazine-send-batch');

export const BATCH_CONCURRENCY = 2;
export const BATCH_PACE_MS = 250;
export const BATCH_429_MAX_RETRIES = 2;
export const BATCH_429_BASE_DELAY_MS = 300;

export interface RunTargetsOptions {
  concurrency?: number;
  paceMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export function isRateLimitErrorDetail(detail: string | null | undefined): boolean {
  if (!detail) return false;
  return /(?:^|\D)429(?:\D|$)|rate[_\s-]*limit|too\s+many\s+requests/i.test(detail);
}

export const SUBSCRIBER_COLUMNS =
  'id, subscriber_phone, subscriber_name, subscriber_email, segment, channel, interest_profile, client_id, status, ' +
  'unsubscribed_at, marketing_consent_at, confirm_status, night_consent, email_delivery_status';

export const SUBSCRIBER_COLUMNS_PRECUTOVER =
  'id, subscriber_phone, subscriber_name, subscriber_email, segment, channel, interest_profile, client_id, status, ' +
  'unsubscribed_at, marketing_consent_at, confirm_status, night_consent';

export interface SubscriberRow extends GateSubscriber {
  segment?: string | null;
  interest_profile?: {
    preferredCadence?: string | null;
    preferred_cadence?: string | null;
    tags?: { regions?: string[]; assetTypes?: string[] };
  } | Record<string, unknown> | null;
  client_id?: string | null;
}

/** 구독자 `interest_profile` JSONB에서 희망 수신 주기(`daily` | `weekly` | `monthly`)를 추출한다. */
export function extractPreferredCadenceFromProfile(profile: unknown): string | null {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const rec = profile as Record<string, unknown>;
  const raw = rec.preferredCadence ?? rec.preferred_cadence;
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  return norm === 'daily' || norm === 'weekly' || norm === 'monthly' ? norm : null;
}

/**
 * R-CAD-05: 당일 KST 이미 타 에디션이 정상 발송(`status='sent'`)된 구독자 ID 집합을 조회한다.
 * 동일 에디션의 멀티채널(email+kakao) 발송이나 재시도는 제외(`excludeEditionId`)해 자가 차단을 방지한다.
 */
export async function loadSentTodaySubscriberIds(
  supabase: MagazineDbClient,
  brokerKeys: readonly string[],
  now: Date = new Date(),
  excludeEditionId?: string | null,
): Promise<Set<string>> {
  const sentSet = new Set<string>();
  const cleanKeys = brokerKeys.filter((k) => typeof k === 'string' && k.trim().length > 0);
  if (cleanKeys.length === 0) return sentSet;
  try {
    const todayDate = todayKst(now);
    const startIso = `${todayDate}T00:00:00+09:00`;
    const endIso = `${addDays(todayDate, 1)}T00:00:00+09:00`;
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const table = supabase.from('magazine_dispatch_logs') as any;
    if (!table || typeof table.select !== 'function') return sentSet;
    let q = table.select('subscriber_id, edition_id, idempotency_key, status, created_at');
    if (typeof q?.in === 'function') q = q.in('broker_id', cleanKeys);
    if (typeof q?.eq === 'function') q = q.eq('status', 'sent');
    if (typeof q?.gte === 'function') q = q.gte('created_at', startIso);
    if (typeof q?.lt === 'function') q = q.lt('created_at', endIso);
    if (typeof q?.limit === 'function') q = q.limit(2000);
    const res = await q;
    if (res?.error || !Array.isArray(res?.data)) return sentSet;
    for (const row of res.data as Array<Record<string, unknown>>) {
      const st = String(row.status ?? '').trim().toLowerCase();
      if (st !== 'sent') continue;
      // 2년 수신동의 재확인 등 법정 안내 메일(edition_id 없음 또는 reconfirm: 키)은 뉴스레터 1일 1회 제한에 합산하지 않는다
      const idemKey = typeof row.idempotency_key === 'string' ? row.idempotency_key.trim() : '';
      if (idemKey.startsWith('reconfirm:')) continue;
      const edId = typeof row.edition_id === 'string' ? row.edition_id.trim() : '';
      if (!edId) continue;
      if (excludeEditionId && edId === excludeEditionId) continue;
      const createdAt = typeof row.created_at === 'string' ? row.created_at : '';
      const createdMs = createdAt ? Date.parse(createdAt) : NaN;
      if (Number.isFinite(createdMs) && (createdMs < startMs || createdMs >= endMs)) continue;
      const subId = typeof row.subscriber_id === 'string' ? row.subscriber_id.trim() : '';
      if (subId) sentSet.add(subId);
    }
  } catch {
    // 모의 DB 또는 스키마 미적용 환경에서는 비차단으로 빈 집합 반환
  }
  return sentSet;
}

export type TargetSegment = 'all' | 'buyer' | 'seller';

export interface BrokerIdentity {
  slug: string;
  userId: string | null;
  /** profiles.display_name — 없으면 null (발송 차단: MISSING_SENDER) */
  senderName: string | null;
  /** profiles.company (중개사무소 명칭) */
  officeName?: string | null;
  /** profiles.phone → broker_profiles.contact_email */
  senderContact: string | null;
  /** broker_profiles.office_address (표시 의무 푸터) */
  senderAddress?: string | null;
  /** broker_profiles.contact_email (전자우편 푸터) */
  senderEmail?: string | null;
  /** broker_profiles.office_reg_number (중개사무소 등록번호) */
  officeRegNumber?: string | null;
  /** broker_profiles.representative_name (대표자 성명) */
  representativeName?: string | null;
}

type DbErr = { code?: string; message?: string } | null | undefined;

function errMessage(e: DbErr): string {
  return e?.message ?? 'unknown error';
}

/** 브로커 정체성 조회. select 에러는 삼키지 않고 throw. 프로필이 없으면 null. */
export async function loadBrokerIdentity(supabase: MagazineDbClient, brokerKey: string): Promise<BrokerIdentity | null> {
  // user_id 컬럼은 uuid — slug 문자열을 eq 하면 22P02 이므로 키 형태에 따라 컬럼을 고른다
  let q = supabase
    .from('broker_profiles')
    .select('user_id, slug, contact_email, office_address, office_reg_number, representative_name');
  let res = await (isUuid(brokerKey) ? q.eq('user_id', brokerKey) : q.eq('slug', brokerKey)).maybeSingle();
  if (res.error && (res.error as { code?: string }).code === '42703') {
    q = supabase.from('broker_profiles').select('user_id, slug, contact_email, office_address');
    res = await (isUuid(brokerKey) ? q.eq('user_id', brokerKey) : q.eq('slug', brokerKey)).maybeSingle();
  }
  if (res.error && (res.error as { code?: string }).code === '42703') {
    q = supabase.from('broker_profiles').select('user_id, slug, contact_email');
    res = await (isUuid(brokerKey) ? q.eq('user_id', brokerKey) : q.eq('slug', brokerKey)).maybeSingle();
  }
  const { data: bp, error: bpErr } = res;
  if (bpErr) throw new Error(`브로커 프로필 조회 실패: ${errMessage(bpErr)}`);
  if (!bp) return null;

  let senderName: string | null = null;
  let officeName: string | null = null;
  let phone: string | null = null;
  if (bp.user_id) {
    let pfRes = await supabase.from('profiles').select('display_name, phone, company').eq('id', bp.user_id).maybeSingle();
    if (pfRes.error && isMissingColumnDbError(pfRes.error)) {
      pfRes = await supabase.from('profiles').select('display_name, phone').eq('id', bp.user_id).maybeSingle();
    }
    if (pfRes.error) throw new Error(`발신자 프로필 조회 실패: ${errMessage(pfRes.error)}`);
    const pfRec = (pfRes.data ?? null) as Record<string, unknown> | null;
    officeName = sanitizeStatutoryField(pfRec?.company, 'officeName') ?? null;
    senderName = (pfRec?.display_name as string | null)?.trim() || officeName || null;
    phone = (pfRec?.phone as string | null)?.trim() || null;
  }
  const bpRec = bp as Record<string, unknown>;
  const contactEmail = typeof bpRec.contact_email === 'string' ? bpRec.contact_email.trim() || null : null;
  const officeAddress = sanitizeStatutoryField(bpRec.office_address, 'address') ?? null;
  const officeRegNumber = sanitizeStatutoryField(bpRec.office_reg_number, 'regNo') ?? null;
  const representativeName = sanitizeStatutoryField(bpRec.representative_name, 'name') ?? null;
  return {
    slug: (bpRec.slug as string | null) ?? brokerKey,
    userId: (bpRec.user_id as string | null) ?? null,
    senderName,
    officeName,
    senderContact: phone || contactEmail,
    senderAddress: officeAddress,
    senderEmail: contactEmail,
    officeRegNumber,
    representativeName,
  };
}

export interface HydratedOutboundDeal extends MagazineDealInput {
  areaLabel?: string;
  investmentPoint?: string;
  dealUrl?: string;
}

export interface HydratedOutboundNews {
  title?: string;
  source?: string;
  brief?: string;
  url?: string;
  publishedAtYmd?: string;
}

export interface HydratedOutboundMonthlyChart {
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

export interface HydratedOutboundEdition {
  title?: string;
  headline?: string;
  marketTemp?: string;
  showMarketTempBadge?: boolean;
  cadence?: string;
  issueSerialNumber?: number;
  fieldNote?: { question?: string; comment?: string } | null;
  deals?: HydratedOutboundDeal[];
  topNews?: HydratedOutboundNews[];
  monthlyCharts?: HydratedOutboundMonthlyChart[];
  monthlyDashboard?: MagazineEmailInput['edition']['monthlyDashboard'];
  taxClinic?: MagazineEmailInput['edition']['taxClinic'];
}

const LOT_NUMBER_RE = /\b\d{1,5}(?:-\d{1,4})\b(?:\s*번지)?/g;

function sanitizeOutboundProse(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return redactPiiInText(raw.replace(LOT_NUMBER_RE, ''))
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 발송 시점 `magazine_editions` 단건 조회 후 공개 안전 본문 섹션(fieldNote, 블라인드 deals, topNews, cadence)을 추출한다.
 * - raw_address / exact_address / jibun_address / road_address / layers 는 절대 읽지 않으며 모든 위치 표기는 maskAddress 로 동 단위 마스킹한다.
 */
export async function hydrateEditionForOutboundEmail(
  supabase: MagazineDbClient,
  editionId: string | null | undefined,
): Promise<HydratedOutboundEdition> {
  if (!editionId || !isUuid(editionId)) return {};
  try {
    const { data, error } = await supabase
      .from('magazine_editions')
      .select('id, edition_type, title, content')
      .eq('id', editionId)
      .maybeSingle();
    if (error || !data || typeof data !== 'object') return {};

    const row = data as Record<string, unknown>;
    const content =
      row.content && typeof row.content === 'object' && !Array.isArray(row.content)
        ? (row.content as Record<string, unknown>)
        : {};

    const rawCadence =
      (typeof content.cadence === 'string' && content.cadence.trim()) ||
      (typeof content.kind === 'string' && content.kind.trim()) ||
      (typeof row.edition_type === 'string' && row.edition_type.trim()) ||
      undefined;

    const rawTitle =
      (typeof row.title === 'string' && row.title.trim()) ||
      (typeof content.title === 'string' && content.title.trim()) ||
      undefined;

    const rawHeadline =
      sanitizeOutboundProse(content.ai_briefing) ||
      sanitizeOutboundProse(content.briefing) ||
      sanitizeOutboundProse(content.headline) ||
      undefined;

    const rawTemp =
      (typeof content.market_temp === 'string' && content.market_temp.trim()) ||
      (typeof content.marketTemp === 'string' && content.marketTemp.trim()) ||
      undefined;

    const rawFn =
      content.field_note && typeof content.field_note === 'object' && !Array.isArray(content.field_note)
        ? (content.field_note as Record<string, unknown>)
        : content.fieldNote && typeof content.fieldNote === 'object' && !Array.isArray(content.fieldNote)
          ? (content.fieldNote as Record<string, unknown>)
          : null;
    const fnQuestion = rawFn ? sanitizeOutboundProse(rawFn.question) : '';
    const fnComment = rawFn ? sanitizeOutboundProse(rawFn.comment) : '';
    const fieldNote = fnQuestion || fnComment ? { question: fnQuestion || undefined, comment: fnComment || undefined } : null;

    const rawDealsSource = Array.isArray(content.featured_deals)
      ? content.featured_deals
      : Array.isArray(content.dealHighlights)
        ? content.dealHighlights
        : Array.isArray(content.teaser_cards)
          ? content.teaser_cards
          : [];
    const deals: HydratedOutboundDeal[] = [];
    for (const item of rawDealsSource.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const d = item as Record<string, unknown>;
      const blindAreaRaw =
        (typeof d.areaSignal === 'string' && d.areaSignal.trim()) ||
        (typeof d.area_signal === 'string' && d.area_signal.trim()) ||
        (typeof d.address === 'string' && d.address.trim()) ||
        (typeof d.dong === 'string' && d.dong.trim()) ||
        '';
      const maskedAddr = blindAreaRaw ? maskAddress(blindAreaRaw) : '';
      const rawDealTitle =
        (typeof d.title === 'string' && d.title.trim()) ||
        (typeof d.assetType === 'string' && d.assetType.trim()) ||
        (typeof d.asset_type === 'string' && d.asset_type.trim()) ||
        '이번 호 추천 매물';
      const cleanDealTitle = sanitizeOutboundProse(rawDealTitle) || '이번 호 추천 매물';
      const rawPrice = d.priceBand ?? d.price_band ?? d.price ?? d.sale_price ?? d.priceWon;
      const price =
        typeof rawPrice === 'number' || typeof rawPrice === 'string' ? rawPrice : undefined;
      const areaLabelRaw =
        (typeof d.areaLabel === 'string' && d.areaLabel.trim()) ||
        (typeof d.area_label === 'string' && d.area_label.trim()) ||
        '';
      const areaLabel = areaLabelRaw ? sanitizeOutboundProse(areaLabelRaw) : '';
      const invPointRaw =
        (typeof d.investmentPoint === 'string' && d.investmentPoint.trim()) ||
        (typeof d.investment_point === 'string' && d.investment_point.trim()) ||
        (typeof d.point === 'string' && d.point.trim()) ||
        '';
      const investmentPoint = invPointRaw ? sanitizeOutboundProse(invPointRaw) : '';
      const dealId = typeof d.id === 'string' ? d.id.trim() : '';
      const rawDealUrl =
        (typeof d.dealCardUrl === 'string' && d.dealCardUrl.trim()) ||
        (typeof d.deal_card_url === 'string' && d.deal_card_url.trim()) ||
        (typeof d.dealUrl === 'string' && d.dealUrl.trim()) ||
        (dealId ? `/dc/${encodeURIComponent(dealId)}` : '');
      deals.push({
        title: cleanDealTitle,
        ...(maskedAddr ? { address: maskedAddr } : {}),
        ...(price !== undefined ? { price } : {}),
        ...(areaLabel ? { areaLabel } : {}),
        ...(investmentPoint ? { investmentPoint } : {}),
        ...(rawDealUrl ? { dealUrl: rawDealUrl } : {}),
      });
    }

    const rawNewsSource = Array.isArray(content.unit_issues)
      ? content.unit_issues
      : Array.isArray(content.unitIssues)
        ? content.unitIssues
        : Array.isArray(content.top_news)
          ? content.top_news
          : Array.isArray(content.topNews)
            ? content.topNews
            : Array.isArray(content.news)
              ? content.news
              : [];
    const topNews: HydratedOutboundNews[] = [];
    for (const item of rawNewsSource.slice(0, 5)) {
      if (!item || typeof item !== 'object') continue;
      const n = item as Record<string, unknown>;
      const newsTitle = typeof n.title === 'string' ? sanitizeOutboundProse(n.title) : '';
      if (!newsTitle) continue;
      const rawSources = Array.isArray(n.sources)
        ? n.sources.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : undefined;
      const newsUrl =
        typeof n.url === 'string' && /^https?:\/\//i.test(n.url.trim()) ? n.url.trim() : undefined;
      const newsSource =
        formatShortIssueSource({
          sources: rawSources,
          source: typeof n.source === 'string' ? n.source : undefined,
          sourceLabel: typeof n.sourceLabel === 'string' ? n.sourceLabel : undefined,
          url: newsUrl,
        }) || undefined;
      const rawBrief =
        (typeof n.brief === 'string' && n.brief.trim()) ||
        (typeof n.summary === 'string' && n.summary.trim()) ||
        '';
      const newsBrief = rawBrief ? sanitizeOutboundProse(rawBrief) : '';
      const rawPubYmd =
        (typeof n.publishedAtYmd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.publishedAtYmd.trim())
          ? n.publishedAtYmd.trim()
          : undefined) ||
        (typeof n.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(n.publishedAt.trim())
          ? n.publishedAt.trim().slice(0, 10)
          : undefined);
      topNews.push({
        title: newsTitle,
        ...(newsSource ? { source: newsSource } : {}),
        ...(newsBrief ? { brief: newsBrief } : {}),
        ...(newsUrl ? { url: newsUrl } : {}),
        ...(rawPubYmd ? { publishedAtYmd: rawPubYmd } : {}),
      });
    }

    const rawChartsSource = Array.isArray(content.monthlyCharts)
      ? content.monthlyCharts
      : Array.isArray(content.monthly_charts)
        ? content.monthly_charts
        : [];
    const isMonthlyCadence = (rawCadence ?? '').toLowerCase() === 'monthly';
    const monthlyCharts: HydratedOutboundMonthlyChart[] = [];
    if (isMonthlyCadence) {
      for (const item of rawChartsSource.slice(0, 2)) {
        if (!item || typeof item !== 'object') continue;
        const c = item as Record<string, unknown>;
        if (c.isPlaceholder === true) continue;
        const chartTitle = typeof c.title === 'string' ? sanitizeOutboundProse(c.title) : '';
        if (!chartTitle) continue;
        const hm =
          c.highlightMetric && typeof c.highlightMetric === 'object'
            ? (c.highlightMetric as Record<string, unknown>)
            : null;
        const val = hm && typeof hm.value === 'string' ? hm.value.trim() : undefined;
        const lbl = hm && typeof hm.label === 'string' ? hm.label.trim() : undefined;
        const delta = hm && typeof hm.deltaText === 'string' ? hm.deltaText.trim() : undefined;
        const authorityLabel =
          typeof c.authorityLabel === 'string' ? sanitizeOutboundProse(c.authorityLabel) : undefined;
        const asOf = typeof c.asOf === 'string' ? sanitizeOutboundProse(c.asOf) : undefined;
        const readingGuide =
          typeof c.readingGuide === 'string' && c.readingGuide.trim()
            ? sanitizeOutboundProse(c.readingGuide)
            : typeof c.buyerImplication === 'string' && c.buyerImplication.trim()
              ? sanitizeOutboundProse(c.buyerImplication)
              : undefined;
        const sourceMode = typeof c.sourceMode === 'string' ? c.sourceMode : undefined;
        const chartType = typeof c.chartType === 'string' ? c.chartType : undefined;
        const rawSeries = Array.isArray(c.series) ? c.series : [];
        const unitStr = typeof c.unit === 'string' ? c.unit.trim() : '';
        const series: Array<{ label: string; value: string; secondary?: string }> = [];
        for (const pt of rawSeries.slice(0, 13)) {
          if (!pt || typeof pt !== 'object') continue;
          const p = pt as Record<string, unknown>;
          const ptLabel = typeof p.label === 'string' ? p.label.trim() : '';
          if (!ptLabel) continue;
          const ptVal =
            typeof p.displayPrimary === 'string' && p.displayPrimary.trim()
              ? p.displayPrimary.trim()
              : typeof p.formattedValue === 'string' && p.formattedValue.trim()
                ? p.formattedValue.trim()
                : typeof p.value === 'string' && p.value.trim()
                  ? p.value.trim()
                  : typeof p.primaryValue === 'number' && Number.isFinite(p.primaryValue)
                    ? `${p.primaryValue.toLocaleString('ko-KR')}${unitStr ? (unitStr.startsWith('%') ? unitStr : ` ${unitStr}`) : ''}`
                    : typeof p.value === 'number' && Number.isFinite(p.value)
                      ? `${p.value.toLocaleString('ko-KR')}${unitStr ? (unitStr.startsWith('%') ? unitStr : ` ${unitStr}`) : ''}`
                      : '';
          if (!ptVal) continue;
          const ptSec =
            typeof p.displaySecondary === 'string' && p.displaySecondary.trim()
              ? p.displaySecondary.trim()
              : typeof p.secondary === 'string' && p.secondary.trim()
                ? p.secondary.trim()
                : typeof p.secondaryLabel === 'string' && p.secondaryLabel.trim()
                  ? p.secondaryLabel.trim()
                  : typeof p.secondaryValue === 'number' && Number.isFinite(p.secondaryValue)
                    ? String(p.secondaryValue)
                    : undefined;
          series.push({
            label: sanitizeOutboundProse(ptLabel),
            value: sanitizeOutboundProse(ptVal),
            ...(ptSec ? { secondary: sanitizeOutboundProse(ptSec) } : {}),
          });
        }
        monthlyCharts.push({
          title: chartTitle,
          ...(val ? { value: val } : {}),
          ...(lbl ? { label: lbl } : {}),
          ...(delta ? { deltaText: delta } : {}),
          ...(authorityLabel ? { authorityLabel } : {}),
          ...(asOf ? { asOf } : {}),
          ...(readingGuide ? { readingGuide } : {}),
          ...(sourceMode ? { sourceMode } : {}),
          ...(series.length > 0 ? { series } : {}),
          includeReportingLagNotice: Boolean(chartType && chartType.startsWith('molit_')),
        });
      }
    }

    const rawDash =
      isMonthlyCadence &&
      content.monthlyDashboard &&
      typeof content.monthlyDashboard === 'object' &&
      !Array.isArray(content.monthlyDashboard)
        ? (content.monthlyDashboard as Record<string, unknown>)
        : null;
    const rawDashRows = Array.isArray(rawDash?.checklistRows) ? rawDash.checklistRows : [];
    const checklistRows = rawDashRows
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .slice(0, 8)
      .map((r) => ({
        categoryLabel: typeof r.categoryLabel === 'string' ? sanitizeOutboundProse(r.categoryLabel) : undefined,
        status: typeof r.status === 'string' ? sanitizeOutboundProse(r.status) : undefined,
        summaryText: typeof r.summaryText === 'string' ? sanitizeOutboundProse(r.summaryText) : undefined,
        metricValue: typeof r.metricValue === 'string' ? sanitizeOutboundProse(r.metricValue) : undefined,
      }))
      .filter((r) => Boolean(r.categoryLabel || r.summaryText));
    const monthlyDashboard = checklistRows.length > 0 ? { checklistRows } : undefined;

    const rawTax =
      (content.tax_clinic && typeof content.tax_clinic === 'object' && !Array.isArray(content.tax_clinic)
        ? (content.tax_clinic as Record<string, unknown>)
        : null) ??
      (content.taxClinic && typeof content.taxClinic === 'object' && !Array.isArray(content.taxClinic)
        ? (content.taxClinic as Record<string, unknown>)
        : null);
    const taxClinic =
      rawTax && (typeof rawTax.title === 'string' || typeof rawTax.summary === 'string' || typeof rawTax.body === 'string')
        ? {
            title: typeof rawTax.title === 'string' ? sanitizeOutboundProse(rawTax.title) : undefined,
            summary:
              typeof rawTax.summary === 'string'
                ? sanitizeOutboundProse(rawTax.summary)
                : typeof rawTax.body === 'string'
                  ? sanitizeOutboundProse(rawTax.body)
                  : undefined,
            checkPoints: Array.isArray(rawTax.checkPoints)
              ? rawTax.checkPoints
                  .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
                  .map((p) => sanitizeOutboundProse(p))
                  .slice(0, 5)
              : undefined,
          }
        : undefined;

    const rawSerial = content.issueSerialNumber ?? content.issue_serial_number;
    const issueSerialNumber =
      typeof rawSerial === 'number' && Number.isInteger(rawSerial) && rawSerial > 0 ? rawSerial : undefined;

    const showMarketTempBadge =
      content.show_market_temp_badge === true || content.showMarketTempBadge === true;

    return {
      title: rawTitle,
      headline: rawHeadline,
      marketTemp: rawTemp,
      showMarketTempBadge,
      cadence: rawCadence,
      ...(issueSerialNumber !== undefined ? { issueSerialNumber } : {}),
      fieldNote,
      ...(deals.length > 0 ? { deals } : {}),
      ...(topNews.length > 0 ? { topNews } : {}),
      ...(monthlyCharts.length > 0 ? { monthlyCharts } : {}),
      ...(monthlyDashboard ? { monthlyDashboard } : {}),
      ...(taxClinic ? { taxClinic } : {}),
    };
  } catch {
    return {};
  }
}

export function mergeHydratedEdition(
  edition: MagazineEmailInput['edition'],
  hydrated: HydratedOutboundEdition,
  opts?: { preferHydrated?: boolean },
): MagazineEmailInput['edition'] {
  const edHeadline = (edition.headline ?? '').trim();
  const dbHeadline = (hydrated.headline ?? '').trim();
  const preferHydrated = opts?.preferHydrated === true;
  const mergedHeadline = preferHydrated
    ? dbHeadline || edHeadline
    : dbHeadline &&
      (!edHeadline ||
        (dbHeadline.includes('\n') && !edHeadline.includes('\n')) ||
        dbHeadline.length > edHeadline.length)
      ? dbHeadline
      : edHeadline || dbHeadline;
  return {
    ...edition,
    title: preferHydrated
      ? hydrated.title || edition.title || ''
      : edition.title || hydrated.title || '',
    headline: mergedHeadline,
    marketTemp: preferHydrated
      ? hydrated.marketTemp !== undefined
        ? hydrated.marketTemp
        : (edition.marketTemp || '')
      : edition.marketTemp || hydrated.marketTemp || '',
    showMarketTempBadge: preferHydrated
      ? (hydrated.showMarketTempBadge ?? edition.showMarketTempBadge ?? false)
      : (edition.showMarketTempBadge ?? hydrated.showMarketTempBadge ?? false),
    cadence: preferHydrated
      ? hydrated.cadence || edition.cadence
      : edition.cadence || hydrated.cadence,
    fieldNote: preferHydrated
      ? (hydrated.fieldNote ?? edition.fieldNote ?? undefined)
      : (edition.fieldNote ?? hydrated.fieldNote ?? undefined),
    deals: preferHydrated
      ? hydrated.deals && hydrated.deals.length > 0
        ? hydrated.deals
        : edition.deals
      : edition.deals && edition.deals.length > 0
        ? edition.deals
        : hydrated.deals,
    topNews: preferHydrated
      ? hydrated.topNews && hydrated.topNews.length > 0
        ? hydrated.topNews
        : edition.topNews
      : edition.topNews && edition.topNews.length > 0
        ? edition.topNews
        : hydrated.topNews,
    monthlyCharts: preferHydrated
      ? hydrated.monthlyCharts && hydrated.monthlyCharts.length > 0
        ? hydrated.monthlyCharts
        : edition.monthlyCharts
      : edition.monthlyCharts && edition.monthlyCharts.length > 0
        ? edition.monthlyCharts
        : hydrated.monthlyCharts,
    monthlyDashboard: preferHydrated
      ? (hydrated.monthlyDashboard ?? edition.monthlyDashboard)
      : (edition.monthlyDashboard ?? hydrated.monthlyDashboard),
    taxClinic: preferHydrated
      ? (hydrated.taxClinic ?? edition.taxClinic)
      : (edition.taxClinic ?? hydrated.taxClinic),
    issueSerialNumber: preferHydrated
      ? (hydrated.issueSerialNumber ?? edition.issueSerialNumber)
      : (edition.issueSerialNumber ?? hydrated.issueSerialNumber),
  };
}

interface ActiveSubscribersQueryChain
  extends PromiseLike<{ data: unknown; error: DbErr }> {
  select: (cols: string) => ActiveSubscribersQueryChain;
  in: (col: string, vals: string[]) => ActiveSubscribersQueryChain;
  eq: (col: string, val: string) => ActiveSubscribersQueryChain;
  order?: (col: string, opts: { ascending: boolean }) => ActiveSubscribersQueryChain;
  range?: (from: number, to: number) => ActiveSubscribersQueryChain;
}

function isMissingColumnDbError(e: DbErr): boolean {
  if (!e) return false;
  if (e.code === '42703' || e.code === 'PGRST204') return true;
  return /column .* does not exist|could not find the '.*' column|schema cache/i.test(
    e.message ?? '',
  );
}

/** 활성 구독자 조회 (500건 페이지네이션으로 PostgREST 1,000행 상한 우회). 에러는 삼키지 않고 throw. */
export async function loadActiveSubscribers(supabase: MagazineDbClient, brokerKeys: string[]): Promise<SubscriberRow[]> {
  const PAGE_SIZE = 500;
  const allRows: SubscriberRow[] = [];
  let offset = 0;
  let activeCols = SUBSCRIBER_COLUMNS;

  const runPageQuery = async (cols: string) => {
    const table = supabase.from('magazine_subscribers') as unknown as ActiveSubscribersQueryChain;
    let q = table.select(cols).in('broker_id', brokerKeys).eq('status', 'active');
    const supportsRange = typeof q?.range === 'function';
    if (typeof q?.order === 'function') {
      q = q.order('id', { ascending: true });
    }
    if (supportsRange && typeof q.range === 'function') {
      q = q.range(offset, offset + PAGE_SIZE - 1);
    }
    const res = await q;
    return { res, supportsRange };
  };

  while (true) {
    let { res, supportsRange } = await runPageQuery(activeCols);
    if (res.error && activeCols === SUBSCRIBER_COLUMNS && isMissingColumnDbError(res.error)) {
      activeCols = SUBSCRIBER_COLUMNS_PRECUTOVER;
      ({ res, supportsRange } = await runPageQuery(activeCols));
    }

    const { data, error } = res;
    if (error) {
      const e = error as { code?: string; message?: string };
      if (e.code === '42703' || e.code === 'PGRST204') {
        throw new Error(`구독자 조회 실패: 동의 컬럼이 없습니다(마이그레이션 20261004000006 미적용 가능). ${errMessage(e)}`);
      }
      throw new Error(`구독자 조회 실패: ${errMessage(e)}`);
    }

    const page = (data ?? []) as SubscriberRow[];
    allRows.push(...page);
    if (!supportsRange || page.length < PAGE_SIZE) {
      break;
    }
    offset += PAGE_SIZE;
  }

  return allRows;
}

/**
 * DC-9 타깃 세그먼트. 기존 데이터의 segment 기본값 'investor'는 매수 성향(buyer)으로 취급한다.
 * 알 수 없는 segment 값은 'all' 대상에서만 포함된다.
 */
export function segmentMatches(target: TargetSegment | undefined, segment: string | null | undefined): boolean {
  if (!target || target === 'all') return true;
  if (target === 'seller') return segment === 'seller';
  return segment === 'buyer' || segment === 'investor';
}

export function resolveBaseUrl(): string {
  return (process.env.APP_BASE_URL ?? '').trim().replace(/\/+$/, '');
}

/**
 * WP-7.3B P2-1: 이메일/알림톡 링크가 **특정 에디션**을 가리키도록 `?edition=<uuid>`를 붙인다.
 * 같은 날짜에 여러 에디션(주간·속보·정정 재발행)이 있어도 수신자는 발송된 그 호를 본다
 * (publish/route.ts 의 publicUrl 및 공개 뷰어 `findIssueForDate(…, editionId)` 와 같은 규약).
 * uuid 가 아닌 id 는 붙이지 않는다(레거시 호환). 기존 `?target=` 은 보존한다.
 */
export function buildEditionUrl(
  baseUrl: string,
  brokerSlug: string,
  issueDate: string,
  opts: { editionId?: string | null; target?: string | null } = {},
): string {
  const qs = new URLSearchParams();
  if (opts.editionId && isUuid(opts.editionId)) qs.set('edition', opts.editionId);
  if (opts.target && opts.target !== 'all') qs.set('target', opts.target);
  const query = qs.toString();
  return `${baseUrl}/magazine/${brokerSlug}/${issueDate}${query ? `?${query}` : ''}`;
}

export interface PlannedTarget {
  sub: SubscriberRow;
  channel: GateChannel;
}

export interface Tally {
  /** 판정 대상 고유 구독자(사람) 수 */
  subscriberCount: number;
  total: number;
  /** 실제 provider 발송 성공(dry-run은 0) */
  sent: number;
  failed: number;
  /** dry-run으로 원장에 기록된 건수 */
  recorded: number;
  blocked: Record<string, number>;
  email: { sent: number; failed: number; recorded: number };
  kakao: { sent: number; failed: number; recorded: number };
}

export function emptyTally(): Tally {
  return {
    subscriberCount: 0,
    total: 0,
    sent: 0,
    failed: 0,
    recorded: 0,
    blocked: {},
    email: { sent: 0, failed: 0, recorded: 0 },
    kakao: { sent: 0, failed: 0, recorded: 0 },
  };
}

export function addBlocked(t: Tally, reason: GateBlockReason | string, n = 1): void {
  t.blocked[reason] = (t.blocked[reason] ?? 0) + n;
}

/**
 * 구독자 → (구독자, 채널) 타깃 확장.
 * - 채널 설정이 없거나 인식 불가인 구독자는 CHANNEL_NOT_CONSENTED 1건으로 집계
 * - 카카오는 유료 티어만(allowKakao=false면 CHANNEL_NOT_AVAILABLE)
 */
export function planTargets(subs: SubscriberRow[], opts: { allowKakao: boolean }, tally: Tally): PlannedTarget[] {
  const out: PlannedTarget[] = [];
  const seen = new Set<string>();
  const distinctSubKeys = new Set<string>();
  for (const sub of subs) {
    distinctSubKeys.add(sub.id || `${sub.subscriber_email || ''}|${sub.subscriber_phone || ''}`);
    const ch = sub.channel;
    const wantsEmail = ch === 'email' || ch === 'both';
    const wantsKakao = ch === 'kakao' || ch === 'both';
    if (!wantsEmail && !wantsKakao) {
      tally.total += 1;
      addBlocked(tally, 'CHANNEL_NOT_CONSENTED');
      continue;
    }
    if (wantsEmail) {
      const emailNorm = normalizeRecipient(sub.subscriber_email);
      const emailKey = emailNorm ? `email:${emailNorm}` : `sub:${sub.id}:email`;
      if (!seen.has(emailKey)) {
        seen.add(emailKey);
        out.push({ sub, channel: 'email' });
      }
    }
    if (wantsKakao) {
      if (opts.allowKakao) {
        const phoneNorm = normalizeRecipient(sub.subscriber_phone);
        const phoneKey = phoneNorm ? `kakao:${phoneNorm}` : `sub:${sub.id}:kakao`;
        if (!seen.has(phoneKey)) {
          seen.add(phoneKey);
          out.push({ sub, channel: 'kakao' });
        }
      } else {
        tally.total += 1;
        addBlocked(tally, 'CHANNEL_NOT_AVAILABLE');
      }
    }
  }
  tally.subscriberCount = distinctSubKeys.size;
  return out;
}

export interface RunContext {
  supabase: MagazineDbClient;
  broker: BrokerIdentity;
  kind: GateKind;
  editionKey: string;
  editionId: string | null;
  baseUrl: string;
  edition: MagazineEmailInput['edition'];
  kakaoTemplateId: string;
  gateDeps?: GateDeps;
  segmentInsertsBySubId?: ReadonlyMap<string, string>;
}

/**
 * 구독자 개인 링크에 `sid`(서명 토큰)를 병합한다. 기존 쿼리(`?target=` 등)는 보존.
 * MAGAZINE_SID_SECRET이 없거나 발급이 실패하면 sid 없이 익명 링크를 그대로 돌려준다(정직한 degrade).
 */
export function appendSid(url: string, subscriberId: string, brokerKey: string): string {
  try {
    const sid = issueSidToken({ subscriberId, brokerKey });
    const u = new URL(url);
    u.searchParams.set('sid', sid);
    return u.toString();
  } catch {
    return url;
  }
}

export function renderFor(ctx: RunContext, t: PlannedTarget, unsubscribeUrl: string): GateRendered {
  const personalizedInsert = ctx.segmentInsertsBySubId?.get(t.sub.id);
  const subProfile =
    (t.sub as SubscriberRow).interest_profile &&
    typeof (t.sub as SubscriberRow).interest_profile === 'object' &&
    !Array.isArray((t.sub as SubscriberRow).interest_profile)
      ? ((t.sub as SubscriberRow).interest_profile as Record<string, unknown>)
      : null;
  const emailFontScale = subProfile?.fontScale === 'xlarge' ? ('xlarge' as const) : undefined;
  const base: MagazineEmailInput = {
    brokerName: ctx.broker.senderName ?? '',
    officeName: ctx.broker.officeName ?? undefined,
    brokerContact: ctx.broker.senderContact ?? undefined,
    senderAddress: ctx.broker.senderAddress ?? undefined,
    senderEmail: ctx.broker.senderEmail ?? undefined,
    officeRegNumber: ctx.broker.officeRegNumber ?? undefined,
    representativeName: ctx.broker.representativeName ?? undefined,
    subscriberName: t.sub.subscriber_name ?? undefined,
    ...(t.sub.marketing_consent_at ? { consentDate: t.sub.marketing_consent_at } : {}),
    ...(personalizedInsert ? { personalizedInsert } : {}),
    ...(emailFontScale ? { fontScale: emailFontScale } : {}),
    edition: { ...ctx.edition, url: appendSid(ctx.edition.url, t.sub.id, ctx.broker.slug) },
    unsubscribeUrl,
    isAd: true as const,
  };

  // v11.5 Unified dispatch branch when artifact is attached and flag is enabled
  const maybeV115Artifact = (ctx.edition as unknown as { v115Artifact?: EditionArtifactV115 | null }).v115Artifact ?? null;
  if (isV11NewsroomEnabled() && maybeV115Artifact?.schemaVersion === 'cre-edition/11.5') {
    const editionUrl = appendSid(ctx.edition.url, t.sub.id, ctx.broker.slug);
    const deliveryMeta = {
      advertising: true,
      permissionRef: t.sub.marketing_consent_at ?? 'verified-consent',
      sender: ctx.broker.senderName ?? '',
      optOutUrl: unsubscribeUrl,
      consented: true,
      unsubscribed: false,
    };
    if (t.channel === 'email') {
      const html = renderStaticEmailHtmlV115(
        { ...maybeV115Artifact, channel: 'email', delivery: deliveryMeta },
        { fontScale: emailFontScale === 'xlarge' ? 'xlarge' : 'normal', webViewUrl: editionUrl },
      );
      const subject = `(광고) ${maybeV115Artifact.draft.cover.title.text}`;
      const text = `${subject}\n${maybeV115Artifact.draft.briefing.map((b) => `• ${b.text}`).join('\n')}\n\n자세히 보기: ${editionUrl}\n수신거부: ${unsubscribeUrl}`;
      return {
        subject,
        body: html.includes('(광고)') ? html : `<!-- (광고) -->${html}`,
        text,
        headers: buildListUnsubscribeHeaders(unsubscribeUrl) as Record<string, string>,
        hasUnsubscribeLink: html.includes(unsubscribeUrl) || text.includes(unsubscribeUrl),
        hasAdLabel: subject.includes('(광고)'),
        senderName: ctx.broker.senderName,
        senderContact: ctx.broker.senderContact,
      };
    }
    const kakaoText = `(광고) ${renderKakaoL1TeaserV115({ ...maybeV115Artifact, channel: 'kakao', delivery: deliveryMeta }, editionUrl)}\n수신거부: ${unsubscribeUrl}`;
    return {
      body: kakaoText,
      hasUnsubscribeLink: kakaoText.includes(unsubscribeUrl),
      hasAdLabel: kakaoText.includes('(광고)'),
      senderName: ctx.broker.senderName,
      senderContact: ctx.broker.senderContact,
      kakao: { templateId: ctx.kakaoTemplateId, variables: {} },
    };
  }

  if (t.channel === 'email') {
    const r = renderMagazineEmail(base);
    return {
      subject: r.subject,
      body: r.html,
      text: r.text,
      headers: buildListUnsubscribeHeaders(unsubscribeUrl) as Record<string, string>,
      hasUnsubscribeLink: r.hasUnsubscribeLink,
      hasAdLabel: r.hasAdLabel,
      senderName: ctx.broker.senderName,
      senderContact: ctx.broker.senderContact,
    };
  }
  const k = renderMagazineKakaoText(base);
  return {
    body: k.text,
    hasUnsubscribeLink: k.hasUnsubscribeLink,
    hasAdLabel: k.hasAdLabel,
    senderName: ctx.broker.senderName,
    senderContact: ctx.broker.senderContact,
    kakao: { templateId: ctx.kakaoTemplateId, variables: {} },
  };
}

async function runOne(
  ctx: RunContext,
  t: PlannedTarget,
  dailyCap: number | undefined,
  tally: Tally,
  opts?: RunTargetsOptions,
): Promise<void> {
  tally.total += 1;
  const bucket = t.channel === 'email' ? tally.email : tally.kakao;

  // 발신자 정보가 없으면 렌더·원장 없이 차단(가짜 발신자명 금지)
  if (!ctx.broker.senderName?.trim() || !ctx.broker.senderContact?.trim()) {
    addBlocked(tally, 'MISSING_SENDER');
    return;
  }
  // 해지 링크: APP_BASE_URL·UNSUBSCRIBE_SECRET이 없으면 발송 불가
  let unsubscribeUrl: string;
  try {
    if (!ctx.baseUrl) throw new Error('APP_BASE_URL is empty');
    const token = issueUnsubToken({ subscriberId: t.sub.id, brokerId: ctx.broker.userId ?? ctx.broker.slug });
    unsubscribeUrl = buildUnsubscribeUrl(ctx.baseUrl, token);
  } catch (e) {
    log.warn('unsubscribe link unavailable', { error: e instanceof Error ? e.message : String(e) });
    addBlocked(tally, 'MISSING_UNSUB_LINK');
    return;
  }

  let rendered: GateRendered;
  try {
    rendered = renderFor(ctx, t, unsubscribeUrl);
  } catch (e) {
    log.error('magazine render failed', { channel: t.channel, error: e instanceof Error ? e.message : String(e) });
    tally.failed += 1;
    bucket.failed += 1;
    return;
  }

  // Key sendGate idempotency on recipient_hash (preventing duplicate sends across slug and user_id rows)
  const contact = t.channel === 'email' ? t.sub.subscriber_email : t.sub.subscriber_phone;
  const normalized = normalizeRecipient(contact);
  const recipientHash = normalized ? hashRecipient(normalized) : '';
  const idempotencyKey = recipientHash
    ? buildIdempotencyKey(ctx.editionKey, recipientHash, t.channel)
    : undefined;

  const maxRetries = opts?.maxRetries ?? BATCH_429_MAX_RETRIES;
  const retryBaseDelayMs = opts?.retryBaseDelayMs ?? BATCH_429_BASE_DELAY_MS;

  const resolvedCadence =
    ctx.edition.cadence || (ctx.kind === 'flash' ? 'special' : 'weekly');

  let res = await sendGate(
    {
      subscriber: t.sub,
      channel: t.channel,
      editionId: ctx.editionId,
      editionKey: ctx.editionKey,
      idempotencyKey,
      brokerId: ctx.broker.slug,
      brokerUserId: ctx.broker.userId,
      kind: ctx.kind,
      cadence: resolvedCadence,
      rendered,
      dailyCap,
    },
    { supabase: ctx.supabase, ...ctx.gateDeps },
  );

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    if (res.ok || !(res.failed || res.blocked === 'PROVIDER_FAILED') || !isRateLimitErrorDetail(res.detail)) {
      break;
    }

    // Reopen transient 429 dispatch ledger row from 'failed' -> 'blocked' so sendGate reclaims it cleanly
    if (idempotencyKey) {
      try {
        await ctx.supabase
          .from('magazine_dispatch_logs')
          .update({ status: 'blocked', blocked_reason: 'RATE_LIMITED_RETRY' })
          .eq('idempotency_key', idempotencyKey)
          .eq('status', 'failed');
      } catch (reclaimErr) {
        log.warn('Failed to reopen dispatch ledger row for 429 retry', {
          error: reclaimErr instanceof Error ? reclaimErr.message : String(reclaimErr),
        });
      }
    }

    const waitMs = retryBaseDelayMs * Math.pow(2, attempt);
    log.warn('Rate-limit (429) detected in send-batch, retrying after backoff', {
      channel: t.channel,
      attempt: attempt + 1,
      waitMs,
    });
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }

    res = await sendGate(
      {
        subscriber: t.sub,
        channel: t.channel,
        editionId: ctx.editionId,
        editionKey: ctx.editionKey,
        idempotencyKey,
        brokerId: ctx.broker.slug,
        brokerUserId: ctx.broker.userId,
        kind: ctx.kind,
        cadence: resolvedCadence,
        rendered,
        dailyCap,
      },
      { supabase: ctx.supabase, ...ctx.gateDeps },
    );
  }

  if (res.ok) {
    if (res.dryRun) {
      tally.recorded += 1;
      bucket.recorded += 1;
    } else {
      tally.sent += 1;
      bucket.sent += 1;
    }
    return;
  }
  if (res.failed || res.blocked === 'PROVIDER_FAILED') {
    tally.failed += 1;
    bucket.failed += 1;
    return;
  }
  addBlocked(tally, res.blocked);
}

/** 타깃을 BATCH_CONCURRENCY씩 페이싱 처리하고 집계한다(Resend >2 req/s 플랜 제한 보호). 예외는 failed로 센다. */
export async function runTargets(
  ctx: RunContext,
  targets: PlannedTarget[],
  tally: Tally,
  opts?: RunTargetsOptions,
): Promise<void> {
  // 속보(flash / special)는 당일 추가 배포가 차단되지 않도록 dailyCap을 생략(undefined), 일반 배포는 당일 재발송/정정 허용을 위해 targets.length * 3
  const dailyCap = ctx.kind === 'flash' ? undefined : targets.length * 3;
  const concurrency = Math.max(1, Math.min(4, opts?.concurrency ?? BATCH_CONCURRENCY));
  const paceMs = Math.max(0, opts?.paceMs ?? BATCH_PACE_MS);

  // 발송 직전 억제 목록(email_suppressions) + 당일 KST 기발송 원장(R-CAD-05) 일괄 조회
  const brokerKeysForLedger = [ctx.broker.slug, ctx.broker.userId].filter((k): k is string => Boolean(k));
  const [suppressedHashes, sentTodaySubIds] = await Promise.all([
    loadSuppressedEmailHashesForBroker(ctx.supabase, ctx.broker.userId),
    ctx.kind === 'flash'
      ? Promise.resolve(new Set<string>())
      : loadSentTodaySubscriberIds(ctx.supabase, brokerKeysForLedger, ctx.gateDeps?.now ?? new Date(), ctx.editionId),
  ]);
  const resolvedTargets = targets.map((t) => {
    const preferredCadence =
      t.sub.preferred_cadence ?? extractPreferredCadenceFromProfile(t.sub.interest_profile);
    const isSuppressed =
      t.channel === 'email' &&
      suppressedHashes.size > 0 &&
      (() => {
        const h = hashEmailForSuppression(t.sub.subscriber_email || '');
        return Boolean(h && suppressedHashes.has(h));
      })();
    const alreadySentToday = t.sub.sent_today_kst === true || sentTodaySubIds.has(t.sub.id);
    if (!preferredCadence && !isSuppressed && !alreadySentToday) return t;
    return {
      ...t,
      sub: {
        ...t.sub,
        ...(preferredCadence ? { preferred_cadence: preferredCadence } : {}),
        ...(isSuppressed ? { suppressed: true } : {}),
        ...(alreadySentToday ? { sent_today_kst: true } : {}),
      },
    };
  });

  // 에디션 본문 섹션(fieldNote / 마스킹된 매물 / 주요 뉴스 / 월간 차트·대시보드 / 발행주기) 배치당 1회 하이드레이션 (P1-3)
  let effectiveCtx = ctx;
  const needsMonthlyHydration =
    (ctx.edition.cadence ?? '').toLowerCase() === 'monthly' &&
    !(ctx.edition.monthlyCharts && ctx.edition.monthlyCharts.length > 0);
  const needsEditionHydration =
    resolvedTargets.length > 0 &&
    Boolean(ctx.editionId) &&
    ((!ctx.edition.fieldNote &&
      !(ctx.edition.deals && ctx.edition.deals.length > 0) &&
      !(ctx.edition.topNews && ctx.edition.topNews.length > 0)) ||
      needsMonthlyHydration);
  if (needsEditionHydration) {
    const hydrated = await hydrateEditionForOutboundEmail(ctx.supabase, ctx.editionId);
    effectiveCtx = {
      ...ctx,
      edition: mergeHydratedEdition(ctx.edition, hydrated),
    };
  }

  // WP-P1-3: 고유 세그먼트 단위로만 개인화 인서트 사전 워밍업 (구독자 N명이어도 O(고유 세그먼트) 호출 고정)
  if (
    isPersonalizedInsertEnabled() &&
    resolvedTargets.some((t) => t.channel === 'email') &&
    effectiveCtx.edition.topNews &&
    effectiveCtx.edition.topNews.length > 0
  ) {
    const newsForInsert = effectiveCtx.edition.topNews
      .map((n) => ({ title: n.title ?? '', source: n.source }))
      .filter((n) => n.title.trim().length > 0);

    if (newsForInsert.length > 0) {
      const uniqueSegments = new Map<string, ReturnType<typeof extractSubscriberInterestTags>>();
      const subSegmentKeys = new Map<string, string>();

      for (const t of resolvedTargets) {
        if (t.channel !== 'email') continue;
        const subRow = t.sub as SubscriberRow;
        const tags = extractSubscriberInterestTags(subRow.interest_profile);
        if (!tags) continue;
        const segKey = buildSegmentCacheKey(effectiveCtx.editionKey, tags);
        if (!segKey) continue;
        subSegmentKeys.set(t.sub.id, segKey);
        if (!uniqueSegments.has(segKey)) {
          uniqueSegments.set(segKey, tags);
        }
      }

      if (uniqueSegments.size > 0) {
        const segmentResults = new Map<string, string>();
        for (const [segKey, tags] of uniqueSegments.entries()) {
          if (!tags) continue;
          const insight = await generatePersonalizedInsert(
            tags,
            {
              theme_title: effectiveCtx.edition.title,
              ai_briefing: effectiveCtx.edition.headline,
            },
            newsForInsert,
          );
          if (insight.trim()) {
            segmentResults.set(segKey, insight.trim());
          }
        }

        if (segmentResults.size > 0) {
          const bySub = new Map<string, string>();
          for (const [subId, segKey] of subSegmentKeys.entries()) {
            const val = segmentResults.get(segKey);
            if (val) bySub.set(subId, val);
          }
          effectiveCtx = { ...effectiveCtx, segmentInsertsBySubId: bySub };
        }
      }
    }
  }

  // S-E2 Resend Batch API 병합기: 실발송 + 기본 sendEmail 사용 + 2건 이상 이메일일 때 25건 동시 sendGate → 1회 /emails/batch 호출
  const emailTargetCount = resolvedTargets.filter((t) => t.channel === 'email').length;
  const useResendBatch =
    effectiveCtx.gateDeps?.dryRun !== true &&
    !effectiveCtx.gateDeps?.sendEmail &&
    opts?.concurrency === undefined &&
    emailTargetCount >= 2 &&
    process.env.MAGAZINE_RESEND_BATCH_ENABLED !== '0' &&
    Boolean(process.env.RESEND_API_KEY);
  const batchCoalescer = useResendBatch
    ? createResendBatchCoalescer({ maxBatchSize: 50, flushDelayMs: 25 })
    : null;
  if (batchCoalescer) {
    effectiveCtx = {
      ...effectiveCtx,
      gateDeps: { ...(effectiveCtx.gateDeps ?? {}), sendEmail: batchCoalescer.send },
    };
  }
  const effectiveConcurrency = batchCoalescer ? 25 : concurrency;

  for (let i = 0; i < resolvedTargets.length; i += effectiveConcurrency) {
    const batch = resolvedTargets.slice(i, i + effectiveConcurrency);
    const results = await Promise.allSettled(batch.map((t) => runOne(effectiveCtx, t, dailyCap, tally, opts)));
    if (batchCoalescer) await batchCoalescer.flush();
    results.forEach((r, idx) => {
      if (r.status === 'rejected') {
        log.error('send target threw', { error: r.reason instanceof Error ? r.reason.message : String(r.reason) });
        tally.failed += 1;
        (batch[idx].channel === 'email' ? tally.email : tally.kakao).failed += 1;
      }
    });
    if (!batchCoalescer && paceMs > 0 && i + effectiveConcurrency < resolvedTargets.length) {
      await new Promise((resolve) => setTimeout(resolve, paceMs));
    }
  }
}
