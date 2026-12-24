/**
 * Safe district resolver for macro-transit vector diagrams without modifying
 * dirty `src/services/macro-transit-engine.ts`.
 *
 * Prevents non-Yeouido addresses (e.g. 양평동, 선유도역, 당산동, 마포구) from
 * falsely matching the Yeouido Island ('YBD') template ("샛강역 도보 3분", "여의도역 도보 7분").
 */
export type SafeMacroDistrict = 'GBD' | 'YBD' | 'CBD' | 'generic';

export function resolveSafeMacroTransitDistrict(
  address?: string | null,
  stationOrSignal?: string | null,
): SafeMacroDistrict {
  const q = `${address || ''} ${stationOrSignal || ''}`.trim();
  if (!q) return 'generic';
  if (/여의도|샛강|여의나루|국회의사당/i.test(q)) return 'YBD';
  if (/강남|테헤란|서초|역삼|삼성|선릉|교대|양재|신사|압구정|청담|논현/i.test(q)) return 'GBD';
  if (/종로|광화문|을지로|시청|중구|남대문|명동|충무로|서울역/i.test(q)) return 'CBD';
  return 'generic';
}

export function hasMismatchedYeouidoLabels(
  labels: ReadonlyArray<{ text?: unknown }> | null | undefined,
  district: SafeMacroDistrict,
): boolean {
  if (district === 'YBD' || !Array.isArray(labels)) return false;
  return labels.some((l) => /여의도|샛강|여의나루|국회의사당/.test(String(l?.text ?? '')));
}
