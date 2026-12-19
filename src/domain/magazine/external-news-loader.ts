/**
 * @file src/domain/magazine/external-news-loader.ts
 * @description 순수 도메인 계층 뉴스 풀 로더 (Rule 12: createServiceClient 직접 의존 금지, MagazineDbClient 포트 주입).
 *
 * 고도화 (Collector Cadence Overhaul):
 *  - 기존 평면 `LIMIT 35` 조회로 인한 권역 기아(6개 권역 0건) 및 절단 제목 혼입을 해소한다.
 *  - `loadStratifiedExternalNewsPoolFromDb()`는 주기 창(daily/weekly/monthly) × 표준 8대 권역 × 5대 채널
 *    층화 추출(RPC 우선 + 무중단 TS 폴백) + 정화된 `external_reports` 브릿지 + 직전 호 사건 제외를 통합 수행한다.
 */
import {
  CURATED_CHANNEL_POOL,
  areArticlesSameEvent,
  enrichNewsPoolWithChannels,
  inferCreArticleSentiment,
  inferPublisherFromUrl,
  isArticleFreshForCadence,
  isCreRelevantArticle,
  isFactlessOrUnderSpecifiedStub,
  resolveNewsChannel,
  type MagazineCadenceKind,
  type NewsPoolItem,
  type SpecificNewsChannelId,
} from './news-channels';
import {
  detectStandardRegions,
  mapPreferredRegionsToStandardCodes,
} from '@/domain/external/collector-regions';
import {
  classifyNewsLicenseKind,
  detectCompetitorPrArticle,
  extractStructuredFactAtoms,
  type ClusterSourceEntry,
  type StructuredFactAtoms,
} from './fact-atoms';
import {
  evaluateArticleFactCard,
  isCleanCreResearchReport,
  isTruncatedHeadline,
  normalizePublisherSource,
} from '@/domain/external/fact-card-extractor';
import { buildPublicDataCreStories } from './public-data-stories';
import type { MagazineDbClient } from './types';
import type { SupabaseClient } from '@supabase/supabase-js';

const CURATED_IDS = new Set(CURATED_CHANNEL_POOL.map((c) => c.id));

export function isNonCuratedLiveArticle(item: Partial<NewsPoolItem> | null | undefined): boolean {
  if (!item || typeof item.title !== 'string' || !item.title.trim()) return false;
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  if (id && (CURATED_IDS.has(id) || /^curated-/i.test(id))) return false;
  return true;
}

export interface StratifiedNewsPoolOptions {
  cadence?: MagazineCadenceKind;
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  excludeEventClusterIds?: readonly string[];
  /** 정화된 `external_reports` 리서치 리포트를 주간/월간 풀에 합류할지 여부 (기본 true) */
  includeResearchReports?: boolean;
  /** 공공데이터 오리지널 스토리(`market_macro_series` R-ONE/BOK/SEMAS) 자동 합류 여부 (기본 true) */
  includePublicDataStories?: boolean;
  /** 공공데이터 스토리 맞춤화용 독자 역할 */
  audienceRole?: 'buyer' | 'owner';
  /** 최소 정형 팩트 완성도 점수 (기본 40) */
  minCompletenessScore?: number;
  limit?: number;
}

function cadenceWindowDays(cadence?: MagazineCadenceKind): number {
  if (cadence === 'daily') return 7;
  if (cadence === 'weekly') return 14;
  return 35;
}

function cleanRowSummary(rawSummary: string): string {
  return (
    rawSummary
      .split('|')[0]
      ?.replace(/(?:핵심\s*팩트|브로커\s*임플리케이션|추천\s*액션)\s*[:：]\s*/gi, '')
      .replace(/\s+/g, ' ')
      .trim() ?? ''
  );
}

export function mapDbRowToNewsPoolItem(row: Record<string, unknown>): NewsPoolItem | null {
  const title =
    typeof row.title === 'string' ? row.title.replace(/^\[BigKinds\]\s*/i, '').trim() : '';
  if (!title || isTruncatedHeadline(title)) return null;

  const rawSummary =
    typeof row.summary === 'string' && row.summary.trim()
      ? row.summary.trim()
      : typeof row.content === 'string'
        ? row.content.trim()
        : '';
  // 구버전 3단 파이프(|) 요약은 '2,742.5㎡ -> 5㎡' 등 수치 절단·왜곡 이력이 있어 제외한다
  if (rawSummary.includes(' | ') || /\|\s*(?:지구단위계획|매각\s*조건|브로커\s*임플리케이션|추천\s*액션)/.test(rawSummary)) {
    return null;
  }
  const cleanSummary = cleanRowSummary(rawSummary);
  const rawUrl = typeof row.url === 'string' ? row.url : undefined;

  if (
    row.is_competitor_pr === true ||
    detectCompetitorPrArticle({ title, summary: cleanSummary, source: typeof row.source === 'string' ? row.source : undefined })
  ) {
    return null;
  }

  const isOfficialReleaseUrl = Boolean(rawUrl && /\.(go\.kr|or\.kr)(\/|$)/i.test(rawUrl));
  if (
    !isCreRelevantArticle({ title, summary: cleanSummary, topic: String(row.topic ?? ''), url: rawUrl }) ||
    (!isOfficialReleaseUrl && isFactlessOrUnderSpecifiedStub(title, cleanSummary))
  ) {
    return null;
  }

  const rawSource = typeof row.source === 'string' ? row.source.trim() : '';
  const isAnonSource =
    !rawSource ||
    /^(?:네이버뉴스|구글뉴스|경제·업계\s*보도|업계\s*보도|언론\s*보도|뉴스)$/i.test(rawSource);
  const rawResolvedSource = isAnonSource
    ? inferPublisherFromUrl(rawUrl) || rawSource || undefined
    : rawSource;
  const resolvedSource = normalizePublisherSource({
    source: rawResolvedSource,
    url: rawUrl,
    title,
    summary: cleanSummary,
  });

  const publishedAt =
    typeof row.published_at === 'string' && row.published_at.trim()
      ? row.published_at.trim()
      : typeof row.created_at === 'string' && row.created_at.trim()
        ? row.created_at.trim()
        : undefined;

  const summary =
    cleanSummary || (typeof row.content === 'string' ? String(row.content).slice(0, 220) : '');

  const card = evaluateArticleFactCard({
    title,
    summary,
    content: typeof row.content === 'string' ? row.content : undefined,
    source: resolvedSource,
    url: rawUrl,
    topic: typeof row.topic === 'string' ? row.topic : undefined,
    channel: typeof row.channel === 'string' ? row.channel : undefined,
    publishedAt,
  });

  const licenseKind = classifyNewsLicenseKind({
    source: resolvedSource,
    url: rawUrl,
    title,
    summary,
    sourceTier: typeof row.source_tier === 'string' ? row.source_tier : card.sourceTier,
    explicitLicenseKind: typeof row.license_kind === 'string' ? row.license_kind : undefined,
  });
  if (licenseKind === 'kogl_type4_restricted') {
    return null;
  }

  const dbFactAtoms =
    row.fact_atoms &&
    typeof row.fact_atoms === 'object' &&
    (row.fact_atoms as Record<string, unknown>).version === 1
      ? (row.fact_atoms as StructuredFactAtoms)
      : card.factAtoms;

  const dbClusterSources: ClusterSourceEntry[] = Array.isArray(row.cluster_sources)
    ? (row.cluster_sources as ClusterSourceEntry[]).filter((s) => s && typeof s.source === 'string')
    : [];
  const clusterSources: ClusterSourceEntry[] =
    dbClusterSources.length > 0
      ? dbClusterSources
      : [
          {
            source: resolvedSource || '언론 보도',
            url: rawUrl || '',
            publishedAt: publishedAt ?? null,
            licenseKind,
          },
        ];

  const dbRegions = Array.isArray(row.regions)
    ? (row.regions as unknown[]).filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    : [];
  const titleSpecificRegions = detectStandardRegions(title).filter((r) => r !== 'all');
  const cardSpecificRegions = card.regions.filter((r) => r !== 'all');
  // 제목에 명시적 권역(예: '논현동' -> gbd)이 있으면 본문 노선명('신분당선' 등)으로 인한 레거시 다중 DB 태깅 오염을 원천 차단한다
  const mergedRegions =
    titleSpecificRegions.length > 0
      ? Array.from(new Set(titleSpecificRegions))
      : cardSpecificRegions.length > 0
        ? Array.from(new Set(cardSpecificRegions))
        : Array.from(new Set(dbRegions.filter((r) => r !== 'all')));

  const completenessScore =
    typeof row.completeness_score === 'number' && Number.isFinite(row.completeness_score)
      ? row.completeness_score
      : card.completenessScore;

  const sourceTier =
    row.source_tier === 'official_kogl1' ||
    row.source_tier === 'research_house' ||
    row.source_tier === 'media_meta'
      ? row.source_tier
      : card.sourceTier;

  const eventClusterId =
    typeof row.event_cluster_id === 'string' && row.event_cluster_id.trim()
      ? row.event_cluster_id.trim()
      : card.eventClusterId;

  const coverageCount =
    typeof row.coverage_count === 'number' && Number.isFinite(row.coverage_count)
      ? Math.max(row.coverage_count, clusterSources.length)
      : Math.max(1, clusterSources.length);

  return {
    id: String(row.id ?? row.url ?? title),
    title,
    summary,
    source: resolvedSource,
    url: rawUrl,
    publishedAt,
    sentiment: inferCreArticleSentiment({
      title,
      summary,
      sentiment: typeof row.sentiment === 'string' ? row.sentiment : undefined,
    }),
    importance_score: typeof row.importance_score === 'number' ? row.importance_score : 7,
    topic: typeof row.topic === 'string' ? row.topic : undefined,
    channel: resolveNewsChannel({
      channel: typeof row.channel === 'string' ? row.channel : undefined,
      topic: typeof row.topic === 'string' ? row.topic : undefined,
      title,
      summary,
      source: resolvedSource,
    }),
    regions: mergedRegions.length > 0 ? mergedRegions : ['all'],
    sourceTier,
    eventClusterId,
    coverageCount,
    completenessScore,
    licenseKind,
    factAtoms: dbFactAtoms,
    clusterSources,
    isCompetitorPr: false,
  };
}

/**
 * 주기(daily/weekly/monthly) × 표준 8대 권역 × 5대 채널 층화 추출 로더.
 * 1) DB RPC `get_stratified_news_pool` 우선 시도
 * 2) RPC 미적용(마이그레이션 전) 환경에서는 최근 250건 스캔 후 TypeScript 층화 추출로 자동 폴백
 * 3) 주간/월간 호에는 정화된 `external_reports` 리서치 리포트를 `sourceTier: 'research_house'`로 합류
 */
export async function loadStratifiedExternalNewsPoolFromDb(
  db: MagazineDbClient,
  opts: StratifiedNewsPoolOptions = {},
): Promise<NewsPoolItem[]> {
  const cadence = opts.cadence ?? 'monthly';
  const windowDays = cadenceWindowDays(cadence);
  const regionCodes = mapPreferredRegionsToStandardCodes(opts.preferredRegions);
  const preferredChannels = Array.isArray(opts.preferredChannels) ? [...opts.preferredChannels] : [];
  const excludeClusters = new Set(opts.excludeEventClusterIds ?? []);
  const minCompleteness = opts.minCompletenessScore ?? 48;
  const targetLimit = Math.max(12, Math.min(120, opts.limit ?? 60));

  const collected: NewsPoolItem[] = [];
  let loadedFromRpc = false;

  // 1) DB-side stratified RPC 우선 시도
  try {
    const rpcFn = (db as unknown as {
      rpc?: (fn: string, params: Record<string, unknown>) => PromiseLike<{ data?: unknown; error?: unknown }>;
    }).rpc;
    if (typeof rpcFn === 'function') {
      const rpcRes = await rpcFn('get_stratified_news_pool', {
        p_window_days: windowDays,
        p_preferred_regions: regionCodes,
        p_preferred_channels: preferredChannels,
        p_exclude_cluster_ids: Array.from(excludeClusters),
        p_min_completeness: minCompleteness,
        p_per_channel_limit: Math.max(8, Math.ceil(targetLimit / 4)),
        p_total_limit: targetLimit,
      });
      if (!rpcRes?.error && Array.isArray(rpcRes?.data) && rpcRes.data.length > 0) {
        loadedFromRpc = true;
        for (const row of rpcRes.data as Array<Record<string, unknown>>) {
          const item = mapDbRowToNewsPoolItem(row);
          if (item) collected.push(item);
        }
      }
    }
  } catch {
    loadedFromRpc = false;
  }

  // 2) RPC 미적용/빈 결과 시 TS 층화 스캔 폴백 (최근 250건에서 권역·채널·완성도 층화 추출)
  if (!loadedFromRpc) {
    try {
      const scanLimit = Math.max(120, Math.min(300, targetLimit * 4));
      const { data, error } = await db
        .from('external_news')
        .select('id, title, summary, content, source, url, sentiment, importance_score, regions, topic, channel, published_at, created_at, event_cluster_id, coverage_count, source_tier, completeness_score, license_kind, fact_atoms, cluster_sources, is_competitor_pr')
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .order('importance_score', { ascending: false })
        .limit(scanLimit);

      if (!error && Array.isArray(data)) {
        for (const row of data as Array<Record<string, unknown>>) {
          const item = mapDbRowToNewsPoolItem(row);
          if (!item) continue;
          if (item.eventClusterId && excludeClusters.has(item.eventClusterId)) continue;
          if ((item.completenessScore ?? 50) < minCompleteness) continue;
          if (!isArticleFreshForCadence(item.publishedAt, cadence)) continue;
          collected.push(item);
        }
      }
    } catch {
      // ignore and continue to research bridge
    }
  }

  // 3) 주간/월간 호에는 정화된 CRE 리서치 리포트(`external_reports`) 합류 (가십·절단 제목 하드 차단)
  const includeReports = opts.includeResearchReports !== false && cadence !== 'daily';
  if (includeReports) {
    try {
      const { data: repRows, error: repErr } = await db
        .from('external_reports')
        .select('id, institution, title, summary, url, published_date, created_at')
        .order('published_date', { ascending: false })
        .limit(12);

      if (!repErr && Array.isArray(repRows)) {
        for (const r of repRows as Array<Record<string, unknown>>) {
          const title = typeof r.title === 'string' ? r.title.trim() : '';
          const summary = typeof r.summary === 'string' ? r.summary.trim() : '';
          const institution = typeof r.institution === 'string' ? r.institution.trim() : 'CRE 리서치';
          if (!title || !isCleanCreResearchReport({ title, summary, institution })) continue;
          const publishedAt =
            typeof r.published_date === 'string' && r.published_date.trim()
              ? `${r.published_date.trim().slice(0, 10)}T09:00:00+09:00`
              : typeof r.created_at === 'string'
                ? r.created_at
                : undefined;
          if (!isArticleFreshForCadence(publishedAt, 'monthly')) continue;
          const url = typeof r.url === 'string' ? r.url : undefined;
          const urlPub = inferPublisherFromUrl(url);
          const citesInstitution =
            institution.length >= 2 &&
            (`${title} ${summary}`.toLowerCase().includes(institution.toLowerCase()) ||
              (institution.includes('CBRE') && /CBRE/i.test(`${title} ${summary}`)) ||
              (institution.includes('Savills') && /세빌스|Savills/i.test(`${title} ${summary}`)) ||
              (institution.includes('Cushman') && /쿠시먼|Cushman/i.test(`${title} ${summary}`)) ||
              (institution.includes('JLL') && /JLL/i.test(`${title} ${summary}`)));
          const resolvedReportSource = citesInstitution ? institution : urlPub || institution;
          const card = evaluateArticleFactCard({
            title,
            summary: summary || title,
            source: resolvedReportSource,
            url,
            topic: 'market_trend',
            publishedAt,
          });
          if (card.eventClusterId && excludeClusters.has(card.eventClusterId)) continue;
          if (card.licenseKind === 'kogl_type4_restricted' || card.isCompetitorPr) continue;
          collected.push({
            id: `report-${String(r.id ?? title)}`,
            title,
            summary: summary || title,
            source: resolvedReportSource,
            url,
            publishedAt,
            sentiment: inferCreArticleSentiment({ title, summary }),
            importance_score: 9,
            topic: 'market_trend',
            channel: card.channel,
            regions: card.regions,
            sourceTier: 'research_house',
            licenseKind: card.licenseKind,
            factAtoms: card.factAtoms,
            isCompetitorPr: false,
            eventClusterId: card.eventClusterId,
            coverageCount: 2,
            completenessScore: Math.max(70, card.completenessScore),
          });
        }
      }
    } catch {
      // external_reports 테이블 접근 실패 시 뉴스 풀만으로 진행
    }
  }

  // 3-A) 저작권 100% 프리 자체 공공데이터 오리지널 스토리(`market_macro_series`) 자동 합류
  if (opts.includePublicDataStories !== false) {
    try {
      const publicStories = await buildPublicDataCreStories(db as unknown as SupabaseClient, {
        preferredRegions: opts.preferredRegions,
        includeAllMajorRegions: (opts.preferredRegions?.length ?? 0) >= 3,
        audienceRole: opts.audienceRole ?? 'buyer',
        cadence,
      });
      for (const story of publicStories) {
        if (story.eventClusterId && excludeClusters.has(story.eventClusterId)) continue;
        collected.push(story);
      }
    } catch {
      // market_macro_series 미적용/테스트 모의 DB에서는 안전 생략
    }
  }

  if (collected.length === 0) return [];

  // 3-B) 수도권·서울 특화 구독 권역 설정 시 비수도권 지방 단신·분양 기사 제외
  const NON_CAPITAL_LOCAL_RE =
    /(?:^|[\s,·‘“'"(\[])(?:대전|대구|부산|울산|광주광역시|강원|천안|청주|창원|전주|포항|구미|세종시|제주)(?:[\s,·’”'")\]에의서]|원도심|상업|빌딩|선화동|센텀)/;
  const CAPITAL_ANCHOR_RE = /서울|수도권|전국|강남|서초|송파|성수|성동|마포|용산|여의도|영등포|종로|중구|분당|판교/;
  const regionFiltered =
    regionCodes.length > 0
      ? collected.filter((item) => {
          const text = `${item.title} ${item.summary ?? ''}`;
          if (NON_CAPITAL_LOCAL_RE.test(text) && !CAPITAL_ANCHOR_RE.test(text)) {
            return false;
          }
          return true;
        })
      : collected;

  // 4) 동일 사건 + 동일 권역/동일 가격조정 주제 중복 제거(다중보도 합산) + 권역 우선·출처등급·채널 균형 층화 선별
  const extractTopicBucketKey = (item: NewsPoolItem): string | null => {
    const txt = `${item.title} ${item.summary ?? ''}`;
    const regKey = (item.regions ?? []).find((r) => r !== 'all') ?? '';
    if (regKey && /(?:매매가|빌딩값|빌딩\s*가격|거래가).*(?:하락|뚝|급락)/.test(txt)) {
      return `${regKey}:price_drop`;
    }
    return null;
  };
  const deduped: NewsPoolItem[] = [];
  for (const item of regionFiltered) {
    const itemBucket = extractTopicBucketKey(item);
    const existingIdx = deduped.findIndex((prev) => {
      if (areArticlesSameEvent(prev.title, item.title)) return true;
      if (itemBucket && extractTopicBucketKey(prev) === itemBucket) return true;
      return false;
    });
    if (existingIdx >= 0) {
      const prev = deduped[existingIdx];
      const mergedClusterSources: ClusterSourceEntry[] = [];
      const seenSrcUrls = new Set<string>();
      for (const s of [...(prev.clusterSources ?? []), ...(item.clusterSources ?? [])]) {
        const k = `${s.source}:${s.url}`;
        if (!s.source || seenSrcUrls.has(k)) continue;
        seenSrcUrls.add(k);
        mergedClusterSources.push(s);
      }
      const nextCov = Math.max(
        (prev.coverageCount ?? 1) + (item.coverageCount ?? 1),
        mergedClusterSources.length,
      );
      if ((item.completenessScore ?? 0) > (prev.completenessScore ?? 0)) {
        deduped[existingIdx] = { ...item, coverageCount: nextCov, clusterSources: mergedClusterSources };
      } else {
        deduped[existingIdx] = { ...prev, coverageCount: nextCov, clusterSources: mergedClusterSources };
      }
      continue;
    }
    deduped.push(item);
  }

  const tierRank = (item: NewsPoolItem) =>
    item.licenseKind === 'gov_notice_fact' || item.licenseKind === 'public_stat_open' || item.sourceTier === 'official_kogl1'
      ? 4
      : item.sourceTier === 'research_house'
        ? 2
        : 1;
  const isRegionHit = (item: NewsPoolItem) =>
    regionCodes.length > 0 &&
    Array.isArray(item.regions) &&
    item.regions.some((r) => regionCodes.includes(r as (typeof regionCodes)[number]));

  const ranked = [...deduped].sort((a, b) => {
    const rDiff = (isRegionHit(b) ? 1 : 0) - (isRegionHit(a) ? 1 : 0);
    if (rDiff !== 0) return rDiff;
    const tDiff = tierRank(b) - tierRank(a);
    if (tDiff !== 0) return tDiff;
    const scoreA = (a.completenessScore ?? 50) + (a.coverageCount ?? 1) * 10 + (a.importance_score ?? 7) * 3;
    const scoreB = (b.completenessScore ?? 50) + (b.coverageCount ?? 1) * 10 + (b.importance_score ?? 7) * 3;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (Date.parse(b.publishedAt ?? '') || 0) - (Date.parse(a.publishedAt ?? '') || 0);
  });

  // 5대 채널별 균형 할당 (특정 채널이 전체 풀을 독식하지 않도록 보장)
  const channelsToBalance: SpecificNewsChannelId[] =
    preferredChannels.length > 0
      ? preferredChannels
      : ['real_estate', 'economy_finance', 'tax_wealth', 'commercial_trend', 'culture_lifestyle'];
  const perChannelSeed = Math.max(4, Math.floor((targetLimit * 0.65) / Math.max(1, channelsToBalance.length)));

  const stratified: NewsPoolItem[] = [];
  const usedIds = new Set<string>();
  const pushUnique = (item: NewsPoolItem) => {
    const k = String(item.id || item.url || item.title);
    if (usedIds.has(k) || stratified.length >= targetLimit) return false;
    usedIds.add(k);
    stratified.push(item);
    return true;
  };

  // (a) 설정 권역 매칭 기사 우선 확보 (최대 45% 슬롯)
  if (regionCodes.length > 0) {
    const regionCap = Math.ceil(targetLimit * 0.45);
    for (const item of ranked) {
      if (stratified.length >= regionCap) break;
      if (isRegionHit(item)) pushUnique(item);
    }
  }

  // (b) 채널별 균형 쿼터 채움
  for (const ch of channelsToBalance) {
    let added = stratified.filter((s) => s.channel === ch).length;
    for (const item of ranked) {
      if (added >= perChannelSeed || stratified.length >= targetLimit) break;
      if (item.channel !== ch) continue;
      if (pushUnique(item)) added += 1;
    }
  }

  // (c) 잔여 슬롯 채움
  for (const item of ranked) {
    if (stratified.length >= targetLimit) break;
    pushUnique(item);
  }

  return enrichNewsPoolWithChannels(stratified, false);
}

/**
 * 하위 호환용 래퍼 — 기존 호출부는 그대로 유지하되 내부적으로 절단 제목 차단 + 층화 로더를 사용한다.
 */
export async function loadRecentExternalNewsPoolFromDb(
  db: MagazineDbClient,
  limit = 35,
): Promise<NewsPoolItem[]> {
  return loadStratifiedExternalNewsPoolFromDb(db, {
    cadence: 'monthly',
    includeResearchReports: false,
    minCompletenessScore: 30,
    limit,
  });
}

export interface CadenceDigestContext {
  cadence: MagazineCadenceKind;
  regionKeys: string[];
  summaryLines: string[];
  multiSourceClusterIds: string[];
}

/**
 * v6 주기별 영속 롤업 소비기:
 * - 주간(`weekly`): `weekly_market_digests`의 권역별 14일 통건물 실거래 요약 + 경매 요약 + 다중보도 화제 사건 로드
 * - 월간(`monthly`): `monthly_market_snapshots`의 권역별 월별 실거래/금리 시계열 + 최상위 이슈 요약 로드
 */
export async function loadCadenceDigestContextFromDb(
  db: MagazineDbClient,
  opts: {
    cadence: MagazineCadenceKind;
    preferredRegions?: readonly string[];
  },
): Promise<CadenceDigestContext> {
  const regionKeys = mapPreferredRegionsToStandardCodes(opts.preferredRegions);
  const queryKeys = regionKeys.length > 0 ? Array.from(new Set([...regionKeys, 'seoul_all'])) : ['seoul_all'];
  const summaryLines: string[] = [];
  const multiSourceClusterIds: string[] = [];

  try {
    if (opts.cadence === 'weekly') {
      const { data } = await db
        .from('weekly_market_digests')
        .select('week_label, region_key, tx_summary, top_events, research_highlights, auction_summary, coverage_stats')
        .in('region_key', queryKeys)
        .order('week_label', { ascending: false })
        .limit(queryKeys.length);

      for (const row of (data ?? []) as Array<Record<string, unknown>>) {
        const rk = String(row.region_key ?? 'seoul_all');
        const tx = (row.tx_summary ?? {}) as Record<string, unknown>;
        const txCount = typeof tx.txCount14d === 'number' ? tx.txCount14d : Number(tx.tx_count_14d ?? 0);
        const txCount30d = typeof tx.txCount30d === 'number' ? tx.txCount30d : Number(tx.tx_count_30d ?? 0);
        const maxDealEok = typeof tx.maxDealPriceEok === 'number' ? tx.maxDealPriceEok : null;
        const notableDistrict = typeof tx.notableDealDistrict === 'string' && tx.notableDealDistrict ? tx.notableDealDistrict : null;
        const gfaMedRaw = tx.medianGfaPriceManwonPerPyeong ?? tx.median_gfa_price_manwon_per_pyeong;
        const gfaMed = typeof gfaMedRaw === 'number' && Number.isFinite(gfaMedRaw) && gfaMedRaw > 0 ? gfaMedRaw : null;
        if (txCount > 0) {
          summaryLines.push(
            `[국토부 14일 통건물 실거래 · ${rk}] ${txCount}건 체결${txCount30d > txCount ? ` (최근 30일 누적 ${txCount30d}건)` : ''}${gfaMed ? ` · 연면적 평당가 중앙값 ${Math.round(gfaMed).toLocaleString('ko-KR')}만 원` : ''}`,
          );
        } else if (txCount30d > 0) {
          summaryLines.push(
            `[국토부 최근 30일 누적 통건물 신고 · ${rk}] ${txCount30d}건(신고기한 30일 잠정)${gfaMed ? ` · 연면적 평당가 중앙값 ${Math.round(gfaMed).toLocaleString('ko-KR')}만 원` : ''}${maxDealEok && notableDistrict ? ` · 최고가 ${notableDistrict} ${maxDealEok}억 원` : ''}`,
          );
        }
        const events = Array.isArray(row.top_events) ? (row.top_events as Array<Record<string, unknown>>) : [];
        for (const ev of events) {
          const cov = Number(ev.coverageCount ?? ev.coverage_count ?? 1);
          const cid = typeof ev.eventClusterId === 'string' ? ev.eventClusterId : typeof ev.event_cluster_id === 'string' ? ev.event_cluster_id : '';
          if (cov >= 2 && cid) {
            multiSourceClusterIds.push(cid);
          }
        }
        const highlights = Array.isArray(row.research_highlights)
          ? (row.research_highlights as Array<Record<string, unknown>>)
          : [];
        if (highlights[0] && typeof highlights[0].title === 'string') {
          const inst = String(highlights[0].institution ?? 'CRE 리서치').trim();
          summaryLines.push(`[주간 리서치 · ${inst}] ${highlights[0].title.trim()}`);
        }
        const auctions = Array.isArray(row.auction_summary)
          ? (row.auction_summary as Array<Record<string, unknown>>)
          : [];
        if (auctions[0] && typeof auctions[0].address === 'string') {
          const minBid = typeof auctions[0].minimumBidEok === 'number' ? `최저가 ${auctions[0].minimumBidEok}억 원` : '';
          const disc = typeof auctions[0].discountPct === 'number' ? `(${auctions[0].discountPct}% 저감)` : '';
          summaryLines.push(`[입찰 예정 경매] ${auctions[0].address} ${minBid}${disc}`.trim());
        }
      }
    } else if (opts.cadence === 'monthly') {
      const { data } = await db
        .from('monthly_market_snapshots')
        .select('ym, region_key, is_provisional, tx_series, macro_series, rental_series, top_events')
        .in('region_key', queryKeys)
        .order('ym', { ascending: false })
        .limit(queryKeys.length);

      for (const row of (data ?? []) as Array<Record<string, unknown>>) {
        const rk = String(row.region_key ?? 'seoul_all');
        const txSeries = Array.isArray(row.tx_series) ? (row.tx_series as Array<Record<string, unknown>>) : [];
        const parseTxPoint = (pt: Record<string, unknown>) => {
          const cntRaw = pt.txCount ?? pt.tx_count;
          const cnt = typeof cntRaw === 'number' ? cntRaw : Number(cntRaw);
          const medRaw = pt.gfaMedianManwon ?? pt.gfa_median_manwon;
          const med = typeof medRaw === 'number' && Number.isFinite(medRaw) && medRaw > 0
            ? medRaw
            : Number.isFinite(Number(medRaw)) && Number(medRaw) > 0
              ? Number(medRaw)
              : null;
          const isProv = pt.isProvisional === true || pt.is_provisional === true;
          const ym = String(pt.ym ?? row.ym ?? '');
          return { ym, cnt: Number.isFinite(cnt) ? cnt : 0, med, isProv };
        };
        const parsedSeries = txSeries.map(parseTxPoint).filter((pt) => pt.ym && pt.cnt > 0);
        const latestClosed = parsedSeries.find((pt) => !pt.isProv) ?? parsedSeries[0];
        if (latestClosed) {
          summaryLines.push(
            `[국토부 월간 ${latestClosed.isProv ? '잠정' : '마감'} 실거래 · ${rk} ${latestClosed.ym}] 통건물 ${latestClosed.cnt}건${latestClosed.med ? ` · 연면적 평당가 중앙값 ${Math.round(latestClosed.med).toLocaleString('ko-KR')}만 원` : ''}`,
          );
        }

        const macroSeries = Array.isArray(row.macro_series) ? (row.macro_series as Array<Record<string, unknown>>) : [];
        const latestLoan = macroSeries.find((m) => String(m.series_code ?? '') === 'BOK_CORP_LOAN_NEW');
        const latestBase = macroSeries.find((m) => String(m.series_code ?? '') === 'BOK_BASE_RATE');
        if (latestLoan && Number.isFinite(Number(latestLoan.value))) {
          summaryLines.push(
            `[한국은행 ECOS 기업대출금리 · ${String(latestLoan.period_label ?? '')}] 연 ${Number(latestLoan.value).toFixed(2)}%${latestBase && Number.isFinite(Number(latestBase.value)) ? ` (기준금리 연 ${Number(latestBase.value).toFixed(2)}%)` : ''}`,
          );
        }

        const rentalSeries = Array.isArray(row.rental_series)
          ? (row.rental_series as Array<Record<string, unknown>>)
          : macroSeries.filter((m) => String(m.provider ?? '') === 'reb_rone');
        const latestOfficeVac = rentalSeries.find(
          (r) => String(r.series_code ?? '') === 'RONE_OFFICE_VACANCY' && String(r.region_key ?? '') === rk,
        );
        if (latestOfficeVac && Number.isFinite(Number(latestOfficeVac.value))) {
          summaryLines.push(
            `[한국부동산원 R-ONE 오피스 공실률 · ${rk} ${String(latestOfficeVac.period_label ?? '')}] ${Number(latestOfficeVac.value).toFixed(2)}%`,
          );
        }

        const events = Array.isArray(row.top_events) ? (row.top_events as Array<Record<string, unknown>>) : [];
        for (const ev of events) {
          const cov = Number(ev.coverageCount ?? ev.coverage_count ?? 1);
          const cid = typeof ev.eventClusterId === 'string' ? ev.eventClusterId : typeof ev.event_cluster_id === 'string' ? ev.event_cluster_id : '';
          if (cov >= 2 && cid) multiSourceClusterIds.push(cid);
        }
      }
    }
  } catch {
    // 롤업 조회 실패 시 뉴스 풀만으로 안전 진행
  }

  return {
    cadence: opts.cadence,
    regionKeys,
    summaryLines: Array.from(new Set(summaryLines)).slice(0, 8),
    multiSourceClusterIds: Array.from(new Set(multiSourceClusterIds)),
  };
}
