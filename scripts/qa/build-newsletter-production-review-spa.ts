/**
 * @file scripts/qa/build-newsletter-production-review-spa.ts
 * @description 실제 라이브 LLM(gpt-6.1-terra, allowMock=false) + 실제 DB 뉴스·월간 통계 + 실제 프로덕션 렌더러로
 *   일간(3)·주간(3)·월간(2) 총 8편의 부동산 뉴스 프로덕션 화면을 생성해 단일 자립형 검수 SPA HTML로 패키징한다.
 *
 * 실행: `npm run qa:newsletter:spa`
 * 산출물(바이트 동일 미러):
 *  - `docs/05-newsletter-production-review-spa.html`
 *  - `credeal/ssot/qa-kits/05-newsletter-production-review-spa.html`
 *  - `artifacts/qa/ppgt-newsletter/live-production-8editions.json`
 */

import fs from 'node:fs';
import path from 'node:path';
import * as dotenv from 'dotenv';

// CRITICAL: load .env.local BEFORE dynamically importing llm-client or Supabase services
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

interface BuiltEditionRecord {
  id: string;
  cadence: 'daily' | 'weekly' | 'monthly';
  cadenceLabelKo: string;
  scenarioTitleKo: string;
  targetPersonaKo: string;
  formatMode: 'standard' | 'simple';
  toneStance: 'positive' | 'neutral' | 'negative';
  marketStatusLabel: string;
  issueSerialNumber: number;
  dateYmd: string;
  headline: string;
  briefingLines: string[];
  unitIssues: Array<{
    id: string;
    channel: string;
    channelLabel: string;
    title: string;
    brief: string;
    what?: string;
    meaning?: string;
    check?: string;
    source: string;
  }>;
  zeroNewsNotice?: string;
  upcomingSchedule?: Array<{ label: string; org?: string; certainty: 'confirmed' | 'expected' }>;
  monthlyCharts?: Array<{
    title: string;
    subtitle?: string;
    sourceLabel: string;
    sourceMode: string;
    readingGuide?: string;
    asOf?: string;
    highlightValue: string;
    highlightLabel: string;
    deltaText: string;
    series: Array<{ label: string; value: number; formatted: string }>;
  }>;
  monthlyDashboardRows?: Array<{
    categoryLabel: string;
    status: string;
    summaryText: string;
    metricValue?: string;
  }>;
  taxClinicText: string;
  deals: Array<{
    id: string;
    title: string;
    blindAddress: string;
    priceText: string;
    investmentPoint: string;
  }>;
  purposeReplyPrompt: string;
  emailSubject: string;
  emailSubjectFit: { length: number; fitsFirstLine: boolean; previewText: string };
  emailHtml: string;
  kakaoGreetingByHonorific: Record<'general' | 'ceo' | 'director' | 'owner', string>;
  kakaoBrandMessage: string;
  webHtml: string;
  printBriefHtml: string;
  generationMeta: {
    usedLiveLlm: boolean;
    model: string;
    liveDbNewsUsed: number;
    monthlySourceMode: string;
    tokenEstimate: number;
  };
  qaAudit: {
    craftScore: number;
    passedCraft: boolean;
    bannedMetaphorsCount: number;
    unglossedJargon: string[];
    publishGatePassed: boolean;
    publishWarnings: string[];
  };
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    const p = JSON.parse(cleaned);
    return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : null;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const p = JSON.parse(cleaned.slice(start, end + 1));
        return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildSvgChartHtml(chart: NonNullable<BuiltEditionRecord['monthlyCharts']>[number]): string {
  const pts = chart.series.slice(-6);
  if (pts.length === 0) return '';
  const maxV = Math.max(...pts.map((p) => p.value), 1);
  const minV = Math.min(...pts.map((p) => p.value), 0);
  const span = Math.max(maxV - minV, 1);
  const width = 300;
  const height = 108;
  const padX = 24;
  const barW = Math.floor((width - padX * 2) / pts.length) - 8;

  const bars = pts
    .map((p, i) => {
      const ratio = Math.max(0.18, (p.value - minV * 0.85) / (span * 1.15));
      const h = Math.round(ratio * 58);
      const x = padX + i * ((width - padX * 2) / pts.length) + 4;
      const y = height - 24 - h;
      const isLast = i === pts.length - 1;
      const fill = isLast ? '#18335F' : '#93B4E8';
      return `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(18, barW)}" height="${h}" rx="4" fill="${fill}" />
        <text x="${(x + Math.max(18, barW) / 2).toFixed(1)}" y="${Math.max(12, y - 4)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1E293B">${escapeHtml(p.formatted)}</text>
        <text x="${(x + Math.max(18, barW) / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="9.5" fill="#475569">${escapeHtml(p.label.slice(-5))}</text>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" style="max-width:100%;height:auto;display:block;background:#F8FAFC;border-radius:10px;border:1px solid #E2E8F0;margin:8px 0;" role="img" aria-label="${escapeHtml(chart.title)}">${bars}</svg>`;
}

function buildWebViewerHtml(ed: Omit<BuiltEditionRecord, 'webHtml' | 'printBriefHtml'>): string {
  const issuesHtml = ed.zeroNewsNotice
    ? `<div class="mv-card" style="background:#FFFBEB;border-color:#FCD34D;">
        <div class="mv-kicker" style="color:#92400E;">확정 소식 0건 · 정직 고지</div>
        <p class="mv-body" style="font-weight:700;color:#78350F;">${escapeHtml(ed.zeroNewsNotice)}</p>
        ${
          ed.upcomingSchedule && ed.upcomingSchedule.length > 0
            ? `<ul class="mv-bullets">${ed.upcomingSchedule
                .map(
                  (s) =>
                    `<li><strong>${escapeHtml(s.label)}</strong>${s.org ? ` <span style="color:#64748B;">(${escapeHtml(s.org)})</span>` : ''}</li>`,
                )
                .join('')}</ul>`
            : ''
        }
      </div>`
    : ed.unitIssues
        .map((it, idx) => {
          const has3Slots = Boolean(it.what || it.meaning || it.check);
          const bodyHtml = has3Slots
            ? `<div class="mv-3slot">
                ${it.what ? `<p class="mv-body"><b>무슨 일:</b> ${escapeHtml(it.what)}</p>` : ''}
                ${it.meaning ? `<p class="mv-body"><b>매수자에게는:</b> ${escapeHtml(it.meaning)}</p>` : ''}
                ${it.check ? `<p class="mv-body"><b>확인할 것:</b> ${escapeHtml(it.check)}</p>` : ''}
              </div>`
            : `<p class="mv-body">${escapeHtml(it.brief)}</p>`;
          return `<article class="mv-issue">
            <div class="mv-issue-head">
              <span class="mv-pill">0${idx + 1} · ${escapeHtml(it.channelLabel)}</span>
              ${it.source ? `<span class="mv-src">${escapeHtml(it.source)}</span>` : ''}
            </div>
            <h3 class="mv-issue-title">${escapeHtml(it.title)}</h3>
            ${bodyHtml}
          </article>`;
        })
        .join('');

  const chartsHtml =
    ed.monthlyCharts && ed.monthlyCharts.length > 0
      ? `<section class="mv-sec">
          <h2 class="mv-sec-title">월간 핵심 통계 &amp; 실거래 표</h2>
          ${ed.monthlyCharts
            .map(
              (ch, idx) => `<div class="mv-card">
                <div class="mv-kicker">통계 0${idx + 1} · ${escapeHtml(ch.sourceLabel)}</div>
                <h3 class="mv-issue-title">${escapeHtml(ch.title)}</h3>
                <div class="mv-metric">${escapeHtml(ch.highlightLabel)}: <strong>${escapeHtml(ch.highlightValue)}</strong> <span class="mv-delta">${escapeHtml(ch.deltaText)}</span></div>
                ${buildSvgChartHtml(ch)}
                <table class="mv-table" role="table">
                  <thead><tr><th>기간</th><th>수치</th></tr></thead>
                  <tbody>${ch.series
                    .slice(-6)
                    .map((r) => `<tr><td>${escapeHtml(r.label)}</td><td><strong>${escapeHtml(r.formatted)}</strong></td></tr>`)
                    .join('')}</tbody>
                </table>
                ${ch.readingGuide ? `<p class="mv-note">${escapeHtml(ch.readingGuide)}</p>` : ''}
                <p class="mv-lag">주의: 최근 달은 실거래 신고 기한(계약 후 30일) 전이라 추후 건수가 늘어날 수 있습니다.</p>
              </div>`,
            )
            .join('')}
        </section>`
      : '';

  const dashboardHtml =
    ed.monthlyDashboardRows && ed.monthlyDashboardRows.length > 0
      ? `<section class="mv-sec">
          <h2 class="mv-sec-title">이달의 전 분류 점검표</h2>
          <div class="mv-card">
            <table class="mv-table" role="table">
              <thead><tr><th>분류</th><th>상태</th><th>요약</th></tr></thead>
              <tbody>${ed.monthlyDashboardRows
                .map(
                  (r) =>
                    `<tr><td><b>${escapeHtml(r.categoryLabel)}</b></td><td><span class="mv-status">${escapeHtml(r.status)}</span></td><td>${escapeHtml(r.summaryText)}${r.metricValue ? ` (${escapeHtml(r.metricValue)})` : ''}</td></tr>`,
                )
                .join('')}</tbody>
            </table>
          </div>
        </section>`
      : '';

  const dealsHtml =
    ed.deals.length > 0
      ? `<section class="mv-sec">
          <h2 class="mv-sec-title">이번 호 기준 검토 매물 (${ed.deals.length}건)</h2>
          ${ed.deals
            .map(
              (d) => `<div class="mv-card">
                <div class="mv-kicker">${escapeHtml(d.blindAddress)} · ${escapeHtml(d.priceText)}</div>
                <h3 class="mv-issue-title">${escapeHtml(d.title)}</h3>
                <p class="mv-body">${escapeHtml(d.investmentPoint)}</p>
              </div>`,
            )
            .join('')}
        </section>`
      : '';

  return `<div class="mv-root" data-font-size="16">
    <div class="mv-header">
      <div class="mv-top-row">
        <span class="mv-serial">[자문 제${ed.issueSerialNumber}호] ${escapeHtml(ed.cadenceLabelKo)}</span>
        <span class="mv-badge">${escapeHtml(ed.marketStatusLabel)}</span>
      </div>
      <div class="mv-date">${escapeHtml(ed.dateYmd)} · 한성빌딩부동산중개법인 김도윤 대표중개사</div>
      <h1 class="mv-headline">${escapeHtml(ed.headline)}</h1>
      <div class="mv-font-bar">
        <span>글자 크기: <strong class="mv-fs-label">기본 (16px)</strong></span>
        <button type="button" class="mv-fs-btn" onclick="window.__cycleReaderFont(this)">가+ 글자 크게 보기 +</button>
      </div>
    </div>

    <section class="mv-sec">
      <h2 class="mv-sec-title">이번 호 핵심 3줄 요약</h2>
      <div class="mv-card">
        <ul class="mv-bullets">
          ${ed.briefingLines.map((l) => `<li>${escapeHtml(l.replace(/^[•·\-\s]+/, ''))}</li>`).join('')}
        </ul>
      </div>
    </section>

    <section class="mv-sec">
      <h2 class="mv-sec-title">주요 시장 소식</h2>
      ${issuesHtml}
    </section>

    ${chartsHtml}
    ${dashboardHtml}

    <section class="mv-sec">
      <h2 class="mv-sec-title">2026 세무·대출 체크 포인트</h2>
      <div class="mv-card" style="background:#F8FAFC;">
        <p class="mv-body">${escapeHtml(ed.taxClinicText)}</p>
      </div>
    </section>

    ${dealsHtml}

    <section class="mv-sec">
      <div class="mv-card" style="background:#EEF2FF;border-color:#C7D2FE;">
        <div class="mv-kicker" style="color:#3730A3;">매수 목적별 1:1 확인 안내</div>
        <p class="mv-body" style="font-weight:700;color:#1E1B4B;">${escapeHtml(ed.purposeReplyPrompt)}</p>
      </div>
    </section>

    <footer class="mv-footer">
      <div><strong>한성빌딩부동산중개법인</strong> · 대표 김도윤 (제11680-2024-00987호)</div>
      <div>소재지: 서울특별시 강남구 테헤란로 152, 8층 · 전화: 02-555-2026</div>
      <div style="margin-top:6px;color:#64748B;">본 소식지는 정보 제공 목적이며, 개별 투자·세무 자문이 아닙니다.</div>
    </footer>
  </div>`;
}

function buildPrintBriefHtml(
  ed: Omit<BuiltEditionRecord, 'webHtml' | 'printBriefHtml'>,
  simTier1: {
    effectiveLtvCapPct: number;
    cappedLoanAmountWon: number;
    actualRequiredEquityWon: number;
    rtiRatio: number;
    acquisitionTaxRatePct: number;
    acquisitionTaxWon: number;
  },
  simTier2: {
    effectiveLtvCapPct: number;
    acquisitionTaxRatePct: number;
    acquisitionTaxWon: number;
    mixedUseResidentialAcqTaxRatePct?: number;
  },
): string {
  const fmtEok = (won: number) => `${(won / 100_000_000).toFixed(1)}억 원`;
  return `<div class="print-a4">
    <div class="print-head">
      <div>
        <div class="print-kicker">비공개 VIP 고객 대면 자문용 · A4 1페이지 인쇄 브리프</div>
        <h2 class="print-title">[자문 제${ed.issueSerialNumber}호] ${escapeHtml(ed.headline)}</h2>
      </div>
      <div class="print-meta">${escapeHtml(ed.dateYmd)}<br>한성빌딩중개법인 김도윤</div>
    </div>

    <div class="print-box">
      <h3>1. 이번 호 핵심 결론</h3>
      <ul>${ed.briefingLines.map((l) => `<li>${escapeHtml(l.replace(/^[•·\-\s]+/, ''))}</li>`).join('')}</ul>
    </div>

    <div class="print-grid">
      <div class="print-box">
        <h3>2. 개인 매수자 시뮬레이션 (68억 근생 기준)</h3>
        <table class="mv-table">
          <tbody>
            <tr><td>토허구역 적용 LTV 상한</td><td><b>${simTier1.effectiveLtvCapPct}%</b> (${fmtEok(simTier1.cappedLoanAmountWon)})</td></tr>
            <tr><td>보증금 차감 실제 필요자금</td><td><b>${fmtEok(simTier1.actualRequiredEquityWon)}</b></td></tr>
            <tr><td>임대업이자상환비율(RTI)</td><td><b>${simTier1.rtiRatio.toFixed(2)}배</b> (기준 1.5배)</td></tr>
            <tr><td>일반 취득세(4.6%)</td><td><b>${fmtEok(simTier1.acquisitionTaxWon)}</b></td></tr>
          </tbody>
        </table>
      </div>
      <div class="print-box">
        <h3>3. 법인·복합건물 세무 점검 (185억 사옥 기준)</h3>
        <table class="mv-table">
          <tbody>
            <tr><td>과밀권역 5년 미만 법인 취득세</td><td><b>${simTier2.acquisitionTaxRatePct}%</b> (${fmtEok(simTier2.acquisitionTaxWon)})</td></tr>
            <tr><td>복합건물 주택분 법인 중과</td><td><b>${simTier2.mixedUseResidentialAcqTaxRatePct ?? 12}% 대</b> (사전 구분)</td></tr>
            <tr><td>2026.06 사후 감정평가 기준</td><td><b>차액 5억 또는 10%+</b> 시 주의</td></tr>
            <tr><td>2026.05 상임법 §19의2</td><td><b>관리비 내역 공개 의무</b> 시행</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    ${
      ed.monthlyDashboardRows && ed.monthlyDashboardRows.length > 0
        ? `<div class="print-box">
            <h3>4. 월간 전 분류 점검 요약</h3>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:13px;">
              ${ed.monthlyDashboardRows
                .slice(0, 6)
                .map((r) => `<div>• <b>${escapeHtml(r.categoryLabel)}</b>: ${escapeHtml(r.status)}</div>`)
                .join('')}
            </div>
          </div>`
        : ''
    }

    <div class="print-box" style="background:#F8FAFC;">
      <b>고객 확인 요청사항:</b> ${escapeHtml(ed.purposeReplyPrompt)}
    </div>

    <div class="print-foot">
      한성빌딩부동산중개법인 | 대표 김도윤 | 등록번호 11680-2024-00987 | 서울 강남구 테헤란로 152, 8층 | 02-555-2026<br>
      ※ 본 진단 브리프는 상담 보조용 참고 자료이며 세무·법률·대출 최종 조건은 담당 세무사 및 금융기관 확인이 필요합니다.
    </div>
  </div>`;
}

async function main() {
  const { callLLM } = await import('../../src/ai/llm-client');
  const { getModel } = await import('../../src/ai/model-selector');
  const {
    buildTf8DraftPrompt,
    buildTf8AxiosClusterPrompt,
    repairDraftOutputBlock,
    repairAxiosClusterOutputBlock,
    buildZeroNewsWeeklyNotice,
  } = await import('../../src/ai/prompts/magazine-taskflow');
  const { adaptBuildingToMagazineDeal } = await import('../../src/domain/magazine/deal-adapter');
  const {
    applyReaderGlossary,
    detectPlaybookBannedMetaphors,
    evaluateNewsletterEditorialCraft,
    glossStandardReaderCopy,
  } = await import('../../src/domain/magazine/editorial-copy-contract');
  const {
    measureMobileSubjectFit,
    renderMagazineEmail,
    renderMagazineKakaoText,
  } = await import('../../src/domain/magazine/email-template');
  const {
    clusterArticlesIntoFiveIssues,
    extractArticleNumericEvidence,
    formatMarketBriefingThreeBullets,
    humanizeBuyerCopy,
  } = await import('../../src/domain/magazine/issue-clustering');
  const { buildMonthlyDashboard, formatScheduleLabel } = await import(
    '../../src/domain/magazine/monthly-dashboard'
  );
  const {
    buildDefaultMonthlyGraphicPair,
    hydrateMonthlyChartsFromDbRows,
    hydrateMonthlyChartsFromRpcRows,
    REGION_DISTRICT_KEYWORDS,
    REGION_SIGUNGU_CODES,
  } = await import('../../src/domain/magazine/monthly-stats-hydration');
  const { CURATED_CHANNEL_POOL } = await import('../../src/domain/magazine/news-channels');
  const { buildSegmentTailoredPromptAndReply } = await import(
    '../../src/domain/magazine/personalized-insert'
  );
  const {
    evaluateUnifiedPublishGate,
    filterPoolForExternalLlmInput,
  } = await import('../../src/domain/magazine/publish-rights-gate');
  const { resolveToneDecision } = await import('../../src/domain/magazine/tone-signal-engine');
  const { formatReaderMarketStatusLabel } = await import('../../src/domain/magazine/types');
  const { buildNewsletterKakaoGreeting } = await import('../../src/lib/magazine/kakao-greeting');
  const { loadRecentExternalNewsPool } = await import('../../src/lib/magazine/external-news-service');
  const { createServiceClient } = await import('../../src/lib/supabase/service');
  const { computeRtiAndCorpTaxSim } = await import(
    '../../src/components/magazine/cre-financing-tax-sim'
  );
  const { fetchBokMonthlyLoanRates } = await import('../../src/lib/external/bok-ecos-api');
  const { fetchMonthlyWholeBuildingTransactions } = await import(
    '../../src/lib/external/real-transaction-api'
  );

  const modelSlug = getModel('terra');
  console.log(`[spa-builder] Using live LLM model: ${modelSlug}`);

  // 1. Live news pool from Supabase external_news + rights filter
  const dbLiveNews = await loadRecentExternalNewsPool(50);
  const filteredDbNews = filterPoolForExternalLlmInput(
    dbLiveNews as unknown as Array<Record<string, unknown>>,
  ) as unknown as typeof dbLiveNews;
  const fallbackFiltered = filterPoolForExternalLlmInput(
    CURATED_CHANNEL_POOL as unknown as Array<Record<string, unknown>>,
  ) as unknown as typeof CURATED_CHANNEL_POOL;

  const seenTitles = new Set<string>();
  const combinedNewsPool = [...filteredDbNews, ...fallbackFiltered].filter((item) => {
    const key = item.title.replace(/\s+/g, '');
    if (seenTitles.has(key)) return false;
    seenTitles.add(key);
    return true;
  });

  console.log(
    `[spa-builder] Loaded news: live DB=${filteredDbNews.length}, combined pool=${combinedNewsPool.length}`,
  );

  // 2. Live Monthly Stats Hydration (GBD + Seongsu)
  async function loadLiveCharts(regionKey: 'gbd' | 'seongsu') {
    const keywords = REGION_DISTRICT_KEYWORDS[regionKey];
    const sigunguCodes = REGION_SIGUNGU_CODES[regionKey];
    try {
      const supabase = createServiceClient();
      let rpcRows: Array<Record<string, unknown>> | null = null;
      try {
        const rpcRes = await supabase.rpc('get_monthly_regional_tx_stats', {
          p_sigungu_codes: [...sigunguCodes],
          p_district_keywords: [...keywords],
          p_months: 6,
          p_anchor_ym: null,
        });
        if (!rpcRes.error && Array.isArray(rpcRes.data)) {
          rpcRows = rpcRes.data as Array<Record<string, unknown>>;
        }
      } catch {
        rpcRows = null;
      }

      const sixMonthsAgo = new Date(Date.now() - 185 * 86_400_000).toISOString().slice(0, 10);
      const [txRes, rentalRes, commRes, bokRates] = await Promise.all([
        supabase
          .from('external_transactions')
          .select('transaction_date, transaction_price, building_area, land_area, district, dong, address')
          .gte('transaction_date', sixMonthsAgo)
          .order('transaction_date', { ascending: false })
          .limit(400),
        supabase
          .from('rental_trend_data')
          .select('region, quarter, vacancy_rate, rental_index')
          .eq('region', regionKey)
          .order('quarter', { ascending: true })
          .limit(8),
        supabase
          .from('commercial_district')
          .select('district_name, sales_volume_index, footfall_index')
          .limit(30),
        fetchBokMonthlyLoanRates(6).catch(() => []),
      ]);

      const rawTxs = Array.isArray(txRes.data) ? txRes.data : [];
      let matchedTxs = rawTxs.filter((r) => {
        const hay = `${r.district ?? ''} ${r.dong ?? ''} ${r.address ?? ''}`;
        return keywords.some((kw) => hay.includes(kw)) || sigunguCodes.includes(String(r.district ?? ''));
      });

      const hasRpc =
        Array.isArray(rpcRows) && rpcRows.length > 0 && rpcRows.some((r) => Number(r.tx_count ?? 0) > 0);
      if (!hasRpc && matchedTxs.length < 2) {
        const molit = await fetchMonthlyWholeBuildingTransactions([...sigunguCodes], 6).catch(() => []);
        if (molit.length > 0) {
          matchedTxs = molit.map((m) => ({
            transaction_date: `${m.ym}-01`,
            transaction_price: m.dealAmountKrw,
            building_area: m.buildingAreaM2 > 0 ? m.buildingAreaM2 : null,
            land_area: m.landAreaM2 > 0 ? m.landAreaM2 : null,
            district: m.sigunguCode,
            dong: m.dong,
            address: m.dong,
          }));
        }
      }

      const charts = hasRpc
        ? hydrateMonthlyChartsFromRpcRows({
            regionKey,
            pair: ['molit_tx_price_trend', 'bok_loan_rate_cap_spread'],
            rpcRows: rpcRows as unknown as Parameters<typeof hydrateMonthlyChartsFromRpcRows>[0]['rpcRows'],
            transactions: matchedTxs as unknown as Parameters<typeof hydrateMonthlyChartsFromRpcRows>[0]['transactions'],
            rentalRows: (rentalRes.data ?? []) as unknown as Parameters<typeof hydrateMonthlyChartsFromRpcRows>[0]['rentalRows'],
            commercialRows: (commRes.data ?? []) as unknown as Parameters<typeof hydrateMonthlyChartsFromRpcRows>[0]['commercialRows'],
            bokLoanRates: bokRates,
          })
        : hydrateMonthlyChartsFromDbRows({
            regionKey,
            pair: ['molit_tx_price_trend', 'bok_loan_rate_cap_spread'],
            transactions: matchedTxs as unknown as Parameters<typeof hydrateMonthlyChartsFromDbRows>[0]['transactions'],
            rentalRows: (rentalRes.data ?? []) as unknown as Parameters<typeof hydrateMonthlyChartsFromDbRows>[0]['rentalRows'],
            commercialRows: (commRes.data ?? []) as unknown as Parameters<typeof hydrateMonthlyChartsFromDbRows>[0]['commercialRows'],
            bokLoanRates: bokRates,
          });
      return charts;
    } catch {
      return buildDefaultMonthlyGraphicPair(regionKey, 'molit_bok');
    }
  }

  const [gbdCharts, seongsuCharts] = await Promise.all([loadLiveCharts('gbd'), loadLiveCharts('seongsu')]);

  // 3. 2 Masked Sample Deals & Real 2026 CRE Tax/Loan Simulations
  const simTier1 = computeRtiAndCorpTaxSim({
    buyerEntity: 'individual',
    purchasePrice: 6_800_000_000,
    ltvRatio: 60,
    interestRate: 4.5,
    deposit: 400_000_000,
    monthlyRent: 24_000_000,
    vacancyFloors: 0,
    totalFloors: 5,
    isLandPermitZone: true,
    deductDepositFromLoan: true,
  });

  const simTier2 = computeRtiAndCorpTaxSim({
    buyerEntity: 'corp_overcrowded_under5y',
    purchasePrice: 18_500_000_000,
    ltvRatio: 55,
    interestRate: 4.6,
    deposit: 1_200_000_000,
    monthlyRent: 66_000_000,
    vacancyFloors: 0,
    totalFloors: 7,
    residentialAreaRatioPct: 20,
  });

  async function callLiveJson(systemPrompt: string, userPrompt: string, maxTokens: number) {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await callLLM(
          {
            systemPrompt,
            userPrompt,
            model: modelSlug,
            temperature: 0.35,
            maxTokens,
            responseFormat: 'json_object',
          },
          { allowMock: false, timeoutMs: 45_000 },
        );
        if ((res as { isMock?: boolean }).isMock) {
          throw new Error('LIVE_LLM_RETURNED_MOCK');
        }
        const parsed = extractJsonObject(String(res.content ?? ''));
        if (!parsed) throw new Error('LIVE_LLM_INVALID_JSON');
        const tokens =
          Number((res.usage as { totalTokens?: number } | undefined)?.totalTokens ?? 0) ||
          Math.round((systemPrompt.length + userPrompt.length + String(res.content ?? '').length) / 3);
        return { parsed, tokens };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  interface Spec {
    id: string;
    cadence: 'daily' | 'weekly' | 'monthly';
    cadenceLabelKo: string;
    scenarioTitleKo: string;
    targetPersonaKo: string;
    formatMode: 'standard' | 'simple';
    toneStance: 'positive' | 'neutral' | 'negative';
    voicePreset: 'calm_advisor' | 'field_broker' | 'yield_focused';
    editorialFormatPreset: 'axios_5card' | 'pb_advisory_6070';
    issueSerialNumber: number;
    monthLabel: string;
    preferredRegions: string[];
    issueCount: number;
    charts?: Awaited<ReturnType<typeof loadLiveCharts>>;
    buyerPurpose: 'rental_income' | 'self_use' | 'value_add' | 'family_hold';
    budgetTier: 'tier1_individual_30_100' | 'tier2_corp_100_500';
    isZeroNews?: boolean;
  }

  const SPECS: Spec[] = [
    {
      id: 'D-01',
      cadence: 'daily',
      cadenceLabelKo: '일간 · 중립 기본형',
      scenarioTitleKo: '일간 1 · 금리·대출 동향 일일 브리핑',
      targetPersonaKo: '바쁜 출근길 1분 스캔 4050 빌딩 매수 검토자',
      formatMode: 'standard',
      toneStance: 'neutral',
      voicePreset: 'calm_advisor',
      editorialFormatPreset: 'axios_5card',
      issueSerialNumber: 41,
      monthLabel: '2026년 12월 5일 일간 브리핑',
      preferredRegions: ['강남', '서초'],
      issueCount: 3,
      buyerPurpose: 'rental_income',
      budgetTier: 'tier1_individual_30_100',
    },
    {
      id: 'D-02',
      cadence: 'daily',
      cadenceLabelKo: '일간 · 긍정 관점(반대신호 보존)',
      scenarioTitleKo: '일간 2 · 강남·성수 실수요 유입 & 주의 신호 병기',
      targetPersonaKo: '역세권 코너 빌딩 매입 검토 대표님',
      formatMode: 'standard',
      toneStance: 'positive',
      voicePreset: 'yield_focused',
      editorialFormatPreset: 'axios_5card',
      issueSerialNumber: 42,
      monthLabel: '2026년 12월 5일 일간 브리핑',
      preferredRegions: ['강남', '성수'],
      issueCount: 3,
      buyerPurpose: 'value_add',
      budgetTier: 'tier1_individual_30_100',
    },
    {
      id: 'D-03',
      cadence: 'daily',
      cadenceLabelKo: '일간 · 보수 관점(공실·현금흐름 방어)',
      scenarioTitleKo: '일간 3 · 공실·이자 부담 점검 보수 브리핑',
      targetPersonaKo: '보유 건물 만기·대출 점검 중이신 건물주님',
      formatMode: 'simple',
      toneStance: 'negative',
      voicePreset: 'field_broker',
      editorialFormatPreset: 'axios_5card',
      issueSerialNumber: 43,
      monthLabel: '2026년 12월 5일 일간 브리핑',
      preferredRegions: ['마포', '성동'],
      issueCount: 3,
      buyerPurpose: 'family_hold',
      budgetTier: 'tier1_individual_30_100',
    },
    {
      id: 'W-01',
      cadence: 'weekly',
      cadenceLabelKo: '주간 · 4050 표준 5선',
      scenarioTitleKo: '주간 1 · 강남·성수 4050 사옥·근생 표준호',
      targetPersonaKo: '100억~500억 법인 사옥·메디컬 실수요 대표님',
      formatMode: 'standard',
      toneStance: 'neutral',
      voicePreset: 'calm_advisor',
      editorialFormatPreset: 'axios_5card',
      issueSerialNumber: 12,
      monthLabel: '2026년 12월 1주 주간호',
      preferredRegions: ['강남', '성수'],
      issueCount: 5,
      buyerPurpose: 'self_use',
      budgetTier: 'tier2_corp_100_500',
    },
    {
      id: 'W-02',
      cadence: 'weekly',
      cadenceLabelKo: '주간 · 6070 3칸 PB 자문체',
      scenarioTitleKo: '주간 2 · 6070 건물주 3칸 자문체(순한글)',
      targetPersonaKo: '30억~100억 상가빌딩 보유 60~70대 자산가',
      formatMode: 'simple',
      toneStance: 'neutral',
      voicePreset: 'calm_advisor',
      editorialFormatPreset: 'pb_advisory_6070',
      issueSerialNumber: 13,
      monthLabel: '2026년 12월 1주 주간호',
      preferredRegions: ['강남', '서초'],
      issueCount: 3,
      buyerPurpose: 'rental_income',
      budgetTier: 'tier1_individual_30_100',
    },
    {
      id: 'W-03',
      cadence: 'weekly',
      cadenceLabelKo: '주간 · 무소식 정직 고지',
      scenarioTitleKo: '주간 3 · 확정 소식 0건 정직 안내 & 다음 주 일정',
      targetPersonaKo: '주간 소식지 전체 구독자 (억지 기사 없는 정직판)',
      formatMode: 'simple',
      toneStance: 'neutral',
      voicePreset: 'calm_advisor',
      editorialFormatPreset: 'pb_advisory_6070',
      issueSerialNumber: 14,
      monthLabel: '2026년 12월 2주 주간호',
      preferredRegions: ['강남', '서초'],
      issueCount: 0,
      buyerPurpose: 'family_hold',
      budgetTier: 'tier1_individual_30_100',
      isZeroNews: true,
    },
    {
      id: 'M-01',
      cadence: 'monthly',
      cadenceLabelKo: '월간 · 법인 심층(GBD)',
      scenarioTitleKo: '월간 1 · 강남·서초(GBD) 100~500억 법인 리포트',
      targetPersonaKo: '사옥·대형빌딩 검토 법인 대표 및 투자팀',
      formatMode: 'standard',
      toneStance: 'neutral',
      voicePreset: 'calm_advisor',
      editorialFormatPreset: 'axios_5card',
      issueSerialNumber: 24,
      monthLabel: '2026년 12월 월간호',
      preferredRegions: ['강남', '서초'],
      issueCount: 5,
      charts: gbdCharts,
      buyerPurpose: 'self_use',
      budgetTier: 'tier2_corp_100_500',
    },
    {
      id: 'M-02',
      cadence: 'monthly',
      cadenceLabelKo: '월간 · 6070 건물주(성수·마포)',
      scenarioTitleKo: '월간 2 · 성수·마포 30~100억 건물주 월간 리포트',
      targetPersonaKo: '임대소득·승계 관리 중이신 60~70대 건물주님',
      formatMode: 'simple',
      toneStance: 'neutral',
      voicePreset: 'calm_advisor',
      editorialFormatPreset: 'pb_advisory_6070',
      issueSerialNumber: 25,
      monthLabel: '2026년 12월 월간호',
      preferredRegions: ['성수', '마포'],
      issueCount: 3,
      charts: seongsuCharts,
      buyerPurpose: 'family_hold',
      budgetTier: 'tier1_individual_30_100',
    },
  ];

  const CHANNEL_LABEL_MAP: Record<string, string> = {
    real_estate: '부동산·빌딩',
    economy_finance: '경제·금리',
    commercial_trend: '상권·임대',
    tax_wealth: '절세·승계',
    culture_lifestyle: '공간·관리',
  };

  const builtEditions: BuiltEditionRecord[] = [];
  const todayYmd = '2026-12-05';

  for (let i = 0; i < SPECS.length; i++) {
    const spec = SPECS[i];
    const marketStatusLabel = formatReaderMarketStatusLabel(
      spec.toneStance === 'positive'
        ? '적극 매수'
        : spec.toneStance === 'negative'
          ? '관망'
          : '선별 매수',
    );

    const deal1 = adaptBuildingToMagazineDeal({
      building: {
        id: '44444444-4444-4444-8444-444444444481',
        raw_address: '서울특별시 강남구 역삼동 736-12',
        area_signal: '역삼역 도보 4분',
        asset_type: '근린생활시설',
        price_band: '68억 원',
        status: 'public_signal_ready',
        layers: { depositWon: 400_000_000, monthlyRentWon: 24_000_000, noiCapRate: 4.35, zoning: '제2종일반주거지역' },
      },
      imDoc: null,
      editionContext: { toneStance: spec.toneStance, marketTemp: marketStatusLabel, formatMode: spec.formatMode },
    });
    const deal2 = adaptBuildingToMagazineDeal({
      building: {
        id: '44444444-4444-4444-8444-444444444482',
        raw_address: '서울특별시 서초구 서초동 1672-9',
        area_signal: '교대역 도보 5분',
        asset_type: '업무·근린생활시설',
        price_band: '185억 원',
        status: 'public_signal_ready',
        layers: { depositWon: 1_200_000_000, monthlyRentWon: 66_000_000, noiCapRate: 4.28, zoning: '일반상업지역' },
      },
      imDoc: null,
      editionContext: { toneStance: spec.toneStance, marketTemp: marketStatusLabel, formatMode: spec.formatMode },
    });
    const selectedDeals =
      spec.budgetTier === 'tier2_corp_100_500'
        ? [
            {
              id: deal2.id,
              title: '교대역 도보 5분 사옥·메디컬 빌딩',
              blindAddress: deal2.address,
              priceText: '185억 원',
              investmentPoint: deal2.investmentPoint,
            },
            {
              id: deal1.id,
              title: '역삼역 도보 4분 코너 근생 빌딩',
              blindAddress: deal1.address,
              priceText: '68억 원',
              investmentPoint: deal1.investmentPoint,
            },
          ]
        : [
            {
              id: deal1.id,
              title: '역삼역 도보 4분 코너 근생 빌딩',
              blindAddress: deal1.address,
              priceText: '68억 원',
              investmentPoint: deal1.investmentPoint,
            },
          ];

    const tailored = buildSegmentTailoredPromptAndReply({
      tier: spec.budgetTier,
      purpose: spec.buyerPurpose,
    });

    const taxClinicText =
      spec.formatMode === 'simple'
        ? `토지거래허가구역 대출은 집·건물값의 최대 ${simTier1.effectiveLtvCapPct}%까지 제한되며, 2026년 6월 대법원 판례 이후 추정 시가와 기준시가 차이가 5억 원 또는 10% 이상 벌어지면 세무서 사후 감정평가 대상이 될 수 있습니다. 또한 상가임대차법 개정(2026년 5월)으로 관리비 내역 공개가 의무화되니 세입자별 월세·관리비 수납표를 꼭 확인하시기 바랍니다.`
        : `토지거래허가구역 내 매입 시 비주택 담보인정비율(LTV) 최대 ${simTier1.effectiveLtvCapPct}% 한도가 적용되며, 복합건물 내 주택 면적 포함 시 법인 취득세 ${simTier2.mixedUseResidentialAcqTaxRatePct ?? 12}%대 중과 여부를 사전 구분해야 합니다. 2026년 6월 대법원 판례(시가·기준시가 차액 5억원 또는 10% 이상 사후 감정평가) 및 2026년 5월 시행 상임법 §19조의2(관리비 공개 의무)를 계약 전 점검하세요.`;

    let headline = '';
    let briefingLines: string[] = [];
    let unitIssues: BuiltEditionRecord['unitIssues'] = [];
    let zeroNewsNotice: string | undefined;
    let upcomingSchedule: BuiltEditionRecord['upcomingSchedule'];
    let usedLiveLlm = false;
    let totalTokens = 0;

    if (spec.isZeroNews) {
      const zero = buildZeroNewsWeeklyNotice('2026년 12월 18일 한국은행 금통위 회의');
      headline = zero.headline;
      briefingLines = zero.briefing.split('\n').filter(Boolean);
      zeroNewsNotice = zero.zeroNewsNotice;
      upcomingSchedule = [
        {
          label: formatScheduleLabel({
            id: 's-1',
            title: '한국은행 금융통화위원회 통화정책방향 결정회의',
            dateYmd: '2026-12-18',
            certainty: 'confirmed',
          }),
          org: '한국은행',
          certainty: 'confirmed',
        },
        {
          label: formatScheduleLabel({
            id: 's-2',
            title: '국토부 11월 상업용 실거래가 집계 마감',
            dateYmd: '2026-12-30',
            certainty: 'expected',
          }),
          org: '국토교통부',
          certainty: 'expected',
        },
      ];
    } else {
      const newsSlice = combinedNewsPool.slice(i * 2, i * 2 + 8);
      const effectivePool = newsSlice.length >= 5 ? newsSlice : combinedNewsPool.slice(0, 8);
      const newsTitles = effectivePool.slice(0, 5).map((n) => n.title);
      const newsEvidence = effectivePool
        .slice(0, 5)
        .flatMap((n) => extractArticleNumericEvidence({ title: n.title, summary: n.summary }))
        .slice(0, 6);
      const statsSummary = spec.charts
        ? spec.charts.map((c) => `${c.title}: ${c.highlightMetric.value} (${c.highlightMetric.deltaText})`).join(' | ')
        : undefined;

      const draftTf8 = buildTf8DraftPrompt({
        monthLabel: spec.monthLabel,
        cadence: spec.cadence,
        preferredRegions: spec.preferredRegions,
        dealSummaries: selectedDeals.map((d) => `${d.title} · ${d.blindAddress} · ${d.priceText}`),
        newsTitles,
        newsEvidence,
        monthlyStatsSummary: statsSummary,
        voicePreset: spec.voicePreset,
        toneStance: spec.toneStance,
        editorialFormatPreset: spec.editorialFormatPreset,
      });

      const draftRes = await callLiveJson(draftTf8.systemPrompt, draftTf8.userPrompt, 1200);
      totalTokens += draftRes.tokens;
      usedLiveLlm = true;

      const factCtx = [spec.monthLabel, ...spec.preferredRegions, ...newsTitles, ...newsEvidence, statsSummary ?? ''].join(' ');
      const repairedDraft = repairDraftOutputBlock(
        {
          headline: String(draftRes.parsed.headline ?? ''),
          briefingBody: formatMarketBriefingThreeBullets(String(draftRes.parsed.briefingBody ?? '')),
        },
        factCtx,
        {
          monthLabel: spec.monthLabel,
          preferredRegions: spec.preferredRegions,
        },
      );

      headline =
        spec.formatMode === 'simple'
          ? applyReaderGlossary(humanizeBuyerCopy(repairedDraft.result.headline), 'simple')
          : glossStandardReaderCopy(repairedDraft.result.headline);
      const rawBriefing =
        spec.formatMode === 'simple'
          ? applyReaderGlossary(humanizeBuyerCopy(repairedDraft.result.briefingBody), 'simple')
          : glossStandardReaderCopy(repairedDraft.result.briefingBody);
      briefingLines = rawBriefing
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const baseClusters = clusterArticlesIntoFiveIssues(effectivePool, {
        cadence: spec.cadence,
        preferredRegions: spec.preferredRegions,
        toneStance: spec.toneStance,
      });
      const clusterTf8 = buildTf8AxiosClusterPrompt({
        cadence: spec.cadence,
        cadenceLabel: spec.monthLabel,
        sourceArticles: effectivePool,
        preferredRegions: spec.preferredRegions,
        dealTitles: selectedDeals.map((d) => d.title),
        toneStance: spec.toneStance,
        candidateIssues: baseClusters,
      });

      const clRes = await callLiveJson(clusterTf8.systemPrompt, clusterTf8.userPrompt, 2600);
      totalTokens += clRes.tokens;

      const rawUnitArr = Array.isArray(clRes.parsed.unitIssues) ? clRes.parsed.unitIssues : [];
      const repairedCluster = repairAxiosClusterOutputBlock(
        rawUnitArr as Parameters<typeof repairAxiosClusterOutputBlock>[0],
        baseClusters,
        clusterTf8.factBookContext,
      );

      const sliced = repairedCluster.unitIssues.slice(0, spec.issueCount);

      // For pb_advisory_6070 editions (W-02, M-02), run an extra live LLM structuring step into what/meaning/check 3 slots
      if (spec.editorialFormatPreset === 'pb_advisory_6070') {
        const pbSys = `당신은 60~70대 상업용 건물주·자산가에게 편지를 쓰는 PB 자문 편집자입니다.
입력된 뉴스 항목 ${sliced.length}건을 각각 아래 3칸 구조로 JSON 반환하십시오:
- "what": 무슨 일인지 1~2문장(확인된 사실·기간·수치만, 영어 약어·과장 은유 금지)
- "meaning": 60~70대 건물주·매수자에게 무슨 영향인지 1~2문장(있다면 구체적 원화 금액 변화 포함, 없으면 안전 확인 기준)
- "check": 누구에게 어떤 서류를 확인할지 행동 1문장(거래은행·세무사·월세 수납표 등, 매수 권유 금지)
금지어: 알짜, 훈풍, 청신호, 큰손, 뭉칫돈, 막차, 골든타임, 껑충, 무려, 전월 대비(대신 '전달보다'), LTV/DSR/NOI/Cap Rate 등 영문 약어.
반환 JSON: { "cards": [ { "title": "...", "what": "...", "meaning": "...", "check": "..." } ] }`;
        const pbUsr = JSON.stringify(
          sliced.map((it) => ({
            title: it.title,
            brief: it.brief,
            source: it.sources?.[0] ?? it.source ?? '',
          })),
        );
        const pbRes = await callLiveJson(pbSys, pbUsr, 1600);
        totalTokens += pbRes.tokens;
        const pbCards = Array.isArray(pbRes.parsed.cards) ? (pbRes.parsed.cards as Array<Record<string, unknown>>) : [];

        unitIssues = sliced.map((it, idx) => {
          const card = pbCards[idx] ?? {};
          const ch = String(it.channel ?? 'real_estate');
          const what = applyReaderGlossary(humanizeBuyerCopy(String(card.what ?? it.brief)), 'simple');
          const meaning = applyReaderGlossary(humanizeBuyerCopy(String(card.meaning ?? '현금흐름과 대출 이자 여력을 보수적으로 따져보시기 바랍니다.')), 'simple');
          const check = applyReaderGlossary(humanizeBuyerCopy(String(card.check ?? '거래은행 및 세무 전문가에게 세부 조건을 직접 확인하십시오.')), 'simple');
          return {
            id: it.id,
            channel: ch,
            channelLabel: CHANNEL_LABEL_MAP[ch] ?? ch,
            title: applyReaderGlossary(humanizeBuyerCopy(String(card.title || it.title)), 'simple'),
            brief: `${what} ${meaning}`.trim(),
            what,
            meaning,
            check,
            source: it.sources?.[0] ?? it.source ?? '공공·경제 보도',
          };
        });
      } else {
        unitIssues = sliced.map((it) => {
          const ch = String(it.channel ?? 'real_estate');
          const t =
            spec.formatMode === 'simple'
              ? applyReaderGlossary(humanizeBuyerCopy(it.title), 'simple')
              : glossStandardReaderCopy(it.title);
          const b =
            spec.formatMode === 'simple'
              ? applyReaderGlossary(humanizeBuyerCopy(it.brief), 'simple')
              : glossStandardReaderCopy(it.brief);
          return {
            id: it.id,
            channel: ch,
            channelLabel: CHANNEL_LABEL_MAP[ch] ?? ch,
            title: t,
            brief: b,
            source: it.sources?.[0] ?? it.source ?? '경제·업계 보도',
          };
        });
      }
      console.log(`[spa-builder] Generated ${spec.id} (${spec.cadence}) via ${modelSlug}, tokens=${totalTokens}`);
    }

    // Monthly Dashboard rows for monthly editions
    const monthlyDashboardRows =
      spec.cadence === 'monthly'
        ? buildMonthlyDashboard({
            flowSummary: briefingLines.join(' '),
            rowsByCategory: {
              C1: { status: '엇갈림', summaryText: '역세권 사옥 중심 선별 체결 · 이면 상가 관망', metricValue: spec.charts?.[0]?.highlightMetric?.value },
              C2: { status: '부담 커짐', summaryText: '기업대출(BECBLA02)과 전체 신규(BECBLA01) 분리 관리' },
              C3: { status: '지켜볼 것', summaryText: '임대 가능 면적 기준 핵심·이면 상권 격차 점검' },
              C8: { status: '지켜볼 것', summaryText: '2026.06 사후 감정평가(5억/10%) 및 상임법 관리비 공개' },
            },
          }).checklistRows.map((r) => ({
            categoryLabel: r.categoryLabel,
            status: r.status,
            summaryText: r.summaryText,
            metricValue: r.metricValue,
          }))
        : undefined;

    const emailMonthlyCharts = spec.charts?.map((c) => ({
      title: c.title,
      value: c.highlightMetric.value,
      label: c.highlightMetric.label,
      deltaText: c.highlightMetric.deltaText,
      authorityLabel: c.sourceLabel,
      asOf: c.asOf,
      readingGuide: c.readingGuide,
      includeReportingLagNotice: true,
      series: c.series.slice(-6).map((pt) => ({
        label: pt.label,
        value: pt.formattedPrimary ?? String(pt.primaryValue),
      })),
    }));

    const renderedEmail = renderMagazineEmail({
      brokerName: '김도윤 대표중개사',
      officeName: '한성빌딩부동산중개법인',
      brokerContact: '02-555-2026',
      senderAddress: '서울특별시 강남구 테헤란로 152, 8층',
      officeRegNumber: '11680-2024-00987',
      representativeName: '김도윤',
      subscriberName: '김자산',
      edition: {
        cadence: spec.cadence,
        issueSerialNumber: spec.issueSerialNumber,
        showMarketTempBadge: true,
        title: headline,
        headline: briefingLines.join('\n'),
        marketTemp: marketStatusLabel,
        date: todayYmd,
        url: `https://credeal.kr/magazine/hanseong-cre/${todayYmd}`,
        topNews: unitIssues.map((u) => ({
          title: u.title,
          source: u.source,
          brief: u.brief,
        })),
        monthlyCharts: emailMonthlyCharts,
        deals: selectedDeals.map((d) => ({
          title: d.title,
          address: d.blindAddress,
          price: d.priceText.includes('185') ? 18_500_000_000 : 6_800_000_000,
          investmentPoint: d.investmentPoint,
        })),
      },
      unsubscribeUrl: `https://credeal.kr/api/public/magazine/unsubscribe?t=${spec.id}`,
      isAd: true,
    });

    const subjectFit = measureMobileSubjectFit(renderedEmail.subject);

    const renderedBrandKakao = renderMagazineKakaoText({
      brokerName: '김도윤 대표중개사',
      officeName: '한성빌딩부동산중개법인',
      brokerContact: '02-555-2026',
      senderAddress: '서울특별시 강남구 테헤란로 152, 8층',
      officeRegNumber: '11680-2024-00987',
      representativeName: '김도윤',
      subscriberName: '김자산',
      edition: {
        cadence: spec.cadence,
        title: `[자문 제${spec.issueSerialNumber}호] ${headline}`,
        headline: briefingLines.join('\n'),
        marketTemp: marketStatusLabel,
        date: todayYmd,
        url: `https://credeal.kr/m/hanseong-${spec.id.toLowerCase()}`,
      },
      unsubscribeUrl: `https://credeal.kr/unsubscribe?t=${spec.id}`,
      isAd: true,
    });

    const kakaoGreetingByHonorific = {
      general: buildNewsletterKakaoGreeting({
        headline: `[자문 제${spec.issueSerialNumber}호] ${headline}`,
        briefingBody: briefingLines.join('\n'),
        publicUrl: `https://credeal.kr/m/hanseong-${spec.id.toLowerCase()}`,
        brokerName: '김도윤 대표중개사',
        brokerOffice: '한성빌딩부동산중개법인',
        brokerPhone: '02-555-2026',
        cadence: spec.cadence,
        honorificPreset: 'general',
        recipientName: '김자산',
      }),
      ceo: buildNewsletterKakaoGreeting({
        headline: `[자문 제${spec.issueSerialNumber}호] ${headline}`,
        briefingBody: briefingLines.join('\n'),
        publicUrl: `https://credeal.kr/m/hanseong-${spec.id.toLowerCase()}`,
        brokerName: '김도윤 대표중개사',
        brokerOffice: '한성빌딩부동산중개법인',
        brokerPhone: '02-555-2026',
        cadence: spec.cadence,
        honorificPreset: 'ceo',
        recipientName: '박상현',
      }),
      director: buildNewsletterKakaoGreeting({
        headline: `[자문 제${spec.issueSerialNumber}호] ${headline}`,
        briefingBody: briefingLines.join('\n'),
        publicUrl: `https://credeal.kr/m/hanseong-${spec.id.toLowerCase()}`,
        brokerName: '김도윤 대표중개사',
        brokerOffice: '한성빌딩부동산중개법인',
        brokerPhone: '02-555-2026',
        cadence: spec.cadence,
        honorificPreset: 'director',
        recipientName: '이승우',
      }),
      owner: buildNewsletterKakaoGreeting({
        headline: `[자문 제${spec.issueSerialNumber}호] ${headline}`,
        briefingBody: briefingLines.join('\n'),
        publicUrl: `https://credeal.kr/m/hanseong-${spec.id.toLowerCase()}`,
        brokerName: '김도윤 대표중개사',
        brokerOffice: '한성빌딩부동산중개법인',
        brokerPhone: '02-555-2026',
        cadence: spec.cadence,
        honorificPreset: 'owner',
        recipientName: '정명호',
      }),
    };

    const serializedCharts = spec.charts?.map((c) => ({
      title: c.title,
      subtitle: c.subtitle,
      sourceLabel: c.sourceLabel,
      sourceMode: c.sourceMode,
      readingGuide: c.readingGuide,
      asOf: c.asOf,
      highlightValue: c.highlightMetric.value,
      highlightLabel: c.highlightMetric.label,
      deltaText: c.highlightMetric.deltaText,
      series: c.series.slice(-6).map((s) => ({
        label: s.label,
        value: s.primaryValue,
        formatted: s.formattedPrimary ?? String(s.primaryValue),
      })),
    }));

    // Run Craft Oracle & Publish Gate for Audit section
    const craft = evaluateNewsletterEditorialCraft(
      {
        schemaVersion: 1,
        kind: spec.cadence,
        format: spec.formatMode,
        headline,
        briefing: briefingLines.join('\n'),
        market_temp: marketStatusLabel,
        unitIssues,
        featured_deals: selectedDeals.map((d) => ({
          id: d.id,
          title: d.title,
          address: d.blindAddress,
          investmentPoint: d.investmentPoint,
        })),
      },
      {
        cadence: spec.cadence,
        formatMode: spec.formatMode,
        toneStance: spec.toneStance,
        renderedEmailPreheader: renderedEmail.subject,
        renderedKakaoSummary: kakaoGreetingByHonorific.ceo.split('\n')[2] ?? '',
      },
    );

    const gate = evaluateUnifiedPublishGate({
      content: {
        kind: spec.cadence,
        headline,
        briefing: briefingLines.join('\n'),
        unitIssues,
        toneDecision: resolveToneDecision({
          intent: spec.toneStance,
          signals: [{ id: 's-base', indicator: 'deals', direction: spec.toneStance === 'negative' ? 'down' : 'up', temp: spec.toneStance === 'negative' ? 'cool' : 'warm' }],
          hasFeaturedDeals: selectedDeals.length > 0,
          ack: { by: 'spa-preview-broker', at: '2026-12-05T18:30:00+09:00' },
        }),
      },
      cadence: spec.cadence,
    });

    const partialRec: Omit<BuiltEditionRecord, 'webHtml' | 'printBriefHtml'> = {
      id: spec.id,
      cadence: spec.cadence,
      cadenceLabelKo: spec.cadenceLabelKo,
      scenarioTitleKo: spec.scenarioTitleKo,
      targetPersonaKo: spec.targetPersonaKo,
      formatMode: spec.formatMode,
      toneStance: spec.toneStance,
      marketStatusLabel,
      issueSerialNumber: spec.issueSerialNumber,
      dateYmd: todayYmd,
      headline,
      briefingLines,
      unitIssues,
      zeroNewsNotice,
      upcomingSchedule,
      monthlyCharts: serializedCharts,
      monthlyDashboardRows,
      taxClinicText,
      deals: selectedDeals,
      purposeReplyPrompt: tailored.replyPrompt,
      emailSubject: renderedEmail.subject,
      emailSubjectFit: {
        length: subjectFit.length,
        fitsFirstLine: subjectFit.fitsFirstLine,
        previewText: subjectFit.previewText,
      },
      emailHtml: renderedEmail.html,
      kakaoGreetingByHonorific,
      kakaoBrandMessage: renderedBrandKakao.text,
      generationMeta: {
        usedLiveLlm,
        model: spec.isZeroNews ? 'deterministic-zero-news-guard' : modelSlug,
        liveDbNewsUsed: filteredDbNews.length,
        monthlySourceMode:
          serializedCharts?.some((c) => c.sourceMode === 'public_db') ? 'public_db' : 'reference_or_none',
        tokenEstimate: totalTokens,
      },
      qaAudit: {
        craftScore: craft.craftScore,
        passedCraft: craft.passedAllApplicable,
        bannedMetaphorsCount: detectPlaybookBannedMetaphors(`${headline}\n${briefingLines.join('\n')}`).length,
        unglossedJargon: craft.unglossedJargonTerms,
        publishGatePassed: gate.passed,
        publishWarnings: gate.reviewWarnings,
      },
    };

    builtEditions.push({
      ...partialRec,
      webHtml: buildWebViewerHtml(partialRec),
      printBriefHtml: buildPrintBriefHtml(partialRec, simTier1, simTier2),
    });
  }

  // Embed JSON safely inside HTML
  const embeddedJson = JSON.stringify(builtEditions)
    .replace(/<\//g, '\\u003c/')
    .replace(/-->/g, '--\\u003e');

  const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>크리딜 부동산 뉴스 · 실제 생성 화면 8종 검수 보드 (일간3 · 주간3 · 월간2)</title>
<style>
:root {
  --bg: #F3F0EA; --surface: #FFFFFF; --surface-2: #F8FAFC; --ink: #0F172A; --muted: #475569;
  --line: #E2E8F0; --brand: #18335F; --brand-soft: #E6ECF7; --ok: #15803D; --ok-bg: #DCFCE7;
  --edit: #B45309; --edit-bg: #FEF3C7; --warn: #B91C1C; --warn-bg: #FEE2E2;
  --sans: "Pretendard Variable", Pretendard, "Malgun Gothic", -apple-system, sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--sans); background: var(--bg); color: var(--ink); line-height: 1.55; word-break: keep-all; }
button { font: inherit; cursor: pointer; }
.topbar { position: sticky; top: 0; z-index: 50; background: #18335F; color: #fff; padding: 12px 20px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; box-shadow: 0 2px 10px rgba(0,0,0,.15); }
.topbar h1 { margin: 0; font-size: 18px; font-weight: 800; }
.topbar p { margin: 2px 0 0; font-size: 13px; color: #CBD5E1; }
.top-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.top-pill { background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.25); color: #fff; padding: 6px 12px; border-radius: 999px; font-size: 13px; font-weight: 700; }
.top-btn { background: #F59E0B; color: #111827; border: 0; border-radius: 10px; padding: 8px 14px; font-size: 13px; font-weight: 800; }
.app-grid { display: grid; grid-template-columns: 300px minmax(0, 1fr) 340px; gap: 16px; max-width: 1580px; margin: 16px auto; padding: 0 16px 40px; align-items: start; }
@media (max-width: 1200px) { .app-grid { grid-template-columns: 270px minmax(0, 1fr); } .review-col { grid-column: 1 / -1; } }
@media (max-width: 820px) { .app-grid { grid-template-columns: 1fr; } }
.panel { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 14px; box-shadow: 0 1px 4px rgba(15,23,42,.05); }
.filter-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 12px; }
.f-tab { border: 1px solid var(--line); background: var(--surface-2); color: var(--muted); border-radius: 10px; padding: 7px 4px; font-size: 12.5px; font-weight: 700; }
.f-tab.active { background: var(--brand); color: #fff; border-color: var(--brand); }
.ed-list { display: flex; flex-direction: column; gap: 8px; }
.ed-item { text-align: left; border: 1.5px solid var(--line); background: #fff; border-radius: 12px; padding: 10px 12px; transition: .12s; }
.ed-item:hover { border-color: #94A3B8; }
.ed-item.active { border-color: var(--brand); background: var(--brand-soft); }
.ed-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 4px; }
.ed-cad { font-size: 11.5px; font-weight: 800; color: var(--brand); }
.ed-badge { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: #E2E8F0; color: #334155; }
.ed-badge.PASS { background: var(--ok-bg); color: var(--ok); }
.ed-badge.EDIT { background: var(--edit-bg); color: var(--edit); }
.ed-badge.FAIL { background: var(--warn-bg); color: var(--warn); }
.ed-title { font-size: 13.5px; font-weight: 800; color: var(--ink); line-height: 1.35; }
.ed-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
.stage-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; border-bottom: 1px solid var(--line); padding-bottom: 12px; margin-bottom: 14px; }
.surf-tabs, .vp-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.s-tab, .v-tab { border: 1.5px solid var(--line); background: var(--surface-2); color: var(--ink); border-radius: 10px; padding: 8px 12px; font-size: 13px; font-weight: 700; }
.s-tab.active { background: var(--brand); color: #fff; border-color: var(--brand); }
.v-tab.active { background: #0F172A; color: #fff; border-color: #0F172A; }
.stage-meta { background: #F8FAFC; border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin-bottom: 14px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; align-items: center; font-size: 13px; }
.device-wrap { display: flex; justify-content: center; background: #E9ECEF; border-radius: 16px; padding: 18px 12px; min-height: 640px; }
.device-frame { background: #FAF9F5; border: 1.5px solid #CBD5E1; border-radius: 24px; box-shadow: 0 12px 30px rgba(15,23,42,.12); overflow: hidden; transition: width .2s; }
.device-frame.vp-360 { width: 360px; }
.device-frame.vp-390 { width: 390px; }
.device-frame.vp-720 { width: min(720px, 100%); border-radius: 14px; }
.email-box { width: 100%; max-width: 720px; }
.email-bar { background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; margin-bottom: 10px; font-size: 13.5px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; align-items: center; }
.email-frame { width: 100%; height: 680px; border: 1px solid #CBD5E1; border-radius: 14px; background: #fff; }
.email-frame.img-blocked { filter: grayscale(100%) contrast(1.06); }
.kakao-wrap { width: min(420px, 100%); background: #BACEE0; border-radius: 18px; padding: 14px; border: 1px solid #94A3B8; }
.kakao-controls { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.k-chip { border: 1px solid #475569; background: #fff; border-radius: 999px; padding: 5px 11px; font-size: 12.5px; font-weight: 700; }
.k-chip.active { background: #18335F; color: #fff; border-color: #18335F; }
.kakao-bubble { background: #fff; border-radius: 14px; padding: 14px; font-size: 14.5px; line-height: 1.65; white-space: pre-wrap; box-shadow: 0 2px 6px rgba(0,0,0,.08); margin-bottom: 12px; }
.kakao-bubble.brand { background: #FEF01B; }
/* Production viewer styles inside SPA */
.mv-root { padding: 16px; color: #0F172A; font-size: 16px; line-height: 1.6; }
.mv-root[data-font-size="18"] { font-size: 18px; }
.mv-root[data-font-size="20"] { font-size: 20px; line-height: 1.65; }
.mv-header { background: #fff; border: 1px solid #E2E8F0; border-radius: 14px; padding: 14px; margin-bottom: 14px; }
.mv-top-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; align-items: center; margin-bottom: 6px; }
.mv-serial { font-size: 12px; font-weight: 800; color: #1D4ED8; background: #EFF6FF; padding: 3px 9px; border-radius: 999px; }
.mv-badge { font-size: 12px; font-weight: 800; color: #92400E; background: #FEF3C7; padding: 3px 9px; border-radius: 999px; }
.mv-date { font-size: 12px; color: #64748B; margin-bottom: 6px; }
.mv-headline { margin: 0 0 10px; font-size: 1.25em; font-weight: 900; line-height: 1.35; color: #0F172A; }
.mv-font-bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid #F1F5F9; font-size: 13px; }
.mv-fs-btn { border: 1px solid #CBD5E1; background: #F8FAFC; border-radius: 8px; padding: 6px 10px; font-size: 13px; font-weight: 800; min-height: 40px; }
.mv-sec { margin-bottom: 14px; }
.mv-sec-title { margin: 0 0 8px; font-size: 1.05em; font-weight: 900; color: #1E293B; }
.mv-card { background: #fff; border: 1px solid #E2E8F0; border-radius: 14px; padding: 13px; margin-bottom: 10px; }
.mv-kicker { font-size: 12px; font-weight: 800; color: #475569; margin-bottom: 4px; }
.mv-bullets { margin: 0; padding-left: 18px; }
.mv-bullets li { margin-bottom: 6px; }
.mv-issue { background: #fff; border: 1px solid #E2E8F0; border-radius: 14px; padding: 13px; margin-bottom: 10px; }
.mv-issue-head { display: flex; justify-content: space-between; gap: 6px; align-items: center; margin-bottom: 4px; }
.mv-pill { font-size: 11.5px; font-weight: 800; color: #18335F; background: #E6ECF7; padding: 2px 8px; border-radius: 6px; }
.mv-src { font-size: 11.5px; color: #64748B; }
.mv-issue-title { margin: 4px 0 6px; font-size: 1.03em; font-weight: 800; line-height: 1.4; }
.mv-body { margin: 4px 0; font-size: 0.96em; color: #1E293B; }
.mv-3slot p { margin: 6px 0; padding-left: 8px; border-left: 3px solid #18335F; }
.mv-metric { font-size: 0.95em; margin-bottom: 6px; }
.mv-delta { font-size: 12px; font-weight: 700; color: #1D4ED8; }
.mv-table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
.mv-table th, .mv-table td { border: 1px solid #E2E8F0; padding: 6px 8px; text-align: left; }
.mv-table th { background: #F1F5F9; font-weight: 800; }
.mv-status { display: inline-block; padding: 2px 7px; border-radius: 6px; background: #EFF6FF; color: #1E40AF; font-size: 12px; font-weight: 800; }
.mv-note { font-size: 12.5px; color: #334155; margin: 6px 0 2px; }
.mv-lag { font-size: 12px; color: #92400E; font-weight: 700; margin: 4px 0 0; }
.mv-footer { background: #F1F5F9; border-radius: 12px; padding: 12px; font-size: 12px; color: #334155; border: 1px solid #CBD5E1; }
/* A4 print brief */
.print-a4 { width: min(760px, 100%); background: #fff; border: 2px solid #0F172A; padding: 24px; color: #000; font-size: 15px; line-height: 1.65; }
.print-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0F172A; padding-bottom: 12px; margin-bottom: 14px; gap: 12px; }
.print-kicker { font-size: 12px; font-weight: 800; color: #18335F; }
.print-title { margin: 4px 0 0; font-size: 20px; font-weight: 900; }
.print-meta { font-size: 12.5px; text-align: right; font-weight: 700; white-space: nowrap; }
.print-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 700px) { .print-grid { grid-template-columns: 1fr; } }
.print-box { border: 1px solid #94A3B8; border-radius: 8px; padding: 12px; margin-bottom: 12px; }
.print-box h3 { margin: 0 0 8px; font-size: 15px; font-weight: 900; }
.print-foot { font-size: 12px; color: #334155; border-top: 1px solid #94A3B8; padding-top: 10px; }
/* Review right panel */
.review-col { position: sticky; top: 82px; }
.v-stack { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.verdict-btn { text-align: left; border: 1.5px solid var(--line); background: #fff; border-radius: 12px; padding: 11px 12px; font-size: 14px; font-weight: 800; }
.verdict-btn.PASS.selected { background: var(--ok-bg); border-color: var(--ok); color: var(--ok); }
.verdict-btn.EDIT.selected { background: var(--edit-bg); border-color: var(--edit); color: var(--edit); }
.verdict-btn.FAIL.selected { background: var(--warn-bg); border-color: var(--warn); color: var(--warn); }
.r-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.r-chip { border: 1px solid var(--line); background: var(--surface-2); border-radius: 999px; padding: 5px 10px; font-size: 12px; font-weight: 700; }
.r-chip.selected { background: #18335F; color: #fff; border-color: #18335F; }
textarea, .memo-in { width: 100%; border: 1.5px solid var(--line); border-radius: 10px; padding: 9px 10px; font: inherit; font-size: 13.5px; margin-bottom: 8px; }
.nav-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
.nav-btn { border: 1px solid var(--line); background: var(--surface-2); border-radius: 10px; padding: 9px; font-size: 13px; font-weight: 800; }
.qa-details { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 10px; font-size: 12.5px; color: var(--muted); }
.toast { position: fixed; bottom: 20px; right: 20px; z-index: 99; background: #0F172A; color: #fff; padding: 10px 16px; border-radius: 10px; font-size: 13.5px; font-weight: 800; display: none; }
@media print {
  .topbar, .left-col, .stage-head, .stage-meta, .review-col { display: none !important; }
  .app-grid { display: block; max-width: 100%; padding: 0; margin: 0; }
  .device-wrap { background: #fff; padding: 0; }
}
</style>
</head>
<body>
<header class="topbar">
  <div>
    <h1>📰 크리딜 부동산 뉴스 · 실제 생성 화면 8종 검수 보드</h1>
    <p>라이브 AI(${escapeHtml(modelSlug)}) + 실제 DB 뉴스·통계로 만든 일간 3 · 주간 3 · 월간 2 실물 화면입니다. 고객에게 바로 보내실 수 있는지만 골라 주세요.</p>
  </div>
  <div class="top-actions">
    <span class="top-pill" id="progressPill">검수 완료 0 / 8</span>
    <button type="button" class="top-btn" id="copySummaryBtn">📋 전체 검수 결과 복사</button>
    <button type="button" class="top-btn" style="background:#E2E8F0;" id="downloadJsonBtn">💾 JSON 저장</button>
  </div>
</header>

<main class="app-grid">
  <aside class="panel left-col">
    <div class="filter-tabs" role="tablist" aria-label="발행 주기 필터">
      <button type="button" class="f-tab active" data-filter="all">전체 8</button>
      <button type="button" class="f-tab" data-filter="daily">일간 3</button>
      <button type="button" class="f-tab" data-filter="weekly">주간 3</button>
      <button type="button" class="f-tab" data-filter="monthly">월간 2</button>
    </div>
    <div class="ed-list" id="editionList"></div>
  </aside>

  <section class="panel">
    <div class="stage-head">
      <div class="surf-tabs" role="tablist" aria-label="전달 화면 전환">
        <button type="button" class="s-tab active" data-surface="web">📱 웹/모바일</button>
        <button type="button" class="s-tab" data-surface="email">✉️ 실제 이메일</button>
        <button type="button" class="s-tab" data-surface="kakao">💬 카카오톡</button>
        <button type="button" class="s-tab" data-surface="print">🖨️ 인쇄/1p 진단</button>
      </div>
      <div class="vp-tabs" id="vpTabs" aria-label="화면 너비 선택">
        <button type="button" class="v-tab active" data-vp="vp-360">360px 폰</button>
        <button type="button" class="v-tab" data-vp="vp-390">390px 폰</button>
        <button type="button" class="v-tab" data-vp="vp-720">PC 웹</button>
      </div>
    </div>
    <div class="stage-meta" id="stageMeta"></div>
    <div class="device-wrap" id="stageBody"></div>
  </section>

  <aside class="panel review-col">
    <h2 style="margin:0 0 8px;font-size:16px;">이 호, 고객께 바로 보내도 될까요?</h2>
    <p style="margin:0 0 10px;font-size:13px;color:var(--muted);" id="reviewTargetHint"></p>
    <div class="v-stack">
      <button type="button" class="verdict-btn PASS" data-verdict="PASS">👍 이대로 고객 발송 OK</button>
      <button type="button" class="verdict-btn EDIT" data-verdict="EDIT">✏️ 일부 표현만 다듬기 필요</button>
      <button type="button" class="verdict-btn FAIL" data-verdict="FAIL">🚫 이번 호는 발송 보류</button>
    </div>
    <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">아쉬운 점이 있다면 선택해 주세요 (선택)</div>
    <div class="r-chips" id="reasonChips"></div>
    <textarea id="memoNote" rows="3" placeholder="예: 2번째 뉴스가 길어 보입니다 / 이 표현을 '~'로 고치면 좋겠습니다"></textarea>
    <input type="text" class="memo-in" id="redpenOrig" placeholder="어색했던 원문 구절 (선택)">
    <input type="text" class="memo-in" id="redpenSugg" placeholder="현업에서 쓰시는 자연스러운 표현 (선택)">
    <div class="nav-row">
      <button type="button" class="nav-btn" id="prevBtn">◀ 이전 호</button>
      <button type="button" class="nav-btn" id="nextBtn">다음 호 ▶</button>
    </div>
    <details class="qa-details" id="qaDetails">
      <summary style="cursor:pointer;font-weight:800;">🔧 QA 오라클 · 라이브 생성 근거 보기</summary>
      <div id="qaAuditBody" style="margin-top:8px;"></div>
    </details>
  </aside>
</main>

<div class="toast" id="toast"></div>
<script id="editions-data" type="application/json">${embeddedJson}</script>
<script>
(function() {
  var EDITIONS = JSON.parse(document.getElementById('editions-data').textContent);
  var REASONS = ['말투가 딱딱함', '내용이 길어 보임', '숫자·표가 헷갈림', '매물 연결 어색함', '용어가 어려움', '현장감 부족'];
  var HONORIFIC_LABELS = { general: '일반', ceo: '대표님', director: '원장님', owner: '건물주님' };
  var STORAGE_KEY = 'credeal_nl_prod_spa_v1';

  var state = {
    filter: 'all',
    activeId: EDITIONS[0] ? EDITIONS[0].id : '',
    surface: 'web',
    vp: 'vp-360',
    imgBlocked: false,
    honorific: 'ceo',
    reviews: {}
  };

  try {
    var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && saved.reviews) state.reviews = saved.reviews;
  } catch (e) {}

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ reviews: state.reviews })); } catch (e) {}
  }

  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(window.__tTimer);
    window.__tTimer = setTimeout(function() { el.style.display = 'none'; }, 2400);
  }

  window.__cycleReaderFont = function(btn) {
    var root = btn.closest('.mv-root');
    if (!root) return;
    var cur = root.getAttribute('data-font-size') || '16';
    var next = cur === '16' ? '18' : cur === '18' ? '20' : '16';
    root.setAttribute('data-font-size', next);
    var label = root.querySelector('.mv-fs-label');
    if (label) label.textContent = next === '16' ? '기본 (16px)' : next === '18' ? '큰글씨 (18px)' : '특대 (20px)';
    btn.textContent = next === '20' ? '기본 크기로' : next === '18' ? '가+ 글자 더 크게 +' : '가+ 글자 크게 보기 +';
  };

  function currentEdition() {
    for (var i = 0; i < EDITIONS.length; i++) {
      if (EDITIONS[i].id === state.activeId) return EDITIONS[i];
    }
    return EDITIONS[0];
  }

  function ensureReview(id) {
    if (!state.reviews[id]) state.reviews[id] = { verdict: '', reasons: [], note: '', orig: '', sugg: '' };
    return state.reviews[id];
  }

  function visibleEditions() {
    return EDITIONS.filter(function(e) { return state.filter === 'all' || e.cadence === state.filter; });
  }

  function renderSidebar() {
    var list = document.getElementById('editionList');
    var vis = visibleEditions();
    var doneCount = EDITIONS.filter(function(e) { return (state.reviews[e.id] || {}).verdict; }).length;
    document.getElementById('progressPill').textContent = '검수 완료 ' + doneCount + ' / ' + EDITIONS.length;

    list.innerHTML = vis.map(function(ed) {
      var rv = ensureReview(ed.id);
      var badgeCls = rv.verdict || '';
      var badgeTxt = rv.verdict === 'PASS' ? '발송 OK' : rv.verdict === 'EDIT' ? '다듬기' : rv.verdict === 'FAIL' ? '보류' : '미검수';
      return '<button type="button" class="ed-item ' + (ed.id === state.activeId ? 'active' : '') + '" data-ed-id="' + ed.id + '">' +
        '<div class="ed-top"><span class="ed-cad">' + ed.id + ' · ' + ed.cadenceLabelKo + '</span><span class="ed-badge ' + badgeCls + '">' + badgeTxt + '</span></div>' +
        '<div class="ed-title">' + ed.scenarioTitleKo + '</div>' +
        '<div class="ed-sub">' + ed.targetPersonaKo + '</div>' +
      '</button>';
    }).join('');
  }

  function renderStage() {
    var ed = currentEdition();
    document.getElementById('vpTabs').style.display = state.surface === 'web' ? 'flex' : 'none';
    document.getElementById('stageMeta').innerHTML =
      '<div><b>' + ed.scenarioTitleKo + '</b> · 대상: ' + ed.targetPersonaKo + '</div>' +
      '<div>[자문 제' + ed.issueSerialNumber + '호] · 독자 라벨: <b>' + ed.marketStatusLabel + '</b></div>';

    var body = document.getElementById('stageBody');
    if (state.surface === 'web') {
      body.innerHTML = '<div class="device-frame ' + state.vp + '">' + ed.webHtml + '</div>';
    } else if (state.surface === 'email') {
      body.innerHTML =
        '<div class="email-box">' +
          '<div class="email-bar">' +
            '<div><b>제목:</b> ' + ed.emailSubject + ' <span style="color:#475569;">(' + ed.emailSubjectFit.length + '자 / 모바일 28자 기준 ' + (ed.emailSubjectFit.fitsFirstLine ? '적합' : '초과') + ')</span></div>' +
            '<button type="button" class="k-chip ' + (state.imgBlocked ? 'active' : '') + '" id="imgBlockToggle">' + (state.imgBlocked ? '🖼️ 이미지 차단 중 (해제)' : '🖼️ 이미지 차단 시뮬레이션') + '</button>' +
          '</div>' +
          '<iframe id="emailIframe" class="email-frame ' + (state.imgBlocked ? 'img-blocked' : '') + '" sandbox="allow-same-origin" title="실제 이메일 미리보기"></iframe>' +
        '</div>';
      document.getElementById('emailIframe').srcdoc = ed.emailHtml;
      document.getElementById('imgBlockToggle').onclick = function() { state.imgBlocked = !state.imgBlocked; renderStage(); };
    } else if (state.surface === 'kakao') {
      var chips = Object.keys(HONORIFIC_LABELS).map(function(k) {
        return '<button type="button" class="k-chip ' + (state.honorific === k ? 'active' : '') + '" data-hon="' + k + '">' + HONORIFIC_LABELS[k] + '</button>';
      }).join('');
      var greet = ed.kakaoGreetingByHonorific[state.honorific] || ed.kakaoGreetingByHonorific.general;
      body.innerHTML =
        '<div class="kakao-wrap">' +
          '<div style="font-size:13px;font-weight:800;margin-bottom:6px;color:#0F172A;">① 1:1 VIP 카톡 바로 전달 (호칭 전환)</div>' +
          '<div class="kakao-controls">' + chips + '<button type="button" class="k-chip" id="copyVipKakao">📋 복사</button></div>' +
          '<div class="kakao-bubble" id="vipBubble"></div>' +
          '<div style="font-size:13px;font-weight:800;margin-bottom:6px;color:#0F172A;">② 카카오 대량 발송용 전문</div>' +
          '<div class="kakao-bubble brand" id="brandBubble"></div>' +
        '</div>';
      document.getElementById('vipBubble').textContent = greet;
      document.getElementById('brandBubble').textContent = ed.kakaoBrandMessage;
      document.querySelectorAll('[data-hon]').forEach(function(b) {
        b.onclick = function() { state.honorific = b.getAttribute('data-hon'); renderStage(); };
      });
      document.getElementById('copyVipKakao').onclick = function() {
        navigator.clipboard && navigator.clipboard.writeText(greet).then(function() { toast('VIP 카톡 인사말이 복사되었습니다.'); });
      };
    } else {
      body.innerHTML =
        '<div style="width:min(760px,100%);">' +
          '<div style="margin-bottom:10px;text-align:right;"><button type="button" class="top-btn" onclick="window.print()">🖨️ 현재 1p 브리프 인쇄 / PDF 저장</button></div>' +
          ed.printBriefHtml +
        '</div>';
    }
  }

  function renderReviewPanel() {
    var ed = currentEdition();
    var rv = ensureReview(ed.id);
    document.getElementById('reviewTargetHint').textContent = ed.id + ' · ' + ed.targetPersonaKo;

    document.querySelectorAll('[data-verdict]').forEach(function(btn) {
      btn.classList.toggle('selected', btn.getAttribute('data-verdict') === rv.verdict);
    });

    document.getElementById('reasonChips').innerHTML = REASONS.map(function(r) {
      var sel = rv.reasons.indexOf(r) >= 0;
      return '<button type="button" class="r-chip ' + (sel ? 'selected' : '') + '" data-reason="' + r + '">' + r + '</button>';
    }).join('');

    document.getElementById('memoNote').value = rv.note || '';
    document.getElementById('redpenOrig').value = rv.orig || '';
    document.getElementById('redpenSugg').value = rv.sugg || '';

    document.getElementById('qaAuditBody').innerHTML =
      '<div>• <b>생성 모델</b>: ' + ed.generationMeta.model + ' (liveLLM=' + ed.generationMeta.usedLiveLlm + ', tokens≈' + ed.generationMeta.tokenEstimate + ')</div>' +
      '<div>• <b>실DB 뉴스</b>: ' + ed.generationMeta.liveDbNewsUsed + '건 / 월간 통계 소스: ' + ed.generationMeta.monthlySourceMode + '</div>' +
      '<div>• <b>카피 오라클 점수</b>: ' + ed.qaAudit.craftScore + '점 (passed=' + ed.qaAudit.passedCraft + ', 금지 은유=' + ed.qaAudit.bannedMetaphorsCount + '건)</div>' +
      '<div>• <b>발행 게이트</b>: ' + (ed.qaAudit.publishGatePassed ? 'PASS' : 'BLOCK') + '</div>';
  }

  function syncAll() { renderSidebar(); renderStage(); renderReviewPanel(); }

  document.querySelectorAll('[data-filter]').forEach(function(b) {
    b.onclick = function() {
      state.filter = b.getAttribute('data-filter');
      document.querySelectorAll('[data-filter]').forEach(function(x) { x.classList.toggle('active', x === b); });
      var vis = visibleEditions();
      if (vis.length && !vis.some(function(e) { return e.id === state.activeId; })) state.activeId = vis[0].id;
      syncAll();
    };
  });

  document.getElementById('editionList').onclick = function(e) {
    var btn = e.target.closest('[data-ed-id]');
    if (!btn) return;
    state.activeId = btn.getAttribute('data-ed-id');
    syncAll();
  };

  document.querySelectorAll('[data-surface]').forEach(function(b) {
    b.onclick = function() {
      state.surface = b.getAttribute('data-surface');
      document.querySelectorAll('[data-surface]').forEach(function(x) { x.classList.toggle('active', x === b); });
      renderStage();
    };
  });

  document.querySelectorAll('[data-vp]').forEach(function(b) {
    b.onclick = function() {
      state.vp = b.getAttribute('data-vp');
      document.querySelectorAll('[data-vp]').forEach(function(x) { x.classList.toggle('active', x === b); });
      renderStage();
    };
  });

  document.querySelectorAll('[data-verdict]').forEach(function(b) {
    b.onclick = function() {
      var rv = ensureReview(state.activeId);
      rv.verdict = b.getAttribute('data-verdict');
      saveState();
      renderSidebar();
      renderReviewPanel();
      toast(state.activeId + ' 판정이 저장되었습니다.');
    };
  });

  document.getElementById('reasonChips').onclick = function(e) {
    var ch = e.target.closest('[data-reason]');
    if (!ch) return;
    var r = ch.getAttribute('data-reason');
    var rv = ensureReview(state.activeId);
    var idx = rv.reasons.indexOf(r);
    if (idx >= 0) rv.reasons.splice(idx, 1); else rv.reasons.push(r);
    saveState();
    renderReviewPanel();
  };

  ['memoNote', 'redpenOrig', 'redpenSugg'].forEach(function(fid) {
    var key = fid === 'memoNote' ? 'note' : fid === 'redpenOrig' ? 'orig' : 'sugg';
    document.getElementById(fid).oninput = function(e) {
      ensureReview(state.activeId)[key] = e.target.value;
      saveState();
    };
  });

  document.getElementById('prevBtn').onclick = function() {
    var vis = visibleEditions();
    var idx = vis.findIndex(function(e) { return e.id === state.activeId; });
    if (idx > 0) { state.activeId = vis[idx - 1].id; syncAll(); }
  };
  document.getElementById('nextBtn').onclick = function() {
    var vis = visibleEditions();
    var idx = vis.findIndex(function(e) { return e.id === state.activeId; });
    if (idx >= 0 && idx < vis.length - 1) { state.activeId = vis[idx + 1].id; syncAll(); }
  };

  document.getElementById('copySummaryBtn').onclick = function() {
    var lines = ['[크리딜 부동산뉴스 실화면 8종 검수 결과]'];
    EDITIONS.forEach(function(ed) {
      var rv = ensureReview(ed.id);
      var lbl = rv.verdict === 'PASS' ? '발송OK' : rv.verdict === 'EDIT' ? '다듬기' : rv.verdict === 'FAIL' ? '보류' : '미검수';
      var extra = [rv.reasons.join(','), rv.note, rv.orig && rv.sugg ? rv.orig + '→' + rv.sugg : ''].filter(Boolean).join(' | ');
      lines.push('- ' + ed.id + ' (' + ed.scenarioTitleKo + '): ' + lbl + (extra ? ' — ' + extra : ''));
    });
    navigator.clipboard && navigator.clipboard.writeText(lines.join('\\n')).then(function() {
      toast('전체 검수 결과 요약이 복사되었습니다.');
    });
  };

  document.getElementById('downloadJsonBtn').onclick = function() {
    var payload = { exportedAt: new Date().toISOString(), reviews: state.reviews };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'credeal-newsletter-production-review.json';
    a.click();
    toast('검수 결과 JSON이 저장되었습니다.');
  };

  syncAll();
})();
</script>
</body>
</html>`;

  const docsOut = path.resolve(process.cwd(), 'docs/05-newsletter-production-review-spa.html');
  const ssotOut = path.resolve(process.cwd(), 'credeal/ssot/qa-kits/05-newsletter-production-review-spa.html');
  const artOut = path.resolve(process.cwd(), 'artifacts/qa/ppgt-newsletter/live-production-8editions.json');

  fs.mkdirSync(path.dirname(docsOut), { recursive: true });
  fs.mkdirSync(path.dirname(ssotOut), { recursive: true });
  fs.mkdirSync(path.dirname(artOut), { recursive: true });

  fs.writeFileSync(docsOut, html, 'utf8');
  fs.writeFileSync(ssotOut, html, 'utf8');
  fs.writeFileSync(artOut, JSON.stringify(builtEditions, null, 2), 'utf8');

  console.log(
    `[qa:newsletter:spa] generated ${builtEditions.length} live editions (liveLLM=${builtEditions.filter((e) => e.generationMeta.usedLiveLlm).length}) -> ${docsOut} & ${ssotOut}`,
  );
}

void main();
