'use client';

/**
 * useEditionAutosave — 에디터 단일 저장 경로 (E-01)
 *
 * - 값이 바뀌면 3초 debounce 후 저장, 변경분이 남아 있으면 30초 주기로도 저장.
 * - 모든 최신 값은 ref 로 읽어 stale closure 가 없다(타이머가 오래된 상태를 저장하지 않음).
 * - 서명(signature)이 마지막 저장 서명과 다를 때만 저장(변경분만).
 * - PATCH /api/magazine/editions 에 expected_updated_at 을 실어 보내 다른 탭 덮어쓰기를 막는다(409 → conflict).
 * - 임시저장은 magazine_editions 만 쓴다. status 는 보내지 않는다(발행은 전용 엔드포인트).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTOSAVE_DEBOUNCE_MS,
  AUTOSAVE_INTERVAL_MS,
  SAVE_FAILURE_MESSAGES,
  classifySaveFailure,
  type EditionPatchPayload,
  type SaveFailureKind,
} from '@/lib/magazine/edition-save';

export type AutosaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict' | 'locked';

export interface AutosaveConflictEdition {
  id?: string;
  title?: string | null;
  status?: string | null;
  content?: Record<string, unknown> | null;
  field_note?: Record<string, unknown> | null;
  updated_at?: string | null;
}

export interface AutosaveConflictInfo {
  currentUpdatedAt: string | null;
  currentEdition: AutosaveConflictEdition | null;
}

export interface UseEditionAutosaveOptions {
  editionId: string | null;
  /** 초기 로드/복원이 끝나 저장을 시작해도 되는지 */
  ready: boolean;
  /** false 면 저장하지 않는다 (발행본 등) */
  enabled: boolean;
  /** 현재 폼의 변경 감지 서명 */
  signature: string;
  /** 현재 폼의 저장 payload (호출 시점의 최신 값) */
  getPayload: () => EditionPatchPayload;
  /** 서버가 마지막으로 알려준 updated_at */
  initialUpdatedAt: string | null;
  /** 명시적 사용자 편집 또는 후보 채택 시에만 증가하는 단조 세대 카운터 */
  userEditGeneration?: number;
}

export interface UseEditionAutosaveResult {
  status: AutosaveStatus;
  lastSavedAt: Date | null;
  /** 서버 DB가 반환한 정본 updated_at 타임스탬프 (클라이언트 시계 오차로 인한 동일 탭 허위 409 방지) */
  lastServerUpdatedAt: string | null;
  errorKind: SaveFailureKind | null;
  errorMessage: string | null;
  conflictInfo: AutosaveConflictInfo | null;
  /** 즉시 저장. 성공 true */
  saveNow: () => Promise<boolean>;
  /** 충돌 비교 후 사용자가 선택한 서버 버전(comparedUpdatedAt) 기준으로 저장 */
  saveWithExpectedUpdatedAt: (expectedUpdatedAt: string | null) => Promise<boolean>;
  /** 충돌 시: 서버 값을 무시하고 내 변경으로 덮어쓰기 (호환용 유지) */
  overwrite: () => Promise<boolean>;
  /** 외부(발행 등)에서 서버 updated_at 이 바뀐 경우 반영 */
  syncUpdatedAt: (updatedAt: string | null) => void;
  /** 충돌 비교에서 서버본 선택 시 기준선과 updated_at 을 서버본으로 동기화 */
  acceptServerState: (serverUpdatedAt: string | null, nextSignature?: string) => void;
  /** 현재 서명을 '저장됨' 기준선으로 (초기 복원 직후) */
  markClean: (signature?: string) => void;
  dirty: boolean;
}

interface SaveResponse {
  edition?: { updated_at?: string | null };
  error?: { code?: string; message?: string };
  currentUpdatedAt?: string | null;
  currentEdition?: AutosaveConflictEdition | null;
}

export function useEditionAutosave(opts: UseEditionAutosaveOptions): UseEditionAutosaveResult {
  const { editionId, ready, enabled, signature, getPayload, initialUpdatedAt, userEditGeneration } = opts;

  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [lastServerUpdatedAt, setLastServerUpdatedAt] = useState<string | null>(initialUpdatedAt);
  const [errorKind, setErrorKind] = useState<SaveFailureKind | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictInfo, setConflictInfo] = useState<AutosaveConflictInfo | null>(null);

  // ── 최신 값 ref (stale closure 방지) ──
  const signatureRef = useRef(signature);
  const getPayloadRef = useRef(getPayload);
  const editionIdRef = useRef(editionId);
  const enabledRef = useRef(enabled);
  const readyRef = useRef(ready);
  const userEditGenerationRef = useRef(userEditGeneration);
  const baselineEditGenRef = useRef<number>(userEditGeneration ?? 0);
  const updatedAtRef = useRef<string | null>(initialUpdatedAt);
  const hasAuthoritativeServerStampRef = useRef(false);
  const savedSignatureRef = useRef<string | null>(null);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastUnloadedSignatureRef = useRef<string | null>(null);
  const statusRef = useRef<AutosaveStatus>('idle');
  const mountedRef = useRef(true);
  const prevEditionIdRef = useRef<string | null>(editionId);

  useEffect(() => {
    signatureRef.current = signature;
    getPayloadRef.current = getPayload;
    editionIdRef.current = editionId;
    enabledRef.current = enabled;
    readyRef.current = ready;
    userEditGenerationRef.current = userEditGeneration;
  });

  const setStatusBoth = useCallback((s: AutosaveStatus) => {
    statusRef.current = s;
    if (mountedRef.current) setStatus(s);
  }, []);

  // 저장 실패/변경중 표시를 거두고 '저장됨' 으로 (서버 값과 현재 값이 같을 때)
  const clearFailure = useCallback(() => {
    if (mountedRef.current) {
      setErrorKind(null);
      setErrorMessage(null);
      setConflictInfo(null);
    }
    setStatusBoth('saved');
  }, [setStatusBoth]);

  // pagehide / 언마운트 시 <3초 미저장 변경분 keepalive 즉시 전송
  const flushKeepaliveOnExit = useCallback(() => {
    const id = editionIdRef.current;
    const hadPendingTimer = pendingTimerRef.current !== null;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    if (
      !id ||
      !readyRef.current ||
      !enabledRef.current ||
      savedSignatureRef.current === null ||
      savedSignatureRef.current === signatureRef.current ||
      statusRef.current === 'conflict' ||
      statusRef.current === 'locked' ||
      statusRef.current === 'saving' ||
      (!hadPendingTimer && statusRef.current === 'error') ||
      lastUnloadedSignatureRef.current === signatureRef.current
    ) {
      return;
    }

    lastUnloadedSignatureRef.current = signatureRef.current;
    try {
      const payload = getPayloadRef.current();
      const body: Record<string, unknown> = {
        id,
        ...payload,
        expected_updated_at: updatedAtRef.current,
      };
      Promise.resolve(
        fetch('/api/magazine/editions', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          keepalive: true,
        }),
      ).catch(() => {});
    } catch {
      // 언마운트/이탈 중 예외 무시
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flushKeepaliveOnExit();
    };
  }, [flushKeepaliveOnExit]);

  // 에디션 전환 시 타이머·기준선·충돌 상태 즉시 초기화
  useEffect(() => {
    const prevId = prevEditionIdRef.current;
    if (prevId === editionId) return;
    prevEditionIdRef.current = editionId;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    // 신규 초안 부트스트랩 승격(null → uuid, syncUpdatedAt 선행 호출됨) 시에만 방금 반영한 서버 시각을
    // 보존하고 'saved'로 전환한다. 기존 서버 초안을 최초 로드할 때는 'idle' 및 initialUpdatedAt을 그대로 유지해
    // onServerSynced(new Date())가 DB updated_at을 클라이언트 시각으로 덮어쓰는 단일 탭 허위 409를 원천 차단한다.
    const isBootstrapPromotion =
      prevId === null && editionId !== null && hasAuthoritativeServerStampRef.current;
    if (isBootstrapPromotion) {
      if (initialUpdatedAt && !updatedAtRef.current) {
        updatedAtRef.current = initialUpdatedAt;
      }
      if (mountedRef.current && updatedAtRef.current) {
        setLastServerUpdatedAt(updatedAtRef.current);
      }
      if (savedSignatureRef.current === null) {
        savedSignatureRef.current = signatureRef.current;
      }
    } else {
      savedSignatureRef.current = null;
      updatedAtRef.current = initialUpdatedAt;
      hasAuthoritativeServerStampRef.current = false;
      if (mountedRef.current) setLastServerUpdatedAt(initialUpdatedAt);
    }
    lastUnloadedSignatureRef.current = null;
    inFlightRef.current = null;
    baselineEditGenRef.current = userEditGenerationRef.current ?? 0;
    if (mountedRef.current) {
      setErrorKind(null);
      setErrorMessage(null);
      setConflictInfo(null);
    }
    setStatusBoth(isBootstrapPromotion ? 'saved' : 'idle');
  }, [editionId, initialUpdatedAt, setStatusBoth]);

  // 초기/백그라운드 updated_at 반영 (dirty·saving·error·conflict·locked 중이거나 이미 서버 PATCH 정본 시각을 확보한 뒤에는 클라이언트 시계 파생 prop으로 덮어쓰지 않음)
  useEffect(() => {
    if (!initialUpdatedAt || hasAuthoritativeServerStampRef.current) return;
    const isCleanStatus = statusRef.current === 'idle' || statusRef.current === 'saved';
    const isCleanSig =
      savedSignatureRef.current === null || savedSignatureRef.current === signatureRef.current;
    if (isCleanStatus && isCleanSig) {
      updatedAtRef.current = initialUpdatedAt;
      if (mountedRef.current) setLastServerUpdatedAt(initialUpdatedAt);
    }
  }, [initialUpdatedAt]);

  const runSave = useCallback(
    async (
      force: boolean,
      keepalive: boolean = false,
      overrideExpectedUpdatedAt?: string | null,
    ): Promise<boolean> => {
      const saveStartId = editionIdRef.current;
      if (!saveStartId || !readyRef.current || (!enabledRef.current && overrideExpectedUpdatedAt === undefined)) {
        return false;
      }
      // 이미 저장 중이면 그 결과를 기다린 뒤 변경분이 남았으면 한 번 더
      if (inFlightRef.current) {
        const prev = await inFlightRef.current;
        if (editionIdRef.current !== saveStartId) return false;
        if (!prev) return false;
        if (savedSignatureRef.current === signatureRef.current) return true;
      }
      if (editionIdRef.current !== saveStartId) return false;
      const sigAtStart = signatureRef.current;
      const genAtStart = userEditGenerationRef.current;
      if (overrideExpectedUpdatedAt === undefined && savedSignatureRef.current === sigAtStart) {
        // 저장할 변경이 없음 = 서버 값과 같다 → 이전 실패(dirty/error) 표시를 거두고 '저장됨' 으로
        if (statusRef.current === 'dirty' || statusRef.current === 'error') clearFailure();
        return true;
      }

      const exec = (async (): Promise<boolean> => {
        setStatusBoth('saving');
        if (mountedRef.current) {
          setErrorKind(null);
          setErrorMessage(null);
        }
        let httpStatus = 0;
        let json: SaveResponse = {};
        try {
          const payload = getPayloadRef.current();
          const body: Record<string, unknown> = { id: saveStartId, ...payload };
          if (overrideExpectedUpdatedAt !== undefined) {
            body.expected_updated_at = overrideExpectedUpdatedAt;
          } else if (!force) {
            body.expected_updated_at = updatedAtRef.current;
          }
          const init: RequestInit = {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            ...(keepalive ? { keepalive: true } : {}),
          };
          const res = await fetch('/api/magazine/editions', init);
          httpStatus = res.status;
          try {
            json = (await res.json()) as SaveResponse;
          } catch {
            json = {};
          }
          // 응답 도착 시 이미 다른 호수로 전환되었으면 늦은 응답 무시
          if (editionIdRef.current !== saveStartId) {
            return false;
          }
          if (res.ok) {
            const next = json.edition?.updated_at ?? null;
            updatedAtRef.current = next;
            hasAuthoritativeServerStampRef.current = true;
            savedSignatureRef.current = sigAtStart;
            lastUnloadedSignatureRef.current = null;
            if (mountedRef.current) {
              setConflictInfo(null);
              setLastServerUpdatedAt(next);
              setLastSavedAt(new Date());
            }
            if (signatureRef.current === sigAtStart) {
              if (genAtStart !== undefined) {
                baselineEditGenRef.current = genAtStart;
              }
              setStatusBoth('saved');
            } else {
              // 저장 중 추가 입력이 있었다면 dirty 유지 및 다음 디바운스 저장 예약
              setStatusBoth('dirty');
              if (!pendingTimerRef.current) {
                const nextTimer = setTimeout(() => {
                  pendingTimerRef.current = null;
                  void runSave(false);
                }, AUTOSAVE_DEBOUNCE_MS);
                pendingTimerRef.current = nextTimer;
              }
            }
            return true;
          }
        } catch {
          httpStatus = 0;
        }
        if (editionIdRef.current !== saveStartId) {
          return false;
        }
        const kind = classifySaveFailure(httpStatus, json.error?.code ?? null);
        if (mountedRef.current) {
          setErrorKind(kind);
          setErrorMessage(SAVE_FAILURE_MESSAGES[kind]);
        }
        if (kind === 'conflict') {
          // 409 EDIT_CONFLICT: 기존 updatedAtRef 는 보존하고 서버 최신본 메타는 conflictInfo 로 분리 보관
          const serverUpdatedAt =
            json.currentUpdatedAt ?? json.currentEdition?.updated_at ?? null;
          if (mountedRef.current) {
            setConflictInfo({
              currentUpdatedAt: serverUpdatedAt,
              currentEdition: json.currentEdition ?? null,
            });
          }
          setStatusBoth('conflict');
        } else if (kind === 'locked') {
          setStatusBoth('locked');
        } else {
          setStatusBoth('error');
        }
        return false;
      })();

      inFlightRef.current = exec;
      try {
        return await exec;
      } finally {
        if (inFlightRef.current === exec) inFlightRef.current = null;
      }
    },
    [setStatusBoth, clearFailure],
  );

  const saveNow = useCallback(() => runSave(false), [runSave]);
  const saveWithExpectedUpdatedAt = useCallback(
    (expectedUpdatedAt: string | null) => runSave(false, false, expectedUpdatedAt),
    [runSave],
  );
  const overwrite = useCallback(() => runSave(true), [runSave]);

  const syncUpdatedAt = useCallback((updatedAt: string | null) => {
    updatedAtRef.current = updatedAt;
    hasAuthoritativeServerStampRef.current = Boolean(updatedAt);
    if (mountedRef.current) setLastServerUpdatedAt(updatedAt);
  }, []);

  const acceptServerState = useCallback(
    (serverUpdatedAt: string | null, nextSignature?: string) => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      updatedAtRef.current = serverUpdatedAt;
      hasAuthoritativeServerStampRef.current = Boolean(serverUpdatedAt);
      if (mountedRef.current) setLastServerUpdatedAt(serverUpdatedAt);
      if (nextSignature !== undefined) {
        savedSignatureRef.current = nextSignature;
      } else {
        savedSignatureRef.current = null;
      }
      if (userEditGenerationRef.current !== undefined) {
        baselineEditGenRef.current = userEditGenerationRef.current;
      }
      lastUnloadedSignatureRef.current = null;
      if (mountedRef.current) {
        setErrorKind(null);
        setErrorMessage(null);
        setConflictInfo(null);
      }
      setStatusBoth('saved');
    },
    [setStatusBoth],
  );

  const markClean = useCallback(
    (sig?: string) => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      savedSignatureRef.current = sig ?? signatureRef.current;
      if (userEditGenerationRef.current !== undefined) {
        baselineEditGenRef.current = userEditGenerationRef.current;
      }
      lastUnloadedSignatureRef.current = null;
      if (mountedRef.current) {
        setErrorKind(null);
        setErrorMessage(null);
        setConflictInfo(null);
      }
      setStatusBoth('idle');
    },
    [setStatusBoth],
  );

  // ── 변경 감지: 기준선이 없으면 첫 서명을 기준선으로 (초기 복원 값은 저장하지 않음) ──
  useEffect(() => {
    if (!ready || !enabled || !editionId) return;
    if (savedSignatureRef.current === null) {
      savedSignatureRef.current = signature;
      if (userEditGeneration !== undefined) {
        baselineEditGenRef.current = userEditGeneration;
      }
      return;
    }
    if (signature === savedSignatureRef.current) {
      // 'error' 는 사용자가 '다시 시도'를 누를 때까지 유지(버튼 유지) — 재시도 시 runSave 가 거둔다
      if (statusRef.current === 'dirty') clearFailure();
      return;
    }
    // 명시적 사용자 편집/채택 세대가 증가하지 않았으면 비편집 상태 변화로 간주하고 기준선만 맞춤 (쓰기 0건)
    if (userEditGeneration !== undefined && userEditGeneration <= baselineEditGenRef.current) {
      savedSignatureRef.current = signature;
      return;
    }
    // 충돌/잠금 상태에서는 자동 저장을 멈추고 사용자가 선택하게 한다
    if (statusRef.current === 'conflict' || statusRef.current === 'locked') return;
    lastUnloadedSignatureRef.current = null;
    setStatusBoth('dirty');
    const t = setTimeout(() => {
      pendingTimerRef.current = null;
      void runSave(false);
    }, AUTOSAVE_DEBOUNCE_MS);
    pendingTimerRef.current = t;
    return () => {
      clearTimeout(t);
      if (pendingTimerRef.current === t) {
        pendingTimerRef.current = null;
      }
    };
  }, [signature, ready, enabled, editionId, userEditGeneration, runSave, setStatusBoth, clearFailure]);

  // ── 30초 주기: 변경분이 있을 때만 (실패 후 재시도 포함) ──
  useEffect(() => {
    if (!ready || !enabled || !editionId) return;
    const timer = setInterval(() => {
      if (statusRef.current === 'conflict' || statusRef.current === 'locked' || statusRef.current === 'saving') return;
      if (userEditGenerationRef.current !== undefined && userEditGenerationRef.current <= baselineEditGenRef.current) return;
      if (savedSignatureRef.current !== null && savedSignatureRef.current !== signatureRef.current) {
        void runSave(false);
      }
    }, AUTOSAVE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [ready, enabled, editionId, runSave]);

  // ── 탭 숨김/pagehide 이탈 시 keepalive flush + 이탈 경고 ──
  useEffect(() => {
    if (!ready || !enabled || !editionId) return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (
          savedSignatureRef.current !== null &&
          savedSignatureRef.current !== signatureRef.current &&
          (userEditGenerationRef.current === undefined || userEditGenerationRef.current > baselineEditGenRef.current) &&
          statusRef.current !== 'conflict' &&
          statusRef.current !== 'locked'
        ) {
          void runSave(false, true);
        }
      }
    };
    const onPageHide = () => {
      flushKeepaliveOnExit();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (
        savedSignatureRef.current !== null &&
        savedSignatureRef.current !== signatureRef.current &&
        (userEditGenerationRef.current === undefined || userEditGenerationRef.current > baselineEditGenRef.current)
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [ready, enabled, editionId, runSave, flushKeepaliveOnExit]);

  const dirty = status === 'dirty' || status === 'saving' || status === 'error' || status === 'conflict';

  return useMemo(
    () => ({
      status,
      lastSavedAt,
      lastServerUpdatedAt,
      errorKind,
      errorMessage,
      conflictInfo,
      saveNow,
      saveWithExpectedUpdatedAt,
      overwrite,
      syncUpdatedAt,
      acceptServerState,
      markClean,
      dirty,
    }),
    [
      status,
      lastSavedAt,
      lastServerUpdatedAt,
      errorKind,
      errorMessage,
      conflictInfo,
      saveNow,
      saveWithExpectedUpdatedAt,
      overwrite,
      syncUpdatedAt,
      acceptServerState,
      markClean,
      dirty,
    ],
  );
}
