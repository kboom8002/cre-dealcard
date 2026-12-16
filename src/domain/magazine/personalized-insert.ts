/**
 * src/domain/magazine/personalized-insert.ts — 세그먼트 캐시 기반 구독자 맞춤 인서트 (WP-P1-3, M2-16)
 *
 * 불변 원칙:
 *  1. 구독자 N명이어도 고유 (regions, assetTypes, topics, 뉴스 제목) 세그먼트당 6시간 내 LLM('luna') 1회만 호출한다.
 *  2. `hobbies` 등 사적 속성은 캐시 키와 LLM 프롬프트에서 원천 제외한다(세그먼트 공유 시 프라이버시 누출 방지).
 *  3. 근거 뉴스가 없거나, Mock 응답이거나, 수치 팩트체크(QG) 불합격이면 빈 문자열을 반환해 박스를 생략한다.
 */
import { z } from 'zod';
import { decodeEntities } from '@/lib/magazine/escape';
import { callMagazineJson, zReaderText } from '@/lib/magazine/llm-guard';
import { maskAddress } from '@/lib/magazine/pii';
import { deriveRegionKeywords, normalizePulseRegion } from '@/lib/magazine/period-label';
import { createModuleLogger } from '@/lib/logger';
import { findNumbersNotInContext } from '@/lib/magazine/ai-comment-schema';
import { runMagazineQualityGate } from './quality-gate';
import {
  buildPurposeDocumentReplyPrompt,
  type BudgetEntityTier,
  type BuyerPurposeKind,
} from '@/components/magazine/buyer-purpose-meta';

const log = createModuleLogger('personalized-insert');

export interface SubscriberInterestTags {
  regions?: string[];
  assetTypes?: string[];
  topics?: string[];
  budgetEntityTier?: BudgetEntityTier;
  buyerPurpose?: BuyerPurposeKind;
  /** 사적 취미 속성은 타입 호환용으로만 허용하며 캐시·프롬프트에서는 절대 사용하지 않는다 */
  hobbies?: string[];
}

interface InsertCacheEntry {
  value: string;
  at: number;
}

const INSERT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const INSERT_CACHE_MAX = 500;
const insertCache = new Map<string, InsertCacheEntry>();

/** 테스트 전용 캐시 초기화 */
export function __resetInsertCacheForTests(): void {
  insertCache.clear();
}

export function isPersonalizedInsertEnabled(): boolean {
  const raw = (process.env.MAGAZINE_PERSONALIZED_INSERT_ENABLED ?? '').trim().toLowerCase();
  if (!raw) return true;
  return raw !== 'false' && raw !== '0' && raw !== 'no';
}

export function extractSubscriberInterestTags(interestProfile: unknown): SubscriberInterestTags | null {
  if (!interestProfile || typeof interestProfile !== 'object' || Array.isArray(interestProfile)) {
    return null;
  }
  const rec = interestProfile as Record<string, unknown>;
  const rawTags =
    rec.tags && typeof rec.tags === 'object' && !Array.isArray(rec.tags)
      ? (rec.tags as Record<string, unknown>)
      : rec;

  const strList = (v: unknown): string[] =>
    Array.isArray(v)
      ? v
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];

  const regions = strList(rawTags.regions);
  const assetTypes = strList(rawTags.assetTypes);
  const topics = strList(rawTags.topics);
  const budgetEntityTier =
    rawTags.budgetEntityTier === 'tier1_individual_30_100' ||
    rawTags.budgetEntityTier === 'tier2_corp_100_500'
      ? rawTags.budgetEntityTier
      : undefined;
  const buyerPurpose =
    rawTags.buyerPurpose === 'rental_income' ||
    rawTags.buyerPurpose === 'self_use' ||
    rawTags.buyerPurpose === 'value_add' ||
    rawTags.buyerPurpose === 'family_hold'
      ? rawTags.buyerPurpose
      : undefined;
  if (
    regions.length === 0 &&
    assetTypes.length === 0 &&
    topics.length === 0 &&
    !budgetEntityTier &&
    !buyerPurpose
  ) {
    return null;
  }
  return {
    regions,
    assetTypes,
    topics,
    ...(budgetEntityTier ? { budgetEntityTier } : {}),
    ...(buyerPurpose ? { buyerPurpose } : {}),
  };
}

/**
 * 세그먼트 공유 캐시 키 생성 — `hobbies` 등 사적 속성은 절대 포함하지 않는다.
 * `budgetEntityTier × buyerPurpose` 조합을 포함해도 고유 세그먼트 O(<= 8) 상한을 유지한다.
 */
export function buildSegmentCacheKey(
  editionScope: string,
  tags: SubscriberInterestTags | null | undefined,
  groundingTitles: string[] = [],
): string | null {
  if (!tags) return null;
  const regions = [...(tags.regions ?? [])].map((s) => s.trim()).filter(Boolean).sort();
  const assets = [...(tags.assetTypes ?? [])].map((s) => s.trim()).filter(Boolean).sort();
  const topics = [...(tags.topics ?? [])].map((s) => s.trim()).filter(Boolean).sort();
  const tier = tags.budgetEntityTier ?? '';
  const purpose = tags.buyerPurpose ?? '';
  if (regions.length === 0 && assets.length === 0 && topics.length === 0 && !tier && !purpose) return null;

  return [
    editionScope.trim(),
    tier,
    purpose,
    regions.join(','),
    assets.join(','),
    topics.join(','),
    groundingTitles.join('|'),
  ].join('#');
}

export function buildSegmentTailoredPromptAndReply(input: {
  tier?: BudgetEntityTier | null;
  purpose?: BuyerPurposeKind | null;
}): {
  copyMode: 'simple' | 'standard';
  caseFocus: string;
  replyPrompt: string;
} {
  const isTier2 = input.tier === 'tier2_corp_100_500';
  return {
    copyMode: isTier2 ? 'standard' : 'simple',
    caseFocus: isTier2
      ? '100~500억 법인 사옥·메디컬 빌딩 및 과밀·복합건물 취득세 사례'
      : '30~100억 개인 근린생활시설 실수납·임대료 비교 사례',
    replyPrompt: buildPurposeDocumentReplyPrompt(input.purpose, input.tier),
  };
}

const insertSchema = z.object({ insight: zReaderText(10, 260) });

const dealsBlock = (deals: Array<{ blindName: string }>): string => {
  const top = deals.slice(0, 3);
  if (top.length === 0) return '';
  // 내부 매칭 등급·점수는 독자에게 노출하지 않는다 (M2-16), 지번도 동 단위 마스킹
  return `🎯 이번 주 맞춤 추천 매물:\n${top.map((d) => `• ${maskAddress(d.blindName)}`).join('\n')}`;
};

export async function generatePersonalizedInsert(
  interestTags: SubscriberInterestTags,
  editionSummary: { theme_title?: string; ai_briefing?: string },
  recentNews?: Array<{ title: string; source?: string }>,
  subscriberMatchedDeals?: Array<{ blindName: string; grade: string; score: number }>,
): Promise<string> {
  if (!isPersonalizedInsertEnabled()) return '';

  const deals = dealsBlock(subscriberMatchedDeals ?? []);
  const regions = interestTags?.regions ?? [];
  const assets = interestTags?.assetTypes ?? [];
  const topics = interestTags?.topics ?? [];
  if (!interestTags || (regions.length === 0 && topics.length === 0 && assets.length === 0)) return deals;

  const news = (recentNews ?? []).filter((n) => n && typeof n.title === 'string' && n.title.trim().length > 0);
  if (news.length === 0) return deals;

  const regionKeys = regions.flatMap((r) => {
    const code = normalizePulseRegion(r);
    return deriveRegionKeywords([r], code);
  });
  const matched = news.filter((n) => regionKeys.some((k) => n.title.includes(k))).slice(0, 3);
  const grounding = (matched.length > 0 ? matched : news.slice(0, 3)).map((n) => decodeEntities(n.title).trim());

  const key = buildSegmentCacheKey(editionSummary?.theme_title ?? '', { regions, assetTypes: assets, topics }, grounding);
  if (!key) return deals;

  const cached = insertCache.get(key);
  if (cached && Date.now() - cached.at < INSERT_CACHE_TTL_MS) {
    return cached.value ? [cached.value, deals].filter(Boolean).join('\n\n') : deals;
  }

  const regionsStr = regions.join(', ') || '미지정';
  const assetsStr = assets.join(', ') || '미지정';
  const topicsStr = topics.join(', ') || '미지정';

  let insight = '';
  try {
    const { data, response } = await callMagazineJson(
      {
        label: 'weekly.insert',
        tier: 'luna',
        temperature: 0.3,
        maxTokens: 250,
        systemPrompt: `당신은 상업용 부동산 중개사의 고객 안내 비서입니다.
고객 관심 정보: 희망 권역 ${regionsStr} / 관심 자산 ${assetsStr} / 관심 분야 ${topicsStr}
아래 "관련 뉴스 제목"만 근거로, 이번 주 이 고객이 주목할 점을 2~3줄(120자 내외) 존댓말로 요약하십시오.
JSON 으로만 반환: {"insight": "..."}`,
        userPrompt: `관련 뉴스 제목:\n${grounding.map((t) => `- ${t}`).join('\n')}`,
      },
      insertSchema,
    );
    if (!response.isMock) {
      const text = maskAddress(data.insight);
      const qg = runMagazineQualityGate(text, { facts: grounding });
      const ungroundedNums = findNumbersNotInContext(text, grounding.join(' '));
      if (qg.passed && ungroundedNums.length === 0) {
        insight = text;
      } else {
        log.warn('[generatePersonalizedInsert] 근거 외 숫자 또는 QG 불합격 — 인서트 생략', {
          ungroundedCount: ungroundedNums.length,
          issues: qg.issues.slice(0, 2),
        });
      }
    }
  } catch (err) {
    log.warn('[generatePersonalizedInsert] 생성 실패 — 인서트 생략', err instanceof Error ? err.message : String(err));
  }

  if (insertCache.size >= INSERT_CACHE_MAX) {
    const oldest = insertCache.keys().next().value;
    if (oldest !== undefined) insertCache.delete(oldest);
  }
  insertCache.set(key, { value: insight, at: Date.now() });

  return [insight, deals].filter(Boolean).join('\n\n');
}
