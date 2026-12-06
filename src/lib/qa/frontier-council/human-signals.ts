/**
 * @file src/lib/qa/frontier-council/human-signals.ts
 * @description Normalizes CRE human beta & operational telemetry into `(surfaceKey, UxPpgtAxisId)` buckets
 *   so Stage 2 Hybrid corroboration and Stage 3 Human-Truth meta-calibration share one deterministic map.
 */

import { UX_PPGT_AXES, type UxPpgtAxisId } from '../broker-ux-ppgt-loop';
import {
  analyzeBetaRedpenFlywheel,
  type QaFlywheelActivityEvent,
  type QaFlywheelPinMetadata,
} from '../redpen-flywheel-analyzer';
import { scrubTelemetryString } from '../telemetry-scrubber';
import {
  OPS_BOUNDARY_SURFACE_MAP,
  STEP_SURFACE_MAP,
  normalizeHumanSurfaceKey,
  normalizeSurfaceTokenToKey,
} from './surface-key';

export interface HumanSignalBucket {
  bucketKey: string;
  surfaceKey: string;
  axis: UxPpgtAxisId;
  distinctSessionKeys: Set<string>;
  pinCount: number;
  stepFailCount: number;
  opsErrorSessions: number;
  flywheelPromoted: boolean;
  sampleNotes: string[];
  sampleSelectors: string[];
}

export type HumanCouncilSignalMap = Map<string, HumanSignalBucket>;

export function classifyStepCodeToAxis(token: string): UxPpgtAxisId {
  const t = token.toLowerCase();
  if (
    t.includes('1단계') ||
    t.includes('h1') ||
    t.includes('p1-01') ||
    t.includes('p1-03') ||
    t.includes('m1')
  ) {
    return 'U1_first10s_clarity';
  }
  if (
    t.includes('2단계') ||
    t.includes('h2') ||
    t.includes('p1-04') ||
    t.includes('p1-05') ||
    t.includes('m2')
  ) {
    return 'C1_provenance_honesty';
  }
  if (
    t.includes('3단계') ||
    t.includes('h3') ||
    t.includes('p2-01') ||
    t.includes('p2-02') ||
    t.includes('p2-03') ||
    t.includes('m3')
  ) {
    return 'C3_safe_domain_fit';
  }
  if (
    t.includes('p2-04') ||
    t.includes('p2-05') ||
    t.includes('p3-03') ||
    t.includes('p3-06')
  ) {
    return 'C2_artifact_shareability';
  }
  if (t.includes('p1-02') || t.includes('p3-01')) {
    return 'U3_flow_resilience';
  }
  return 'U2_visual_ergonomics';
}

export const TESTID_AXIS_MAP: Readonly<Record<string, UxPpgtAxisId>> = {
  'ws-dealcard-create-btn': 'U1_first10s_clarity',
  'ws-share-kakao-btn': 'U1_first10s_clarity',
  'broker-home-four-doors': 'U1_first10s_clarity',
  'dc-editor-bottom-bar': 'U2_visual_ergonomics',
  'public-dc-contact-cta': 'U2_visual_ergonomics',
  'dc-editor-save-btn': 'U3_flow_resilience',
  'im-autosave-indicator': 'U3_flow_resilience',
  'ws-preview-sync-badge': 'C1_provenance_honesty',
  'public-dc-yield-card': 'C1_provenance_honesty',
  'rent-roll-table': 'C1_provenance_honesty',
  'rent-roll-total-row': 'C1_provenance_honesty',
  'nl-three-line-summary': 'C1_provenance_honesty',
  'im-download-pptx-btn': 'C2_artifact_shareability',
  'im-download-pdf-btn': 'C2_artifact_shareability',
  'im-lite-pdf-download': 'C2_artifact_shareability',
  'nl-featured-deals': 'C2_artifact_shareability',
  'ws-blind-status-pill': 'C3_safe_domain_fit',
  'dc-editor-blind-toggle': 'C3_safe_domain_fit',
  'public-dc-blind-notice': 'C3_safe_domain_fit',
  'im-lite-blind-badge': 'C3_safe_domain_fit',
};

export function inferAxisFromPin(meta: QaFlywheelPinMetadata): UxPpgtAxisId {
  if (
    typeof meta.axis === 'string' &&
    (UX_PPGT_AXES as readonly string[]).includes(meta.axis)
  ) {
    return meta.axis as UxPpgtAxisId;
  }
  if (meta.pinMode === 'redpen') {
    return 'C1_provenance_honesty';
  }
  const rawSel = typeof meta.targetSelector === 'string' ? meta.targetSelector.trim() : '';
  if (rawSel) {
    const cleanSel = rawSel
      .replace(/^\[data-testid=["']?/, '')
      .replace(/["']?\]$/, '')
      .replace(/^[#.]/, '')
      .trim();
    if (TESTID_AXIS_MAP[cleanSel]) {
      return TESTID_AXIS_MAP[cleanSel];
    }
  }
  const combined = `${meta.reasonCategory || ''} ${meta.targetSelector || ''} ${meta.targetLabel || ''} ${meta.note || ''}`.toLowerCase();

  if (/번지|지번|블라인드|비공개|노출|유출|권한|고객에게|blind|privacy|token/.test(combined)) {
    return 'C3_safe_domain_fit';
  }
  if (/숫자|수치|면적|금액|임대료|수익률|출처|추정|대장|단위|분모|평|용어|어색|회피|오타/.test(combined)) {
    return 'C1_provenance_honesty';
  }
  if (/슬라이드|pptx|pdf|다운로드|내려받기|공유|카톡|미리보기|인쇄|차트/.test(combined)) {
    return 'C2_artifact_shareability';
  }
  if (/저장|오류|에러|안됨|실패|먹통|다시|복구|튕김|느림|돌아가기|뒤로/.test(combined)) {
    return 'U3_flow_resilience';
  }
  if (/못\s*찾|어디|버튼|처음|헷갈|복잡|무엇|진입|중복/.test(combined)) {
    return 'U1_first10s_clarity';
  }
  if (/잘림|겹침|가림|글자|작아|스크롤|넘침|대비|흐릿|키보드|자판|터치/.test(combined)) {
    return 'U2_visual_ergonomics';
  }
  return 'U2_visual_ergonomics';
}

function upsertBucket(
  map: HumanCouncilSignalMap,
  surfaceKey: string,
  axis: UxPpgtAxisId,
): HumanSignalBucket {
  const bucketKey = `${surfaceKey}::${axis}`;
  let b = map.get(bucketKey);
  if (!b) {
    b = {
      bucketKey,
      surfaceKey,
      axis,
      distinctSessionKeys: new Set(),
      pinCount: 0,
      stepFailCount: 0,
      opsErrorSessions: 0,
      flywheelPromoted: false,
      sampleNotes: [],
      sampleSelectors: [],
    };
    map.set(bucketKey, b);
  }
  return b;
}

export function collectHumanCouncilSignals(
  events: readonly QaFlywheelActivityEvent[],
  opts: { cohort?: string; minCoLocSessions?: number } = {},
): HumanCouncilSignalMap {
  const cohort = (opts.cohort || 'beta-1').trim();
  const minCoLoc = opts.minCoLocSessions ?? 2;
  const signalMap: HumanCouncilSignalMap = new Map();

  const opsErrorSessionsByBoundary = new Map<string, Set<string>>();

  for (let idx = 0; idx < events.length; idx += 1) {
    const ev = events[idx];
    if (!ev || typeof ev !== 'object') continue;
    const meta =
      ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
        ? (ev.metadata as Record<string, unknown>)
        : {};

    const evCohort = typeof meta.cohort === 'string' ? meta.cohort.trim().toLowerCase() : '';
    if (cohort !== 'all' && evCohort && evCohort !== cohort.toLowerCase()) {
      continue;
    }

    if (ev.event_type === 'qa_pin_created') {
      if (meta.status === 'wontfix' || meta.disposition === 'wontfix') continue;
      const pinMeta = meta as QaFlywheelPinMetadata;
      const surfaceKey = normalizeHumanSurfaceKey(ev);
      if (!surfaceKey) continue;
      const axis = inferAxisFromPin(pinMeta);
      const bucket = upsertBucket(signalMap, surfaceKey, axis);
      const sid =
        (typeof pinMeta.sessionId === 'string' && pinMeta.sessionId.trim()) ||
        (typeof ev.actor_id === 'string' && ev.actor_id.trim()) ||
        `pin-anon-${idx}`;
      bucket.distinctSessionKeys.add(sid);
      bucket.pinCount += 1;
      if (typeof pinMeta.note === 'string' && pinMeta.note.trim() && bucket.sampleNotes.length < 3) {
        bucket.sampleNotes.push(scrubTelemetryString(pinMeta.note, 140));
      }
      if (
        typeof pinMeta.targetSelector === 'string' &&
        pinMeta.targetSelector.trim() &&
        pinMeta.targetSelector !== 'viewport' &&
        bucket.sampleSelectors.length < 4
      ) {
        bucket.sampleSelectors.push(pinMeta.targetSelector.trim().slice(0, 80));
      }
    } else if (ev.event_type === 'qa_zero_hint_telemetry') {
      if (meta.consentGranted === false) continue;
      const sid =
        typeof meta.sessionId === 'string' && meta.sessionId.trim()
          ? meta.sessionId.trim()
          : `zh-anon-${idx}`;
      const verdicts =
        meta.stepVerdicts && typeof meta.stepVerdicts === 'object'
          ? (meta.stepVerdicts as Record<string, unknown>)
          : {};
      for (const [stepCode, verdict] of Object.entries(verdicts)) {
        if (verdict !== 'FAIL') continue;
        const surfaceKey =
          STEP_SURFACE_MAP[stepCode] || STEP_SURFACE_MAP[stepCode.toUpperCase()] || null;
        if (!surfaceKey) continue;
        const axis = classifyStepCodeToAxis(stepCode);
        const bucket = upsertBucket(signalMap, surfaceKey, axis);
        bucket.distinctSessionKeys.add(sid);
        bucket.stepFailCount += 1;
      }
    } else if (ev.event_type === 'client_error_reported' || ev.event_type === 'system_error') {
      const boundary =
        typeof meta.boundary === 'string' && meta.boundary.trim()
          ? meta.boundary.trim().toLowerCase()
          : 'root';
      const surfaceKey = OPS_BOUNDARY_SURFACE_MAP[boundary] || null;
      if (!surfaceKey) continue;
      const sid =
        (typeof meta.sessionId === 'string' && meta.sessionId.trim()) ||
        (typeof ev.actor_id === 'string' && ev.actor_id.trim()) ||
        `ops-${idx}`;
      let set = opsErrorSessionsByBoundary.get(surfaceKey);
      if (!set) {
        set = new Set();
        opsErrorSessionsByBoundary.set(surfaceKey, set);
      }
      set.add(sid);
    }
  }

  for (const [surfaceKey, sessions] of opsErrorSessionsByBoundary.entries()) {
    if (sessions.size < minCoLoc) continue;
    const bucket = upsertBucket(signalMap, surfaceKey, 'U3_flow_resilience');
    for (const s of sessions) bucket.distinctSessionKeys.add(s);
    bucket.opsErrorSessions += sessions.size;
  }

  const flywheel = analyzeBetaRedpenFlywheel([...events], { cohort });
  for (const cand of flywheel.lexiconPromotionCandidates) {
    const sk = normalizeSurfaceTokenToKey(cand.surface);
    if (!sk) continue;
    const b = upsertBucket(signalMap, sk, 'C1_provenance_honesty');
    b.flywheelPromoted = true;
    for (let i = 0; i < cand.count; i += 1) {
      b.distinctSessionKeys.add(`lex-${cand.normalizedPair}-${i}`);
    }
  }
  for (const fld of flywheel.p0PromptTuningFields) {
    const sk = normalizeSurfaceTokenToKey(fld.surface);
    if (!sk) continue;
    const b = upsertBucket(signalMap, sk, 'C2_artifact_shareability');
    b.flywheelPromoted = true;
    for (let i = 0; i < fld.editedSessions; i += 1) {
      b.distinctSessionKeys.add(`byod-${fld.surface}-${fld.field}-${i}`);
    }
  }

  return signalMap;
}
