/**
 * @file src/domain/magazine/v10-alternative-combos.ts
 * @description 미검증 조합 정책(옵션 3): 요청한 권역·주기·기간의 역할×관점 조합에 검증본이 없으면
 *              다른 기간·다른 권역 자료로 채우지 않고, 같은 권역·같은 기간에 검증된 다른 관점 조합을 제안한다.
 */

import type { V10AudienceRole, V10ToneStance } from "./v10-ensemble-types";

export interface V10ComboKey {
  audienceRole: V10AudienceRole;
  toneStance: V10ToneStance;
}

export interface V10AlternativeCombo extends V10ComboKey {
  label: string;
  sameAudience: boolean;
}

const AUDIENCE_LABEL: Readonly<Record<V10AudienceRole, string>> = {
  buyer: "매수자",
  owner: "건물주",
};

const TONE_LABEL: Readonly<Record<V10ToneStance, string>> = {
  positive: "긍정",
  neutral: "중립",
  negative: "보수",
};

/** 같은 역할 안에서 관점이 가까운 순서(중립은 양쪽 모두와 인접). */
const TONE_PROXIMITY: Readonly<Record<V10ToneStance, readonly V10ToneStance[]>> = {
  positive: ["neutral", "negative"],
  neutral: ["positive", "negative"],
  negative: ["neutral", "positive"],
};

export function labelV10Combo(combo: V10ComboKey): string {
  return `${AUDIENCE_LABEL[combo.audienceRole]} · ${TONE_LABEL[combo.toneStance]}`;
}

/**
 * 검증된 조합 목록에서 요청 조합을 제외한 대체 조합을 제안 순서대로 반환한다.
 * 1) 같은 독자 역할의 인접 관점 → 2) 다른 독자 역할의 같은 관점 → 3) 다른 독자 역할의 나머지 관점.
 */
export function rankAlternativeEnsembleCombos(
  requested: V10ComboKey,
  available: readonly V10ComboKey[],
  limit = 3,
): V10AlternativeCombo[] {
  const has = (role: V10AudienceRole, tone: V10ToneStance) =>
    available.some((c) => c.audienceRole === role && c.toneStance === tone);
  const otherRole: V10AudienceRole = requested.audienceRole === "buyer" ? "owner" : "buyer";
  const order: V10ComboKey[] = [
    ...TONE_PROXIMITY[requested.toneStance].map((t) => ({ audienceRole: requested.audienceRole, toneStance: t })),
    { audienceRole: otherRole, toneStance: requested.toneStance },
    ...TONE_PROXIMITY[requested.toneStance].map((t) => ({ audienceRole: otherRole, toneStance: t })),
  ];
  const out: V10AlternativeCombo[] = [];
  for (const c of order) {
    if (out.length >= Math.max(0, limit)) break;
    if (c.audienceRole === requested.audienceRole && c.toneStance === requested.toneStance) continue;
    if (!has(c.audienceRole, c.toneStance)) continue;
    out.push({ ...c, label: labelV10Combo(c), sameAudience: c.audienceRole === requested.audienceRole });
  }
  return out;
}

/** 편집기 안내 문구(같은 권역·같은 기간 검증본만 근거로 사용한다는 점을 밝힌다). */
export function buildAlternativeComboNotice(params: {
  regionLabel: string;
  cadenceLabel: string;
  requested: V10ComboKey;
  alternatives: readonly V10AlternativeCombo[];
}): string {
  const req = labelV10Combo(params.requested);
  if (params.alternatives.length === 0) {
    return `이번 ${params.cadenceLabel} ${params.regionLabel} '${req}' 원고는 아직 검증 전이고, 같은 기간에 검증된 다른 관점도 없습니다. 원고를 그대로 두었으니 검증본이 준비된 뒤 다시 구성해 주세요.`;
  }
  const alts = params.alternatives.map((a) => `'${a.label}'`).join(", ");
  return `이번 ${params.cadenceLabel} ${params.regionLabel} '${req}' 원고는 아직 검증 전이라 원고를 바꾸지 않았습니다. 같은 기간에 검증된 ${alts} 관점으로 바꿔 구성해 보세요.`;
}
