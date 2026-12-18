/**
 * src/lib/magazine/sync-draft-broker-profile.ts
 *
 * Wave 2 Track 5:
 * - `draft` / `needs_review` / `ready_for_approval` 상태 에디션의 `content.broker`를 최신 프로필과 실시간 동기화한다.
 * - 이미 `published`된 에디션(`status === 'published'`)의 스냅샷은 법적 감사 추적(T10) 보존을 위해 절대 변경하지 않는다.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sanitizeBrokerPhone } from "./public-page-data";

export interface LiveBrokerProfileSnapshot {
  name?: string | null;
  company?: string | null;
  phone?: string | null;
  officeAddress?: string | null;
  officeRegNumber?: string | null;
  representativeName?: string | null;
  avatarUrl?: string | null;
  photoUrl?: string | null;
  tagline?: string | null;
}

const NON_PUBLISHED_SYNC_STATUSES = [
  "draft",
  "needs_review",
  "ready_for_approval",
] as const;

function pickNonEmptyString(val: unknown): string | undefined {
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

/**
 * 순수 함수: `status !== 'published'` 인 경우에만 `content.broker`에 최신 비공백 프로필 필드를 반영한다.
 * `status === 'published'` 인 경우 원본 `content` 참조를 그대로 반환하여 불변 스냅샷을 보장한다.
 */
export function mergeLiveBrokerIntoEditionContent(
  status: string | null | undefined,
  content: Record<string, unknown> | null | undefined,
  liveBroker: LiveBrokerProfileSnapshot | null | undefined,
): Record<string, unknown> | null | undefined {
  if (status === "published" || !content || typeof content !== "object" || Array.isArray(content)) {
    return content;
  }
  if (!liveBroker) return content;

  const currentBroker =
    content.broker && typeof content.broker === "object" && !Array.isArray(content.broker)
      ? (content.broker as Record<string, unknown>)
      : {};

  const patch: Record<string, unknown> = {};
  const liveName = pickNonEmptyString(liveBroker.name);
  const liveCompany = pickNonEmptyString(liveBroker.company);
  const livePhoneRaw = pickNonEmptyString(liveBroker.phone);
  const livePhone = livePhoneRaw ? sanitizeBrokerPhone(livePhoneRaw) || livePhoneRaw : undefined;
  const liveOfficeAddress = pickNonEmptyString(liveBroker.officeAddress);
  const liveOfficeRegNumber = pickNonEmptyString(liveBroker.officeRegNumber);
  const liveRepresentativeName = pickNonEmptyString(liveBroker.representativeName);
  const livePhotoUrl = pickNonEmptyString(liveBroker.photoUrl ?? liveBroker.avatarUrl);
  const liveAvatarUrl = pickNonEmptyString(liveBroker.avatarUrl ?? liveBroker.photoUrl);
  const liveTagline = pickNonEmptyString(liveBroker.tagline);

  if (liveName) patch.name = liveName;
  if (liveCompany) patch.company = liveCompany;
  if (livePhone) patch.phone = livePhone;
  if (liveOfficeAddress) patch.officeAddress = liveOfficeAddress;
  if (liveOfficeRegNumber) patch.officeRegNumber = liveOfficeRegNumber;
  if (liveRepresentativeName) patch.representativeName = liveRepresentativeName;
  if (livePhotoUrl) patch.photoUrl = livePhotoUrl;
  if (liveAvatarUrl) patch.avatarUrl = liveAvatarUrl;
  if (liveTagline) patch.tagline = liveTagline;

  if (Object.keys(patch).length === 0) {
    return content;
  }

  return {
    ...content,
    broker: {
      ...currentBroker,
      ...patch,
    },
  };
}

/**
 * 프로필 수정(PUT /api/broker/profile) 직후 해당 브로커의 미발행(draft 등) 에디션에만
 * 최신 `content.broker` 정보를 비차단 동기화한다. `published` 행은 조회/갱신 대상에서 원천 제외한다.
 */
export async function syncDraftEditionsBrokerProfileNonBlocking(
  supabase: SupabaseClient,
  brokerKeys: readonly string[],
  liveBroker: LiveBrokerProfileSnapshot,
): Promise<{ updatedCount: number }> {
  const cleanKeys = Array.from(new Set(brokerKeys.map((k) => k.trim()).filter(Boolean)));
  if (cleanKeys.length === 0) return { updatedCount: 0 };

  try {
    const { data, error } = await supabase
      .from("magazine_editions")
      .select("id, status, content")
      .in("broker_id", cleanKeys)
      .in("status", [...NON_PUBLISHED_SYNC_STATUSES])
      .order("created_at", { ascending: false })
      .limit(20);

    if (error || !Array.isArray(data) || data.length === 0) {
      return { updatedCount: 0 };
    }

    let updatedCount = 0;
    const nowIso = new Date().toISOString();
    for (const row of data as Array<{ id?: unknown; status?: unknown; content?: unknown }>) {
      const id = typeof row.id === "string" ? row.id : "";
      const rowStatus = typeof row.status === "string" ? row.status : "draft";
      if (!id || rowStatus === "published") continue;
      const contentObj =
        row.content && typeof row.content === "object" && !Array.isArray(row.content)
          ? (row.content as Record<string, unknown>)
          : null;
      if (!contentObj) continue;

      const merged = mergeLiveBrokerIntoEditionContent(rowStatus, contentObj, liveBroker);
      if (!merged || merged === contentObj) continue;

      const { error: updErr } = await supabase
        .from("magazine_editions")
        .update({ content: merged, updated_at: nowIso })
        .eq("id", id)
        .neq("status", "published");
      if (!updErr) {
        updatedCount += 1;
      }
    }
    return { updatedCount };
  } catch {
    return { updatedCount: 0 };
  }
}
