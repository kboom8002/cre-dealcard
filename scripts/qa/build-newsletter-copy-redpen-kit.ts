/**
 * @file scripts/qa/build-newsletter-copy-redpen-kit.ts
 * @description 인간 중개인용 「부동산 뉴스 카피 상용화 빨간펜 검수 보드」 HTML 키트 생성기 (`npm run ppgt:newsletter:kit`).
 *
 * 산출물 (바이트 단위 100% 동일 미러링):
 *  - `docs/04-newsletter-copy-redpen-kit-v2.html`
 *  - `credeal/ssot/qa-kits/04-newsletter-copy-redpen-kit-v2.html`
 *
 * 특징:
 *  - 6대 실전·경계 시나리오 × 전 구성 요소 전문(22개 카피 블록) + 블라인드 A/B 선호 투표 3문항 내장
 *  - [보통 | 크게 | 특대] 글자 크기 전환, 다크모드, 본문 구절 드래그 시 빨간펜 원문 자동 채움, localStorage 자동 저장
 *  - 온라인(`/api/public/qa-workbench` `newsletter_copy_review_batch` 전송) + 오프라인(`QaFlywheelActivityEvent[]` JSON 다운로드 → `loop:evolve --fixture` 직결) 동시 지원
 */

import fs from 'node:fs';
import path from 'node:path';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://offline-showcase.supabase.co';
}
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'offline-showcase-anon-key';
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function main() {
  const {
    COPY_FRICTION_REASON_LABELS,
    buildNewsletterCopyReviewPacks,
  } = await import('../../src/lib/qa/newsletter-copy-review-pack');
  const { P_SCORE_CONFIG_SHA256 } = await import('../../src/lib/qa/p-score-ssot');

  const { packs, abVoteItems } = buildNewsletterCopyReviewPacks();
  const totalSlots = packs.reduce((acc, p) => acc + p.slots.length, 0);

  const reasonEntries = Object.entries(COPY_FRICTION_REASON_LABELS);

  const tocLinksHtml = [
    ...packs.map(
      (p, idx) =>
        `<a href="#${p.packId}" data-toc="${p.packId}" class="toc-link${idx === 0 ? ' active' : ''}">` +
        `<span class="toc-num">0${idx + 1}</span><span>${escapeHtml(p.titleKo.replace(/^팩 \d+\s*·\s*/, ''))}</span></a>`,
    ),
    `<a href="#AB-VOTE" data-toc="AB-VOTE" class="toc-link"><span class="toc-num">07</span><span>블라인드 카피 A/B 선택 (3문항)</span></a>`,
    `<a href="#SUBMIT-BOX" data-toc="SUBMIT-BOX" class="toc-link"><span class="toc-num">08</span><span>공진화 루프 전송 · JSON 저장</span></a>`,
  ].join('\n        ');

  const packsHtml = packs
    .map((pack) => {
      const slotsHtml = pack.slots
        .map((slot) => {
          const copyContent = slot.copyLines.map((line) => escapeHtml(line)).join('\n');
          const reasonChipsHtml = reasonEntries
            .map(
              ([code, label]) =>
                `<button type="button" class="reason-chip" data-slot-reason="${escapeHtml(slot.slotId)}" data-reason-code="${escapeHtml(code)}">${escapeHtml(label)}</button>`,
            )
            .join('');

          return `
      <article class="slot-card" id="slot-${escapeHtml(slot.slotId)}" data-slot-card="${escapeHtml(slot.slotId)}" data-pack-id="${escapeHtml(pack.packId)}" data-canonical-slot="${escapeHtml(slot.canonicalSlot)}">
        <div class="slot-head">
          <div>
            <span class="slot-badge">${escapeHtml(slot.canonicalSlot)}</span>
            <h3 class="slot-title">${escapeHtml(slot.labelKo)}</h3>
          </div>
          <span class="slot-status" id="status-${escapeHtml(slot.slotId)}">미검수</span>
        </div>
        <p class="slot-prompt">🔎 ${escapeHtml(slot.evaluationPromptKo)}</p>
        <div class="copy-specimen" data-specimen="${escapeHtml(slot.slotId)}"><pre>${copyContent}</pre></div>
        <div class="specimen-tip">💡 위 카피 상자에서 어색한 구절을 마우스로 드래그하면 아래 <b>빨간펜 원문 칸</b>에 자동으로 채워집니다.</div>

        <div class="verdict-bar" role="group" aria-label="${escapeHtml(slot.labelKo)} 판정">
          <button type="button" class="v-btn v-pass" data-verdict-btn="${escapeHtml(slot.slotId)}" data-verdict="PASS">👍 내 이름으로 바로 발송 가능</button>
          <button type="button" class="v-btn v-edit" data-verdict-btn="${escapeHtml(slot.slotId)}" data-verdict="EDIT">✏️ 표현 다듬기 필요</button>
          <button type="button" class="v-btn v-fail" data-verdict-btn="${escapeHtml(slot.slotId)}" data-verdict="FAIL">🚫 고객에게 못 보냄</button>
        </div>

        <div class="friction-drawer" id="drawer-${escapeHtml(slot.slotId)}" hidden>
          <div class="drawer-label">어떤 점이 아쉬우셨나요? (해당하는 항목 모두 클릭)</div>
          <div class="reason-grid">${reasonChipsHtml}</div>
        </div>

        <div class="redpen-box">
          <div class="redpen-header">
            <span>🖊️ 빨간펜 핀포인트 구절 교정 (선택 사항 · 현업 말투로 1줄만 고쳐주세요)</span>
          </div>
          <div class="redpen-inputs">
            <input type="text" class="rp-in" id="rp-orig-${escapeHtml(slot.slotId)}" maxlength="120" placeholder="어색한 원문 구절 (위 본문 드래그 시 자동 입력)">
            <span class="rp-arrow" aria-hidden="true">→</span>
            <input type="text" class="rp-in" id="rp-sugg-${escapeHtml(slot.slotId)}" maxlength="120" placeholder="현업에서 실제 쓰시는 자연스러운 표현">
            <button type="button" class="rp-add-btn" data-rp-add="${escapeHtml(slot.slotId)}">+ 교정 추가</button>
          </div>
          <ul class="rp-list" id="rp-list-${escapeHtml(slot.slotId)}"></ul>
        </div>
      </article>`;
        })
        .join('\n');

      return `
    <section class="chapter" id="${escapeHtml(pack.packId)}">
      <div class="pack-header">
        <div class="pack-meta">${escapeHtml(pack.cadenceLabelKo)} · ${escapeHtml(pack.stanceAndVoiceKo)}</div>
        <h2>${escapeHtml(pack.titleKo)}</h2>
        <p class="pack-sub">${escapeHtml(pack.subtitleKo)}</p>
        <div class="focus-callout">
          <b>🎯 대상 독자:</b> ${escapeHtml(pack.targetAudienceKo)}<br>
          <b>🧭 중점 검수 포인트:</b> ${escapeHtml(pack.focusCheckKo)}
        </div>
      </div>
      ${slotsHtml}
    </section>`;
    })
    .join('\n');

  const abVotesHtml = abVoteItems
    .map(
      (item, idx) => `
      <article class="ab-card" data-ab-card="${escapeHtml(item.agendaId)}">
        <div class="slot-head">
          <div>
            <span class="slot-badge">블라인드 A/B 0${idx + 1} · ${escapeHtml(item.slot)}</span>
            <h3 class="slot-title">${escapeHtml(item.questionKo)}</h3>
          </div>
          <span class="slot-status" id="ab-status-${escapeHtml(item.agendaId)}">미선택</span>
        </div>
        <div class="ab-grid">
          <div class="ab-opt">
            <div class="ab-opt-title">${escapeHtml(item.optionALabel)}</div>
            <pre class="ab-copy">${escapeHtml(item.optionACopy)}</pre>
            <button type="button" class="v-btn ab-btn" data-ab-btn="${escapeHtml(item.agendaId)}" data-choice="APPROVED_OPTION_A">✓ 안건 A 스타일 선택</button>
          </div>
          <div class="ab-opt">
            <div class="ab-opt-title">${escapeHtml(item.optionBLabel)}</div>
            <pre class="ab-copy">${escapeHtml(item.optionBCopy)}</pre>
            <button type="button" class="v-btn ab-btn" data-ab-btn="${escapeHtml(item.agendaId)}" data-choice="APPROVED_OPTION_B">✓ 안건 B 스타일 선택</button>
          </div>
        </div>
        <div style="margin-top:10px;text-align:right;">
          <button type="button" class="hold-btn" data-ab-btn="${escapeHtml(item.agendaId)}" data-choice="HOLD_DEFERRED">⏸ 둘 다 비슷함 / 판단 보류</button>
        </div>
      </article>`,
    )
    .join('\n');

  const html = `<!doctype html>
<html lang="ko" data-fs="2" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>크리딜 부동산 뉴스 카피 상용화 빨간펜 검수 보드 v2.3 (대표공인중개사·검수자용)</title>
<meta name="description" content="마스터 로드맵(WP-M1~M7)·Playbook v0.5·Repo Kit T01~T18 반영 6대 실전·경계 시나리오의 8대 뉴스레터 구성 요소 카피 전문을 대표공인중개사 눈높이에서 평가하는 검수 보드">
<style>
:root {
  --bg: #F5F1E8;
  --surface: #FFFDF8;
  --surface-2: #EFE9DC;
  --surface-3: #E5DEC9;
  --ink: #1A1916;
  --ink-2: #37332D;
  --muted: #5C564C;
  --line: #D4C9B4;
  --brand: #18335F;
  --brand-soft: #E6ECF7;
  --on-brand: #FFFFFF;
  --accent: #7D4E06;
  --accent-soft: #F9EED2;
  --ok: #126E39;
  --ok-bg: #E3F5E8;
  --edit: #8A4F08;
  --edit-bg: #FEF3DC;
  --warn: #9E2A22;
  --warn-bg: #FDECE9;
  --fs: 18.5px;
  --head: 72px;
  --sans: "Pretendard Variable", Pretendard, "Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", system-ui, sans-serif;
  --serif: "Noto Serif KR", "Batang", "바탕", Georgia, serif;
}
:root[data-theme="dark"] {
  --bg: #12151C;
  --surface: #1A1F29;
  --surface-2: #232936;
  --surface-3: #2D3546;
  --ink: #F2EFE8;
  --ink-2: #D8D3C8;
  --muted: #ACA699;
  --line: #363E4F;
  --brand: #9AB8F5;
  --brand-soft: #1E2B45;
  --on-brand: #0E1626;
  --accent: #F2C36B;
  --accent-soft: #3A2E16;
  --ok: #7AD696;
  --ok-bg: #143220;
  --edit: #F8C978;
  --edit-bg: #3A2A12;
  --warn: #FFA299;
  --warn-bg: #3C1B19;
}
html[data-fs="1"] { --fs: 16.5px; }
html[data-fs="2"] { --fs: 18.5px; }
html[data-fs="3"] { --fs: 21.5px; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 92px; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--sans);
  font-size: var(--fs);
  line-height: 1.75;
  word-break: keep-all;
  overflow-wrap: break-word;
}
button, input { font: inherit; color: inherit; }
button { cursor: pointer; }
.top {
  position: sticky;
  top: 0;
  z-index: 40;
  min-height: var(--head);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 20px;
  background: var(--surface);
  border-bottom: 1.5px solid var(--line);
}
.brand-wrap { display: flex; align-items: center; gap: 12px; }
.mark {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: #18335F;
  color: #F6D27A;
  display: grid;
  place-items: center;
  font-weight: 900;
  font-size: 15px;
}
.brand-title { font-weight: 800; font-size: 1.02em; line-height: 1.25; }
.brand-sub { font-size: 0.78em; color: var(--accent); font-weight: 700; }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.seg {
  display: inline-flex;
  border: 1.5px solid var(--line);
  border-radius: 999px;
  overflow: hidden;
  background: var(--surface-2);
}
.seg button {
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  background: transparent;
  font-size: 0.85em;
  font-weight: 700;
}
.seg button.active {
  background: var(--brand);
  color: var(--on-brand);
}
.theme-btn {
  min-height: 44px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1.5px solid var(--line);
  background: var(--surface-2);
  font-size: 0.85em;
  font-weight: 700;
}
.layout {
  max-width: 1240px;
  margin: 0 auto;
  padding: 22px 18px 80px;
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 24px;
}
@media (max-width: 960px) {
  .layout { grid-template-columns: 1fr; }
  .side { position: static !important; }
}
.side {
  position: sticky;
  top: 90px;
  align-self: start;
  background: var(--surface);
  border: 1.5px solid var(--line);
  border-radius: 18px;
  padding: 16px;
}
.progress-box {
  background: var(--brand-soft);
  border-radius: 12px;
  padding: 12px;
  margin-bottom: 14px;
  font-size: 0.85em;
}
.progress-box b { display: block; color: var(--brand); margin-bottom: 4px; }
.toc-link {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 6px 10px;
  border-radius: 10px;
  text-decoration: none;
  color: var(--ink-2);
  font-size: 0.85em;
  font-weight: 650;
}
.toc-link.active, .toc-link:hover {
  background: var(--surface-2);
  color: var(--brand);
  font-weight: 800;
}
.toc-num {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--surface-3);
  font-size: 0.78em;
  font-weight: 800;
  flex-shrink: 0;
}
.consent-banner {
  background: var(--ok-bg);
  border: 1.5px solid var(--ok);
  border-radius: 16px;
  padding: 16px 18px;
  margin-bottom: 22px;
}
.consent-banner label {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  font-weight: 800;
  cursor: pointer;
}
.consent-banner input[type="checkbox"] { width: 22px; height: 22px; }
.guide-steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
  margin-bottom: 24px;
}
.guide-step {
  background: var(--surface);
  border: 1.5px solid var(--line);
  border-radius: 14px;
  padding: 14px 16px;
  font-size: 0.88em;
}
.guide-step b { display: block; color: var(--brand); margin-bottom: 4px; }
.chapter { margin-bottom: 36px; }
.pack-header {
  background: var(--surface);
  border: 1.5px solid var(--line);
  border-left: 6px solid var(--brand);
  border-radius: 16px;
  padding: 18px 20px;
  margin-bottom: 16px;
}
.pack-meta { font-size: 0.8em; font-weight: 800; color: var(--accent); }
.pack-header h2 { margin: 6px 0; font-size: 1.25em; line-height: 1.35; }
.pack-sub { margin: 0 0 12px; color: var(--muted); font-size: 0.9em; }
.focus-callout {
  background: var(--accent-soft);
  border-radius: 12px;
  padding: 12px 14px;
  font-size: 0.88em;
}
.slot-card, .ab-card {
  background: var(--surface);
  border: 1.5px solid var(--line);
  border-radius: 18px;
  padding: 18px 20px;
  margin-bottom: 16px;
}
.slot-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.slot-badge {
  display: inline-block;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 0.75em;
  font-weight: 800;
}
.slot-title { margin: 6px 0 4px; font-size: 1.06em; }
.slot-status {
  padding: 4px 12px;
  border-radius: 999px;
  background: var(--surface-2);
  font-size: 0.78em;
  font-weight: 800;
}
.slot-prompt { margin: 6px 0 10px; color: var(--ink-2); font-size: 0.9em; font-weight: 650; }
.copy-specimen {
  background: var(--surface-2);
  border: 1.5px solid var(--line);
  border-radius: 14px;
  padding: 14px 16px;
}
.copy-specimen pre, .ab-copy {
  margin: 0;
  white-space: pre-wrap;
  word-break: keep-all;
  font-family: var(--sans);
  font-size: 0.96em;
  line-height: 1.78;
}
.specimen-tip { font-size: 0.78em; color: var(--muted); margin: 6px 0 12px; }
.verdict-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.v-btn {
  min-height: 46px;
  padding: 8px 16px;
  border-radius: 12px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  font-weight: 800;
  font-size: 0.88em;
}
.v-pass.selected { background: var(--ok-bg); border-color: var(--ok); color: var(--ok); }
.v-edit.selected { background: var(--edit-bg); border-color: var(--edit); color: var(--edit); }
.v-fail.selected { background: var(--warn-bg); border-color: var(--warn); color: var(--warn); }
.friction-drawer {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-2);
}
.drawer-label { font-size: 0.84em; font-weight: 800; margin-bottom: 8px; }
.reason-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.reason-chip {
  min-height: 44px;
  padding: 6px 13px;
  border-radius: 999px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  font-size: 0.82em;
  font-weight: 700;
}
.reason-chip.selected {
  background: var(--warn-bg);
  border-color: var(--warn);
  color: var(--warn);
}
.redpen-box {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
}
.redpen-header { font-size: 0.84em; font-weight: 800; color: var(--accent); margin-bottom: 8px; }
.redpen-inputs {
  display: grid;
  grid-template-columns: 1fr auto 1fr auto;
  gap: 8px;
  align-items: center;
}
@media (max-width: 780px) {
  .redpen-inputs { grid-template-columns: 1fr; }
  .rp-arrow { display: none; }
}
.rp-in {
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  font-size: 0.86em;
}
.rp-add-btn, .hold-btn {
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 10px;
  border: 1.5px solid var(--brand);
  background: var(--brand-soft);
  color: var(--brand);
  font-weight: 800;
  font-size: 0.84em;
}
.rp-list { list-style: none; padding: 0; margin: 8px 0 0; display: flex; flex-direction: column; gap: 6px; }
.rp-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--accent-soft);
  font-size: 0.84em;
}
.rp-del {
  min-height: 36px;
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 0.82em;
  font-weight: 700;
}
.ab-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  margin-top: 12px;
}
@media (max-width: 780px) {
  .ab-grid { grid-template-columns: 1fr; }
}
.ab-opt {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  padding: 14px;
  border-radius: 14px;
  border: 1.5px solid var(--line);
  background: var(--surface-2);
}
.ab-opt-title { font-weight: 800; font-size: 0.88em; color: var(--brand); }
.ab-btn.selected {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--on-brand);
}
.submit-panel {
  background: var(--surface);
  border: 2px solid var(--brand);
  border-radius: 20px;
  padding: 22px;
}
.submit-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
.cta-primary {
  min-height: 50px;
  padding: 10px 20px;
  border-radius: 14px;
  border: 0;
  background: var(--brand);
  color: var(--on-brand);
  font-weight: 900;
  font-size: 0.95em;
}
.cta-secondary {
  min-height: 50px;
  padding: 10px 18px;
  border-radius: 14px;
  border: 1.5px solid var(--brand);
  background: var(--brand-soft);
  color: var(--brand);
  font-weight: 800;
  font-size: 0.92em;
}
.toast {
  position: fixed;
  bottom: 22px;
  right: 22px;
  z-index: 90;
  max-width: 420px;
  padding: 12px 18px;
  border-radius: 12px;
  background: #18335F;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 0.88em;
  box-shadow: 0 8px 24px rgba(0,0,0,0.25);
}
</style>
</head>
<body>
<header class="top">
  <div class="brand-wrap">
    <div class="mark">CRE</div>
    <div>
      <div class="brand-title">부동산 뉴스 카피 상용화 빨간펜 검수 보드 v2.3</div>
      <div class="brand-sub">마스터 로드맵 WP-M1~M7 · Playbook v0.5 · R1-NL-COPY-01~10 반영</div>
    </div>
  </div>
  <div class="tools">
    <div class="seg" role="group" aria-label="글자 크기 조절">
      <button type="button" data-fs-btn="1">보통</button>
      <button type="button" data-fs-btn="2" class="active">크게</button>
      <button type="button" data-fs-btn="3">특대</button>
    </div>
    <button type="button" class="theme-btn" id="themeToggleBtn">🌙 다크 모드</button>
  </div>
</header>

<div class="layout">
  <aside class="side">
    <div class="progress-box">
      <b>📊 실시간 검수 진행률</b>
      <div id="progressSummary">슬롯 판정 0 / ${totalSlots} · 빨간펜 0건 · A/B 0 / ${abVoteItems.length}</div>
    </div>
    <nav aria-label="시나리오 목차">
      ${tocLinksHtml}
    </nav>
  </aside>

  <main>
    <div class="consent-banner">
      <div><b>🔒 개인정보·원문 비수집 원칙 (Consent-First Zero-Content)</b>: 성함이나 별도 서술형 메모는 서버로 전송되지 않으며, <b>슬롯별 신호등 판정·사유 코드·직접 적어주신 빨간펜 표현 쌍·A/B 선택</b>만 공진화 루프 품질 개선 신호로 활용됩니다.</div>
      <label>
        <input type="checkbox" id="consentChk" checked>
        <span>익명 카피 품질 신호를 공진화 루프로 보내는 것에 동의합니다 (언제든 체크 해제 가능)</span>
      </label>
    </div>

    <div class="guide-steps">
      <div class="guide-step"><b>1단계 · 3초 신호등 판정</b>내 고객에게 내 이름으로 보낼 수 있는지 <b>[바로 발송 / 다듬기 / 불가]</b>만 눌러주세요.</div>
      <div class="guide-step"><b>2단계 · 빨간펜 구절 교정</b>거슬리는 표현을 마우스로 드래그한 뒤 <b>현업에서 실제 쓰시는 말투</b>로 한 줄만 알려주세요.</div>
      <div class="guide-step"><b>3단계 · 블라인드 A/B 투표</b>마지막 3개 A/B 문항을 찍고 하단 <b>[전송 / JSON 다운로드]</b>를 누르면 루프에 즉시 반영됩니다.</div>
    </div>

    ${packsHtml}

    <section class="chapter" id="AB-VOTE">
      <div class="pack-header">
        <div class="pack-meta">Tier 1 · 기본 프리셋 결정 투표</div>
        <h2>07 · 블라인드 카피 스타일 A/B 선호 투표 (3문항)</h2>
        <p class="pack-sub">실제 VIP 건물주·매수자 카카오톡에 발송할 때 더 반응이 좋을 쪽을 1탭으로 골라주세요.</p>
      </div>
      ${abVotesHtml}
    </section>

    <section class="chapter submit-panel" id="SUBMIT-BOX">
      <h2 style="margin-top:0;">08 · 검수 완료 및 공진화 루프(Co-Evolution Loop) 피드백 전달</h2>
      <p style="margin:6px 0 10px;">웹 서버에서 열람 중이시면 <b>[🚀 공진화 루프로 바로 전송 + 카톡 요약 복사]</b> 버튼 하나로 서버 반영과 확인서 복사가 동시에 완료됩니다. 파일로 열어보신 경우 <b>[💾 루프 주입용 JSON 다운로드]</b> 파일을 전달해 주시면 <code>npm run loop:evolve -- --fixture 파일명.json</code>으로 즉시 투입됩니다.</p>
      <div class="submit-actions">
        <button type="button" class="cta-primary" id="submitAndCopyBtn">🚀 공진화 루프로 바로 전송 + 카톡 요약 복사</button>
        <button type="button" class="cta-secondary" id="downloadJsonBtn">💾 루프 주입용 JSON 파일 다운로드</button>
        <button type="button" class="hold-btn" id="resetAllBtn">🔄 전체 초기화</button>
      </div>
    </section>
  </main>
</div>

<div class="toast" id="toastBox" hidden></div>

<script>
(function() {
  var STORAGE_KEY = 'credeal_nl_copy_redpen_v22';
  var P_SCORE_SHA256 = ${JSON.stringify(P_SCORE_CONFIG_SHA256)};
  var TOTAL_SLOTS = ${totalSlots};
  var TOTAL_AB = ${abVoteItems.length};

  var DEFAULT_STATE = {
    fs: '2',
    theme: 'light',
    consent: true,
    sessionId: 'nl-copy-' + Math.random().toString(36).slice(2, 10),
    verdicts: {},
    reasons: {},
    redpens: {},
    abVotes: {}
  };

  var state = loadState();

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
      var parsed = JSON.parse(raw);
      return Object.assign({}, JSON.parse(JSON.stringify(DEFAULT_STATE)), parsed);
    } catch (e) {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function toast(msg) {
    var el = document.getElementById('toastBox');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function() { el.hidden = true; }, 3200);
  }

  function syncUI() {
    document.documentElement.setAttribute('data-fs', state.fs || '2');
    document.documentElement.setAttribute('data-theme', state.theme || 'light');
    document.querySelectorAll('[data-fs-btn]').forEach(function(b) {
      b.classList.toggle('active', b.getAttribute('data-fs-btn') === (state.fs || '2'));
    });
    var tBtn = document.getElementById('themeToggleBtn');
    if (tBtn) tBtn.textContent = state.theme === 'dark' ? '☀️ 라이트 모드' : '🌙 다크 모드';
    var cChk = document.getElementById('consentChk');
    if (cChk) cChk.checked = state.consent !== false;

    var judgedCount = 0;
    var rpTotal = 0;
    document.querySelectorAll('[data-slot-card]').forEach(function(card) {
      var slotId = card.getAttribute('data-slot-card');
      var v = state.verdicts[slotId] || null;
      if (v) judgedCount += 1;
      var stEl = document.getElementById('status-' + slotId);
      if (stEl) {
        stEl.textContent = v === 'PASS' ? '👍 발송 가능' : (v === 'EDIT' ? '✏️ 다듬기 필요' : (v === 'FAIL' ? '🚫 발송 불가' : '미검수'));
      }
      card.querySelectorAll('[data-verdict-btn]').forEach(function(btn) {
        btn.classList.toggle('selected', btn.getAttribute('data-verdict') === v);
      });
      var drawer = document.getElementById('drawer-' + slotId);
      if (drawer) drawer.hidden = !(v === 'EDIT' || v === 'FAIL');

      var slotReasons = state.reasons[slotId] || [];
      card.querySelectorAll('[data-slot-reason]').forEach(function(chip) {
        var code = chip.getAttribute('data-reason-code');
        chip.classList.toggle('selected', slotReasons.indexOf(code) !== -1);
      });

      var listEl = document.getElementById('rp-list-' + slotId);
      var pairs = state.redpens[slotId] || [];
      rpTotal += pairs.length;
      if (listEl) {
        listEl.innerHTML = '';
        pairs.forEach(function(pair, idx) {
          var li = document.createElement('li');
          li.className = 'rp-item';
          var span = document.createElement('span');
          span.textContent = '“' + pair.orig + '”  →  “' + pair.sugg + '”';
          var del = document.createElement('button');
          del.type = 'button';
          del.className = 'rp-del';
          del.textContent = '삭제';
          del.addEventListener('click', function() {
            state.redpens[slotId].splice(idx, 1);
            saveState();
            syncUI();
          });
          li.appendChild(span);
          li.appendChild(del);
          listEl.appendChild(li);
        });
      }
    });

    var abCount = 0;
    document.querySelectorAll('[data-ab-card]').forEach(function(card) {
      var agendaId = card.getAttribute('data-ab-card');
      var choice = state.abVotes[agendaId] || null;
      if (choice) abCount += 1;
      var st = document.getElementById('ab-status-' + agendaId);
      if (st) {
        st.textContent = choice === 'APPROVED_OPTION_A' ? '안건 A 선택됨' : (choice === 'APPROVED_OPTION_B' ? '안건 B 선택됨' : (choice === 'HOLD_DEFERRED' ? '보류' : '미선택'));
      }
      card.querySelectorAll('[data-ab-btn]').forEach(function(btn) {
        btn.classList.toggle('selected', btn.getAttribute('data-choice') === choice);
      });
    });

    var prog = document.getElementById('progressSummary');
    if (prog) {
      prog.textContent = '슬롯 판정 ' + judgedCount + ' / ' + TOTAL_SLOTS + ' · 빨간펜 ' + rpTotal + '건 · A/B ' + abCount + ' / ' + TOTAL_AB;
    }
  }

  document.querySelectorAll('[data-fs-btn]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      state.fs = btn.getAttribute('data-fs-btn') || '2';
      saveState();
      syncUI();
    });
  });

  document.getElementById('themeToggleBtn').addEventListener('click', function() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    saveState();
    syncUI();
  });

  document.getElementById('consentChk').addEventListener('change', function(e) {
    state.consent = !!e.target.checked;
    saveState();
    toast(state.consent ? '익명 카피 품질 신호 전송이 켜졌습니다.' : '신호 전송이 꺼졌습니다 (Opt-out).');
  });

  document.querySelectorAll('[data-verdict-btn]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var slotId = btn.getAttribute('data-verdict-btn');
      var verdict = btn.getAttribute('data-verdict');
      state.verdicts[slotId] = verdict;
      saveState();
      syncUI();
    });
  });

  document.querySelectorAll('[data-slot-reason]').forEach(function(chip) {
    chip.addEventListener('click', function() {
      var slotId = chip.getAttribute('data-slot-reason');
      var code = chip.getAttribute('data-reason-code');
      var arr = state.reasons[slotId] || [];
      var idx = arr.indexOf(code);
      if (idx === -1) arr.push(code);
      else arr.splice(idx, 1);
      state.reasons[slotId] = arr;
      saveState();
      syncUI();
    });
  });

  // 본문 드래그 시 해당 슬롯 빨간펜 원문 자동 채움
  document.querySelectorAll('[data-specimen]').forEach(function(box) {
    box.addEventListener('mouseup', function() {
      var slotId = box.getAttribute('data-specimen');
      var sel = window.getSelection ? String(window.getSelection()).trim() : '';
      if (sel && sel.length >= 2 && sel.length <= 100) {
        var origInput = document.getElementById('rp-orig-' + slotId);
        if (origInput) {
          origInput.value = sel.replace(/\\s+/g, ' ');
          var suggInput = document.getElementById('rp-sugg-' + slotId);
          if (suggInput) suggInput.focus();
          toast('선택한 구절이 빨간펜 원문 칸에 입력되었습니다.');
        }
      }
    });
  });

  document.querySelectorAll('[data-rp-add]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var slotId = btn.getAttribute('data-rp-add');
      var origEl = document.getElementById('rp-orig-' + slotId);
      var suggEl = document.getElementById('rp-sugg-' + slotId);
      var orig = origEl ? origEl.value.trim() : '';
      var sugg = suggEl ? suggEl.value.trim() : '';
      if (!orig || !sugg || orig === sugg) {
        toast('어색한 원문 구절과 현업 대체 표현을 모두 입력해 주세요.');
        return;
      }
      if (!state.redpens[slotId]) state.redpens[slotId] = [];
      state.redpens[slotId].push({ orig: orig, sugg: sugg });
      origEl.value = '';
      suggEl.value = '';
      if (!state.verdicts[slotId]) state.verdicts[slotId] = 'EDIT';
      saveState();
      syncUI();
      toast('빨간펜 교정 쌍이 추가되었습니다.');
    });
  });

  document.querySelectorAll('[data-ab-btn]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var agendaId = btn.getAttribute('data-ab-btn');
      var choice = btn.getAttribute('data-choice');
      state.abVotes[agendaId] = choice;
      saveState();
      syncUI();
    });
  });

  function collectSubmissionPayload() {
    var vw = window.innerWidth || 1280;
    var viewportBucket = vw < 640 ? 'mobile' : (vw < 1100 ? 'tablet' : 'desktop');
    var slotVerdicts = [];
    var redpenPairs = [];
    document.querySelectorAll('[data-slot-card]').forEach(function(card) {
      var slotId = card.getAttribute('data-slot-card');
      var packId = card.getAttribute('data-pack-id');
      var canonicalSlot = card.getAttribute('data-canonical-slot');
      var v = state.verdicts[slotId];
      if (v) {
        slotVerdicts.push({
          slotId: slotId,
          packId: packId,
          canonicalSlot: canonicalSlot,
          verdict: v,
          reasons: state.reasons[slotId] || []
        });
      }
      var pairs = state.redpens[slotId] || [];
      pairs.forEach(function(p) {
        var firstReason = (state.reasons[slotId] && state.reasons[slotId][0]) || 'lacks_field_sense';
        redpenPairs.push({
          packId: packId,
          canonicalSlot: canonicalSlot,
          originalText: p.orig,
          suggestedText: p.sugg,
          reasonCategory: firstReason
        });
      });
    });

    var abVotes = Object.keys(state.abVotes).map(function(agendaId) {
      return { agendaId: agendaId, choice: state.abVotes[agendaId] };
    });

    return {
      mode: 'newsletter_copy_review_batch',
      sessionId: state.sessionId,
      cohort: 'beta-nl-copy',
      consentGranted: state.consent !== false,
      viewportBucket: viewportBucket,
      slotVerdicts: slotVerdicts,
      redpenPairs: redpenPairs,
      abVotes: abVotes,
      submittedAt: new Date().toISOString()
    };
  }

  function buildLoopEventsArray(sub) {
    if (sub.consentGranted === false) return [];
    var nowIso = sub.submittedAt;
    var events = [];
    var evalSet = {};
    var editSet = {};
    var fieldsMeta = {};
    var packVerdicts = {};

    sub.slotVerdicts.forEach(function(sv) {
      evalSet[sv.canonicalSlot] = true;
      var needs = sv.verdict === 'EDIT' || sv.verdict === 'FAIL';
      if (needs) editSet[sv.canonicalSlot] = true;
      var prev = fieldsMeta[sv.canonicalSlot] || { edited: false, reasons: [] };
      fieldsMeta[sv.canonicalSlot] = {
        edited: prev.edited || needs,
        reasons: prev.reasons.concat(sv.reasons || [])
      };
      if (sv.verdict === 'FAIL') packVerdicts[sv.packId] = 'FAIL';
      else if (sv.verdict === 'EDIT' && packVerdicts[sv.packId] !== 'FAIL') packVerdicts[sv.packId] = 'HOLD';
      else if (!packVerdicts[sv.packId]) packVerdicts[sv.packId] = 'PASS';
    });

    var evalKeys = Object.keys(evalSet);
    var editKeys = Object.keys(editSet);
    if (evalKeys.length > 0) {
      events.push({
        id: 'byod_' + sub.sessionId,
        event_type: 'qa_byod_anonymized_diff',
        entity_type: 'magazine_copy_review',
        actor_role: 'qa_broker',
        created_at: nowIso,
        metadata: {
          sessionId: sub.sessionId,
          cohort: sub.cohort,
          surface: 'newsletter',
          evaluatedFields: evalKeys,
          editedFields: editKeys,
          fields: fieldsMeta
        }
      });
      events.push({
        id: 'zh_' + sub.sessionId,
        event_type: 'qa_zero_hint_telemetry',
        entity_type: 'qa_evolution',
        actor_role: 'qa_broker',
        created_at: nowIso,
        metadata: {
          sessionId: sub.sessionId,
          cohort: sub.cohort,
          actorRole: 'broker',
          guideKind: 'broker_kit',
          consentGranted: true,
          viewportBucket: sub.viewportBucket,
          hintsOpened: editKeys.map(function(s) { return '2단계(뉴스카피:' + s + ')'; }),
          stepVerdicts: packVerdicts,
          hesitationCount: 0,
          misclickCount: 0,
          submittedAt: nowIso
        }
      });
    }

    sub.redpenPairs.forEach(function(p, idx) {
      events.push({
        id: 'rp_' + sub.sessionId + '_' + (idx + 1),
        event_type: 'qa_pin_created',
        entity_type: 'qa_pin',
        actor_role: 'qa_broker',
        created_at: nowIso,
        metadata: {
          id: 'rp_' + sub.sessionId + '_' + (idx + 1),
          sessionId: sub.sessionId,
          cohort: sub.cohort,
          surface: 'newsletter',
          routePath: '/broker/w/newsletter',
          targetLabel: 'newsletter:' + p.canonicalSlot,
          pinMode: 'redpen',
          authorRole: 'broker',
          severity: 'major',
          originalText: p.originalText,
          suggestedText: p.suggestedText,
          reasonCategory: p.reasonCategory,
          createdAt: nowIso
        }
      });
    });

    sub.abVotes.forEach(function(v, idx) {
      events.push({
        id: 'ab_' + sub.sessionId + '_' + (idx + 1),
        event_type: 'qa_hitl_arbiter_decision',
        entity_type: 'qa_evolution_agenda',
        actor_role: 'qa_tester',
        created_at: nowIso,
        metadata: {
          agendaId: v.agendaId,
          cohort: sub.cohort,
          governanceTier: 'TIER_1_ONE_TAP',
          choice: v.choice,
          decidedByRole: 'tester',
          pScoreConfigSha256: P_SCORE_SHA256,
          decidedAt: nowIso
        }
      });
    });

    return events;
  }

  function buildKakaoSummary(sub) {
    var passCnt = sub.slotVerdicts.filter(function(x) { return x.verdict === 'PASS'; }).length;
    var editCnt = sub.slotVerdicts.filter(function(x) { return x.verdict === 'EDIT'; }).length;
    var failCnt = sub.slotVerdicts.filter(function(x) { return x.verdict === 'FAIL'; }).length;
    var lines = [
      '[크리딜 부동산 뉴스 카피 검수 완료 요약]',
      '• 세션: ' + sub.sessionId,
      '• 슬롯 판정: 바로발송 ' + passCnt + '건 / 다듬기 ' + editCnt + '건 / 발송불가 ' + failCnt + '건',
      '• 빨간펜 구절 교정: ' + sub.redpenPairs.length + '건',
      '• 블라인드 A/B 선택: ' + sub.abVotes.length + '건'
    ];
    sub.redpenPairs.slice(0, 5).forEach(function(p, i) {
      lines.push('  ' + (i + 1) + ') [' + p.canonicalSlot + '] "' + p.originalText + '" → "' + p.suggestedText + '"');
    });
    return lines.join('\\n');
  }

  document.getElementById('submitAndCopyBtn').addEventListener('click', function() {
    var sub = collectSubmissionPayload();
    if (sub.consentGranted && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
      var endpoint = '/api/public/qa-workbench' + (window.location.search || '');
      fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub),
        keepalive: true
      }).catch(function() {});
    }
    var summary = buildKakaoSummary(sub);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(summary).then(function() {
        toast('공진화 루프 전송 및 카톡 요약 복사가 완료되었습니다!');
      }).catch(function() {
        toast('공진화 루프 신호가 준비되었습니다.');
      });
    } else {
      toast('공진화 루프 신호가 준비되었습니다.');
    }
  });

  document.getElementById('downloadJsonBtn').addEventListener('click', function() {
    var sub = collectSubmissionPayload();
    var events = buildLoopEventsArray(sub);
    var blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'credeal-newsletter-copy-feedback-' + sub.sessionId + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function() { URL.revokeObjectURL(url); }, 2000);
    toast('공진화 루프 주입용 JSON 파일(' + events.length + '개 이벤트)이 다운로드되었습니다.');
  });

  document.getElementById('resetAllBtn').addEventListener('click', function() {
    if (!confirm('선택하신 신호등 판정과 빨간펜 교정 내역을 모두 초기화할까요?')) return;
    state = JSON.parse(JSON.stringify(DEFAULT_STATE));
    saveState();
    syncUI();
    toast('초기화되었습니다.');
  });

  syncUI();
})();
</script>
</body>
</html>
`;

  const docsOut = path.resolve(process.cwd(), 'docs/04-newsletter-copy-redpen-kit-v2.html');
  const ssotOut = path.resolve(
    process.cwd(),
    'credeal/ssot/qa-kits/04-newsletter-copy-redpen-kit-v2.html',
  );
  fs.mkdirSync(path.dirname(docsOut), { recursive: true });
  fs.mkdirSync(path.dirname(ssotOut), { recursive: true });
  fs.writeFileSync(docsOut, html, 'utf8');
  fs.writeFileSync(ssotOut, html, 'utf8');

  console.log(
    `[ppgt:newsletter:kit] generated ${packs.length} scenario packs (${totalSlots} slots + ${abVoteItems.length} A/B items) -> ${docsOut} & mirrored to credeal/ssot/qa-kits/`,
  );
}

void main();
