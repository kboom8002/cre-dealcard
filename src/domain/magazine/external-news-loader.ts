/**
 * @file src/domain/magazine/external-news-loader.ts
 * @description 순수 도메인 계층 뉴스 풀 로더 (Rule 12: createServiceClient 직접 의존 금지, MagazineDbClient 포트 주입).
 */
import {
  CURATED_CHANNEL_POOL,
  enrichNewsPoolWithChannels,
  inferCreArticleSentiment,
  inferPublisherFromUrl,
  isCreRelevantArticle,
  type NewsPoolItem,
} from './news-channels';
import type { MagazineDbClient } from './types';

const CURATED_IDS = new Set(CURATED_CHANNEL_POOL.map((c) => c.id));

export function isNonCuratedLiveArticle(item: Partial<NewsPoolItem> | null | undefined): boolean {
  if (!item || typeof item.title !== 'string' || !item.title.trim()) return false;
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  if (id && (CURATED_IDS.has(id) || /^curated-/i.test(id))) return false;
  return true;
}

export async function loadRecentExternalNewsPoolFromDb(
  db: MagazineDbClient,
  limit = 35,
): Promise<NewsPoolItem[]> {
  try {
    const { data, error } = await db
      .from('external_news')
      .select('id, title, summary, content, source, url, sentiment, importance_score, topic, published_at, created_at')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('importance_score', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data) || data.length === 0) {
      return [];
    }

    const mapped: NewsPoolItem[] = [];
    for (const row of data as Array<Record<string, unknown>>) {
      const title =
        typeof row.title === 'string' ? row.title.replace(/^\[BigKinds\]\s*/i, '').trim() : '';
      if (!title) continue;
      const rawSummary =
        typeof row.summary === 'string' && row.summary.trim()
          ? row.summary.trim()
          : typeof row.content === 'string'
            ? row.content.trim()
            : '';
      // 과거 파이프(|) 포맷 요약이 적재된 경우 훈계성 뒷부분을 버리고 순수 팩트 앞부분만 취한다
      const cleanSummary =
        rawSummary
          .split('|')[0]
          ?.replace(/(?:핵심\s*팩트|브로커\s*임플리케이션|추천\s*액션)\s*[:：]\s*/gi, '')
          .replace(/\s+/g, ' ')
          .trim() ?? '';

      const rawUrl = typeof row.url === 'string' ? row.url : undefined;
      if (!isCreRelevantArticle({ title, summary: cleanSummary, topic: String(row.topic ?? ''), url: rawUrl })) {
        continue;
      }

      const rawSource = typeof row.source === 'string' ? row.source.trim() : '';
      const resolvedSource =
        !rawSource || /네이버뉴스/i.test(rawSource)
          ? inferPublisherFromUrl(rawUrl) || rawSource || undefined
          : rawSource;
      const publishedAt =
        typeof row.published_at === 'string' && row.published_at.trim()
          ? row.published_at.trim()
          : typeof row.created_at === 'string' && row.created_at.trim()
            ? row.created_at.trim()
            : undefined;

      mapped.push({
        id: String(row.id ?? row.url ?? title),
        title,
        summary:
          cleanSummary || (typeof row.content === 'string' ? String(row.content).slice(0, 220) : ''),
        source: resolvedSource,
        url: rawUrl,
        publishedAt,
        sentiment: inferCreArticleSentiment({
          title,
          summary: cleanSummary,
          sentiment: typeof row.sentiment === 'string' ? row.sentiment : undefined,
        }),
        importance_score: typeof row.importance_score === 'number' ? row.importance_score : 7,
        topic: typeof row.topic === 'string' ? row.topic : undefined,
      });
    }

    return enrichNewsPoolWithChannels(mapped, false);
  } catch {
    return [];
  }
}
