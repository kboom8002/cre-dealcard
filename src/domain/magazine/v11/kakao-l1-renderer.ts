/**
 * src/domain/magazine/v11/kakao-l1-renderer.ts
 *
 * KakaoTalk L1 2-line teaser renderer from an approved EditionArtifactV115.
 * Uses identical cover headline & grounded card summaries (G09 parity).
 */

import type { EditionArtifactV115 } from "./types";

export function renderKakaoL1TeaserV115(
  artifact: EditionArtifactV115,
  webViewUrl: string,
): string {
  const { draft } = artifact;
  const header = `[${draft.cadence === "daily" ? "일간" : draft.cadence === "monthly" ? "월간" : "주간"} CRE 브리프] ${draft.teaser.title.text}`;
  const bullets = draft.teaser.bullets.slice(0, 2).map((b) => `• ${b.text}`).join("\n");
  return `${header}\n${bullets}\n\n자세히 보기: ${webViewUrl}`;
}
