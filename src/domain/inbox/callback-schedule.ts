/**
 * Confirmed Callback Reducer & KST Schedule Matcher (W12 · C27)
 *
 * Shared SSOT for Home (`home-aggregated.ts`), Inbox events (`inbox-query-events.ts`),
 * and UI display helpers (`inbox-types.ts`). Ensures:
 * 1. Timezone-naive `<input type="datetime-local">` (`YYYY-MM-DDTHH:mm`) is parsed as KST (+09:00), never server UTC.
 * 2. Events (`call_note_recorded`, `callback_status_updated`) reduce in chronological order
 *    (`callback_status_updated` wins identical-timestamp ties), handling snooze/complete/cancel without stale overwrites.
 * 3. Only `callback_confirmed === true` on non-anonymous threads can produce scheduled callbacks.
 * 4. "오늘 다시 연락" matches `cbKstDate === todayKstDate` using injectable `now` clock (KST midnight 23:59 -> 00:01 drops prior day).
 */

export interface CallbackActivityRow {
  id?: string | null;
  event_type: string;
  entity_id?: string | null;
  created_at?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ReducedCallbackRecord {
  id: string;
  threadId: string;
  buildingId: string;
  clientName: string;
  buildingTitle: string;
  callbackAt: string;
  callbackKstDate: string;
  callbackHhmm: string;
  callbackLabel: string;
  status: "scheduled" | "completed" | "cancelled";
  actionLabel: string;
  note: string;
  updatedAtMs: number;
  confirmed: boolean;
}

const KST_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const KST_TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const NAIVE_LOCAL_ISO_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalizes a callback timestamp string to a `Date`.
 * Treats timezone-naive ISO (`YYYY-MM-DDTHH:mm`) as KST (`+09:00`).
 */
export function parseKstCallbackDate(raw?: string | null): Date | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (DATE_ONLY_RE.test(trimmed)) {
    normalized = `${trimmed}T09:00:00+09:00`;
  } else if (NAIVE_LOCAL_ISO_RE.test(trimmed)) {
    normalized = `${trimmed.replace(" ", "T")}+09:00`;
  }
  const d = new Date(normalized);
  return Number.isFinite(d.getTime()) ? d : null;
}

export function formatKstDateYmd(date: Date): string {
  return KST_DATE_FMT.format(date);
}

export function formatKstHhmm(date: Date): string {
  return KST_TIME_FMT.format(date);
}

/**
 * Formats a `Date` as a timezone-explicit KST ISO string (`YYYY-MM-DDTHH:mm:00+09:00`).
 */
export function toKstIsoString(date: Date): string {
  const ymd = formatKstDateYmd(date);
  const hhmm = formatKstHhmm(date);
  return `${ymd}T${hhmm}:00+09:00`;
}

function normalizeCallbackStatus(raw: unknown): "scheduled" | "completed" | "cancelled" {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "completed" || s === "done") return "completed";
  if (s === "cancelled" || s === "canceled") return "cancelled";
  return "scheduled";
}

function isAnonymousThreadKey(threadId: string, meta: Record<string, unknown>): boolean {
  if (!threadId) return false;
  if (/^view_/i.test(threadId)) return true;
  if (meta.is_anonymous === true || meta.anonymous === true) return true;
  return false;
}

/**
 * Reduces callback activity events chronologically into latest per-thread / per-event state.
 */
export function reduceConfirmedCallbacks(
  activities: readonly CallbackActivityRow[],
): ReducedCallbackRecord[] {
  const relevant = activities
    .filter(
      (a) =>
        a &&
        (a.event_type === "call_note_recorded" || a.event_type === "callback_status_updated"),
    )
    .map((act, idx) => {
      const ts = act.created_at ? new Date(act.created_at).getTime() : 0;
      const priority = act.event_type === "callback_status_updated" ? 1 : 0;
      return { act, idx, ts: Number.isFinite(ts) ? ts : 0, priority };
    })
    .sort((a, b) => {
      if (a.ts !== b.ts) return a.ts - b.ts;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.idx - b.idx;
    });

  const byKey = new Map<string, ReducedCallbackRecord>();
  const keyByEventId = new Map<string, string>();

  for (const { act, ts } of relevant) {
    const meta =
      act.metadata && typeof act.metadata === "object"
        ? (act.metadata as Record<string, unknown>)
        : {};
    const eventId = String(act.id || "").trim();
    const targetEventId = String(meta.callback_event_id || "").trim();
    const rawThreadId = String(meta.thread_id || meta.raw_client_id || "").trim();

    if (isAnonymousThreadKey(rawThreadId, meta)) continue;

    if (act.event_type === "call_note_recorded") {
      if (meta.callback_confirmed !== true) continue;
      const cbDate = parseKstCallbackDate(
        typeof meta.callback_at === "string" ? meta.callback_at : null,
      );
      if (!cbDate) continue;

      const canonicalKey = rawThreadId || eventId || `cb-${cbDate.toISOString()}`;
      if (eventId) keyByEventId.set(eventId, canonicalKey);
      const ymd = formatKstDateYmd(cbDate);
      const hhmm = formatKstHhmm(cbDate);
      const [, mm, dd] = ymd.split("-");
      const existing = byKey.get(canonicalKey);
      const cbAtStr = toKstIsoString(cbDate);

      byKey.set(canonicalKey, {
        id: eventId || canonicalKey,
        threadId: rawThreadId || existing?.threadId || canonicalKey,
        buildingId: String(meta.building_id || existing?.buildingId || "").trim(),
        clientName:
          (typeof meta.client_name === "string" && meta.client_name.trim()) ||
          existing?.clientName ||
          "확인된 고객",
        buildingTitle:
          (typeof meta.building_title === "string" && meta.building_title.trim()) ||
          existing?.buildingTitle ||
          "상담 매물",
        callbackAt: cbAtStr,
        callbackKstDate: ymd,
        callbackHhmm: hhmm,
        callbackLabel: `${Number(mm)}/${Number(dd)} ${hhmm}`,
        status: normalizeCallbackStatus(meta.callback_status),
        actionLabel:
          (typeof meta.callback_action === "string" && meta.callback_action.trim()) ||
          existing?.actionLabel ||
          "다시 연락하기",
        note: typeof meta.note === "string" ? meta.note : existing?.note || "",
        updatedAtMs: ts,
        confirmed: true,
      });
    } else if (act.event_type === "callback_status_updated") {
      const mappedKey =
        (targetEventId && keyByEventId.get(targetEventId)) ||
        rawThreadId ||
        targetEventId;
      if (!mappedKey) continue;
      const prev = byKey.get(mappedKey);
      const nextStatus = normalizeCallbackStatus(meta.callback_status);
      const explicitConfirmed = meta.callback_confirmed === true;

      if (!prev && !explicitConfirmed) {
        continue;
      }

      const nextCbDate =
        typeof meta.callback_at === "string" && meta.callback_at.trim()
          ? parseKstCallbackDate(meta.callback_at)
          : prev
            ? parseKstCallbackDate(prev.callbackAt)
            : null;
      if (!nextCbDate) continue;

      const ymd = formatKstDateYmd(nextCbDate);
      const hhmm = formatKstHhmm(nextCbDate);
      const [, mm, dd] = ymd.split("-");

      byKey.set(mappedKey, {
        id: prev?.id || targetEventId || eventId || mappedKey,
        threadId: rawThreadId || prev?.threadId || mappedKey,
        buildingId: String(meta.building_id || prev?.buildingId || "").trim(),
        clientName:
          (typeof meta.client_name === "string" && meta.client_name.trim()) ||
          prev?.clientName ||
          "확인된 고객",
        buildingTitle:
          (typeof meta.building_title === "string" && meta.building_title.trim()) ||
          prev?.buildingTitle ||
          "상담 매물",
        callbackAt: toKstIsoString(nextCbDate),
        callbackKstDate: ymd,
        callbackHhmm: hhmm,
        callbackLabel: `${Number(mm)}/${Number(dd)} ${hhmm}`,
        status: nextStatus,
        actionLabel:
          (typeof meta.callback_action === "string" && meta.callback_action.trim()) ||
          prev?.actionLabel ||
          "다시 연락하기",
        note: prev?.note || "",
        updatedAtMs: Math.max(ts, prev?.updatedAtMs || 0),
        confirmed: true,
      });
    }
  }

  return Array.from(byKey.values());
}

/**
 * Selects only confirmed, scheduled callbacks whose KST date matches `today` (YYYY-MM-DD in Asia/Seoul).
 */
export function selectTodayScheduledCallbacksKst(
  activities: readonly CallbackActivityRow[],
  now: Date = new Date(),
): ReducedCallbackRecord[] {
  const todayKst = formatKstDateYmd(now);
  return reduceConfirmedCallbacks(activities)
    .filter((rec) => rec.confirmed && rec.status === "scheduled" && rec.callbackKstDate === todayKst)
    .sort(
      (a, b) =>
        new Date(a.callbackAt).getTime() - new Date(b.callbackAt).getTime(),
    );
}
