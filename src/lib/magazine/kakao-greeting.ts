/**
 * src/lib/magazine/kakao-greeting.ts — 중개사 카카오톡 발송용 뉴스레터 인사말 생성기.
 *
 * Step 3 [카톡 인사말 복사] 버튼과 API/테스트 공용. 블라인드 위생 준수(비공개 상세 주소 미노출).
 */

export interface BuildNewsletterKakaoGreetingParams {
  headline: string;
  briefingBody?: string;
  publicUrl: string;
  brokerName?: string;
  brokerOffice?: string;
  brokerPhone?: string;
  cadence?: "daily" | "weekly" | "monthly";
}

function summarizeBriefingSnippet(rawBody?: string): string {
  const lines = String(rawBody || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[•·▪▸\-*#>\s]+/, "").trim())
    .filter(Boolean);

  if (lines.length === 0) return "";
  if (lines.length >= 2 && `${lines[0]} · ${lines[1]}`.length <= 92) {
    return `${lines[0]} · ${lines[1]}`;
  }
  const first = lines[0];
  if (first.length <= 90) return first;
  const cut = first.slice(0, 88);
  const lastSpace = cut.lastIndexOf(" ");
  const bounded = (lastSpace >= 50 ? cut.slice(0, lastSpace) : cut)
    .replace(/(?:의|및|을|를|은|는|과|와|에서|으로)$/u, "")
    .trimEnd();
  return bounded;
}

export function buildNewsletterKakaoGreeting({
  headline,
  briefingBody,
  publicUrl,
  brokerName,
  brokerOffice,
  brokerPhone,
  cadence = "weekly",
}: BuildNewsletterKakaoGreetingParams): string {
  const cadenceLabel = cadence === "daily" ? "일간" : cadence === "monthly" ? "월간" : "주간";
  const safeHeadline = headline.trim() || "금주 상업용 부동산 시장 브리핑";
  const snippet = summarizeBriefingSnippet(briefingBody);
  const sigParts = [brokerOffice?.trim(), brokerName?.trim()].filter(Boolean);
  const signature = sigParts.join(" · ");
  const phoneLine = brokerPhone?.trim() ? `문의: ${brokerPhone.trim()}` : "";

  const lines: string[] = [
    `안녕하세요, ${signature ? `${signature} ` : ""}${cadenceLabel} CRE 매거진 안내드립니다.`,
    "",
    `📰 ${safeHeadline}`,
    ...(snippet ? [`${snippet}`] : []),
    "",
    `▶ 매거진 바로 보기: ${publicUrl}`,
    ...(phoneLine ? [phoneLine] : []),
  ];

  return lines.join("\n").trim();
}
