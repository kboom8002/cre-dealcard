/**
 * src/domain/magazine/v11/article-fact-enricher.ts
 *
 * Safe, SSRF-guarded, multi-hop redirect-following HTML full-body extractor & dossier enricher
 * for Korean economic media, Naver News inlinks, Fusion JSON publishers, and primary public press releases.
 *
 * R6 3-LLM (Claude · ChatGPT · Gemini) 3/3 Consensus Upgrade:
 * 1. Crawl-time & read-time shared full-body ladder (`500~2,400` chars):
 *    - JSON-LD `articleBody` (>= 450 chars)
 *    - Chosun / ChosunBiz / Realty Chosun (땅집고) Fusion `content_elements` script JSON (extracted before `<script>` strip)
 *    - Balanced nested-tag HTML walker for Naver News (`#dic_area`, `#newsct_article`), `[itemprop="articleBody"]`,
 *      12 Korean economic/CRE outlets (`hankyung`, `mk`, `sedaily`, `chosun`, `edaily`, `mt/thebell`, `fnnews`, `asiae`,
 *      `yna`, `newsis`, `dealsite/bizwatch/segye/sbs`), and Seoul/MOLIT/REB/NTS official press boards (`.post-content`, `.view_cont`)
 *    - Fixes the nested `<div>` photo-caption truncation bug that cut off Korean newspaper bodies after paragraph 1.
 * 2. Accepts `[originallink, naverLink]` fallback chain so publisher URLs stay primary while Naver `#dic_area`
 *    guarantees full-body extraction whenever publisher DOMs block or render client-side.
 * 3. Scores mid/late paragraphs by CRE money-causality (매입가·대출·금리·이자·적자·RTI·LTV·공실·유찰·평당가·용적률)
 *    and submarket anchors, reassembling in original document order up to `2,400` chars.
 */

import type { RawNewsRow } from "./fact-pack-builder";

const PRIVATE_HOST_RE =
  /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|\[fc[0-9a-f]{2}:|\[fe80:)|\.local$|\.internal$/i;

const REDIRECT_STATUS_SET = new Set([301, 302, 303, 307, 308]);

const BOILERPLATE_RE =
  /(무단\s*전재|재배포\s*금지|저작권자|copyright|ⓒ|구독하기|로그인|좋아요|댓글\s*남기기|뉴스\s*제보|기사\s*공유|카카오톡\s*공유|페이스북\s*공유|전체메뉴|본문\s*바로가기|관련\s*기사|많이\s*본\s*뉴스|AI\s*요약|기사\s*원문\s*보기|기자\s*구독|프리미엄\s*콘텐츠)/i;

const TRAILING_BYLINE_EMAIL_RE =
  /(?:\s*[가-힣]{2,5}\s*(?:선임|전문|수석|특파원)?\s*기자\s*[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}.*$|\s*[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\s*$)/;

const MONEY_CAUSALITY_KEYWORD_RE =
  /매입가|매각가|인수가|거래대금|매매가|낙찰가|감정가|최저입찰가|평당|3\.3㎡당|보증금|월세|임대료|임대수입|순수익|대출|차입|금리|이자|적자|흑자|수익률|자본환원율|RTI|LTV|공실|유찰|무산|구분소유|공공기여|지구단위계획|특별건축구역|용적률|건폐율|수정가결|조건부가결|고시|만기|잔금|대환|외국인|매출|우선협상/g;

const NUMERIC_UNIT_DENSITY_RE =
  /\d+(?:[.,]\d+)?\s*(?:조|억|만\s*원|%|%p|bp|평|㎡|층|회|건|실|가구|호)/g;

const SUBMARKET_ANCHOR_RE =
  /홍대|연남|망원|서교|합정|상수|공덕|상암|신촌|한남|이태원|용산|성수|서울숲|뚝섬|왕십리|건대|판교|분당|정자|서현|수내|삼평|야탑|수서|역삼|청담|신사|논현|신논현|삼성|테헤란|서초|반포|방배|여의도|영등포|당산|문래|을지로|광화문|명동|종로|충무로|서울역|서소문|무교|북촌|서촌|세운|잠실|송파|문정|방이|가락|석촌|천호|고덕/g;

/**
 * 저작권 방화벽(V-CR-01): 원문 HTML 본문 전문 추출이 법적으로 허용되는
 * 공공누리 제1유형(KOGL-1)·법정 전자공시·공공기관 공식 도메인 화이트리스트.
 * 민간 언론사 및 포털 뉴스 인링크(n.news.naver.com 등)는 하드 차단한다.
 */
export const OFFICIAL_KOGL1_ALLOWLIST_HOST_RE =
  /(?:^|\.)(?:go\.kr|korea\.kr|bok\.or\.kr|reb\.or\.kr|dart\.fss\.or\.kr|onbid\.co\.kr)$/i;

export function isAllowedFullBodyFetchUrl(raw: string | null | undefined): boolean {
  if (!isSafePublicHttpsUrl(raw, { allowPortalRedirectHost: false, allowHttp: true })) {
    return false;
  }
  try {
    const host = new URL(String(raw)).hostname.toLowerCase();
    return OFFICIAL_KOGL1_ALLOWLIST_HOST_RE.test(host);
  } catch {
    return false;
  }
}

export function isSafePublicHttpsUrl(
  raw: string | null | undefined,
  options: { allowPortalRedirectHost?: boolean; allowHttp?: boolean } = {},
): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const allowedProto = options.allowHttp
      ? parsed.protocol === "https:" || parsed.protocol === "http:"
      : parsed.protocol === "https:";
    if (!allowedProto) return false;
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
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&hellip;/gi, "…")
    .replace(/&ndash;|&mdash;/gi, "—")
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

function cleanParagraphLine(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, " "))
    .replace(/[\t\r\n]+/g, " ")
    .replace(TRAILING_BYLINE_EMAIL_RE, "")
    .replace(/^\s*(?:▶|☞|■|◆|●)\s*(?:관련\s*기사|함께\s*볼\s*기사).*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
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

/**
 * 조선일보·조선비즈·땅집고(Arc Publishing Fusion) 및 Next.js `__NEXT_DATA__` 내장 본문 추출.
 * `<script>` 태그 제거 전에 실행하여 `<p>`가 비어 있는 SPA/Arc 기사 본문 1,500~2,500자를 복원한다.
 */
function extractEmbeddedScriptParagraphs(html: string): string[] {
  const paragraphs: string[] = [];
  if (!/content_elements|"articleBody"|"body_html"|"contents"/i.test(html)) {
    return paragraphs;
  }

  // 1) Arc Fusion `content_elements`: [{"type":"text","content":"..."}, ...]
  for (const m of html.matchAll(/"type"\s*:\s*"text"\s*,\s*(?:[^"{}]*,\s*)?"content"\s*:\s*"((?:\\.|[^"\\]){28,})"/g)) {
    try {
      const unescaped = JSON.parse(`"${m[1]}"`) as string;
      const clean = cleanParagraphLine(unescaped);
      if (clean.length >= 28 && /[가-힣]/.test(clean) && !BOILERPLATE_RE.test(clean)) {
        paragraphs.push(clean);
      }
    } catch {
      // ignore malformed token
    }
  }
  // Reverse key order in Arc Fusion (`"content":"...","type":"text"`)
  if (paragraphs.length === 0) {
    for (const m of html.matchAll(/"content"\s*:\s*"((?:\\.|[^"\\]){28,})"\s*,\s*(?:[^"{}]*,\s*)?"type"\s*:\s*"text"/g)) {
      try {
        const unescaped = JSON.parse(`"${m[1]}"`) as string;
        const clean = cleanParagraphLine(unescaped);
        if (clean.length >= 28 && /[가-힣]/.test(clean) && !BOILERPLATE_RE.test(clean)) {
          paragraphs.push(clean);
        }
      } catch {
        // ignore
      }
    }
  }
  return paragraphs;
}

/**
 * 중첩된 `<div>...<div>캡션</div>...</div>`에서 첫 내부 `</div>`에 조기 절단되지 않도록
 * 태그 깊이를 정확히 추적해 매칭되는 닫는 태그까지의 내부 HTML을 반환한다.
 */
function extractBalancedElementInnerHtml(html: string, openTagPattern: RegExp): string | null {
  const match = openTagPattern.exec(html);
  if (!match || match.index === undefined) return null;
  const tagName = (match[1] || "div").toLowerCase();
  const contentStart = match.index + match[0].length;
  const tagTokenRe = new RegExp(`<(\\/?)${tagName}\\b[^>]*>`, "gi");
  tagTokenRe.lastIndex = contentStart;

  let depth = 1;
  let token: RegExpExecArray | null;
  while ((token = tagTokenRe.exec(html)) !== null) {
    const fullTag = token[0];
    const isClosing = token[1] === "/";
    const isSelfClosing = !isClosing && /\/\s*>$/.test(fullTag);
    if (isClosing) {
      depth -= 1;
      if (depth === 0) {
        return html.slice(contentStart, token.index);
      }
    } else if (!isSelfClosing) {
      depth += 1;
    }
  }
  return html.slice(contentStart, Math.min(html.length, contentStart + 35000));
}

/**
 * 12대 한국 경제지 · 네이버 뉴스 인링크 · 서울시/중앙부처 보도자료 본문 컨테이너 우선순위 사다리.
 */
const PRIORITY_BODY_OPEN_TAG_PATTERNS: readonly RegExp[] = [
  // 1) 네이버 뉴스 인링크 (`#dic_area`, `#newsct_article`, `#articeBody`, `#articleBodyContents`)
  /<(div|article|section)\b[^>]*\bid=["'](?:dic_area|newsct_article|articeBody|articleBodyContents)["'][^>]*>/i,
  // 2) 표준 Schema.org `itemprop="articleBody"` (매일경제, 이데일리 등)
  /<(div|article|section)\b[^>]*\bitemprop=["']articleBody["'][^>]*>/i,
  // 3) 12대 경제지·전문지 전용 ID (`#articletxt` 한경, `#article_content` 파이낸셜, `#textBody` 머니투데이/더벨/뉴시스, `#txt_area` 아경, `#news_body_id` 조선, `#article_txt` 세계, `#articleView` 등)
  /<(div|article|section)\b[^>]*\bid=["'](?:articletxt|article_content|textBody|txt_area|news_body_id|article_txt|article_body|articleView|news_body_area)["'][^>]*>/i,
  // 4) 12대 경제지·전문지 & 공공기관 전용 클래스 (`.news_cnt_detail_wrap` 매경, `.article_view` 서경/아경, `.article-body` 한경/조선비즈, `.news_body` 이데일리/비즈워치, `.story-news` 연합, `.viewer` 뉴시스, `.rnm-con`/`.cnt-view` 딜사이트, `.view_text` 더벨, `.post-content`/`.view_cont`/`.bd_view_cont` 서울시·국토부·국세청)
  /<(div|article|section)\b[^>]*\bclass=["'][^"']*(?:news_cnt_detail_wrap|article_view|article-body|article_body|news_body|story-news|rnm-con|cnt-view|view_text|post-content|entry-content|bd_view_cont|view_cont|bbs_view|viewer)[^"']*["'][^>]*>/i,
  // 5) 시맨틱 `<article>` 폴백
  /<(article)\b[^>]*>/i,
];

function extractPriorityBodyContainer(html: string): string {
  for (const openRe of PRIORITY_BODY_OPEN_TAG_PATTERNS) {
    const inner = extractBalancedElementInnerHtml(html, openRe);
    if (inner) {
      const textLen = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length;
      if (textLen >= 180) {
        return inner;
      }
    }
  }
  return html;
}

function scoreParagraphForCreCausality(paragraph: string, index: number): number {
  const moneyHits = paragraph.match(MONEY_CAUSALITY_KEYWORD_RE)?.length ?? 0;
  const numHits = paragraph.match(NUMERIC_UNIT_DENSITY_RE)?.length ?? 0;
  const submarketHits = paragraph.match(SUBMARKET_ANCHOR_RE)?.length ?? 0;
  // Lead 2 paragraphs carry who/what/where context; mid/late paragraphs with high financial causality get promoted
  const leadBonus = index === 0 ? 18 : index === 1 ? 10 : index === 2 ? 4 : 0;
  return leadBonus + moneyHits * 3 + numHits * 4 + submarketHits * 2;
}

export function extractReadableSnippet(html: string, maxChars = 2200): string {
  const { articleBody: jsonLdBody, description: jsonLdDesc } = extractJsonLdTexts(html);
  const embeddedScriptBlocks = extractEmbeddedScriptParagraphs(html);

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
    .replace(/<(header|footer|nav|aside|figure|figcaption|form|button)[\s\S]*?<\/\1>/gi, " ")
    // Remove common Naver / newspaper image caption spans
    .replace(/<(?:span|em|div)\b[^>]*class=["'][^"']*(?:img_desc|end_photo_org|caption|photo_caption|byline|reporter)[^"']*["'][^>]*>[\s\S]*?<\/(?:span|em|div)>/gi, " ");

  const bodyScope = extractPriorityBodyContainer(sanitized);

  const rawParagraphs = [...bodyScope.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) =>
    cleanParagraphLine(m[1]),
  );
  const lineSplitBlocks = bodyScope
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .split(/\n+/)
    .map((line) => cleanParagraphLine(line));

  // Many Korean newspapers (including Naver News `#dic_area` and Hankyung `#articletxt`) separate paragraphs with `<br><br>` rather than `<p>`.
  const pChars = rawParagraphs.filter((p) => p.length >= 28).join(" ").length;
  const brChars = lineSplitBlocks.filter((p) => p.length >= 28).join(" ").length;
  const domBlocks = brChars > pChars * 1.25 ? lineSplitBlocks : rawParagraphs.length >= 2 ? rawParagraphs : lineSplitBlocks;

  const jsonLdBlocks =
    jsonLdBody.length >= 450
      ? jsonLdBody
          .split(/\n+|(?<=[.!?다])\s+(?=[가-힣"“‘'0-9])/u)
          .map((s) => cleanParagraphLine(s))
      : [];

  // Combine richest source first without discarding DOM or Fusion script paragraphs
  const candidateLines = [
    ...(jsonLdBlocks.length >= 3 ? jsonLdBlocks : []),
    ...(embeddedScriptBlocks.length >= 2 ? embeddedScriptBlocks : []),
    ...domBlocks,
    ...(embeddedScriptBlocks.length > 0 && embeddedScriptBlocks.length < 2 ? embeddedScriptBlocks : []),
  ];

  const seen = new Set<string>();
  const uniqueParagraphs: string[] = [];
  let scannedChars = 0;

  for (const raw of candidateLines) {
    if (scannedChars >= 7500) break;
    const norm = raw.replace(/\s+/g, " ").trim();
    if (norm.length < 26 || !/[가-힣]/.test(norm) || BOILERPLATE_RE.test(norm)) continue;
    const prefixKey = norm.slice(0, 48);
    if (seen.has(prefixKey)) continue;
    if (uniqueParagraphs.some((prev) => prev.includes(prefixKey) || norm.includes(prev.slice(0, 48)))) {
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

  // Only fall back to short meta/OG description if full-body extraction yielded under 200 chars
  if (uniqueParagraphs.join(" ").length < 200) {
    const maybeLeadSummary = jsonLdDesc.length >= ogDesc.length ? jsonLdDesc : ogDesc;
    if (maybeLeadSummary.length >= 40 && !BOILERPLATE_RE.test(maybeLeadSummary)) {
      const norm = cleanParagraphLine(maybeLeadSummary);
      if (norm.length >= 40 && !seen.has(norm.slice(0, 48))) {
        uniqueParagraphs.unshift(norm);
      }
    }
  }

  if (uniqueParagraphs.length === 0 && jsonLdBody.length >= 40) {
    return cleanParagraphLine(jsonLdBody).slice(0, maxChars);
  }

  const totalJoined = uniqueParagraphs.join(" ");
  if (totalJoined.length <= maxChars) {
    return totalJoined.trim();
  }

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

function decodeHtmlResponseBuffer(buf: ArrayBuffer, contentType: string): string {
  const charsetMatch = contentType.match(/charset=([a-zA-Z0-9_-]+)/i);
  const declared = charsetMatch?.[1]?.toLowerCase() ?? "";
  if (declared.includes("euc-kr") || declared.includes("cp949") || declared.includes("ks_c_5601")) {
    try {
      return new TextDecoder("euc-kr").decode(buf);
    } catch {
      // fall back to utf-8
    }
  }
  const utf8 = new TextDecoder("utf-8").decode(buf);
  if (
    !declared &&
    (/charset=["']?(?:euc-kr|cp949)/i.test(utf8.slice(0, 1200)) ||
      (utf8.match(/\uFFFD/g)?.length ?? 0) >= 8)
  ) {
    try {
      return new TextDecoder("euc-kr").decode(buf);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

export async function fetchHtmlFollowingSafeRedirects(
  startUrl: string,
  timeoutMs = 4500,
  maxHops = 4,
  options: { enforceOfficialAllowlist?: boolean } = {},
): Promise<string | null> {
  let currentUrl = startUrl;
  const deadline = Date.now() + timeoutMs;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    if (!isSafePublicHttpsUrl(currentUrl, { allowPortalRedirectHost: false, allowHttp: true })) {
      return null;
    }
    if (options.enforceOfficialAllowlist && !isAllowedFullBodyFetchUrl(currentUrl)) {
      return null;
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 150) return null;

    let res: Response;
    try {
      res = await fetch(currentUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.6",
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
      if (!isSafePublicHttpsUrl(currentUrl, { allowPortalRedirectHost: false, allowHttp: true })) {
        return null;
      }
      if (options.enforceOfficialAllowlist && !isAllowedFullBodyFetchUrl(currentUrl)) {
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
      const buf = await res.arrayBuffer();
      return decodeHtmlResponseBuffer(buf, ctype);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 저작권 방화벽(V-CR-01):
 * 오직 `OFFICIAL_KOGL1_ALLOWLIST_HOST_RE`(공공누리 제1유형·법정 공시·공공기관 도메인)에 한해서만
 * 원문 HTML 본문 추출을 수행하며, 민간 언론사 및 네이버 인링크(`n.news.naver.com`)는 네트워크 호출 없이 즉시 `""`를 반환한다.
 */
export async function extractFullArticleBodyFromUrls(
  candidateUrls: readonly (string | null | undefined)[],
  options: { timeoutMs?: number; maxChars?: number; minSatisfiedChars?: number } = {},
): Promise<string> {
  const timeoutMs = Math.min(7000, Math.max(1200, options.timeoutMs ?? 4500));
  const maxChars = Math.min(2600, Math.max(500, options.maxChars ?? 2300));
  const minSatisfiedChars = options.minSatisfiedChars ?? 550;

  let best = "";
  const seen = new Set<string>();
  for (const rawUrl of candidateUrls) {
    const url = String(rawUrl ?? "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    if (!isAllowedFullBodyFetchUrl(url)) continue;
    const html = await fetchHtmlFollowingSafeRedirects(url, timeoutMs, 4, {
      enforceOfficialAllowlist: true,
    });
    if (!html) continue;
    const extracted = extractReadableSnippet(html, maxChars);
    if (extracted.length > best.length) {
      best = extracted;
    }
    if (best.length >= minSatisfiedChars) {
      return best;
    }
  }
  return best;
}

export async function enrichTopNewsSummaries(
  rows: readonly RawNewsRow[],
  options: { maxFetch?: number; timeoutMs?: number; maxChars?: number } = {},
): Promise<Map<string, string>> {
  const maxFetch = Math.min(36, Math.max(0, options.maxFetch ?? 16));
  const timeoutMs = Math.min(6500, Math.max(1200, options.timeoutMs ?? 4500));
  const maxChars = Math.min(2500, Math.max(500, options.maxChars ?? 2300));
  const enriched = new Map<string, string>();

  const targets = rows
    .filter((r) => {
      const existingLen = Math.max(
        String(r.content ?? "").trim().length,
        String(r.summary ?? "").trim().length,
      );
      return isAllowedFullBodyFetchUrl(r.url) && existingLen < 1200;
    })
    .slice(0, maxFetch);

  await Promise.allSettled(
    targets.map(async (row) => {
      const idKey = `fact-news-${String(row.id ?? "")}`;
      if (!row.url || idKey === "fact-news-" || !isAllowedFullBodyFetchUrl(row.url)) return;
      const existingBest =
        String(row.content ?? "").trim().length >= String(row.summary ?? "").trim().length
          ? String(row.content ?? "").replace(/\s+/g, " ").trim()
          : String(row.summary ?? "").replace(/\s+/g, " ").trim();
      const snippet = await extractFullArticleBodyFromUrls([row.url], {
        timeoutMs,
        maxChars,
      });
      if (snippet.length >= 80 && snippet.length >= existingBest.length) {
        enriched.set(idKey, snippet);
      } else if (existingBest.length >= 80) {
        enriched.set(idKey, existingBest);
      }
    }),
  );

  return enriched;
}
