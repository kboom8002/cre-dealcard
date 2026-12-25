/**
 * @file scripts/qa/newsletter-style-board.mts
 * @description 부동산뉴스 v12 1일차: 문체 고르기 블라인드 보드 생성기.
 *
 * 오늘(최신 verified) v11.5 발행본 3개(daily gbd/buyer, daily mapo/owner, weekly seoul_all/buyer)의
 * 1번 카드 사실·출처로 sol 등급 LLM 문체 후보 3종(A 경제지 스트레이트 / B PB 1분 브리핑 / C 관점 칼럼)을 생성하고,
 * 현재 운영본(v11.5) 1번 카드를 대조군 D로 섞어 무작위 번호(1~4) 블라인드 HTML 보드를 만든다.
 *
 * 안전: 운영 DB는 읽기 전용이며 발송하지 않는다(MAGAZINE_SEND_ENABLED=false).
 * 항상 process.exit()로 종료한다.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { callMagazineJson } from "@/lib/magazine/llm-guard";

type StyleKey = "A" | "B" | "C" | "D";

interface StyleCandidateMeta {
  key: Exclude<StyleKey, "D">;
  name: string;
  instruction: string;
}

const STYLES: readonly StyleCandidateMeta[] = [
  {
    key: "A",
    name: "경제지 스트레이트",
    instruction:
      "문체 A(경제지 스트레이트): 첫 문장에 사건과 핵심 숫자를 바로 넣고, 둘째 문장에 왜 지금 중요한지를 쓰며, 마지막 문장에 매수자·건물주에게 주는 의미를 짧게 정리하십시오.",
  },
  {
    key: "B",
    name: "PB 1분 브리핑",
    instruction:
      "문체 B(PB 1분 브리핑): 자산가 고객에게 전화로 핵심만 전하듯 짧은 존댓말 구어체 3~4문장으로 쓰십시오. 첫 문장에 결론을 먼저 말하십시오.",
  },
  {
    key: "C",
    name: "관점 칼럼",
    instruction:
      "문체 C(관점 칼럼): 제목 자체가 한 줄 관점이 되게 쓰고, 본문 2~3문장으로 근거를 든 뒤, 맨 끝에 핵심 숫자 2개를 각각 '· '로 시작하는 줄바꿈 목록으로 붙이십시오.",
  },
] as const;

const COMMON_SYSTEM_PROMPT = `당신은 50~70대 한국 빌딩 매수자·건물주를 위한 상업용부동산 에디터입니다.
다음 공통 규칙을 지키십시오.
1. 존댓말로 간결하고 품격 있게 씁니다.
2. 아래 제공된 사실과 출처에 있는 숫자만 씁니다. 없는 숫자·통계·대출 계산을 만들지 않습니다.
3. 이 사건과 인과관계가 없는 권역 통계나 억지 대출 예시를 덧붙이지 않습니다.
4. 본문 안에 "○○일보에 따르면", "○○에 따르면" 같은 매체 인용 문구를 쓰지 않습니다(출처는 별도 칩으로 표시됩니다).
5. 다음 상투구·회피 문구를 쓰지 않습니다: "편이 유리합니다", "별개입니다", "단정하기 어렵", "참고 비교", "바로 이어지는 것은 아니지만", "확인하시면", 그리고 "할 수 있습니다"로 끝나는 문장.
6. JSON으로만 응답합니다: {"headline":"34자 이내","body":"3~5문장, 320자 이내","soWhat":"핵심 의미를 담은 한 문장"}.`;

const candidateOutputSchema = z.object({
  headline: z.string().trim().min(4).max(80),
  body: z.string().trim().min(20).max(600),
  soWhat: z.string().trim().min(6).max(200),
});

const TARGET_SLOTS = [
  { id: "daily-gbd-buyer", cadence: "daily", region: "gbd", audience: "buyer", label: "일간 · 강남·서초 (매수자)" },
  { id: "daily-mapo-owner", cadence: "daily", region: "mapo", audience: "owner", label: "일간 · 마포·홍대 (건물주)" },
  { id: "weekly-seoul-buyer", cadence: "weekly", region: "seoul_all", audience: "buyer", label: "주간 · 서울 전체 (매수자)" },
] as const;

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shuffle<T>(arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function makeTimestamp(): string {
  const d = new Date(Date.now() + 9 * 3600_000);
  return `${d.toISOString().slice(0, 10).replace(/-/g, "")}-${d.toISOString().slice(11, 16).replace(":", "")}`;
}

interface ExtractedFactSource {
  sourceChips: Array<{ publisher: string; title: string; date: string; url: string }>;
  facts: string[];
  eventTitle: string;
  controlHeadline: string;
  controlBody: string;
  periodKey: string;
  verifiedAt: string;
}

function extractCard1(row: Record<string, any>): ExtractedFactSource {
  const issues: any[] = Array.isArray(row.unit_issues_snapshot) ? row.unit_issues_snapshot : [];
  const card = issues[0];
  if (!card) throw new Error(`No card #1 in ${row.cadence}/${row.region_key}/${row.audience_role}`);
  const v115 = card.v115 || {};
  const refs: any[] = Array.isArray(v115.sourceRefs) ? v115.sourceRefs : [];
  const sourceChips = refs.map((r) => ({
    publisher: String(r.publisher || "출처").trim(),
    title: String(r.title || "").trim(),
    date: String(r.publishedAtYmd || "").trim(),
    url: String(r.url || "").trim(),
  }));

  const kpiFacts: string[] = Array.isArray(v115.kpiItems)
    ? v115.kpiItems.map((k: any) => String(k?.text || "").trim()).filter(Boolean)
    : [];

  // grounding_context 안의 사실표 행이 있으면 eventId 기준으로 보조 추출
  const gc = (row.grounding_context || {}) as Record<string, any>;
  const gcFacts: string[] = [];
  const primaryTitle = String(sourceChips[0]?.title || card.title || "").trim();
  const rawFactRows = Array.isArray(gc.facts) ? gc.facts : Array.isArray(gc.factTable) ? gc.factTable : [];
  for (const fr of rawFactRows.slice(0, 12)) {
    const txt =
      typeof fr === "string"
        ? fr.trim()
        : [fr?.metric, fr?.value, fr?.displayAmount, fr?.displayMacroValue, fr?.note]
            .filter(Boolean)
            .join(" ")
            .trim();
    if (txt && !kpiFacts.includes(txt) && !gcFacts.includes(txt)) gcFacts.push(txt);
  }

  const controlHeadline = Array.isArray(v115.headlineChunks) && v115.headlineChunks.length > 0
    ? v115.headlineChunks.map((c: string) => String(c || "").trim()).filter(Boolean).join(" ")
    : String(card.title || "").trim();

  const controlBody = [String(v115.zoneABody || card.brief || "").trim(), String(v115.zoneBPoint || "").trim()]
    .filter(Boolean)
    .join(" ");

  const allFacts = [...kpiFacts, ...gcFacts.slice(0, 3)];
  if (allFacts.length === 0 && primaryTitle) allFacts.push(primaryTitle);

  return {
    sourceChips,
    facts: allFacts,
    eventTitle: primaryTitle,
    controlHeadline,
    controlBody,
    periodKey: String(row.period_key || ""),
    verifiedAt: String(row.verified_at || "").slice(0, 16),
  };
}

function buildHtml(ts: string, articles: Array<{
  id: string;
  label: string;
  periodKey: string;
  eventTitle: string;
  sourceChips: Array<{ publisher: string; title: string; date: string; url: string }>;
  facts: string[];
  candidates: Array<{ num: number; headline: string; body: string; soWhat: string }>;
}>): string {
  const articlesHtml = articles
    .map((a) => {
      const chips = a.sourceChips
        .map((c) => {
          const inner = `${esc(c.publisher)}${c.date ? ` · ${esc(c.date)}` : ""}`;
          return c.url
            ? `<a class="chip" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
            : `<span class="chip">${inner}</span>`;
        })
        .join("");
      const factsLi = a.facts.map((f) => `<li>${esc(f)}</li>`).join("");
      const cards = a.candidates
        .map(
          (c) => `
          <div class="cand" data-article="${esc(a.id)}" data-num="${c.num}">
            <div class="cand-head">
              <span class="badge">후보 ${c.num}</span>
              <label class="pick"><input type="radio" name="best-${esc(a.id)}" value="${c.num}" /> 최고 선택</label>
            </div>
            <h3 class="hl">${esc(c.headline)}</h3>
            <p class="body">${esc(c.body).replace(/\n/g, "<br/>")}</p>
            ${c.soWhat ? `<p class="sowhat">핵심: ${esc(c.soWhat)}</p>` : ""}
            <div class="controls">
              <div class="scores">
                <span class="score-label">점수</span>
                ${[1, 2, 3, 4, 5]
                  .map(
                    (n) =>
                      `<label class="sc"><input type="radio" name="score-${esc(a.id)}-${c.num}" value="${n}" /> ${n}</label>`,
                  )
                  .join("")}
              </div>
              <textarea class="redpen" data-redpen="${esc(a.id)}-${c.num}" rows="2" placeholder="붉은펜(어색한 표현, 빼야 할 말 등)"></textarea>
            </div>
          </div>`,
        )
        .join("");
      return `
      <section class="article">
        <div class="meta">${esc(a.label)} · ${esc(a.periodKey)}</div>
        <h2>${esc(a.eventTitle)}</h2>
        <div class="chips">${chips}</div>
        <div class="facts-box">
          <strong>기준 사실</strong>
          <ul>${factsLi}</ul>
        </div>
        <div class="cand-grid">${cards}</div>
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>부동산뉴스 문체 고르기 보드 (${esc(ts)})</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif;
    font-size: 17px;
    line-height: 1.6;
    color: #0f172a;
    background: #f8fafc;
  }
  main { max-width: 960px; margin: 0 auto; padding: 20px 16px 64px; }
  header { background: #fff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px 20px; margin-bottom: 20px; }
  h1 { font-size: 22px; margin: 0 0 8px; }
  .lead { margin: 0; color: #334155; font-size: 16px; }
  .article { background: #fff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px 16px; margin-bottom: 22px; }
  .meta { font-size: 14px; font-weight: 700; color: #1d4ed8; margin-bottom: 4px; }
  .article h2 { font-size: 19px; margin: 0 0 10px; word-break: keep-all; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .chip {
    display: inline-block;
    font-size: 14px;
    color: #334155;
    background: #f1f5f9;
    border: 1px solid #cbd5e1;
    border-radius: 999px;
    padding: 3px 10px;
    text-decoration: none;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .facts-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; margin-bottom: 16px; font-size: 15px; }
  .facts-box ul { margin: 6px 0 0; padding-left: 18px; }
  .cand-grid { display: grid; grid-template-columns: 1fr; gap: 14px; }
  .cand { border: 1px solid #cbd5e1; border-radius: 12px; padding: 14px; background: #fff; }
  .cand-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
  .badge { background: #0f172a; color: #fff; font-size: 14px; font-weight: 700; padding: 3px 10px; border-radius: 999px; }
  .pick { display: inline-flex; align-items: center; gap: 6px; font-size: 15px; font-weight: 700; min-height: 44px; padding: 0 10px; border: 1px solid #1d4ed8; border-radius: 10px; color: #1d4ed8; cursor: pointer; }
  .hl { font-size: 18px; margin: 6px 0 8px; word-break: keep-all; }
  .body { margin: 0 0 8px; word-break: keep-all; overflow-wrap: anywhere; }
  .sowhat { margin: 0 0 10px; font-size: 15px; color: #334155; background: #eff6ff; padding: 6px 10px; border-radius: 8px; }
  .controls { border-top: 1px solid #e2e8f0; padding-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .scores { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .score-label { font-size: 14px; font-weight: 700; color: #475569; margin-right: 4px; }
  .sc { display: inline-flex; align-items: center; gap: 4px; min-height: 44px; min-width: 44px; justify-content: center; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 8px; font-size: 15px; cursor: pointer; }
  textarea { width: 100%; font: inherit; font-size: 15px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; resize: vertical; }
  .footer-box { background: #fff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px 16px; display: flex; flex-direction: column; gap: 12px; }
  .export-btn {
    min-height: 56px;
    background: #1d4ed8;
    color: #fff;
    border: none;
    border-radius: 12px;
    font-size: 17px;
    font-weight: 700;
    cursor: pointer;
    width: 100%;
  }
  .status { font-size: 14px; color: #065f46; min-height: 20px; }
</style>
</head>
<body>
<main>
  <header>
    <h1>부동산뉴스 문체 고르기 보드</h1>
    <p class="lead">기사 3건마다 후보 1~4를 무작위 순서로 놓았습니다. 가장 마음에 드는 후보 1개에 <b>최고 선택</b>을 누르고, 각 후보 점수(1~5)와 붉은펜 의견을 남긴 뒤 아래 버튼으로 JSON을 내려받아 주세요.</p>
  </header>
  ${articlesHtml}
  <section class="footer-box">
    <label for="overall-comment"><strong>가장 좋은 문체 한 줄 의견</strong></label>
    <textarea id="overall-comment" rows="3" placeholder="예: 2번처럼 결론을 먼저 말하고 짧게 끊는 쪽이 손님한테 바로 보내기 좋다"></textarea>
    <button type="button" class="export-btn" id="export-btn">JSON 내보내기</button>
    <div class="status" id="status"></div>
  </section>
</main>
<script>
(function() {
  var TS = ${JSON.stringify(ts)};
  var ARTICLE_IDS = ${JSON.stringify(articles.map((a) => a.id))};
  document.getElementById("export-btn").addEventListener("click", function() {
    var results = ARTICLE_IDS.map(function(aid) {
      var bestEl = document.querySelector('input[name="best-' + aid + '"]:checked');
      var candidates = [1, 2, 3, 4].map(function(num) {
        var scoreEl = document.querySelector('input[name="score-' + aid + '-' + num + '"]:checked');
        var rpEl = document.querySelector('textarea[data-redpen="' + aid + '-' + num + '"]');
        return {
          num: num,
          score: scoreEl ? Number(scoreEl.value) : null,
          redpen: rpEl ? rpEl.value.trim() : ""
        };
      });
      return {
        articleId: aid,
        bestNum: bestEl ? Number(bestEl.value) : null,
        candidates: candidates
      };
    });
    var payload = {
      schemaVersion: "cre-nl-style-verdict/1.0",
      boardTs: TS,
      exportedAt: new Date().toISOString(),
      overallComment: (document.getElementById("overall-comment").value || "").trim(),
      articles: results
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "style-verdict-" + TS + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    document.getElementById("status").textContent = "내려받기 완료: style-verdict-" + TS + ".json (docs/ 폴더에 저장 후 알려주세요)";
  });
})();
</script>
</body>
</html>`;
}

async function main(): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("MISSING_ENV: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }
  const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const ts = makeTimestamp();
  const outDir = path.join(process.cwd(), ".data", "newsletter-style-board", ts);
  fs.mkdirSync(outDir, { recursive: true });

  let totalTokens = 0;

  const boardArticles: Array<{
    id: string;
    label: string;
    periodKey: string;
    eventTitle: string;
    sourceChips: Array<{ publisher: string; title: string; date: string; url: string }>;
    facts: string[];
    candidates: Array<{ num: number; headline: string; body: string; soWhat: string }>;
  }> = [];

  const answerKey: Record<string, {
    label: string;
    periodKey: string;
    eventTitle: string;
    facts: string[];
    sourceChips: Array<{ publisher: string; title: string; date: string; url: string }>;
    mapping: Array<{ num: number; style: StyleKey; headline: string; body: string; soWhat: string }>;
  }> = {};

  for (const slot of TARGET_SLOTS) {
    const { data, error } = await sb
      .from("newsletter_master_ensembles")
      .select("cadence,period_key,region_key,audience_role,tone_stance,headline,briefing_bullets,unit_issues_snapshot,grounding_context,verified_at")
      .eq("cadence", slot.cadence)
      .eq("region_key", slot.region)
      .eq("audience_role", slot.audience)
      .eq("tone_stance", "neutral")
      .eq("quality_status", "verified")
      .order("verified_at", { ascending: false })
      .limit(1);
    if (error || !data?.[0]) {
      throw new Error(`Missing verified ensemble for ${slot.id}: ${error?.message || "0 rows"}`);
    }
    const card = extractCard1(data[0] as Record<string, any>);
    const factPrompt = [
      `대상 독자: ${slot.audience === "owner" ? "건물주(보유·대환·임대관리 관심)" : "빌딩 매수자(매입·수익·자금계획 관심)"}`,
      `원 기사 제목: ${card.eventTitle}`,
      `출처: ${card.sourceChips.map((s) => `${s.publisher}${s.date ? ` (${s.date})` : ""}`).join(", ")}`,
      `허용 사실 목록:`,
      ...card.facts.map((f, idx) => `- ${idx + 1}. ${f}`),
    ].join("\n");

    console.log(`[GEN] ${slot.id} (${card.periodKey}) — ${card.eventTitle.slice(0, 40)}`);
    const generated: Array<{ style: StyleKey; headline: string; body: string; soWhat: string }> = [];

    for (const style of STYLES) {
      const { data: llmData, response } = await callMagazineJson(
        {
          label: `nl-style-board-${slot.id}-${style.key}`,
          tier: "sol",
          reasoningEffort: "medium",
          systemPrompt: `${COMMON_SYSTEM_PROMPT}\n\n${style.instruction}`,
          userPrompt: `${factPrompt}\n\n위 사실만 사용해 지정한 문체로 뉴스레터 카드 1장을 JSON으로 작성하십시오.`,
          maxTokens: 1200,
          timeoutMs: 180_000,
          groundingEnabled: false,
        },
        candidateOutputSchema,
      );
      totalTokens += response.tokens ?? 0;
      generated.push({
        style: style.key,
        headline: llmData.headline.slice(0, 48),
        body: llmData.body,
        soWhat: llmData.soWhat,
      });
      console.log(`  - ${style.key} ok tok=${response.tokens ?? 0} | ${llmData.headline}`);
    }

    // 블라인드 대조군(현재 운영본 1번 카드)
    generated.push({
      style: "D",
      headline: card.controlHeadline,
      body: card.controlBody,
      soWhat: "",
    });

    const shuffled = shuffle(generated).map((item, idx) => ({
      num: idx + 1,
      ...item,
    }));

    boardArticles.push({
      id: slot.id,
      label: slot.label,
      periodKey: card.periodKey,
      eventTitle: card.eventTitle,
      sourceChips: card.sourceChips,
      facts: card.facts,
      candidates: shuffled.map((s) => ({
        num: s.num,
        headline: s.headline,
        body: s.body,
        soWhat: s.soWhat,
      })),
    });

    answerKey[slot.id] = {
      label: slot.label,
      periodKey: card.periodKey,
      eventTitle: card.eventTitle,
      facts: card.facts,
      sourceChips: card.sourceChips,
      mapping: shuffled,
    };
  }

  const html = buildHtml(ts, boardArticles);
  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
  fs.writeFileSync(path.join(outDir, "key.json"), JSON.stringify({ boardTs: ts, articles: answerKey }, null, 2), "utf8");
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(
      {
        boardTs: ts,
        outDir,
        articleCount: boardArticles.length,
        candidatesPerArticle: 4,
        tier: "sol",
        reasoningEffort: "medium",
        usage: {
          totalTokens,
        },
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log(`STYLE_BOARD_READY: ${path.join(outDir, "index.html")}`);
  console.log(`KEY_FILE: ${path.join(outDir, "key.json")}`);
  console.log(`TOTAL_TOKENS: ${totalTokens}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("STYLE_BOARD_FAIL:", err);
  process.exit(1);
});
