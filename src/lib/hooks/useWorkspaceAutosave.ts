'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type WorkspaceAutosaveStatus =
  | 'idle'
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'error'
  | 'conflict'
  | 'offline';

export interface UseWorkspaceAutosaveOptions<T> {
  /** Identifier of the entity/draft being saved */
  id: string | null;
  /** Optional account ID to isolate baselines across account switches */
  accountId?: string | null;
  /** Optional document kind (e.g. 'im' | 'dealcard') to isolate baselines across doc kinds */
  docKind?: string;
  /** Whether the workspace is ready (initial data loaded) */
  ready?: boolean;
  /** Whether autosave is currently enabled */
  enabled?: boolean;
  /** Current payload data to be saved */
  data: T;
  /** Optional semantic snapshot normalizer for dirty/baseline comparison */
  normalizeSnapshot?: (data: T) => unknown;
  /**
   * When explicitly false, data updates are treated as async hydration/enrichment
   * and update the canonical baseline ONLY (never marking dirty or triggering PATCH).
   */
  hasUserEdit?: boolean;
  /** Concurrency control: expected version number or updatedAt string */
  expectedVersion?: number | string | null;
  /** Debounce delay in ms (defaults to 1200ms) */
  debounceMs?: number;
  /** Periodic save interval if dirty in ms (defaults to 30000ms / 30 seconds) */
  intervalMs?: number;
  /** Flush unsaved dirty changes with keepalive on unmount / pagehide / hidden tab (defaults to true) */
  keepaliveOnUnload?: boolean;
  /** Async function to perform server save */
  onSave: (payload: {
    id: string;
    data: T;
    expectedVersion?: number | string | null;
    keepalive?: boolean;
  }) => Promise<{ version?: number | string | null; savedData?: T } | void>;
  /** Callback triggered when a 409 conflict is detected */
  onConflict?: (serverVersion?: number | string | null) => void;
  /** Callback triggered when save errors */
  onError?: (error: Error) => void;
}

export const MAX_KEEPALIVE_BYTES = 56_000;

export interface WorkspaceAutosaveBadgeInfo {
  kind: 'saved_confirmed' | 'local_cached' | 'save_failed' | 'published_diff' | 'saving' | 'conflict' | 'idle';
  label: string;
}

export function formatAutosaveClockTime(date: Date | string | number | null | undefined): string {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Formats honest save badge state:
 * - '저장됨 · {시각}' ONLY when server confirmation exists for the current document & revision
 * - '저장 실패 · 다시 시도' on error
 * - '공개본과 다름' when published doc has un-republished draft changes
 * - '기기에 보관 중' when local/offline/unconfirmed changes exist
 */
export function resolveWorkspaceAutosaveBadge(params: {
  status: WorkspaceAutosaveStatus;
  dirty: boolean;
  isConfirmedSaved: boolean;
  lastSavedAt: Date | null;
  hasUnpublishedEdits?: boolean;
  hasLocalDraftOnly?: boolean;
}): WorkspaceAutosaveBadgeInfo {
  const {
    status,
    dirty,
    isConfirmedSaved,
    lastSavedAt,
    hasUnpublishedEdits = false,
    hasLocalDraftOnly = false,
  } = params;

  if (status === 'conflict') {
    return { kind: 'conflict', label: '다른 곳에서 고쳤어요' };
  }
  if (status === 'error') {
    return { kind: 'save_failed', label: '저장 실패 · 다시 시도' };
  }
  if (status === 'saving') {
    return { kind: 'saving', label: '저장 중…' };
  }
  if (status === 'offline' || dirty || hasLocalDraftOnly) {
    return { kind: 'local_cached', label: '기기에 보관 중' };
  }
  if (isConfirmedSaved && status === 'saved' && lastSavedAt) {
    const timeStr = formatAutosaveClockTime(lastSavedAt);
    return {
      kind: 'saved_confirmed',
      label: timeStr ? `저장됨 · ${timeStr}` : '저장됨',
    };
  }
  if (hasUnpublishedEdits) {
    return { kind: 'published_diff', label: '공개본과 다름' };
  }
  return { kind: 'idle', label: '' };
}

export interface UseWorkspaceAutosaveResult<T = unknown> {
  status: WorkspaceAutosaveStatus;
  lastSavedAt: Date | null;
  error: Error | null;
  dirty: boolean;
  isOnline: boolean;
  /** True ONLY when server confirmed save for the current document scope & latest revision */
  isConfirmedSaved: boolean;
  /** Immediately flushes pending changes */
  flush: () => Promise<boolean>;
  /** Manually marks current (or supplied) state as clean */
  markClean(overrideCleanData?: T): void;
  /** Updates canonical baseline without marking dirty, triggering PATCH, or showing 'saved' */
  syncBaseline: (overrideBaselineData?: T) => void;
  /** Marks target (or active) key dirty again and un-cancels it (e.g., after Undo Delete) */
  markDirty: (targetKey?: string) => void;
  /** Cancels pending/queued/auto-flush saves for target (or active) key (e.g., on Delete) */
  cancelPending: (targetKey?: string) => void;
  /** Resolves conflict by forcing a save */
  resolveConflictByOverwriting: () => Promise<boolean>;
}

interface FailedSaveEntry<T> {
  data: T;
  expectedVersion: number | string | null;
  error: Error;
  isConflict: boolean;
}

function buildAutosaveScopeKey(
  id: string | null,
  accountId?: string | null,
  docKind?: string
): string | null {
  if (!id) return null;
  if (accountId === undefined && docKind === undefined) {
    return id;
  }
  return `${accountId ?? 'anon'}:${docKind ?? 'doc'}:${id}`;
}

export function useWorkspaceAutosave<T>(
  options: UseWorkspaceAutosaveOptions<T>
): UseWorkspaceAutosaveResult<T> {
  const {
    id,
    accountId,
    docKind,
    ready = true,
    enabled = true,
    data,
    normalizeSnapshot,
    hasUserEdit,
    expectedVersion = null,
    debounceMs = 1200,
    intervalMs = 30000,
    keepaliveOnUnload = true,
    onSave,
    onConflict,
    onError,
  } = options;

  const scopeKey = buildAutosaveScopeKey(id, accountId, docKind);

  const [status, setStatus] = useState<WorkspaceAutosaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [isConfirmedSaved, setIsConfirmedSaved] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  });

  // Latest references to prevent stale closures in async/timers
  const dataRef = useRef<T>(data);
  const idRef = useRef<string | null>(id);
  const activeKeyRef = useRef<string | null>(scopeKey);
  const readyRef = useRef<boolean>(ready);
  const enabledRef = useRef<boolean>(enabled);
  const hasUserEditRef = useRef<boolean | undefined>(hasUserEdit);
  const normalizeSnapshotRef = useRef(normalizeSnapshot);
  const debounceMsRef = useRef<number>(debounceMs);
  const keepaliveOnUnloadRef = useRef<boolean>(keepaliveOnUnload);
  const expectedVersionRef = useRef<number | string | null>(expectedVersion);
  const expectedVersionPropRef = useRef<number | string | null>(expectedVersion);
  const onSaveRef = useRef(onSave);
  const onConflictRef = useRef(onConflict);
  const onErrorRef = useRef(onError);

  const rawIdByScopeRef = useRef<Map<string, string>>(new Map());
  const lastSavedJsonRef = useRef<string | null>(null);
  const lastSavedJsonByKeyRef = useRef<Map<string, string>>(new Map());
  const lastSavedAtByKeyRef = useRef<Map<string, Date>>(new Map());
  const expectedVersionByKeyRef = useRef<Map<string, number | string | null>>(new Map());
  const failedSavesByKeyRef = useRef<Map<string, FailedSaveEntry<T>>>(new Map());
  const cancelledKeysRef = useRef<Set<string>>(new Set());

  const revisionByKeyRef = useRef<Map<string, number>>(new Map());
  const lastObservedJsonByKeyRef = useRef<Map<string, string>>(new Map());
  const confirmedRevisionByKeyRef = useRef<Map<string, number>>(new Map());
  const saveSeqRef = useRef<number>(0);
  const lastAppliedSeqByKeyRef = useRef<Map<string, number>>(new Map());

  const prevIdRef = useRef<string | null>(scopeKey);
  const latestDataByIdRef = useRef<Map<string, T>>(new Map());
  const pendingSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pendingTimerKeyRef = useRef<string | null>(null);
  const intervalTimerRef = useRef<NodeJS.Timeout | null>(null);
  const inFlightPromiseRef = useRef<Promise<boolean> | null>(null);
  const inFlightMetaRef = useRef<{
    key: string;
    json: string;
    version: number | string | null;
    revision: number;
    seq: number;
  } | null>(null);
  const isMountedRef = useRef<boolean>(true);

  const serializeSnapshot = useCallback((value: T): string => {
    const normalized = normalizeSnapshotRef.current
      ? normalizeSnapshotRef.current(value)
      : value;
    return JSON.stringify(normalized);
  }, []);

  // Synchronously track active scope key & latest data during render
  normalizeSnapshotRef.current = normalizeSnapshot;
  hasUserEditRef.current = hasUserEdit;
  activeKeyRef.current = scopeKey;
  idRef.current = id;
  expectedVersionPropRef.current = expectedVersion;
  dataRef.current = data;
  readyRef.current = ready;
  enabledRef.current = enabled;
  keepaliveOnUnloadRef.current = keepaliveOnUnload;
  onSaveRef.current = onSave;
  if (scopeKey && id) {
    rawIdByScopeRef.current.set(scopeKey, id);
    if (!cancelledKeysRef.current.has(scopeKey)) {
      latestDataByIdRef.current.set(scopeKey, data);
    }
  }

  // Keep refs up to date
  useEffect(() => {
    dataRef.current = data;
    idRef.current = id;
  expectedVersionPropRef.current = expectedVersion;
    activeKeyRef.current = scopeKey;
    hasUserEditRef.current = hasUserEdit;
    normalizeSnapshotRef.current = normalizeSnapshot;
    if (scopeKey && id) {
      rawIdByScopeRef.current.set(scopeKey, id);
      if (!cancelledKeysRef.current.has(scopeKey)) {
        latestDataByIdRef.current.set(scopeKey, data);
      }
      expectedVersionByKeyRef.current.set(scopeKey, expectedVersion);
    }
    readyRef.current = ready;
    enabledRef.current = enabled;
    debounceMsRef.current = debounceMs;
    keepaliveOnUnloadRef.current = keepaliveOnUnload;
    expectedVersionRef.current = expectedVersion;
    onSaveRef.current = onSave;
    onConflictRef.current = onConflict;
    onErrorRef.current = onError;
  });

  const currentJson = serializeSnapshot(data);
  const resolveScopeKeyArg = useCallback((targetKey?: string | null): string | null => {
    if (!targetKey) return activeKeyRef.current;
    if (rawIdByScopeRef.current.has(targetKey)) return targetKey;
    for (const [k, rawId] of rawIdByScopeRef.current.entries()) {
      if (rawId === targetKey && k === activeKeyRef.current) return k;
    }
    for (const [k, rawId] of rawIdByScopeRef.current.entries()) {
      if (rawId === targetKey) return k;
    }
    return targetKey;
  }, []);

  const hasFailedCurrentKey = Boolean(scopeKey && failedSavesByKeyRef.current.has(scopeKey));
  const baselineMatchesCurrent =
    lastSavedJsonRef.current === null || lastSavedJsonRef.current === currentJson;
  const isDirty =
    (hasUserEdit !== false && !baselineMatchesCurrent) || hasFailedCurrentKey;

  // Execute the actual save
  const executeSave = useCallback(
    async (
      ignoreConflict: boolean = false,
      overrideKey?: string | null,
      overrideData?: T,
      overrideExpectedVersion?: number | string | null,
      keepalive: boolean = false
    ): Promise<boolean> => {
      const flushedKey = resolveScopeKeyArg(overrideKey) ?? activeKeyRef.current;
      if (!flushedKey || !readyRef.current || !enabledRef.current) {
        return false;
      }
      const rawDocId = rawIdByScopeRef.current.get(flushedKey) ?? flushedKey;
      if (cancelledKeysRef.current.has(flushedKey)) {
        return false;
      }

      const isBackgroundKeySave =
        overrideKey !== undefined && flushedKey !== activeKeyRef.current;

      // Check offline status
      const currentlyOnline =
        typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
          ? navigator.onLine
          : true;

      if (!currentlyOnline) {
        if (isMountedRef.current && activeKeyRef.current === flushedKey) {
          setStatus('offline');
          setIsConfirmedSaved(false);
        }
        return false;
      }

      const storedFailedBeforeLock = failedSavesByKeyRef.current.get(flushedKey);
      const candidateDataBeforeLock =
        overrideData !== undefined
          ? overrideData
          : activeKeyRef.current === flushedKey
          ? lastSavedJsonRef.current !== null &&
            lastSavedJsonRef.current === serializeSnapshot(dataRef.current) &&
            storedFailedBeforeLock
            ? storedFailedBeforeLock.data
            : dataRef.current
          : latestDataByIdRef.current.get(flushedKey) ??
            storedFailedBeforeLock?.data ??
            dataRef.current;
      const candidateJsonBeforeLock = serializeSnapshot(candidateDataBeforeLock);
      const candidateVersionBeforeLock = ignoreConflict
        ? null
        : overrideExpectedVersion !== undefined
        ? overrideExpectedVersion
        : activeKeyRef.current === flushedKey
        ? expectedVersionRef.current
        : expectedVersionByKeyRef.current.get(flushedKey) ?? null;

      // Concurrency lock: await in-flight save before starting another
      if (inFlightPromiseRef.current) {
        const prevInFlightMeta = inFlightMetaRef.current;
        try {
          const prevOk = await inFlightPromiseRef.current;
          if (cancelledKeysRef.current.has(flushedKey)) {
            return false;
          }
          const latestAfterAwaitData =
            overrideData !== undefined
              ? overrideData
              : activeKeyRef.current === flushedKey
              ? dataRef.current
              : latestDataByIdRef.current.get(flushedKey) ?? dataRef.current;
          const latestAfterAwaitJson = serializeSnapshot(latestAfterAwaitData);
          const sameAsInFlight = Boolean(
            prevInFlightMeta &&
              prevInFlightMeta.key === flushedKey &&
              prevInFlightMeta.json === candidateJsonBeforeLock &&
              prevInFlightMeta.json === latestAfterAwaitJson &&
              prevInFlightMeta.version === candidateVersionBeforeLock
          );
          if (prevOk && !ignoreConflict && sameAsInFlight) {
            return true;
          }
          if (!prevOk && !ignoreConflict && sameAsInFlight) {
            // Do not immediately fire a duplicate retry when the exact same payload/version just failed.
            return false;
          }
          if (
            prevOk &&
            !ignoreConflict &&
            !isBackgroundKeySave &&
            activeKeyRef.current === flushedKey &&
            !failedSavesByKeyRef.current.has(flushedKey) &&
            lastSavedJsonRef.current !== null &&
            lastSavedJsonRef.current === serializeSnapshot(dataRef.current)
          ) {
            return true;
          }
        } catch {
          if (
            !ignoreConflict &&
            prevInFlightMeta &&
            prevInFlightMeta.key === flushedKey &&
            prevInFlightMeta.json === candidateJsonBeforeLock
          ) {
            return false;
          }
        }
      }

      if (cancelledKeysRef.current.has(flushedKey)) {
        return false;
      }

      const storedFailed = failedSavesByKeyRef.current.get(flushedKey);
      const payloadData =
        overrideData !== undefined
          ? overrideData
          : activeKeyRef.current === flushedKey
          ? lastSavedJsonRef.current !== null &&
            lastSavedJsonRef.current === serializeSnapshot(dataRef.current) &&
            storedFailed
            ? storedFailed.data
            : dataRef.current
          : latestDataByIdRef.current.get(flushedKey) ?? storedFailed?.data ?? dataRef.current;

      const normalizedJsonToSave = serializeSnapshot(payloadData);
      const baselineForFlushed =
        activeKeyRef.current === flushedKey
          ? lastSavedJsonRef.current
          : lastSavedJsonByKeyRef.current.get(flushedKey) ?? null;
      if (
        !ignoreConflict &&
        !storedFailed &&
        baselineForFlushed !== null &&
        baselineForFlushed === normalizedJsonToSave
      ) {
        return true;
      }

      const rawPayloadJson = JSON.stringify(payloadData);
      const payloadBytes =
        typeof TextEncoder !== 'undefined'
          ? new TextEncoder().encode(rawPayloadJson).length
          : rawPayloadJson.length * 2;
      const allowKeepalive = keepalive && payloadBytes <= MAX_KEEPALIVE_BYTES;
      const versionToSend = ignoreConflict
        ? null
        : overrideExpectedVersion !== undefined
        ? overrideExpectedVersion
        : activeKeyRef.current === flushedKey
        ? expectedVersionRef.current
        : expectedVersionByKeyRef.current.get(flushedKey) ?? null;

      const saveSeq = ++saveSeqRef.current;
      const saveRevision = revisionByKeyRef.current.get(flushedKey) ?? 0;

      const saveOperation = (async (): Promise<boolean> => {
        if (isMountedRef.current && activeKeyRef.current === flushedKey) {
          setStatus('saving');
          setError(null);
          setIsConfirmedSaved(false);
        }

        try {
          const res = await onSaveRef.current({
            id: rawDocId,
            data: payloadData,
            expectedVersion: versionToSend,
            ...(allowKeepalive ? { keepalive: true } : {}),
          });

          if (cancelledKeysRef.current.has(flushedKey)) {
            return false;
          }

          // Guard against out-of-order stale acks for the same scope
          const lastAppliedSeq = lastAppliedSeqByKeyRef.current.get(flushedKey) ?? 0;
          if (saveSeq < lastAppliedSeq) {
            return true;
          }
          lastAppliedSeqByKeyRef.current.set(flushedKey, saveSeq);

          const resolvedSavedJson =
            res && typeof res === 'object' && 'savedData' in res && res.savedData !== undefined
              ? serializeSnapshot(res.savedData)
              : normalizedJsonToSave;
          const savedAtNow = new Date();

          failedSavesByKeyRef.current.delete(flushedKey);
          lastSavedJsonByKeyRef.current.set(flushedKey, resolvedSavedJson);
          if (res?.version !== undefined && res.version !== null) {
            expectedVersionByKeyRef.current.set(flushedKey, res.version);
          }

          const latestRevForKey = revisionByKeyRef.current.get(flushedKey) ?? 0;
          const latestDataForKey =
            activeKeyRef.current === flushedKey
              ? dataRef.current
              : latestDataByIdRef.current.get(flushedKey) ?? payloadData;
          const latestNormalizedJsonForKey = serializeSnapshot(latestDataForKey);
          const ackConfirmsLatest =
            latestRevForKey === saveRevision &&
            resolvedSavedJson === latestNormalizedJsonForKey;

          if (ackConfirmsLatest) {
            confirmedRevisionByKeyRef.current.set(flushedKey, saveRevision);
            lastSavedAtByKeyRef.current.set(flushedKey, savedAtNow);
          }

          if (activeKeyRef.current === flushedKey) {
            lastSavedJsonRef.current = resolvedSavedJson;
          }

          if (!isMountedRef.current) return true;

          // Only update visible UI status if flushedKey is STILL the currently active scope!
          if (activeKeyRef.current === flushedKey) {
            const activeCurrentJson = serializeSnapshot(dataRef.current);
            if (
              pendingSaveTimerRef.current &&
              pendingTimerKeyRef.current === flushedKey &&
              ackConfirmsLatest
            ) {
              clearTimeout(pendingSaveTimerRef.current);
              pendingSaveTimerRef.current = null;
              pendingTimerKeyRef.current = null;
            }
            if (ackConfirmsLatest && res?.version !== undefined && res.version !== null) {
              expectedVersionRef.current = res.version;
            } else if (!ackConfirmsLatest) {
              expectedVersionRef.current = expectedVersionPropRef.current;
            }
            if (!ackConfirmsLatest || lastSavedJsonRef.current !== activeCurrentJson) {
              // Edit B happened while write A was in flight -> NEVER clear B's dirty indicator!
              setIsConfirmedSaved(false);
              setError(null);
              setStatus('dirty');
              if (
                readyRef.current &&
                enabledRef.current &&
                !pendingSaveTimerRef.current &&
                !cancelledKeysRef.current.has(flushedKey)
              ) {
                pendingTimerKeyRef.current = flushedKey;
                pendingSaveTimerRef.current = setTimeout(() => {
                  pendingSaveTimerRef.current = null;
                  pendingTimerKeyRef.current = null;
                  void executeSave(false, flushedKey);
                }, debounceMsRef.current);
              }
            } else {
              setLastSavedAt(savedAtNow);
              setIsConfirmedSaved(true);
              setError(null);
              setStatus('saved');
            }
          }
          return true;
        } catch (err: unknown) {
          if (cancelledKeysRef.current.has(flushedKey)) {
            return false;
          }
          if (!isMountedRef.current) return false;

          const errorObj = err instanceof Error ? err : new Error(String(err));
          const is409 =
            (err as { status?: number })?.status === 409 ||
            (err as { statusCode?: number })?.statusCode === 409 ||
            errorObj.message.includes('409') ||
            errorObj.name === 'ConflictError';

          failedSavesByKeyRef.current.set(flushedKey, {
            data: payloadData,
            expectedVersion: versionToSend,
            error: errorObj,
            isConflict: is409,
          });

          // Prevent cross-item contamination: only update status/error if flushedKey is still active!
          if (activeKeyRef.current === flushedKey) {
            setIsConfirmedSaved(false);
            if (is409) {
              setStatus('conflict');
              const serverVersion = (err as { serverVersion?: number | string })?.serverVersion;
              onConflictRef.current?.(serverVersion);
            } else {
              setStatus('error');
              setError(errorObj);
              onErrorRef.current?.(errorObj);
            }
          }
          return false;
        } finally {
          if (inFlightMetaRef.current?.seq === saveSeq) {
            inFlightPromiseRef.current = null;
            inFlightMetaRef.current = null;
          }
        }
      })();

      inFlightMetaRef.current = {
        key: flushedKey,
        json: normalizedJsonToSave,
        version: versionToSend,
        revision: saveRevision,
        seq: saveSeq,
      };
      inFlightPromiseRef.current = saveOperation;
      return saveOperation;
    },
    [resolveScopeKeyArg, serializeSnapshot]
  );

  // Flush unsaved dirty payload with keepalive on <debounceMs unmount, pagehide, or hidden tab
  const flushDirtyWithKeepalive = useCallback(() => {
    const key = pendingTimerKeyRef.current ?? activeKeyRef.current;
    const hadPendingTimer = pendingSaveTimerRef.current !== null;
    if (pendingSaveTimerRef.current) {
      clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
      pendingTimerKeyRef.current = null;
    }
    if (!keepaliveOnUnloadRef.current) return;
    if (!key || !readyRef.current || !enabledRef.current) return;
    if (cancelledKeysRef.current.has(key)) return;
    if (failedSavesByKeyRef.current.get(key)?.isConflict) return;
    if (hasUserEditRef.current === false) return;

    const latestData =
      key === activeKeyRef.current
        ? dataRef.current
        : latestDataByIdRef.current.get(key) ?? dataRef.current;
    const baselineJson =
      key === activeKeyRef.current
        ? lastSavedJsonRef.current
        : lastSavedJsonByKeyRef.current.get(key) ?? null;
    const latestJson = serializeSnapshot(latestData);

    if (
      baselineJson !== null &&
      baselineJson !== latestJson &&
      (hadPendingTimer || !failedSavesByKeyRef.current.has(key))
    ) {
      const ver =
        key === activeKeyRef.current
          ? expectedVersionRef.current
          : expectedVersionByKeyRef.current.get(key) ?? null;
      const inFlight = inFlightMetaRef.current;
      if (
        inFlight &&
        inFlight.key === key &&
        inFlight.json === latestJson &&
        inFlight.version === ver
      ) {
        return;
      }
      void executeSave(false, key, latestData, ver, true);
    }
  }, [executeSave, serializeSnapshot]);

  // Track mounted status + <900ms unmount flush + pagehide / visibilitychange flush
  useEffect(() => {
    isMountedRef.current = true;

    const handlePageHide = () => {
      flushDirtyWithKeepalive();
    };
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushDirtyWithKeepalive();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      isMountedRef.current = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (intervalTimerRef.current) {
        clearInterval(intervalTimerRef.current);
        intervalTimerRef.current = null;
      }
      flushDirtyWithKeepalive();
    };
  }, [flushDirtyWithKeepalive]);

  // Manual flush method (retries active key's pending or failed payload)
  const flush = useCallback(async (): Promise<boolean> => {
    if (pendingSaveTimerRef.current) {
      clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
      pendingTimerKeyRef.current = null;
    }
    return executeSave(false);
  }, [executeSave]);

  // Update canonical baseline without marking dirty, triggering PATCH, or showing 'saved'
  const syncBaseline = useCallback(
    (overrideBaselineData?: T) => {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
      const target = overrideBaselineData !== undefined ? overrideBaselineData : dataRef.current;
      if (overrideBaselineData !== undefined) {
        dataRef.current = overrideBaselineData;
      }
      const cleanJson = serializeSnapshot(target);
      lastSavedJsonRef.current = cleanJson;
      if (activeKeyRef.current) {
        failedSavesByKeyRef.current.delete(activeKeyRef.current);
        lastSavedJsonByKeyRef.current.set(activeKeyRef.current, cleanJson);
        lastObservedJsonByKeyRef.current.set(activeKeyRef.current, cleanJson);
        if (overrideBaselineData !== undefined) {
          latestDataByIdRef.current.set(activeKeyRef.current, overrideBaselineData);
        }
      }
      if (isMountedRef.current) {
        setError(null);
        setStatus((prev) => (prev === 'dirty' || prev === 'error' ? 'idle' : prev));
      }
    },
    [serializeSnapshot]
  );

  // Mark clean (e.g. after initial fetch or authoritative server provision)
  const markClean = useCallback(
    (overrideCleanData?: T) => {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
      const cleanTarget = overrideCleanData !== undefined ? overrideCleanData : dataRef.current;
      if (overrideCleanData !== undefined) {
        dataRef.current = overrideCleanData;
      }
      const cleanJson = serializeSnapshot(cleanTarget);
      lastSavedJsonRef.current = cleanJson;
      if (activeKeyRef.current) {
        const rev = revisionByKeyRef.current.get(activeKeyRef.current) ?? 0;
        confirmedRevisionByKeyRef.current.set(activeKeyRef.current, rev);
        failedSavesByKeyRef.current.delete(activeKeyRef.current);
        lastSavedJsonByKeyRef.current.set(activeKeyRef.current, cleanJson);
        lastObservedJsonByKeyRef.current.set(activeKeyRef.current, cleanJson);
        if (overrideCleanData !== undefined) {
          latestDataByIdRef.current.set(activeKeyRef.current, overrideCleanData);
        }
      }
      if (isMountedRef.current) {
        setIsConfirmedSaved(true);
        setStatus('saved');
        setError(null);
      }
    },
    [serializeSnapshot]
  );

  // Cancel pending/queued/auto-flush save for targetKey (or active key if omitted)
  const cancelPending = useCallback(
    (targetKey?: string) => {
      const keyToCancel = resolveScopeKeyArg(targetKey);
      if (keyToCancel) {
        cancelledKeysRef.current.add(keyToCancel);
        failedSavesByKeyRef.current.delete(keyToCancel);
        latestDataByIdRef.current.delete(keyToCancel);
      }
      if (
        !keyToCancel ||
        keyToCancel === pendingTimerKeyRef.current ||
        keyToCancel === activeKeyRef.current
      ) {
        if (pendingSaveTimerRef.current) {
          clearTimeout(pendingSaveTimerRef.current);
          pendingSaveTimerRef.current = null;
          pendingTimerKeyRef.current = null;
        }
      }
      if (!keyToCancel || keyToCancel === activeKeyRef.current) {
        lastSavedJsonRef.current = serializeSnapshot(dataRef.current);
        if (isMountedRef.current) {
          setIsConfirmedSaved(false);
          setStatus('idle');
          setError(null);
        }
      }
    },
    [resolveScopeKeyArg, serializeSnapshot]
  );

  // Re-enable saving and mark dirty for targetKey (e.g. after Undo Delete)
  const markDirty = useCallback(
    (targetKey?: string) => {
      const keyToMark = resolveScopeKeyArg(targetKey);
      if (keyToMark) {
        cancelledKeysRef.current.delete(keyToMark);
        revisionByKeyRef.current.set(keyToMark, (revisionByKeyRef.current.get(keyToMark) ?? 0) + 1);
      }
      if (!keyToMark || keyToMark === activeKeyRef.current) {
        if (activeKeyRef.current) {
          latestDataByIdRef.current.set(activeKeyRef.current, dataRef.current);
        }
        lastSavedJsonRef.current = '';
        if (isMountedRef.current) {
          setIsConfirmedSaved(false);
          setStatus('dirty');
          setError(null);
        }
        if (pendingSaveTimerRef.current) {
          clearTimeout(pendingSaveTimerRef.current);
          pendingSaveTimerRef.current = null;
          pendingTimerKeyRef.current = null;
        }
        if (readyRef.current && enabledRef.current && activeKeyRef.current) {
          const scheduledKey = activeKeyRef.current;
          pendingTimerKeyRef.current = scheduledKey;
          pendingSaveTimerRef.current = setTimeout(() => {
            pendingSaveTimerRef.current = null;
            pendingTimerKeyRef.current = null;
            void executeSave(false, scheduledKey);
          }, debounceMsRef.current);
        }
      }
    },
    [executeSave, resolveScopeKeyArg]
  );

  // Overwrite conflict
  const resolveConflictByOverwriting = useCallback(async (): Promise<boolean> => {
    return executeSave(true);
  }, [executeSave]);

  // Track online/offline browser events
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      const currentKey = activeKeyRef.current;
      if (currentKey && cancelledKeysRef.current.has(currentKey)) {
        return;
      }
      // If there was an unsaved change queued while offline, flush immediately
      if (
        hasUserEditRef.current !== false &&
        lastSavedJsonRef.current !== null &&
        lastSavedJsonRef.current !== serializeSnapshot(dataRef.current)
      ) {
        void executeSave(false);
      } else if (status === 'offline') {
        setStatus('idle');
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      setIsConfirmedSaved(false);
      setStatus('offline');
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }
  }, [executeSave, serializeSnapshot, status]);

  // Initialize baseline snapshot once ready
  useEffect(() => {
    if (ready && lastSavedJsonRef.current === null) {
      lastSavedJsonRef.current = currentJson;
      if (scopeKey) {
        lastSavedJsonByKeyRef.current.set(scopeKey, currentJson);
        lastObservedJsonByKeyRef.current.set(scopeKey, currentJson);
      }
    }
  }, [ready, currentJson, scopeKey]);

  // Debounce effect on data change
  useEffect(() => {
    if (!ready || !enabled || !scopeKey) {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
      return;
    }
    if (prevIdRef.current !== scopeKey) {
      const prevScopeKey = prevIdRef.current;
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
        if (
          prevScopeKey &&
          !cancelledKeysRef.current.has(prevScopeKey) &&
          latestDataByIdRef.current.has(prevScopeKey)
        ) {
          const prevData = latestDataByIdRef.current.get(prevScopeKey)!;
          const prevBaseline = lastSavedJsonByKeyRef.current.get(prevScopeKey) ?? null;
          const prevLatestJson = serializeSnapshot(prevData);
          if (prevBaseline === null || prevBaseline !== prevLatestJson) {
            const prevVer = expectedVersionByKeyRef.current.get(prevScopeKey) ?? null;
            void executeSave(false, prevScopeKey, prevData, prevVer);
          }
        }
      }
      prevIdRef.current = scopeKey;
      const existingFailed = failedSavesByKeyRef.current.get(scopeKey);
      if (existingFailed) {
        lastSavedJsonRef.current = lastSavedJsonByKeyRef.current.get(scopeKey) ?? currentJson;
        setLastSavedAt(lastSavedAtByKeyRef.current.get(scopeKey) ?? null);
        setIsConfirmedSaved(false);
        setError(existingFailed.isConflict ? null : existingFailed.error);
        setStatus(existingFailed.isConflict ? 'conflict' : 'error');
      } else {
        const knownSavedAt = lastSavedAtByKeyRef.current.get(scopeKey) ?? null;
        const knownBaseline = lastSavedJsonByKeyRef.current.get(scopeKey);
        if (hasUserEdit === false || knownBaseline === undefined) {
          lastSavedJsonRef.current = currentJson;
          lastSavedJsonByKeyRef.current.set(scopeKey, currentJson);
        } else {
          lastSavedJsonRef.current = knownBaseline;
        }
        lastObservedJsonByKeyRef.current.set(scopeKey, currentJson);
        const currentRev = revisionByKeyRef.current.get(scopeKey) ?? 0;
        const confirmedRev = confirmedRevisionByKeyRef.current.get(scopeKey);
        const isSavedClean =
          Boolean(knownSavedAt) &&
          confirmedRev === currentRev &&
          lastSavedJsonRef.current === currentJson;
        setLastSavedAt(isSavedClean ? knownSavedAt : null);
        setIsConfirmedSaved(isSavedClean);
        setError(null);
        setStatus('idle');
      }
      return;
    }

    if (lastSavedJsonRef.current === null) {
      lastSavedJsonRef.current = currentJson;
      lastSavedJsonByKeyRef.current.set(scopeKey, currentJson);
      lastObservedJsonByKeyRef.current.set(scopeKey, currentJson);
      return;
    }

    // Async hydration/enrichment prior to real user edit updates canonical baseline ONLY
    if (hasUserEdit === false) {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
      if (!failedSavesByKeyRef.current.has(scopeKey)) {
        lastSavedJsonRef.current = currentJson;
        lastSavedJsonByKeyRef.current.set(scopeKey, currentJson);
        lastObservedJsonByKeyRef.current.set(scopeKey, currentJson);
      }
      return;
    }

    const prevObserved = lastObservedJsonByKeyRef.current.get(scopeKey);
    if (prevObserved !== currentJson) {
      lastObservedJsonByKeyRef.current.set(scopeKey, currentJson);
      revisionByKeyRef.current.set(
        scopeKey,
        (revisionByKeyRef.current.get(scopeKey) ?? 0) + 1
      );
    }

    const hasInFlightPayloadMismatch = Boolean(
      inFlightPromiseRef.current &&
        inFlightMetaRef.current &&
        inFlightMetaRef.current.key === scopeKey &&
        inFlightMetaRef.current.json !== currentJson
    );

    if (lastSavedJsonRef.current === currentJson && !hasInFlightPayloadMismatch) {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
      // If user reverted edit back to baseline before debounce fired, clear dirty state cleanly
      if (!failedSavesByKeyRef.current.has(scopeKey)) {
        const currentRev = revisionByKeyRef.current.get(scopeKey) ?? 0;
        const confirmedRev = confirmedRevisionByKeyRef.current.get(scopeKey);
        const hasConfirmed =
          Boolean(lastSavedAtByKeyRef.current.get(scopeKey)) &&
          confirmedRev === currentRev;
        setIsConfirmedSaved(hasConfirmed);
        setStatus((prev) =>
          prev === 'dirty' ? (hasConfirmed ? 'saved' : 'idle') : prev
        );
      }
      return;
    }

    // Data has genuinely changed on the active key -> lift any prior cancellation (e.g., after Undo Delete)
    cancelledKeysRef.current.delete(scopeKey);
    latestDataByIdRef.current.set(scopeKey, dataRef.current);
    setIsConfirmedSaved(false);

    const currentlyOnline =
      typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
        ? navigator.onLine
        : true;

    if (!currentlyOnline) {
      setStatus('offline');
      return;
    }

    setStatus('dirty');

    if (pendingSaveTimerRef.current) {
      clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
      pendingTimerKeyRef.current = null;
    }

    const scheduledKey = scopeKey;
    pendingTimerKeyRef.current = scheduledKey;
    pendingSaveTimerRef.current = setTimeout(() => {
      pendingSaveTimerRef.current = null;
      pendingTimerKeyRef.current = null;
      void executeSave(false, scheduledKey);
    }, debounceMs);
  }, [currentJson, ready, enabled, scopeKey, hasUserEdit, debounceMs, executeSave, serializeSnapshot]);

  // 30s Periodic save fallback if dirty or self-healing retry after transient error
  useEffect(() => {
    if (!ready || !enabled || intervalMs <= 0) return;

    intervalTimerRef.current = setInterval(() => {
      const currentKey = activeKeyRef.current;
      if (!currentKey || cancelledKeysRef.current.has(currentKey)) return;
      if (hasUserEditRef.current === false) return;
      const failedEntry = failedSavesByKeyRef.current.get(currentKey);
      const hasUnsavedDiff =
        lastSavedJsonRef.current !== null &&
        lastSavedJsonRef.current !== serializeSnapshot(dataRef.current);
      const hasRecoverableFailure = Boolean(failedEntry && !failedEntry.isConflict);
      if ((hasUnsavedDiff || hasRecoverableFailure) && !inFlightPromiseRef.current) {
        void executeSave(false, currentKey);
      }
    }, intervalMs);

    return () => {
      if (intervalTimerRef.current) {
        clearInterval(intervalTimerRef.current);
        intervalTimerRef.current = null;
      }
    };
  }, [ready, enabled, intervalMs, executeSave, serializeSnapshot]);

  return {
    status,
    lastSavedAt,
    error,
    dirty: isDirty,
    isOnline,
    isConfirmedSaved,
    flush,
    markClean,
    syncBaseline,
    markDirty,
    cancelPending,
    resolveConflictByOverwriting,
  };
}
