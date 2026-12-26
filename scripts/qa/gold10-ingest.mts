/**
 * scripts/qa/gold10-ingest.mts — 골든 10선 품평 결과 → 익명화 기준 픽스처 고정 (헌법 §8)
 *
 * 사용법:
 *   npm run qa:gold10:ingest -- --board=.data/gold10/board-<stamp> --file=<gold10-verdict-*.json> [--dry-run]
 *
 * 동작:
 *   - 판정이 "그대로 보냄"(send_as_is)인 산출물만 src/tests/golden/gold-standard/<itemId>.json 으로 저장한다.
 *     (지번·전화번호·건물 고유명은 익명화, 수치·구조·문장은 보존)
 *   - "고쳐서 보냄 / 못 보냄"의 붉은펜 메모는 .data/gold10/redpen-<stamp>.md 로 정리한다(다음 작업 입력).
 *   - 기존 기준 픽스처를 덮어쓰거나 약하게 바꾸는 것은 대표 승인 사항이다(헌법 §8). 같은 id 파일이 있으면 중단한다(--allow-overwrite로만 허용).
 */

import * as fs from "node:fs";
import * as path from "node:path";

interface Verdict {
  broker: number | null;
  reader: number | null;
  editor: number | null;
  verdict: "send_as_is" | "send_after_edit" | "cannot_send" | null;
  redpen: string;
}

const ROOT = process.cwd();
const FIXTURE_DIR = path.resolve(ROOT, "src/tests/golden/gold-standard");

function arg(name: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

function anonymize(text: string, extraNames: string[]): string {
  let out = String(text ?? "");
  for (const n of extraNames.filter((x) => x && x.length >= 2)) {
    out = out.split(n).join("{건물명}");
  }
  return out
    .replace(/01[016789]-?\d{3,4}-?\d{4}/g, "{전화번호}")
    .replace(/(\d{2,3})-(\d{3,4})-(\d{4})/g, "{전화번호}")
    .replace(/([가-힣0-9]+(?:동(?:\d+가)?|리|가))\s+(?:산\s*)?\d{1,4}(?:-\d{1,4})?(?:\s*번지)?/g, "$1 {지번}")
    .replace(/[가-힣A-Za-z0-9]{2,12}(?:빌딩|타워|프라자|플라자|센터|스퀘어)(?![가-힣])/g, (m) => (/^(?:근생|꼬마|수익형|사옥형|오피스|상업용|해당)/.test(m) ? m : "{건물명}"));
}

function main(): void {
  const boardDir = arg("board");
  const file = arg("file");
  const dryRun = process.argv.includes("--dry-run");
  const allowOverwrite = process.argv.includes("--allow-overwrite");
  if (!boardDir || !file) {
    console.error("사용법: gold10-ingest.mts --board=<board dir> --file=<verdict json> [--dry-run] [--allow-overwrite]");
    process.exit(2);
  }
  const manifestPath = path.resolve(ROOT, boardDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    console.error(`manifest.json 없음: ${manifestPath}`);
    process.exit(2);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    generatedAt: string;
    items: Array<{ id: string; no: number; kind: string; title: string; facts: Record<string, unknown>; texts: Record<string, string> }>;
  };
  const verdicts = JSON.parse(fs.readFileSync(path.resolve(ROOT, file), "utf8")) as { board: string; scoredAt: string; items: Record<string, Verdict> };

  const accepted: string[] = [];
  const redpen: string[] = [`# 골든 10선 붉은펜 정리 (${verdicts.board}, 채점 ${verdicts.scoredAt})`, ""];
  const unscored: string[] = [];
  if (!dryRun) fs.mkdirSync(FIXTURE_DIR, { recursive: true });

  for (const item of manifest.items) {
    const v = verdicts.items[item.id];
    const scoreLine = `중개인 ${v?.broker ?? "-"} · 독자 ${v?.reader ?? "-"} · 편집자 ${v?.editor ?? "-"}`;
    if (!v || !v.verdict) {
      if (v?.redpen?.trim()) {
        redpen.push(`## #${item.no} ${item.title} — 미판정(붉은펜 기록)`);
        redpen.push(`- 점수: ${scoreLine}`);
        redpen.push(`- 붉은펜: ${v.redpen.trim().replace(/\n/g, "\n  ")}`);
        redpen.push("");
      }
      unscored.push(`#${item.no} ${item.title}`);
      continue;
    }
    if (v.verdict === "send_as_is") {
      const names = [String(item.facts?.buildingName ?? ""), String(item.facts?.title ?? "")];
      const fixture = {
        schema: "credeal-gold-standard/1.0",
        id: item.id,
        kind: item.kind,
        title: anonymize(item.title, names),
        sourceBoard: verdicts.board,
        approvedAt: verdicts.scoredAt,
        scores: { broker: v.broker, reader: v.reader, editor: v.editor },
        facts: JSON.parse(anonymize(JSON.stringify(item.facts ?? {}), names)),
        texts: Object.fromEntries(Object.entries(item.texts ?? {}).map(([k, t]) => [k, anonymize(t, names)])),
        note: v.redpen ? anonymize(v.redpen, names) : "",
      };
      const out = path.join(FIXTURE_DIR, `${item.id}.json`);
      if (fs.existsSync(out) && !allowOverwrite) {
        console.log(`  ↺ 기존 기준 픽스처 보호 유지(헌법 §8): ${path.relative(ROOT, out)} (${scoreLine})`);
        continue;
      }
      if (!dryRun) fs.writeFileSync(out, `${JSON.stringify(fixture, null, 2)}\n`);
      accepted.push(`#${item.no} ${item.title} → ${path.relative(ROOT, out)} (${scoreLine})`);
    } else {
      redpen.push(`## #${item.no} ${item.title} — ${v.verdict === "send_after_edit" ? "고쳐서 보냄" : "못 보냄"}`);
      redpen.push(`- 점수: ${scoreLine}`);
      redpen.push(`- 붉은펜: ${v.redpen?.trim() ? v.redpen.trim().replace(/\n/g, "\n  ") : "(메모 없음)"}`);
      redpen.push("");
    }
  }

  const redpenPath = path.resolve(ROOT, ".data/gold10", `redpen-${verdicts.board}.md`);
  if (!dryRun) {
    fs.mkdirSync(path.dirname(redpenPath), { recursive: true });
    fs.writeFileSync(redpenPath, redpen.join("\n"));
  }

  console.log(`\n=== qa:gold10:ingest ${dryRun ? "(dry-run)" : ""} ===`);
  console.log(`기준선 고정 ${accepted.length}건`);
  for (const a of accepted) console.log(`  ✓ ${a}`);
  console.log(`붉은펜 ${redpen.filter((l) => l.startsWith("## ")).length}건 → ${path.relative(ROOT, redpenPath)}`);
  if (unscored.length) {
    console.log(`미채점 ${unscored.length}건`);
    for (const u of unscored) console.log(`  - ${u}`);
  }
  process.exit(0);
}

main();
