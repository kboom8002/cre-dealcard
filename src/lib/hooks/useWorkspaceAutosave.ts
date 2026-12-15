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
  /** Whether the workspace is ready (initial data loaded) */
  ready?: boolean;
  /** Whether autosave is currently enabled */
  enabled?: boolean;
  /** Current payload data to be saved */
  data: T;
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

export interface UseWorkspaceAutosaveResult<T = unknown> {
  status: WorkspaceAutosaveStatus;
  lastSavedAt: Date | null;
  error: Error | null;
  dirty: boolean;
  isOnline: boolean;
  /** Immediately flushes pending changes */
  flush: () => Promise<boolean>;
  /** Manually marks current (or supplied) state as clean */
  markClean(overrideCleanData?: T): void;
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

export function useWorkspaceAutosave<T>(
  options: UseWorkspaceAutosaveOptions<T>
): UseWorkspaceAutosaveResult<T> {
  const {
    id,
    ready = true,
    enabled = true,
    data,
    expectedVersion = null,
    debounceMs = 1200,
    intervalMs = 30000,
    keepaliveOnUnload = true,
    onSave,
    onConflict,
    onError,
  } = options;

  const [status, setStatus] = useState<WorkspaceAutosaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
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
  const activeKeyRef = useRef<string | null>(id);
  const readyRef = useRef<boolean>(ready);
  const enabledRef = useRef<boolean>(enabled);
  const debounceMsRef = useRef<number>(debounceMs);
  const keepaliveOnUnloadRef = useRef<boolean>(keepaliveOnUnload);
  const expectedVersionRef = useRef<number | string | null>(expectedVersion);
  const onSaveRef = useRef(onSave);
  const onConflictRef = useRef(onConflict);
  const onErrorRef = useRef(onError);

  const lastSavedJsonRef = useRef<string | null>(null);
  const lastSavedJsonByKeyRef = useRef<Map<string, string>>(new Map());
  const lastSavedAtByKeyRef = useRef<Map<string, Date>>(new Map());
  const expectedVersionByKeyRef = useRef<Map<string, number | string | null>>(new Map());
  const failedSavesByKeyRef = useRef<Map<string, FailedSaveEntry<T>>>(new Map());
  const cancelledKeysRef = useRef<Set<string>>(new Set());

  const prevIdRef = useRef<string | null>(id);
  const latestDataByIdRef = useRef<Map<string, T>>(new Map());
  const pendingSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pendingTimerKeyRef = useRef<string | null>(null);
  const intervalTimerRef = useRef<NodeJS.Timeout | null>(null);
  const inFlightPromiseRef = useRef<Promise<boolean> | null>(null);
  const inFlightMetaRef = useRef<{
    key: string;
    json: string;
    version: number | string | null;
  } | null>(null);
  const isMountedRef = useRef<boolean>(true);

  // Synchronously track active key & latest data during render so <900ms unmount / item switch never loses edits
  activeKeyRef.current = id;
  idRef.current = id;
  dataRef.current = data;
  readyRef.current = ready;
  enabledRef.current = enabled;
  keepaliveOnUnloadRef.current = keepaliveOnUnload;
  onSaveRef.current = onSave;
  if (id && !cancelledKeysRef.current.has(id)) {
    latestDataByIdRef.current.set(id, data);
  }

  // Keep refs up to date
  useEffect(() => {
    dataRef.current = data;
    idRef.current = id;
    activeKeyRef.current = id;
    if (id && !cancelledKeysRef.current.has(id)) {
      latestDataByIdRef.current.set(id, data);
    }
    if (id) {
      expectedVersionByKeyRef.current.set(id, expectedVersion);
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

  const currentJson = JSON.stringify(data);
  const hasFailedCurrentKey = Boolean(id && failedSavesByKeyRef.current.has(id));
  const isDirty =
    (lastSavedJsonRef.current !== null && lastSavedJsonRef.current !== currentJson) ||
    hasFailedCurrentKey;

  // Execute the actual save
  const executeSave = useCallback(
    async (
      ignoreConflict: boolean = false,
      overrideId?: string | null,
      overrideData?: T,
      overrideExpectedVersion?: number | string | null,
      keepalive: boolean = false
    ): Promise<boolean> => {
      const flushedKey = overrideId ?? activeKeyRef.current;
      if (!flushedKey || !readyRef.current || !enabledRef.current) {
        return false;
      }
      if (cancelledKeysRef.current.has(flushedKey)) {
        return false;
      }

      const isBackgroundKeySave =
        overrideId !== undefined && overrideId !== activeKeyRef.current;

      // Check offline status
      const currentlyOnline =
        typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
          ? navigator.onLine
          : true;

      if (!currentlyOnline) {
        if (isMountedRef.current && activeKeyRef.current === flushedKey) {
          setStatus('offline');
        }
        return false;
      }

      const storedFailedBeforeLock = failedSavesByKeyRef.current.get(flushedKey);
      const candidateDataBeforeLock =
        overrideData !== undefined
          ? overrideData
          : activeKeyRef.current === flushedKey
          ? lastSavedJsonRef.current !== null &&
            lastSavedJsonRef.current === JSON.stringify(dataRef.current) &&
            storedFailedBeforeLock
            ? storedFailedBeforeLock.data
            : dataRef.current
          : latestDataByIdRef.current.get(flushedKey) ??
            storedFailedBeforeLock?.data ??
            dataRef.current;
      const candidateJsonBeforeLock = JSON.stringify(candidateDataBeforeLock);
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
          const latestAfterAwaitJson = JSON.stringify(latestAfterAwaitData);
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
            lastSavedJsonRef.current === JSON.stringify(dataRef.current)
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
            lastSavedJsonRef.current === JSON.stringify(dataRef.current) &&
            storedFailed
            ? storedFailed.data
            : dataRef.current
          : latestDataByIdRef.current.get(flushedKey) ?? storedFailed?.data ?? dataRef.current;

      const jsonToSave = JSON.stringify(payloadData);
      const payloadBytes =
        typeof TextEncoder !== 'undefined'
          ? new TextEncoder().encode(jsonToSave).length
          : jsonToSave.length * 2;
      const allowKeepalive = keepalive && payloadBytes <= MAX_KEEPALIVE_BYTES;
      const versionToSend = ignoreConflict
        ? null
        : overrideExpectedVersion !== undefined
        ? overrideExpectedVersion
        : activeKeyRef.current === flushedKey
        ? expectedVersionRef.current
        : expectedVersionByKeyRef.current.get(flushedKey) ?? null;

      const saveOperation = (async (): Promise<boolean> => {
        if (isMountedRef.current && activeKeyRef.current === flushedKey) {
          setStatus('saving');
          setError(null);
        }

        try {
          const res = await onSaveRef.current({
            id: flushedKey,
            data: payloadData,
            expectedVersion: versionToSend,
            ...(allowKeepalive ? { keepalive: true } : {}),
          });

          if (cancelledKeysRef.current.has(flushedKey)) {
            return false;
          }

          const resolvedSavedJson =
            res && typeof res === 'object' && 'savedData' in res && res.savedData !== undefined
              ? JSON.stringify(res.savedData)
              : jsonToSave;
          const savedAtNow = new Date();

          failedSavesByKeyRef.current.delete(flushedKey);
          lastSavedJsonByKeyRef.current.set(flushedKey, resolvedSavedJson);
          lastSavedAtByKeyRef.current.set(flushedKey, savedAtNow);
          if (res?.version !== undefined && res.version !== null) {
            expectedVersionByKeyRef.current.set(flushedKey, res.version);
          }
          if (activeKeyRef.current === flushedKey) {
            lastSavedJsonRef.current = resolvedSavedJson;
          }

          if (!isMountedRef.current) return true;

          // Only update visible UI status if flushedKey is STILL the currently selected item!
          if (activeKeyRef.current === flushedKey) {
            const activeCurrentJson = JSON.stringify(dataRef.current);
            if (
              pendingSaveTimerRef.current &&
              pendingTimerKeyRef.current === flushedKey &&
              lastSavedJsonRef.current === activeCurrentJson
            ) {
              clearTimeout(pendingSaveTimerRef.current);
              pendingSaveTimerRef.current = null;
              pendingTimerKeyRef.current = null;
            }
            if (res?.version !== undefined && res.version !== null) {
              expectedVersionRef.current = res.version;
            }
            setLastSavedAt(savedAtNow);
            setError(null);
            if (lastSavedJsonRef.current !== activeCurrentJson) {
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
          inFlightPromiseRef.current = null;
          inFlightMetaRef.current = null;
        }
      })();

      inFlightMetaRef.current = {
        key: flushedKey,
        json: jsonToSave,
        version: versionToSend,
      };
      inFlightPromiseRef.current = saveOperation;
      return saveOperation;
    },
    []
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

    const latestData =
      key === activeKeyRef.current
        ? dataRef.current
        : latestDataByIdRef.current.get(key) ?? dataRef.current;
    const baselineJson =
      key === activeKeyRef.current
        ? lastSavedJsonRef.current
        : lastSavedJsonByKeyRef.current.get(key) ?? null;
    const latestJson = JSON.stringify(latestData);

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
  }, [executeSave]);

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

  // Mark clean (e.g. after initial fetch or authoritative server provision)
  const markClean = useCallback((overrideCleanData?: T) => {
    if (pendingSaveTimerRef.current) {
      clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
      pendingTimerKeyRef.current = null;
    }
    const cleanTarget = overrideCleanData !== undefined ? overrideCleanData : dataRef.current;
    if (overrideCleanData !== undefined) {
      dataRef.current = overrideCleanData;
    }
    const cleanJson = JSON.stringify(cleanTarget);
    lastSavedJsonRef.current = cleanJson;
    if (activeKeyRef.current) {
      failedSavesByKeyRef.current.delete(activeKeyRef.current);
      lastSavedJsonByKeyRef.current.set(activeKeyRef.current, cleanJson);
      if (overrideCleanData !== undefined) {
        latestDataByIdRef.current.set(activeKeyRef.current, overrideCleanData);
      }
    }
    if (isMountedRef.current) {
      setStatus('saved');
      setError(null);
    }
  }, []);

  // Cancel pending/queued/auto-flush save for targetKey (or active key if omitted)
  const cancelPending = useCallback((targetKey?: string) => {
    const keyToCancel = targetKey ?? activeKeyRef.current;
    if (keyToCancel) {
      cancelledKeysRef.current.add(keyToCancel);
      failedSavesByKeyRef.current.delete(keyToCancel);
      latestDataByIdRef.current.delete(keyToCancel);
    }
    if (!targetKey || targetKey === pendingTimerKeyRef.current || targetKey === activeKeyRef.current) {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
    }
    if (!targetKey || targetKey === activeKeyRef.current) {
      lastSavedJsonRef.current = JSON.stringify(dataRef.current);
      if (isMountedRef.current) {
        setStatus('idle');
        setError(null);
      }
    }
  }, []);

  // Re-enable saving and mark dirty for targetKey (e.g. after Undo Delete)
  const markDirty = useCallback(
    (targetKey?: string) => {
      const keyToMark = targetKey ?? activeKeyRef.current;
      if (keyToMark) {
        cancelledKeysRef.current.delete(keyToMark);
      }
      if (!targetKey || targetKey === activeKeyRef.current) {
        if (activeKeyRef.current) {
          latestDataByIdRef.current.set(activeKeyRef.current, dataRef.current);
        }
        lastSavedJsonRef.current = '';
        if (isMountedRef.current) {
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
    [executeSave]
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
        lastSavedJsonRef.current !== null &&
        lastSavedJsonRef.current !== JSON.stringify(dataRef.current)
      ) {
        void executeSave(false);
      } else if (status === 'offline') {
        setStatus('idle');
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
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
  }, [executeSave, status]);

  // Initialize baseline snapshot once ready
  useEffect(() => {
    if (ready && lastSavedJsonRef.current === null) {
      lastSavedJsonRef.current = currentJson;
      if (id) {
        lastSavedJsonByKeyRef.current.set(id, currentJson);
      }
    }
  }, [ready, currentJson, id]);

  // Debounce effect on data change
  useEffect(() => {
    if (!ready || !enabled || !id) {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
      return;
    }
    if (prevIdRef.current !== id) {
      const prevId = prevIdRef.current;
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
        if (
          prevId &&
          !cancelledKeysRef.current.has(prevId) &&
          latestDataByIdRef.current.has(prevId)
        ) {
          const prevData = latestDataByIdRef.current.get(prevId)!;
          const prevVer = expectedVersionByKeyRef.current.get(prevId) ?? null;
          void executeSave(false, prevId, prevData, prevVer);
        }
      }
      prevIdRef.current = id;
      const existingFailed = failedSavesByKeyRef.current.get(id);
      if (existingFailed) {
        lastSavedJsonRef.current = lastSavedJsonByKeyRef.current.get(id) ?? currentJson;
        setLastSavedAt(lastSavedAtByKeyRef.current.get(id) ?? null);
        setError(existingFailed.isConflict ? null : existingFailed.error);
        setStatus(existingFailed.isConflict ? 'conflict' : 'error');
      } else {
        lastSavedJsonRef.current = currentJson;
        lastSavedJsonByKeyRef.current.set(id, currentJson);
        setLastSavedAt(lastSavedAtByKeyRef.current.get(id) ?? null);
        setError(null);
        setStatus('idle');
      }
      return;
    }
    if (lastSavedJsonRef.current === null) {
      lastSavedJsonRef.current = currentJson;
      lastSavedJsonByKeyRef.current.set(id, currentJson);
      return;
    }

    const hasInFlightPayloadMismatch = Boolean(
      inFlightPromiseRef.current &&
        inFlightMetaRef.current &&
        inFlightMetaRef.current.key === id &&
        inFlightMetaRef.current.json !== currentJson
    );

    if (lastSavedJsonRef.current === currentJson && !hasInFlightPayloadMismatch) {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        pendingTimerKeyRef.current = null;
      }
      return;
    }

    // Data has genuinely changed on the active key -> lift any prior cancellation (e.g., after Undo Delete)
    cancelledKeysRef.current.delete(id);
    latestDataByIdRef.current.set(id, dataRef.current);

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

    const scheduledKey = id;
    pendingTimerKeyRef.current = scheduledKey;
    pendingSaveTimerRef.current = setTimeout(() => {
      pendingSaveTimerRef.current = null;
      pendingTimerKeyRef.current = null;
      void executeSave(false, scheduledKey);
    }, debounceMs);
  }, [currentJson, ready, enabled, id, debounceMs, executeSave]);

  // 30s Periodic save fallback if dirty or self-healing retry after transient error
  useEffect(() => {
    if (!ready || !enabled || intervalMs <= 0) return;

    intervalTimerRef.current = setInterval(() => {
      const currentKey = activeKeyRef.current;
      if (!currentKey || cancelledKeysRef.current.has(currentKey)) return;
      const failedEntry = failedSavesByKeyRef.current.get(currentKey);
      const hasUnsavedDiff =
        lastSavedJsonRef.current !== null &&
        lastSavedJsonRef.current !== JSON.stringify(dataRef.current);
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
  }, [ready, enabled, intervalMs, executeSave]);

  return {
    status,
    lastSavedAt,
    error,
    dirty: isDirty,
    isOnline,
    flush,
    markClean,
    markDirty,
    cancelPending,
    resolveConflictByOverwriting,
  };
}
