/**
 * src/lib/magazine/kakao-greeting.ts — 중개사 카카오톡 발송용 뉴스레터 인사말 생성기 (WP-P0-4).
 *
 * Step 3 [VIP 단골 1:1 카톡 바로 전달] 카드 및 API/테스트 공용.
 * - 블라인드 위생 준수: 상세 지번(123-45 등) 자동 마스킹
 * - 모바일 말풍선 60자 완결 훅(`buildMobileLead60CharHook`) 적용 — 말줄임표(…)·매달린 조사 원천 차단
 * - 호칭 프리셋(`general` | `ceo` | `director` | `owner`) 지원 (기존 호출 시그니처 100% 하위 호환)
 */
import { buildMobileLead60CharHook } from "@/domain/magazine/editorial-copy-contract";
import { maskAddressForPublic } from "./public-page-data";

export type KakaoHonorificPreset = "general" | "ceo" | "director" | "owner";

export const KAKAO_HONORIFIC_OPTIONS: readonly {
  id: KakaoHonorificPreset;
  label: string;
  salutation: string;
}[] = [
  { id: "general", label: "일반", salutation: "" },
  { id: "ceo", label: "대표님", salutation: "대표님" },
  { id: "director", label: "원장님", salutation: "원장님" },
  { id: "owner", label: "건물주님", salutation: "건물주님" },
] as const;

export interface BuildNewsletterKakaoGreetingParams {
  headline: string;
  briefingBody?: string;
  publicUrl: string;
  brokerName?: string;
  brokerOffice?: string;
  brokerPhone?: string;
  cadence?: "daily" | "weekly" | "monthly";
  honorificPreset?: KakaoHonorificPreset;
  recipientName?: string;
}

function summarizeBriefingSnippet(headline: string, rawBody?: string): string {
  const cleanBody = maskAddressForPublic(String(rawBody || ""))
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[•·▪▸\-*#>\s]+/, "").replace(/\.{2,}|…/g, "").trim())
    .filter(Boolean)
    .join("\n");

  if (!cleanBody) return "";

  const hook = buildMobileLead60CharHook({
    headline,
    briefing: cleanBody,
    maxChars: 60,
  })
    .replace(/\.{2,}|…/g, "")
    .trim();

  return maskAddressForPublic(hook);
}

function resolveSalutation(preset?: KakaoHonorificPreset, recipientName?: string): string {
  const cleanRecipient = (recipientName || "").trim();
  const honorific =
    preset === "ceo"
      ? "대표님"
      : preset === "director"
        ? "원장님"
        : preset === "owner"
          ? "건물주님"
          : "";
  if (cleanRecipient && honorific) return `${cleanRecipient} ${honorific}`;
  if (cleanRecipient) return `${cleanRecipient}님`;
  return honorific;
}

export function buildNewsletterKakaoGreeting({
  headline,
  briefingBody,
  publicUrl,
  brokerName,
  brokerOffice,
  brokerPhone,
  cadence = "weekly",
  honorificPreset = "general",
  recipientName,
}: BuildNewsletterKakaoGreetingParams): string {
  const cadenceLabel = cadence === "daily" ? "일간" : cadence === "monthly" ? "월간" : "주간";
  const safeHeadline =
    maskAddressForPublic(headline.replace(/\.{2,}|…/g, "").trim()) ||
    "금주 상업용 부동산 시장 브리핑";
  const snippet = summarizeBriefingSnippet(safeHeadline, briefingBody);
  const sigParts = [brokerOffice?.trim(), brokerName?.trim()].filter(Boolean);
  const signature = sigParts.join(" · ");
  const phoneLine = brokerPhone?.trim() ? `문의: ${brokerPhone.trim()}` : "";
  const salutation = resolveSalutation(honorificPreset, recipientName);
  const helloPrefix = salutation ? `안녕하세요 ${salutation}, ` : "안녕하세요, ";

  const lines: string[] = [
    `${helloPrefix}${signature ? `${signature} ` : ""}${cadenceLabel} 부동산 소식지 안내드립니다.`,
    "",
    `📰 ${safeHeadline}`,
    ...(snippet && snippet !== safeHeadline ? [snippet] : []),
    "",
    `▶ 소식지 바로 보기: ${publicUrl}`,
    ...(phoneLine ? [phoneLine] : []),
  ];

  return lines.join("\n").trim();
}
