/**
 * @file src/lib/qa/evolution-event-store.ts
 * @description Shared process-memory ring buffer (`globalThis.__CRE_QA_EVOLUTION_EVENTS__`, max 300)
 *   used across `/api/public/qa-workbench` and `/api/public/qa-council` as an instant/fallback store.
 */

import type { QaFlywheelActivityEvent } from './redpen-flywheel-analyzer';

declare global {
  // eslint-disable-next-line no-var
  var __CRE_QA_EVOLUTION_EVENTS__: QaFlywheelActivityEvent[] | undefined;
}

const MAX_MEMORY_EVOLUTION_EVENTS = 300;

export function getMemoryEvolutionEvents(): QaFlywheelActivityEvent[] {
  if (!globalThis.__CRE_QA_EVOLUTION_EVENTS__) {
    globalThis.__CRE_QA_EVOLUTION_EVENTS__ = [];
  }
  return globalThis.__CRE_QA_EVOLUTION_EVENTS__;
}

export function pushMemoryEvolutionEvent(ev: QaFlywheelActivityEvent): void {
  const store = getMemoryEvolutionEvents();
  const next = [...store, ev];
  globalThis.__CRE_QA_EVOLUTION_EVENTS__ =
    next.length > MAX_MEMORY_EVOLUTION_EVENTS
      ? next.slice(next.length - MAX_MEMORY_EVOLUTION_EVENTS)
      : next;
}
