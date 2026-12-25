#!/usr/bin/env node
/**
 * @file scripts/qa/im-characterization-baseline.mjs
 * @description W0 — Basic IM 특성화(characterization) 기준선.
 *
 * 화이트박스 리팩토링 전후로 "산출물이 같다"는 것을 증명하기 위해,
 * generate 스크립트가 만든 데이터셋(`.data/qa-im-v25|qa-im-v2/im-v2-dataset.json`)에서
 * 변형별 PPTX/HTML 바이너리 해시, 슬라이드 텍스트 해시, 슬라이드 dataKey 순서를 추출해
 * 픽스처로 고정하고 비교한다.
 *
 * 사용:
 *   node scripts/qa/im-characterization-baseline.mjs --profile v25 --snapshot
 *   node scripts/qa/im-characterization-baseline.mjs --profile v25 --check
 *   node scripts/qa/im-characterization-baseline.mjs --profile v20 --check
 *
 * 선행: `npm run qa:im-v25:generate` (또는 `qa:im-v2:generate`).
 * 의도된 카피/레이아웃 변경 후에는 --snapshot 으로 기준선을 의식적으로 갱신한다.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const profileArg = args.includes('--profile') ? args[args.indexOf('--profile') + 1] : 'v25';
const mode = args.includes('--snapshot') ? 'snapshot' : args.includes('--check') ? 'check' : null;

if (!['v25', 'v20'].includes(profileArg) || !mode) {
  console.error('usage: im-characterization-baseline.mjs --profile <v25|v20> (--snapshot | --check)');
  process.exit(2);
}

const root = process.cwd();
const datasetPath = path.join(root, '.data', profileArg === 'v25' ? 'qa-im-v25' : 'qa-im-v2', 'im-v2-dataset.json');
const fixturePath = path.join(root, 'src', 'tests', 'fixtures', 'im-characterization', `${profileArg}.json`);

if (!fs.existsSync(datasetPath)) {
  console.error(`dataset 없음: ${datasetPath} — 먼저 generate 를 실행하세요.`);
  process.exit(2);
}

const sha = (v) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v), 'utf8').digest('hex');

const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
const records = [...(dataset.cases ?? []), ...(dataset.editionVariants ?? [])];

const current = {};
for (const r of records) {
  current[r.variantKey] = {
    pptxSha256: r.pptxSha256,
    htmlSha256: r.htmlSha256 ?? null,
    pptxTextSha256: sha(r.pptxSlideTexts ?? []),
    htmlTextSha256: sha(r.htmlSlideTexts ?? []),
    slideDataKeys: r.slideDataKeys ?? [],
    pptxSlideCount: r.pptxSlideCount,
    htmlSlideCount: r.htmlSlideCount,
  };
}

if (mode === 'snapshot') {
  fs.mkdirSync(path.dirname(fixturePath), { recursive: true });
  const out = {
    schemaVersion: 'cre-im-characterization/1.0',
    profile: profileArg,
    variantCount: Object.keys(current).length,
    variants: Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b))),
  };
  fs.writeFileSync(fixturePath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`✅ baseline snapshot 저장: ${path.relative(root, fixturePath)} (variants=${out.variantCount})`);
  process.exit(0);
}

if (!fs.existsSync(fixturePath)) {
  console.error(`baseline 없음: ${fixturePath} — 먼저 --snapshot 을 실행하세요.`);
  process.exit(2);
}
const baseline = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const problems = [];

for (const key of Object.keys(baseline.variants)) {
  if (!current[key]) problems.push(`MISSING  ${key}: 현재 데이터셋에 없음`);
}
for (const key of Object.keys(current)) {
  if (!baseline.variants[key]) {
    problems.push(`EXTRA    ${key}: baseline 에 없음`);
    continue;
  }
  const b = baseline.variants[key];
  const c = current[key];
  const changed = [];
  if (b.pptxTextSha256 !== c.pptxTextSha256) changed.push('pptxText');
  if (b.htmlTextSha256 !== c.htmlTextSha256) changed.push('htmlText');
  if (JSON.stringify(b.slideDataKeys) !== JSON.stringify(c.slideDataKeys)) changed.push('slideDataKeys');
  if (b.pptxSlideCount !== c.pptxSlideCount || b.htmlSlideCount !== c.htmlSlideCount) changed.push('slideCount');
  const textSame = changed.length === 0;
  if (b.pptxSha256 !== c.pptxSha256) changed.push(textSame ? 'pptxBinary(텍스트 동일 · 레이아웃/스타일 변경)' : 'pptxBinary');
  if (b.htmlSha256 !== c.htmlSha256) changed.push(textSame ? 'htmlBinary(텍스트 동일 · 레이아웃/스타일 변경)' : 'htmlBinary');
  if (changed.length > 0) problems.push(`CHANGED  ${key}: ${changed.join(', ')}`);
}

if (problems.length > 0) {
  console.error(`❌ characterization baseline(${profileArg}) 불일치 ${problems.length}건`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`✅ characterization baseline(${profileArg}) 일치: variants=${Object.keys(current).length}, 변경 0건`);
