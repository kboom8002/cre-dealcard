/**
 * @file scripts/qa/newsletter-style-ingest.mts
 * @description 문체 고르기 보드 판정 JSON을 key.json으로 역매핑해 통계를 출력하고
 *              최고 선택 및 4점 이상 후보를 newsletter-exemplars.json으로 저장한다.
 *
 * Usage:
 *   npm run qa:nl:style-ingest -- --board=.data/newsletter-style-board/<ts> --file=docs/style-verdict-<ts>.json
 */
import * as fs from "node:fs";
import * as path from "node:path";

type StyleKey = "A" | "B" | "C" | "D";

const STYLE_LABELS: Record<StyleKey, string> = {
  A: "경제지 스트레이트",
  B: "PB 1분 브리핑",
  C: "관점 칼럼",
  D: "현재 운영본(v11.5 대조군)",
};

function parseArg(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : null;
}

function main(): void {
  const boardDir = parseArg("board");
  const verdictPath = parseArg("file");
  if (!boardDir || !verdictPath) {
    console.error("USAGE: --board=<dir> --file=<verdict.json>");
    process.exit(1);
  }
  const keyPath = path.join(path.resolve(boardDir), "key.json");
  const key = JSON.parse(fs.readFileSync(keyPath, "utf8")) as {
    boardTs: string;
    articles: Record<
      string,
      {
        label: string;
        periodKey: string;
        eventTitle: string;
        facts: string[];
        sourceChips: Array<{ publisher: string; title: string; date: string; url: string }>;
        mapping: Array<{ num: number; style: StyleKey; headline: string; body: string; soWhat: string }>;
      }
    >;
  };
  const verdict = JSON.parse(fs.readFileSync(path.resolve(verdictPath), "utf8").replace(/^\uFEFF/, "")) as {
    boardTs?: string;
    overallComment?: string;
    articles: Array<{
      articleId: string;
      bestNum: number | null;
      candidates: Array<{ num: number; score: number | null; redpen: string }>;
    }>;
  };

  const scoresByStyle: Record<StyleKey, number[]> = { A: [], B: [], C: [], D: [] };
  const bestCount: Record<StyleKey, number> = { A: 0, B: 0, C: 0, D: 0 };
  const exemplars: Array<{
    articleId: string;
    label: string;
    style: StyleKey;
    styleName: string;
    isBest: boolean;
    score: number | null;
    facts: string[];
    sourceChips: Array<{ publisher: string; title: string; date: string; url: string }>;
    text: { headline: string; body: string; soWhat: string };
    redpen: string;
  }> = [];

  for (const aVerdict of verdict.articles || []) {
    const aKey = key.articles[aVerdict.articleId];
    if (!aKey) continue;
    for (const cVerdict of aVerdict.candidates || []) {
      const mapped = aKey.mapping.find((m) => m.num === cVerdict.num);
      if (!mapped) continue;
      if (typeof cVerdict.score === "number" && Number.isFinite(cVerdict.score)) {
        scoresByStyle[mapped.style].push(cVerdict.score);
      }
      const isBest = aVerdict.bestNum === cVerdict.num;
      if (isBest) bestCount[mapped.style] += 1;
      if (isBest || (typeof cVerdict.score === "number" && cVerdict.score >= 4)) {
        exemplars.push({
          articleId: aVerdict.articleId,
          label: aKey.label,
          style: mapped.style,
          styleName: STYLE_LABELS[mapped.style],
          isBest,
          score: cVerdict.score,
          facts: aKey.facts,
          sourceChips: aKey.sourceChips,
          text: {
            headline: mapped.headline,
            body: mapped.body,
            soWhat: mapped.soWhat,
          },
          redpen: cVerdict.redpen || "",
        });
      }
    }
  }

  console.log(`=== 문체 고르기 결과 (board=${key.boardTs}) ===`);
  for (const s of ["A", "B", "C", "D"] as StyleKey[]) {
    const arr = scoresByStyle[s];
    const avg = arr.length > 0 ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) : "-";
    console.log(`${s} (${STYLE_LABELS[s]}): 평균 ${avg} (${arr.length}건) · 최고 선택 ${bestCount[s]}회`);
  }
  if (verdict.overallComment) {
    console.log(`총평: ${verdict.overallComment}`);
  }

  const outPath = path.join(process.cwd(), "src", "tests", "golden", "gold-standard", "newsletter-exemplars.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        schemaVersion: "cre-nl-exemplars/1.0",
        boardTs: key.boardTs,
        verdictFile: path.basename(verdictPath),
        overallComment: verdict.overallComment || "",
        summary: {
          averages: Object.fromEntries(
            (["A", "B", "C", "D"] as StyleKey[]).map((s) => {
              const arr = scoresByStyle[s];
              return [s, arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null];
            }),
          ),
          bestCounts: bestCount,
        },
        exemplars,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`EXEMPLARS_WRITTEN: ${outPath} (${exemplars.length}건)`);
  process.exit(0);
}

main();
