/**
 * src/domain/magazine/v11/article-fact-enricher.ts
 *
 * Safe, SSRF-guarded, multi-hop redirect-following HTML dossier enricher
 * for Korean economic media & primary public press releases.
 *
 * 3-LLM (Claude · ChatGPT · Gemini) 3/3 Consensus Upgrade:
 * - Fixes JSON-LD short-description trap (never discards `<p>` body paragraphs when JSON-LD is only a short summary < 450 chars).
 * - Scans up to 5,500 chars of clean article paragraphs and scores mid/late paragraphs by CRE money-causality
 *   (매입가·대출·금리·이자·적자·RTI·LTV·공실·유찰·구분소유·공공기여·평당가) and core submarket names,
 *   reassembling lead + high-causality paragraphs in original document order up to 2,000 chars.
 * - Never overwrites an existing DB summary with a shorter OG/meta snippet.
 */

import type { RawNewsRow } from "./fact-pack-builder";

const PRIVATE_HOST_RE =
  /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|\[fc[0-9a-f]{2}:|\[fe80:)|\.local$|\.internal$/i;

const REDIRECT_STATUS_SET = new Set([301, 302, 303, 307, 308]);

const BOILERPLATE_RE =
  /(무단\s*전재|재배포\s*금지|저작권자|copyright|구독하기|로그인|좋아요|댓글\s*남기기|기자\s*=|뉴스\s*제보|기사\s*공유|카카오톡\s*공유|페이스북\s*공유|전체메뉴|본문\s*바로가기)/i;

const MONEY_CAUSALITY_KEYWORD_RE =
  /매입가|매각가|인수가|거래대금|매매가|평당|3\.3㎡당|보증금|월세|임대료|임대수입|순수익|대출|차입|금리|이자|적자|흑자|수익률|RTI|LTV|공실|유찰|무산|구분소유|공공기여|지구단위계획|특별건축구역|만기|잔금|대환|외국인|매출/g;

const NUMERIC_UNIT_DENSITY_RE =
  /\d+(?:[.,]\d+)?\s*(?:조|억|만\s*원|%|%p|bp|평|㎡|층|회|건)/g;

const SUBMARKET_ANCHOR_RE =
  /홍대|연남|망원|서교|합정|상수|공덕|신촌|한남|성수|판교|분당|수서|역삼|청담|신사|논현|삼성|테헤란|신논현|서초|반포|여의도|당산|을지로|광화문|명동|잠실|문정/g;

export function isSafePublicHttpsUrl(
  raw: string | null | undefined,
  options: { allowPortalRedirectHost?: boolean } = {},
): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || PRIVATE_HOST_RE.test(host)) return false;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
      const octets = host.split(".").map(Number);
      if (octets.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return false;
      if (
        octets[0] === 0 ||
        octets[0] === 10 ||
        octets[0] === 127 ||
        (octets[0] === 169 && octets[1] === 254) ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
        (octets[0] === 192 && octets[1] === 168) ||
        (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127)
      ) {
        return false;
      }
    }
    if (!options.allowPortalRedirectHost && host.includes("news.google.com")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&middot;/gi, "·")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : " ";
    });
}

function extractJsonLdTexts(html: string): { articleBody: string; description: string } {
  const blocks = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  const bodies: string[] = [];
  const descriptions: string[] = [];
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.articleBody === "string" && obj.articleBody.trim().length >= 40) {
      bodies.push(obj.articleBody);
    }
    if (typeof obj.description === "string" && obj.description.trim().length >= 40) {
      descriptions.push(obj.description);
    }
    if (obj["@graph"]) walk(obj["@graph"]);
  };

  for (const m of blocks) {
    try {
      const parsed = JSON.parse(m[1].trim());
      walk(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  const cleanJoin = (arr: string[]) =>
    arr
      .map((t) =>
        decodeHtmlEntities(t.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
          .replace(/[ \t]+/g, " ")
          .trim(),
      )
      .filter((t) => t.length >= 40 && !BOILERPLATE_RE.test(t.slice(0, 80)))
      .join("\n");

  return {
    articleBody: cleanJoin(bodies),
    description: cleanJoin(descriptions).replace(/\s+/g, " ").trim(),
  };
}

function extractPriorityBodyContainer(html: string): string {
  const containerPatterns = [
    /<div[^>]+id=["'](?:dic_area|articleBodyContents|article_body|newsct_article|articleView|news_body_area)["'][^>]*>([\s\S]*?)<\/div>/i,
    /<article[^>]*>([\s\S]*?)<\/article>/i,
    /<(?:div|section)[^>]+class=["'][^"']*(?:article[_-]?body|news[_-]?body|view[_-]?cont|article[_-]?txt|article[_-]?view)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)>/i,
  ];
  for (const re of containerPatterns) {
    const m = html.match(re);
    if (m && m[1] && m[1].length >= 120) return m[1];
  }
  return html;
}

function scoreParagraphForCreCausality(paragraph: string, index: number): number {
  const moneyHits = paragraph.match(MONEY_CAUSALITY_KEYWORD_RE)?.length ?? 0;
  const numHits = paragraph.match(NUMERIC_UNIT_DENSITY_RE)?.length ?? 0;
  const submarketHits = paragraph.match(SUBMARKET_ANCHOR_RE)?.length ?? 0;
  // Lead 2 paragraphs carry who/what/where context; mid/late paragraphs with high financial causality get promoted
  const leadBonus = index === 0 ? 18 : index === 1 ? 10 : 0;
  return leadBonus + moneyHits * 3 + numHits * 4 + submarketHits * 2;
}

export function extractReadableSnippet(html: string, maxChars = 2000): string {
  const { articleBody: jsonLdBody, description: jsonLdDesc } = extractJsonLdTexts(html);

  const ogMatch =
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{35,})["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']{35,})["'][^>]+property=["']og:description["']/i) ??
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{35,})["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']{35,})["'][^>]+name=["']description["']/i);
  const ogDesc = ogMatch ? decodeHtmlEntities(ogMatch[1]).replace(/\s+/g, " ").trim() : "";

  const sanitized = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(header|footer|nav|aside)[\s\S]*?<\/\1>/gi, " ");

  const bodyScope = extractPriorityBodyContainer(sanitized);

  const rawParagraphs = [...bodyScope.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) =>
    decodeHtmlEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim(),
  );
  const domBlocks =
    rawParagraphs.filter((p) => p.length >= 28).length >= 2
      ? rawParagraphs
      : bodyScope
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<[^>]+>/g, "\n")
          .split(/\n+/)
          .map((line) => decodeHtmlEntities(line).replace(/\s+/g, " ").trim());

  const jsonLdBlocks =
    jsonLdBody.length >= 450
      ? jsonLdBody
          .split(/\n+|(?<=[.!?다])\s+(?=[가-힣"“‘0-9])/u)
          .map((s) => s.replace(/\s+/g, " ").trim())
      : [];

  // Combine richer source first without throwing away DOM paragraphs when JSON-LD only had a short description
  const candidateLines = [...(jsonLdBlocks.length >= 3 ? jsonLdBlocks : []), ...domBlocks];

  const seen = new Set<string>();
  const uniqueParagraphs: string[] = [];
  let scannedChars = 0;

  const maybeLeadSummary = jsonLdDesc.length >= ogDesc.length ? jsonLdDesc : ogDesc;
  if (maybeLeadSummary.length >= 40 && maybeLeadSummary.length < 450 && !BOILERPLATE_RE.test(maybeLeadSummary)) {
    const norm = maybeLeadSummary.replace(/\s+/g, " ").trim();
    seen.add(norm.slice(0, 48));
    uniqueParagraphs.push(norm);
    scannedChars += norm.length;
  }

  for (const raw of candidateLines) {
    if (scannedChars >= 5500) break;
    const norm = raw.replace(/\s+/g, " ").trim();
    if (norm.length < 28 || !/[가-힣]/.test(norm) || BOILERPLATE_RE.test(norm)) continue;
    const prefixKey = norm.slice(0, 48);
    if (seen.has(prefixKey)) continue;
    if (uniqueParagraphs.some((prev) => prev.includes(prefixKey) || norm.includes(prev.slice(0, 48)))) {
      // Keep whichever version is longer if one contains the other's opening
      const existingIdx = uniqueParagraphs.findIndex(
        (prev) => prev.includes(prefixKey) || norm.includes(prev.slice(0, 48)),
      );
      if (existingIdx >= 0 && norm.length > uniqueParagraphs[existingIdx]!.length) {
        scannedChars += norm.length - uniqueParagraphs[existingIdx]!.length;
        uniqueParagraphs[existingIdx] = norm;
      }
      continue;
    }
    seen.add(prefixKey);
    uniqueParagraphs.push(norm);
    scannedChars += norm.length;
  }

  if (uniqueParagraphs.length === 0 && jsonLdBody.length >= 40) {
    return jsonLdBody.replace(/\s+/g, " ").trim().slice(0, maxChars);
  }

  const totalJoined = uniqueParagraphs.join(" ");
  if (totalJoined.length <= maxChars) {
    return totalJoined.trim();
  }

  // Score paragraphs by CRE financial causality + submarket anchors, pick top paragraphs within budget,
  // and restore original document order so narrative causality reads naturally.
  const scored = uniqueParagraphs.map((text, idx) => ({
    idx,
    text,
    score: scoreParagraphForCreCausality(text, idx),
  }));
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const pickedIndices: number[] = [];
  let usedChars = 0;
  for (const item of scored) {
    const nextCost = item.text.length + (pickedIndices.length > 0 ? 1 : 0);
    if (usedChars + nextCost > maxChars) {
      if (pickedIndices.length === 0) {
        pickedIndices.push(item.idx);
        usedChars += maxChars;
      }
      continue;
    }
    pickedIndices.push(item.idx);
    usedChars += nextCost;
  }

  pickedIndices.sort((a, b) => a - b);
  return pickedIndices
    .map((i) => uniqueParagraphs[i]!)
    .join(" ")
    .slice(0, maxChars)
    .trim();
}

export async function fetchHtmlFollowingSafeRedirects(
  startUrl: string,
  timeoutMs = 4000,
  maxHops = 3,
): Promise<string | null> {
  let currentUrl = startUrl;
  const deadline = Date.now() + timeoutMs;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    if (!isSafePublicHttpsUrl(currentUrl, { allowPortalRedirectHost: true })) {
      return null;
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 150) return null;

    let res: Response;
    try {
      res = await fetch(currentUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; CREDealCardBot/1.2; +https://credeal.net)",
          Accept: "text/html,application/xhtml+xml",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(remainingMs),
      });
    } catch {
      return null;
    }

    if (REDIRECT_STATUS_SET.has(res.status)) {
      const location = res.headers.get("location");
      if (!location || hop === maxHops) return null;
      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        return null;
      }
      if (!isSafePublicHttpsUrl(currentUrl, { allowPortalRedirectHost: true })) {
        return null;
      }
      continue;
    }

    if (!res.ok) return null;
    const ctype = res.headers.get("content-type") ?? "";
    if (!ctype.includes("text/html") && !ctype.includes("application/xhtml")) {
      return null;
    }
    try {
      return await res.text();
    } catch {
      return null;
    }
  }
  return null;
}

export async function enrichTopNewsSummaries(
  rows: readonly RawNewsRow[],
  options: { maxFetch?: number; timeoutMs?: number; maxChars?: number } = {},
): Promise<Map<string, string>> {
  const maxFetch = Math.min(28, Math.max(0, options.maxFetch ?? 12));
  const timeoutMs = Math.min(6000, Math.max(1000, options.timeoutMs ?? 4200));
  const maxChars = Math.min(2400, Math.max(400, options.maxChars ?? 2000));
  const enriched = new Map<string, string>();

  const targets = rows
    .filter(
      (r) =>
        isSafePublicHttpsUrl(r.url, { allowPortalRedirectHost: false }) &&
        String(r.summary ?? "").trim().length < 1800,
    )
    .slice(0, maxFetch);

  await Promise.allSettled(
    targets.map(async (row) => {
      const idKey = `fact-news-${String(row.id ?? "")}`;
      if (!row.url || idKey === "fact-news-") return;
      const existingSummary = String(row.summary ?? "").replace(/\s+/g, " ").trim();
      const html = await fetchHtmlFollowingSafeRedirects(row.url, timeoutMs, 3);
      if (!html) return;
      const snippet = extractReadableSnippet(html, maxChars);
      if (snippet.length >= 80 && snippet.length >= existingSummary.length) {
        enriched.set(idKey, snippet);
      } else if (existingSummary.length >= 80) {
        enriched.set(idKey, existingSummary);
      }
    }),
  );

  return enriched;
}
