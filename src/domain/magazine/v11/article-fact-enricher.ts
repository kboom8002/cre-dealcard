/**
 * src/domain/magazine/v11/article-fact-enricher.ts
 *
 * Safe, SSRF-guarded, timeout-bounded (3.5s) HTML snippet enricher for primary
 * public press releases & direct media links (max 3 per batch).
 * Skips opaque Google News RSS redirects and private/localhost hosts.
 * Falls back gracefully to existing DB summary on any error.
 */

import type { RawNewsRow } from "./fact-pack-builder";

const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i;

function isSafePublicHttpsUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (PRIVATE_HOST_RE.test(host)) return false;
    if (host.includes("news.google.com")) return false;
    return true;
  } catch {
    return false;
  }
}

function extractReadableSnippet(html: string, maxChars = 900): string {
  const ogMatch = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{40,})["']/i)
    ?? html.match(/<meta[^>]+content=["']([^"']{40,})["'][^>]+property=["']og:description["']/i);
  const ogDesc = ogMatch ? ogMatch[1].replace(/\s+/g, " ").trim() : "";

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(header|footer|nav|aside)[\s\S]*?<\/\1>/gi, " ");

  const paragraphs = [...cleaned.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 35 && !/(무단\s*전재|재배포\s*금지|저작권자|구독하기|로그인)/.test(p));

  const joined = [ogDesc, ...paragraphs.slice(0, 4)]
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .join(" ");

  return joined.slice(0, maxChars).trim();
}

export async function enrichTopNewsSummaries(
  rows: readonly RawNewsRow[],
  options: { maxFetch?: number; timeoutMs?: number } = {},
): Promise<Map<string, string>> {
  const maxFetch = Math.min(3, Math.max(0, options.maxFetch ?? 3));
  const timeoutMs = Math.min(5000, Math.max(1000, options.timeoutMs ?? 3500));
  const enriched = new Map<string, string>();

  const targets = rows
    .filter((r) => isSafePublicHttpsUrl(r.url) && String(r.summary ?? "").length < 320)
    .slice(0, maxFetch);

  await Promise.allSettled(
    targets.map(async (row) => {
      const idKey = `fact-news-${String(row.id ?? "")}`;
      if (!row.url || idKey === "fact-news-") return;
      try {
        const res = await fetch(row.url, {
          headers: { "User-Agent": "CREDealCardBot/1.0 (+https://credeal.net)" },
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return;
        const ctype = res.headers.get("content-type") ?? "";
        if (!ctype.includes("text/html")) return;
        const html = await res.text();
        const snippet = extractReadableSnippet(html, 750);
        if (snippet.length >= 80) {
          enriched.set(idKey, snippet);
        }
      } catch {
        // Graceful fallback to DB summary
      }
    }),
  );

  return enriched;
}
