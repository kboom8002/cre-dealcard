/**
 * @file src/lib/magazine/external-news-service.ts
 * @description 뉴스레터 AI 라우트용 인프라 어댑터 — Supabase service client를 도메인 포트에 주입한다.
 */
import {
  isNonCuratedLiveArticle,
  loadCadenceDigestContextFromDb,
  loadRecentExternalNewsPoolFromDb,
  loadStratifiedExternalNewsPoolFromDb,
  type CadenceDigestContext,
  type StratifiedNewsPoolOptions,
} from '@/domain/magazine/external-news-loader';
import type { MagazineCadenceKind, NewsPoolItem } from '@/domain/magazine/news-channels';
import { createServiceClient } from '@/lib/supabase/service';

export { isNonCuratedLiveArticle, type CadenceDigestContext, type StratifiedNewsPoolOptions };

export async function loadCadenceDigestContext(opts: {
  cadence: MagazineCadenceKind;
  preferredRegions?: readonly string[];
}): Promise<CadenceDigestContext> {
  if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
    return { cadence: opts.cadence, regionKeys: [], summaryLines: [], multiSourceClusterIds: [] };
  }
  try {
    const supabase = createServiceClient();
    return await loadCadenceDigestContextFromDb(supabase, opts);
  } catch {
    return { cadence: opts.cadence, regionKeys: [], summaryLines: [], multiSourceClusterIds: [] };
  }
}

export async function loadStratifiedExternalNewsPool(
  opts: StratifiedNewsPoolOptions = {},
): Promise<NewsPoolItem[]> {
  if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
    return [];
  }
  try {
    const supabase = createServiceClient();
    return await loadStratifiedExternalNewsPoolFromDb(supabase, opts);
  } catch {
    return [];
  }
}

export async function loadRecentExternalNewsPool(limit = 35): Promise<NewsPoolItem[]> {
  if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
    return [];
  }
  try {
    const supabase = createServiceClient();
    return await loadRecentExternalNewsPoolFromDb(supabase, limit);
  } catch {
    return [];
  }
}
