/**
 * src/domain/magazine/v11/article-fact-enricher.ts
 *
 * Safe, SSRF-guarded, multi-hop redirect-following HTML dossier enricher
 * for Korean economic media & primary public press releases.
 *
 * - Enforces HTTPS + private/loopback/metadata IP blocking on EVERY hop (max 3 hops).
 * - Uses `redirect: "manual"` so redirects to http:// or private hosts are always rejected.
 * - Extracts JSON-LD `articleBody`, OpenGraph/meta description, semantic article bodies
 *   (`#dic_area`, `#articleBodyContents`, `.article_body`, `<article>`), and clean `<p>` tags.
 * - Gracefully falls back to existing DB summary on any error or timeout.
 */

import type { RawNewsRow } from "./fact-pack-builder";

const PRIVATE_HOST_RE =
  /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|\[fc[0-9a-f]{2}:|\[fe80:)|\.local$|\.internal$/i;

const REDIRECT_STATUS_SET = new Set([301, 302, 303, 307, 308]);

const BOILERPLATE_RE =
  /(무단\s*전재|재배포\s*금지|저작권자|copyright|구독하기|로그인|좋아요|댓글\s*남기기|기자\s*=|뉴스\s*제보|기사\s*공유|카카오톡\s*공유|페이스북\s*공유|전체메뉴|본문\s*바로가기)/i;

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

function extractJsonLdArticleText(html: string): string {
  const blocks = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  const collected: string[] = [];
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.articleBody === "string" && obj.articleBody.trim().length >= 40) {
      collected.push(obj.articleBody);
    } else if (typeof obj.description === "string" && obj.description.trim().length >= 50) {
      collected.push(obj.description);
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
  return collected
    .map((t) => decodeHtmlEntities(t.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim())
    .filter((t) => t.length >= 40 && !BOILERPLATE_RE.test(t.slice(0, 80)))
    .join(" ");
}

function extractPriorityBodyContainer(html: string): string {
  const containerPatterns = [
    /<div[^>]+id=["'](?:dic_area|articleBodyContents|article_body|newsct_article)["'][^>]*>([\s\S]*?)<\/div>/i,
    /<article[^>]*>([\s\S]*?)<\/article>/i,
    /<(?:div|section)[^>]+class=["'][^"']*(?:article[_-]?body|news[_-]?body|view[_-]?cont|article[_-]?txt)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)>/i,
  ];
  for (const re of containerPatterns) {
    const m = html.match(re);
    if (m && m[1] && m[1].length >= 120) return m[1];
  }
  return html;
}

export function extractReadableSnippet(html: string, maxChars = 1200): string {
  const jsonLdText = extractJsonLdArticleText(html);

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
  const textBlocks =
    rawParagraphs.filter((p) => p.length >= 30).length >= 2
      ? rawParagraphs
      : bodyScope
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<[^>]+>/g, "\n")
          .split(/\n+/)
          .map((line) => decodeHtmlEntities(line).replace(/\s+/g, " ").trim());

  const cleanLines = textBlocks.filter(
    (p) => p.length >= 30 && /[가-힣]/.test(p) && !BOILERPLATE_RE.test(p),
  );

  const seen = new Set<string>();
  const ordered: string[] = [];
  const pushUnique = (chunk: string): void => {
    const norm = chunk.replace(/\s+/g, " ").trim();
    if (!norm) return;
    const key = norm.slice(0, 60);
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(norm);
  };

  if (jsonLdText.length >= 60) {
    pushUnique(jsonLdText);
  } else {
    if (ogDesc && !BOILERPLATE_RE.test(ogDesc)) pushUnique(ogDesc);
    for (const line of cleanLines.slice(0, 10)) {
      pushUnique(line);
      if (ordered.join(" ").length >= maxChars) break;
    }
  }

  return ordered.join(" ").slice(0, maxChars).trim();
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
            "Mozilla/5.0 (compatible; CREDealCardBot/1.1; +https://credeal.net)",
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
  const maxFetch = Math.min(10, Math.max(0, options.maxFetch ?? 8));
  const timeoutMs = Math.min(6000, Math.max(1000, options.timeoutMs ?? 4000));
  const maxChars = Math.min(1500, Math.max(400, options.maxChars ?? 1100));
  const enriched = new Map<string, string>();

  const targets = rows
    .filter(
      (r) =>
        isSafePublicHttpsUrl(r.url, { allowPortalRedirectHost: false }) &&
        String(r.summary ?? "").trim().length < 700,
    )
    .slice(0, maxFetch);

  await Promise.allSettled(
    targets.map(async (row) => {
      const idKey = `fact-news-${String(row.id ?? "")}`;
      if (!row.url || idKey === "fact-news-") return;
      const html = await fetchHtmlFollowingSafeRedirects(row.url, timeoutMs, 3);
      if (!html) return;
      const snippet = extractReadableSnippet(html, maxChars);
      if (snippet.length >= 80) {
        enriched.set(idKey, snippet);
      }
    }),
  );

  return enriched;
}
