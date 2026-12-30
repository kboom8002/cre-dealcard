/**
 * GET /api/public/im-lite/[buildingId]/export?format=html&doc_id=...
 * Exports Mobile IM as printable HTML / PDF.
 * PDF generation is done client-side via window.print().
 */
import { NextRequest, NextResponse } from 'next/server';
import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('public-im-lite-export');
import QRCode from 'qrcode';
import { buildSlidesHtmlExport } from '@/lib/im-lite/slides-html-builder';
import { createServiceClient } from '@/lib/supabase/service';
import { checkRateLimit } from '@/lib/rate-limiter';
import { getServerViewer } from '@/lib/server-viewer';
import { getCanonicalSiteUrl } from '@/lib/site-url';
import { isOwnerOrAdmin } from '@/domain/public-projection/access';
import { formatManwonKoConstitution } from '@/domain/editorial/cre-editorial-lexicon-ssot';
import { isImDocStatusPublic, PUBLIC_IM_DOC_STATUSES, NON_PUBLIC_DOCUMENT_STATUSES } from '@/domain/public-projection/visibility';
import { getInboxState, isUuid, resolveOrSynthesizeQuickImRecord } from '@/lib/im-lite/quick-generate-store';
import {
  isBuildingShareLinkRevoked,
  issueShareLinkToken as createShareLinkToken,
  verifyShareLinkToken,
} from '@/lib/security/share-link-tokens';
import {
  extractImDisclosurePolicyFromBody,
  maskImAddressInProse,
  maskImAddressToDong,
} from '@/domain/building/mobile-im/disclosure-policy';
import {
  buildDisclosureDenyTokens,
  buildExportLeakBlockedPayload,
  sanitizeTextWithDisclosurePolicy,
  scanHtmlForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import {
  allowDealPublicMemoryFallback,
  buildGovernanceUnavailableResponse,
  buildLinkRevokedResponse,
  buildShareTokenRequiredResponse,
  isAllowedPublicDemoIm,
  isDemoSeedDisabledForProd,
  isPreCutoverSchemaError,
  resolveWorkspaceImGuard,
} from '@/lib/im-lite/im-public-guard';

function escapeHtml(s: string): string {
  if (!s) return '';
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineMarkdown(text: string): string {
  if (!text) return '';
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

function markdownToHtml(md: string): string {
  if (!md) return '';
  const lines = md.split('\n');
  const out: string[] = [];
  let inTable = false;
  let tableLines: string[] = [];
  let inList = false;
  let listType: 'ul' | 'ol' | null = null;

  const flushTable = () => {
    if (tableLines.length === 0) return;
    const rows = tableLines.filter((l) => !l.match(/^\|[\s:-|]+\|$/));
    if (rows.length === 0) { inTable = false; tableLines = []; return; }
    const [header, ...body] = rows;
    const parseRow = (r: string) => r.split('|').slice(1, -1).map((c) => c.trim());
    const headers = parseRow(header);
    out.push('<div class="table-container"><table>');
    out.push('<thead><tr>' + headers.map((h) => `<th>${inlineMarkdown(h)}</th>`).join('') + '</tr></thead>');
    out.push('<tbody>');
    body.forEach((row) => {
      out.push('<tr>' + parseRow(row).map((c) => `<td>${inlineMarkdown(c)}</td>`).join('') + '</tr>');
    });
    out.push('</tbody></table></div>');
    inTable = false;
    tableLines = [];
  };

  const flushList = () => {
    if (inList && listType) {
      out.push(`</${listType}>`);
      inList = false;
      listType = null;
    }
  };

  // Split lines that contain inline headings (e.g., "some text ### Heading")
  const splitLines: string[] = [];
  for (const rawLine of lines) {
    const parts = rawLine.split(/(?=\s#{2,6}\s)/);
    splitLines.push(...parts);
  }

  for (const rawLine of splitLines) {
    const line = rawLine.trim();
    if (line.startsWith('|')) {
      flushList();
      inTable = true;
      tableLines.push(line);
      continue;
    }
    if (inTable) flushTable();

    if (line.startsWith('### ')) {
      flushList();
      out.push(`<h3>${escapeHtml(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      flushList();
      out.push(`<h2>${escapeHtml(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      flushList();
      out.push(`<h1>${escapeHtml(line.slice(2))}</h1>`);
    } else if (line.startsWith('> ')) {
      flushList();
      out.push(`<blockquote>${inlineMarkdown(line.slice(2))}</blockquote>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList || listType !== 'ul') {
        flushList();
        out.push('<ul>');
        inList = true;
        listType = 'ul';
      }
      out.push(`<li>${inlineMarkdown(line.slice(2))}</li>`);
    } else if (/^\d+\.\s+/.test(line)) {
      if (!inList || listType !== 'ol') {
        flushList();
        out.push('<ol>');
        inList = true;
        listType = 'ol';
      }
      const itemText = line.replace(/^\d+\.\s+/, '');
      out.push(`<li>${inlineMarkdown(itemText)}</li>`);
    } else if (line === '') {
      flushList();
    } else {
      flushList();
      const cleaned = line.replace(/\s*###\s*/g, ' ').replace(/\s*##\s*/g, ' ');
      out.push(`<p>${inlineMarkdown(cleaned)}</p>`);
    }
  }
  if (inTable) flushTable();
  flushList();
  return out.join('\n');
}

function isBuildingWideRevocationEvent(meta: Record<string, unknown>): boolean {
  return meta.scope !== 'thread' && meta.scope !== 'recipient_approval';
}

interface BrokerInfo {
  displayName: string;
  representativeName: string;
  company: string;
  officeAddress: string;
  phone: string;
  licenseNumber: string;
  specialty: string;
}

function buildHtmlExport({
  buildingId,
  title,
  content,
  building,
  brokerInfo,
  generatedAt,
  qrDataUri,
}: {
  buildingId: string;
  title: string;
  content: any;
  building: any;
  brokerInfo: BrokerInfo;
  generatedAt: string;
  qrDataUri?: string;
}): string {
  const sections = (content?.sections ?? []) as Array<any>;
  const heroCard = content?.heroCard || {};
  const rawPhotoList = (
    Array.isArray(content?.photos_v2) && content.photos_v2.length > 0
      ? content.photos_v2
      : Array.isArray(content?.photos) && content.photos.length > 0
      ? content.photos
      : Array.isArray(content?.photo_urls) && content.photo_urls.length > 0
      ? content.photo_urls
      : Array.isArray(content?.photoUrls)
      ? content.photoUrls
      : []
  ) as Array<any>;
  const photoUrls = rawPhotoList
    .filter((p) => p && (typeof p === 'string' || (p.excluded !== true && typeof p.url === 'string')))
    .map((p) => (typeof p === 'string' ? p : String(p.url)))
    .filter(Boolean)
    .slice(0, 4);
  const ancillaryIncomes = content?.ancillaryIncomes;
  const incomeScenarios = content?.incomeScenarios;

  const getConfidenceBadge = (confidence?: string, sectionType?: string, markdown?: string) => {
    if (sectionType === 'next_steps' || sectionType === 'disclaimer') return '';
    // 결손 내용(확인 필요, 미확정, 확보되지 않 등)이 포함된 섹션에는 '확인됨' 뱃지를 붙이지 않는다 (QA-BADGE-01 해소)
    const hasDefects = markdown && /(?:확인\s*필요|미확정|확보되지\s*않|대지지분\s*확인|산출\s*불가|미정|0\s*㎡)/.test(markdown);
    if (confidence === 'confirmed' && !hasDefects) return '✅ 공부확인';
    if (confidence === 'confirmed' && hasDefects) return '⚠️ 일부확인';
    if (confidence === 'inferred') return '⚙️ AI추정';
    if (confidence === 'needs_check') return '⚠️ 확인필요';
    return '';
  };

  const getGradeColor = (grade: string) => {
    if (grade.includes('A')) return '#059669';
    if (grade.includes('B')) return '#2563eb';
    if (grade.includes('C')) return '#d97706';
    if (grade.includes('D')) return '#dc2626';
    return '#2563eb';
  };

  const disclosurePolicy = extractImDisclosurePolicyFromBody(content);
  const denyTokens = buildDisclosureDenyTokens({
    docBody: content,
    building,
    title,
    broker: {
      office_address: brokerInfo.officeAddress,
      phone: brokerInfo.phone,
      company_name: brokerInfo.company,
      display_name: brokerInfo.displayName,
      representative_name: brokerInfo.representativeName,
      registration_no: brokerInfo.licenseNumber,
    },
    policy: disclosurePolicy,
  });
  const maskProse = (s: string): string => {
    let out = sanitizeTextWithDisclosurePolicy(
      maskImAddressInProse(s, disclosurePolicy),
      'prose',
      disclosurePolicy,
      denyTokens,
    );
    if (disclosurePolicy.hideTenantNames && denyTokens.tenantNameTokens.length > 0) {
      for (const tName of denyTokens.tenantNameTokens) {
        if (tName.length >= 2 && out.includes(tName)) {
          out = out.split(tName).join('임차업종');
        }
      }
    }
    return out;
  };
  const maskAddr = (s: string): string =>
    sanitizeTextWithDisclosurePolicy(
      maskImAddressToDong(s, disclosurePolicy),
      'address',
      disclosurePolicy,
      denyTokens,
    );
  const safeTitle =
    sanitizeTextWithDisclosurePolicy(title, 'title', disclosurePolicy, denyTokens) ||
    maskAddr(String(content?.ssot_summary?.address || building?.area_signal || '')) ||
    '투자설명서';

  const ssot = (content?.ssot_summary && typeof content.ssot_summary === 'object' ? content.ssot_summary : {}) as Record<string, any>;
  const askManwon = Number(ssot.asking_price_manwon ?? content?.asking_price_manwon ?? 0);
  const formattedSsotAsk =
    Number.isFinite(askManwon) && askManwon > 0 ? formatManwonKoConstitution(askManwon) : '';
  const archetype = heroCard.assetType || ssot.main_purpose || ssot.main_usage || building?.asset_type || '상업용 빌딩';
  const region = maskAddr(String(heroCard.areaSignal || ssot.area_signal || building?.area_signal || '핵심 권역'));
  const askingPrice = heroCard.askingPriceDisplay || formattedSsotAsk || building?.price_band || '별도문의';
  const grossYieldVal = Number(ssot.gross_yield_pct ?? heroCard.grossYieldPct ?? 0);
  const capRateVal = Number(ssot.cap_rate_pct ?? heroCard.capRateBase ?? content?.financials?.capRate?.base ?? content?.financials?.capRate ?? 0);
  const capRate =
    grossYieldVal > 0
      ? `실투자 수익률 ${grossYieldVal.toFixed(2)}%`
      : capRateVal > 0
      ? `실투자 수익률 ${capRateVal.toFixed(2)}%`
      : '산출 대기';
  const hasExplicitTotalDep =
    ssot.total_deposit_manwon !== undefined &&
    ssot.total_deposit_manwon !== null &&
    ssot.total_deposit_manwon !== '' &&
    Number.isFinite(Number(ssot.total_deposit_manwon));
  const totalDepositDisplay = !hasExplicitTotalDep
    ? '미확인'
    : Number(ssot.total_deposit_manwon) === 0
    ? '0원'
    : formatManwonKoConstitution(Number(ssot.total_deposit_manwon));
  const area = heroCard.grossAreaPyeong ? `${heroCard.grossAreaPyeong}평` : (heroCard.areaPyeong ? `${heroCard.areaPyeong}평` : (ssot.total_gross_area_sqm ? `${ssot.total_gross_area_sqm}㎡` : '-'));
  const vacancy = heroCard.vacancy || ssot.vacancy_signal || (ssot.vacancy_pct != null ? `${ssot.vacancy_pct}%` : (content?.financials?.vacancyPct != null ? `${content.financials.vacancyPct}%` : '-'));
  const grade = heroCard.grade || content?.readiness_grade || 'A등급';

  const hiddenSectionSet = new Set<string>(
    [
      ...(Array.isArray(content?.hidden_sections) ? content.hidden_sections : []),
      ...(Array.isArray(content?.hiddenSections) ? content.hiddenSections : []),
    ].map((k: unknown) => String(k))
  );
  const isProExport = content?.tier === 'pro';
  const docDataGrade = String(content?.dataGrade || '');

  const sectionHtml = sections
    .filter((s) => {
      if (!s) return false;
      const keys = [s.section_type, s.sectionId, s.id].filter(Boolean).map(String);
      if (keys.some((k) => hiddenSectionSet.has(k))) return false;
      if (s.locked === true) return false;
      if (!isProExport && s.min_tier === 'premium') return false;
      if (s.min_tier === 'grade_a' && (docDataGrade === 'B' || docDataGrade === 'C')) return false;
      return true;
    })
    .map(
      (s) => {
        const rawMdText = s.markdown || s.content || s.narrative || '';
        const mdText = maskProse(String(rawMdText));
        const badgeText = getConfidenceBadge(s.confidence, s.section_type, mdText);
        const confBadge = badgeText ? `<span class="confidence-badge">${badgeText}</span>` : '';
        const rawBoundary = s.boundary_note || s.confidence_note;
        const boundaryNote = rawBoundary ? `<div class="boundary-note">ℹ️ ${escapeHtml(maskProse(String(rawBoundary)))}</div>` : '';
        return `<section class="im-section">
  <div class="section-header">
    <h2>${escapeHtml(maskProse(String(s.title || '')))} ${confBadge}</h2>
  </div>
  <div class="section-content">${markdownToHtml(mdText)}</div>
  ${boundaryNote}
</section>`;
      }
    )
    .join('\n');

  let photosHtml = '';
  if (photoUrls.length > 0) {
    photosHtml = `
      <div class="photo-gallery">
        ${photoUrls.map((url: string) => `<img src="${escapeHtml(url)}" alt="현장 사진" />`).join('\n        ')}
      </div>
    `;
  }

  let ancillaryHtml = '';
  if (ancillaryIncomes && Array.isArray(ancillaryIncomes) && ancillaryIncomes.length > 0) {
    ancillaryHtml = `
      <section class="im-section">
        <div class="section-header"><h2>부가 수익 구조</h2></div>
        <div class="section-content">
          <div class="table-container">
            <table>
              <thead><tr><th>항목</th><th>연간 금액</th><th>비고</th></tr></thead>
              <tbody>
                ${ancillaryIncomes.map((item: any) => `
                  <tr>
                    <td>${escapeHtml(maskProse(String(item.label || item.type || '')))}</td>
                    <td>${item.annualAmountKrw ? item.annualAmountKrw.toLocaleString() + '원' : '-'}</td>
                    <td>${escapeHtml(maskProse(String(item.note || '')))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;
  }

  let scenariosHtml = '';
  if (incomeScenarios && Array.isArray(incomeScenarios) && incomeScenarios.length > 0) {
    scenariosHtml = `
      <section class="im-section">
        <div class="section-header"><h2>수익 시나리오 분석</h2></div>
        <div class="section-content">
          <div class="table-container">
            <table>
              <thead><tr><th>시나리오</th><th>예상 수익률</th><th>설명</th></tr></thead>
              <tbody>
                ${incomeScenarios.map((sc: any) => `
                  <tr>
                    <td>${escapeHtml(maskProse(String(sc.name || '')))}</td>
                    <td>${sc.yieldPct ? sc.yieldPct + '%' : '-'}</td>
                    <td>${escapeHtml(maskProse(String(sc.description || '')))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;
  }

  const brokerMetaParts = [
    brokerInfo.company,
    brokerInfo.representativeName ? `대표자: ${brokerInfo.representativeName}` : '',
    brokerInfo.officeAddress,
    brokerInfo.phone,
    brokerInfo.licenseNumber,
    brokerInfo.specialty
  ].filter(Boolean);

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(safeTitle)} — CREDEAL 투자설명서</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Pretendard:wght@400;500;600;700;800;900&family=Noto+Sans+KR:wght@400;500;700;900&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Pretendard', 'Noto Sans KR', -apple-system, sans-serif;
      background: #f8fafc;
      color: #1e293b;
      font-size: 10pt;
      line-height: 1.6;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page {
      max-width: 210mm;
      margin: 0 auto;
      padding: 16mm 14mm;
      background: #fff;
      box-shadow: 0 4px 20px rgba(0,0,0,0.05);
    }
    .brand-header {
      font-size: 11pt;
      font-weight: 800;
      color: #059669;
      letter-spacing: 0.05em;
      margin-bottom: 8px;
    }
    .header {
      border-bottom: 2px solid #059669;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    .header h1 {
      font-size: 20pt;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.3;
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .data-grade-badge, .archetype-badge {
      font-size: 9.5pt;
      padding: 3px 8px;
      border-radius: 6px;
      font-weight: 700;
    }
    .data-grade-badge {
      background: #ecfdf5;
      color: ${getGradeColor(grade)};
      border: 1px solid currentColor;
    }
    .archetype-badge {
      background: #0f172a;
      color: #fff;
    }
    .header .meta {
      color: #64748b;
      font-size: 8.5pt;
      display: flex;
      gap: 12px;
    }
    
    .hero-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-left: 4px solid #059669;
      border-radius: 10px;
      padding: 14px 16px;
      margin-bottom: 24px;
    }
    .hero-badge {
      font-size: 11pt;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .hero-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
    }
    .hero-grid .metric {
      background: #fff;
      border: 1px solid #e2e8f0;
      padding: 10px 8px;
      border-radius: 8px;
      text-align: center;
    }
    .hero-grid .metric .label {
      display: block;
      font-size: 8pt;
      color: #64748b;
      margin-bottom: 2px;
    }
    .hero-grid .metric .value {
      display: block;
      font-size: 12pt;
      font-weight: 800;
      color: #0f172a;
    }
    
    .photo-gallery {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
      margin-bottom: 24px;
      page-break-inside: avoid;
    }
    .photo-gallery img {
      width: 100%;
      height: 160px;
      object-fit: cover;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
    }
    
    .im-section {
      margin-bottom: 24px;
      page-break-inside: avoid;
    }
    .im-section .section-header {
      margin-bottom: 10px;
      page-break-after: avoid;
    }
    .im-section h2 {
      font-size: 13pt;
      font-weight: 800;
      color: #0f172a;
      border-left: 3px solid #059669;
      padding-left: 8px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .confidence-badge {
      font-size: 8.5pt;
      font-weight: 600;
      background: #f1f5f9;
      color: #475569;
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid #cbd5e1;
    }
    .boundary-note {
      font-size: 8pt;
      color: #94a3b8;
      font-style: italic;
      margin-top: 8px;
    }
    
    .section-content {
      font-size: 9.5pt;
      color: #334155;
    }
    .section-content p {
      margin-bottom: 8px;
      line-height: 1.6;
    }
    .section-content h3 {
      font-size: 10.5pt;
      font-weight: 700;
      color: #0f172a;
      margin: 12px 0 6px;
      page-break-after: avoid;
    }
    .table-container {
      margin: 12px 0;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      overflow: hidden;
    }
    .section-content table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9pt;
    }
    .section-content th {
      text-align: left;
      padding: 8px 10px;
      background: #f8fafc;
      border-bottom: 1px solid #cbd5e1;
      font-weight: 700;
      color: #334155;
    }
    .section-content td {
      padding: 7px 10px;
      border-bottom: 1px solid #f1f5f9;
      color: #334155;
    }
    .section-content tr:last-child td {
      border-bottom: none;
    }
    .section-content tr:nth-child(even) td {
      background: #fafafa;
    }
    .section-content strong {
      font-weight: 700;
      color: #0f172a;
    }
    .section-content blockquote {
      border-left: 3px solid #059669;
      padding: 8px 12px;
      background: #f0fdf4;
      margin: 10px 0;
      font-size: 8.5pt;
      color: #166534;
      border-radius: 0 6px 6px 0;
    }
    .section-content ul, .section-content ol {
      padding-left: 18px;
      margin: 8px 0;
    }
    .section-content li {
      margin-bottom: 4px;
      line-height: 1.5;
    }
    
    .footer {
      margin-top: 32px;
      padding-top: 18px;
      border-top: 1px solid #e2e8f0;
      font-size: 8pt;
      color: #64748b;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      page-break-inside: avoid;
    }
    .broker-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-left: 4px solid #059669;
      padding: 12px 14px;
      border-radius: 8px;
      margin-bottom: 12px;
    }
    .broker-card .broker-title {
      font-size: 7.5pt;
      font-weight: 700;
      color: #059669;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 2px;
    }
    .broker-card strong {
      display: block;
      font-size: 11pt;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .broker-card .broker-meta {
      font-size: 8.5pt;
      color: #475569;
    }
    
    .qr-section {
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      margin-left: 16px;
    }
    .qr-section img {
      width: 72px;
      height: 72px;
      border-radius: 6px;
      border: 1px solid #e2e8f0;
    }
    .qr-section span {
      font-size: 7.5pt;
      font-weight: 700;
      color: #0f172a;
    }
    
    .no-print {
      display: block;
      background: #059669;
      color: #fff;
      font-weight: 800;
      padding: 12px 20px;
      text-align: center;
      cursor: pointer;
      border: none;
      font-size: 11pt;
      width: 100%;
      margin-bottom: 20px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(5,150,105,0.25);
      transition: all 0.15s ease;
    }
    .no-print:hover {
      background: #047857;
    }
    
    @media print {
      @page {
        size: A4 portrait;
        margin: 0;
      }
      .no-print { display: none !important; }
      body {
        font-size: 9.5pt;
        background: #fff;
      }
      .page {
        padding: 12mm 10mm;
        max-width: none;
        box-shadow: none;
      }
      .im-section {
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .table-container {
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .footer {
        page-break-inside: avoid;
        break-inside: avoid;
      }
    }
  </style>
</head>
<body>
<div class="page">
  <button class="no-print" onclick="window.print()">🖨️ PDF 다운로드 / 인쇄하기</button>
  <div class="header">
    <div class="brand-header">CREDEAL Mobile IM</div>
    <h1>
      ${escapeHtml(safeTitle)}
      <span class="data-grade-badge">${escapeHtml(grade)}</span>
      <span class="archetype-badge">${escapeHtml(archetype)}</span>
    </h1>
    <div class="meta">
      <span>CREDEAL 모바일 투자설명서</span>
      <span>작성일: ${new Date(generatedAt).toLocaleDateString('ko-KR')}</span>
      <span>대외비 (Confidential)</span>
    </div>
  </div>
  
  <div class="hero-card">
    <div class="hero-badge">${escapeHtml(archetype)} · ${escapeHtml(region)}</div>
    <div class="hero-grid">
      <div class="metric"><span class="label">매매 희망가</span><span class="value">${escapeHtml(askingPrice)}</span></div>
      <div class="metric"><span class="label">실투자 수익률</span><span class="value">${escapeHtml(capRate)}</span></div>
      <div class="metric"><span class="label">임대보증금</span><span class="value">${escapeHtml(totalDepositDisplay)}</span></div>
      <div class="metric"><span class="label">연면적 · 공실</span><span class="value">${escapeHtml(`${area} · ${vacancy}`)}</span></div>
    </div>
  </div>

  ${photosHtml}

  ${sectionHtml}
  
  ${ancillaryHtml}
  
  ${scenariosHtml}

  <div class="footer">
    <div style="flex: 1;">
      <div class="broker-card">
        <div class="broker-title">담당 공인중개사</div>
        <strong>${escapeHtml(brokerInfo.displayName || brokerInfo.representativeName || '담당 공인중개사')}</strong>
        ${brokerMetaParts.length > 0 ? `<div class="broker-meta">
          ${brokerMetaParts.map(escapeHtml).join(' &nbsp;·&nbsp; ')}
        </div>` : ''}
      </div>
      <p>본 문서는 공공데이터 및 입력 정보를 바탕으로 생성된 투자설명서입니다. 실제 거래 전 독립적인 법률·세무·기술 실사를 권장합니다.</p>
      <p style="margin-top:6px; color:#94a3b8;">Generated by CREDEAL Mobile IM · All rights reserved.</p>
    </div>
    <div class="qr-section">
      ${qrDataUri
        ? `<img src="${qrDataUri}" alt="QR Code" />`
        : `<span style="font-size:14px;color:#475569;text-align:center;">모바일 뷰어 QR 준비 중</span>`}
      <span>모바일 뷰어 열기</span>
    </div>
  </div>
</div>
</body>
</html>`;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ buildingId: string }> }
) {
  const { buildingId } = await params;
  const { searchParams } = new URL(req.url);

  if (searchParams.get('format') === 'pptx') {
    const pptxUrl = new URL(`/api/public/im-lite/${buildingId}/pptx`, req.url);
    searchParams.forEach((value, key) => {
      if (key !== 'format') pptxUrl.searchParams.set(key, value);
    });
    return NextResponse.redirect(pptxUrl);
  }

  const docId = searchParams.get('doc_id') || searchParams.get('docId');
  const token = searchParams.get('token')?.trim() || null;

  // WP-7.3D P2-1: the HTML export renders the full IM (QR, sections) — rate limit it like the
  // PPTX export so it cannot be scraped/amplified. Keyed by client IP (60/h; dev 1000/h).
  const clientIp =
    (req.headers.get('x-forwarded-for') || '').split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    'unknown';
  const exportLimit = process.env.NODE_ENV === 'development' ? 1000 : 60;
  const exportAllowed = await checkRateLimit(clientIp, 'im_lite_export_html', exportLimit, 3600 * 1000);
  if (!exportAllowed) {
    return NextResponse.json(
      {
        ok: false,
        code: 'RATE_LIMITED',
        error: '내보내기 요청이 일시적으로 많습니다. 잠시 후 다시 시도해 주세요.',
      },
      { status: 429, headers: { 'Retry-After': '60' } }
    );
  }

  if (isDemoSeedDisabledForProd(buildingId)) {
    return NextResponse.json({ error: 'Building not found' }, { status: 404 });
  }

  if (token) {
    const tokenCheck = await verifyShareLinkToken({ token, buildingId });
    if (!tokenCheck.valid) {
      if (tokenCheck.reason === 'lookup_failed') {
        return buildGovernanceUnavailableResponse();
      }
      return buildLinkRevokedResponse(403);
    }
  }

  const memoryFallbackAllowed = allowDealPublicMemoryFallback();
  const supabase = createServiceClient();

  let viewer: any = null;
  try {
    viewer = await getServerViewer();
  } catch {
    viewer = null;
  }

  if (!token && !viewer && !isAllowedPublicDemoIm(buildingId)) {
    return buildShareTokenRequiredResponse();
  }

  const wsGuard = await resolveWorkspaceImGuard(supabase, buildingId);
  if (wsGuard.governanceUnavailable) {
    return buildGovernanceUnavailableResponse();
  }
  if (wsGuard.isDeleted) {
    return NextResponse.json({ error: 'IM document has been deleted' }, { status: 404 });
  }
  if (Boolean(wsGuard.isRevoked || wsGuard.itemRevoked) && !isOwnerOrAdmin(viewer, wsGuard.ownerId)) {
    return buildLinkRevokedResponse(403);
  }
  if (wsGuard.isDraft && !wsGuard.snapshot && !isOwnerOrAdmin(viewer, wsGuard.ownerId)) {
    return NextResponse.json({ error: 'No IM document found for this building' }, { status: 404 });
  }

  let dbRevoked: boolean | undefined;
  let dbRevokeTime = 0;
  try {
    const safeBld = /^[A-Za-z0-9_.:-]+$/.test(buildingId) ? buildingId : '';
    const isBldUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeBld);
    let govQ: any = supabase
      .from('activity_events')
      .select('event_type, entity_id, building_id, metadata, created_at')
      .in('event_type', ['link_revoked', 'link_restored']);
    if (safeBld) {
      if (typeof govQ?.or === 'function') {
        govQ = govQ.or(
          isBldUuid
            ? `building_id.eq.${safeBld},entity_id.eq.${safeBld},metadata->>building_id.eq.${safeBld}`
            : `building_id.eq.${safeBld},metadata->>building_id.eq.${safeBld}`,
        );
      } else if (typeof govQ?.eq === 'function') {
        govQ = govQ.eq('building_id', safeBld);
      }
    }
    let govRes = await govQ.order('created_at', { ascending: false }).limit(50);
    if (
      govRes?.error &&
      (String(govRes.error.code || '') === '42703' ||
        String(govRes.error.code || '') === 'PGRST204' ||
        /column .* does not exist/i.test(String(govRes.error.message || '')))
    ) {
      let fbQ: any = supabase
        .from('activity_events')
        .select('event_type, entity_id, metadata, created_at')
        .in('event_type', ['link_revoked', 'link_restored']);
      if (safeBld && typeof fbQ?.or === 'function') {
        fbQ = fbQ.or(
          isBldUuid
            ? `entity_id.eq.${safeBld},metadata->>building_id.eq.${safeBld}`
            : `metadata->>building_id.eq.${safeBld}`,
        );
      }
      govRes = await fbQ.order('created_at', { ascending: false }).limit(50);
    }
    if (govRes?.error && !isPreCutoverSchemaError(govRes.error)) {
      return buildGovernanceUnavailableResponse();
    }
    const govEvents = govRes?.data;
    if (Array.isArray(govEvents)) {
      for (const row of govEvents) {
        const meta = (row?.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, any>;
        const evBldId = String(row?.building_id || meta.building_id || row?.entity_id || '').trim();
        if (evBldId !== buildingId) continue;
        if (!isBuildingWideRevocationEvent(meta)) continue;
        if (row.event_type === 'link_revoked') {
          dbRevoked = true;
          dbRevokeTime = Date.parse(String(meta.revoked_at || row.created_at || '')) || 0;
          break;
        }
        if (row.event_type === 'link_restored') {
          dbRevoked = false;
          dbRevokeTime = Date.parse(String(meta.restored_at || row.created_at || '')) || 0;
          break;
        }
      }
    }
  } catch (govEx) {
    if (!isPreCutoverSchemaError(govEx)) {
      return buildGovernanceUnavailableResponse();
    }
  }

  const inboxRevokedEntry = memoryFallbackAllowed
    ? getInboxState().revokedBuildings?.[buildingId]
    : undefined;
  const localRevoked = memoryFallbackAllowed
    ? Boolean(inboxRevokedEntry?.revoked || isBuildingShareLinkRevoked(buildingId))
    : false;
  const localRevokeTime = inboxRevokedEntry?.revokedAt ? Date.parse(inboxRevokedEntry.revokedAt) || 0 : 0;
  const isRevokedByLink =
    typeof dbRevoked === 'boolean' && (!localRevokeTime || dbRevokeTime >= localRevokeTime)
      ? dbRevoked
      : localRevoked || dbRevoked === true;

  if (isRevokedByLink) {
    return buildLinkRevokedResponse(403);
  }

  let building: any = null;
  if (isUuid(buildingId)) {
    const { data: bRow } = await supabase
      .from('building_ssot_lite')
      .select('owner_id, area_signal, asset_type, price_band')
      .eq('id', buildingId)
      .maybeSingle();
    building = bRow;
  }
  const buildingOwnerId: string | null = building?.owner_id ?? wsGuard.ownerId ?? null;

  let dbDoc: any = null;
  if (isUuid(buildingId)) {
    if (docId && isUuid(docId)) {
      const { data } = await supabase
        .from('document_objects')
        .select('id, title, body, created_at, updated_at, owner_id, document_type, status')
        .eq('id', docId)
        .eq('building_id', buildingId)
        .maybeSingle();
      if (data && (isImDocStatusPublic(data.status) || isOwnerOrAdmin(viewer, buildingOwnerId, data.owner_id))) {
        dbDoc = data;
      }
    }
    if (!dbDoc && !docId) {
      const privileged = isOwnerOrAdmin(viewer, buildingOwnerId);
      let latestQuery = supabase
        .from('document_objects')
        .select('id, title, body, created_at, updated_at, owner_id, document_type, status')
        .eq('building_id', buildingId)
        .in('document_type', ['mobile_im', 'im_lite', 'im_lite_draft']);
      latestQuery = privileged
        ? latestQuery.not('status', 'in', `(${NON_PUBLIC_DOCUMENT_STATUSES.join(',')})`)
        : latestQuery.in('status', [...PUBLIC_IM_DOC_STATUSES]);
      const { data } = await latestQuery
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      dbDoc = data ?? null;
    }
  }

  const isPrivilegedForExport = isOwnerOrAdmin(
    viewer,
    buildingOwnerId,
    dbDoc?.owner_id ?? wsGuard.ownerId
  );
  const quickRec = memoryFallbackAllowed
    ? await resolveOrSynthesizeQuickImRecord(buildingId, supabase, docId || undefined, {
        publishedOnly: !isPrivilegedForExport,
      })
    : null;
  const wsActivePayload =
    wsGuard.snapshot ||
    (wsGuard.item?.draftPayload && isPrivilegedForExport
      ? wsGuard.item.draftPayload
      : null);
  const wsDocBody =
    wsActivePayload && typeof wsActivePayload === 'object'
      ? (wsActivePayload.fullDocBody || (Array.isArray(wsActivePayload.sections) ? wsActivePayload : null))
      : null;

  let doc: any = null;
  if (dbDoc && quickRec?.fullDocBody) {
    const dbTime = Date.parse(dbDoc.updated_at || dbDoc.created_at || '') || 0;
    const qrTime = Date.parse(quickRec.updatedAt || quickRec.createdAt || '') || 0;
    const qrIsDraft =
      (quickRec as any).status === 'draft' || (quickRec as any).hasUnpublishedEdits === true;
    if (qrTime > dbTime && (isPrivilegedForExport || !qrIsDraft)) {
      doc = {
        id: quickRec.documentId,
        title: quickRec.buildingName,
        body: quickRec.fullDocBody,
        created_at: quickRec.updatedAt || quickRec.createdAt,
        owner_id: quickRec.ownerId ?? dbDoc.owner_id ?? null,
        document_type: 'im_lite',
      };
    } else {
      doc = dbDoc;
    }
  } else if (dbDoc) {
    doc = dbDoc;
  } else if (quickRec?.fullDocBody) {
    doc = {
      id: quickRec.documentId,
      title: quickRec.buildingName,
      body: quickRec.fullDocBody,
      created_at: quickRec.updatedAt || quickRec.createdAt,
      owner_id: quickRec.ownerId ?? null,
      document_type: 'im_lite',
    };
  } else if (wsDocBody && wsGuard.item) {
    doc = {
      id: wsGuard.item.id,
      title: wsGuard.item.title,
      body: wsDocBody,
      created_at: wsGuard.item.updatedAt,
      owner_id: wsGuard.item.ownerId,
      document_type: 'im_lite',
    };
  }

  if (!doc) {
    return NextResponse.json({ error: docId ? 'Document not found' : 'No IM document found for this building' }, { status: 404 });
  }

  if (doc.body?.is_revoked === true || quickRec?.isRevoked === true) {
    return buildLinkRevokedResponse(403);
  }

  if (doc.document_type === 'blind_teaser' || !doc.body || !Array.isArray((doc.body as any).sections)) {
    return NextResponse.json({ error: 'Invalid document type or corrupted IM' }, { status: 400 });
  }

  const ownerId = building?.owner_id || doc.owner_id || wsGuard.ownerId;
  const isDemoAllowed = isAllowedPublicDemoIm(buildingId) && !wsGuard.item;
  if (!isOwnerOrAdmin(viewer, ownerId) && !isDemoAllowed && !token) {
    return buildShareTokenRequiredResponse();
  }

  const docBroker = (doc.body?.broker_contact || doc.body?.basicImDocument?.facts?.brokerOffice || {}) as Record<string, any>;
  const brokerInfo: BrokerInfo = {
    displayName:
      quickRec?.brokerProfile?.displayName ||
      docBroker.brokerName ||
      docBroker.name ||
      '담당 공인중개사',
    representativeName: String(
      (quickRec?.brokerProfile as Record<string, any> | undefined)?.representativeName ||
        (quickRec?.brokerProfile as Record<string, any> | undefined)?.representative_name ||
        docBroker.representativeName ||
        docBroker.representative_name ||
        docBroker.representative ||
        ''
    ).trim(),
    company:
      quickRec?.brokerProfile?.company ||
      docBroker.brokerageName ||
      docBroker.company ||
      '',
    officeAddress:
      String(
        (quickRec?.brokerProfile as Record<string, any> | undefined)?.officeAddress ||
          docBroker.officeAddress ||
          docBroker.office_address ||
          docBroker.address ||
          ''
      ).trim(),
    phone:
      quickRec?.brokerProfile?.phone ||
      docBroker.brokerPhone ||
      docBroker.phone ||
      '',
    licenseNumber: quickRec?.brokerProfile?.registrationNo
      ? `등록번호: ${quickRec.brokerProfile.registrationNo}`
      : docBroker.registrationNo || docBroker.registration_no || docBroker.office_reg_number
      ? `등록번호: ${docBroker.registrationNo || docBroker.registration_no || docBroker.office_reg_number}`
      : '',
    specialty: '',
  };

  if (ownerId && isUuid(ownerId)) {
    const profRes = await supabase
      .from('profiles')
      .select('display_name, company, phone')
      .eq('id', ownerId)
      .maybeSingle();

    let brokerProfData: any = null;
    try {
      const bpRes = await supabase
        .from('broker_profiles')
        .select('license_number, office_reg_number, office_address, representative_name, specialty_assets, specialty_regions')
        .eq('user_id', ownerId)
        .maybeSingle();
      if (!bpRes.error) {
        brokerProfData = bpRes.data;
      } else {
        const bpFallback = await supabase
          .from('broker_profiles')
          .select('license_number, office_reg_number, specialty_assets, specialty_regions')
          .eq('user_id', ownerId)
          .maybeSingle();
        brokerProfData = bpFallback.data;
      }
    } catch {
      brokerProfData = null;
    }

    if (profRes.data?.display_name && profRes.data.display_name !== '.') {
      brokerInfo.displayName = profRes.data.display_name;
    }
    if (brokerProfData?.representative_name) {
      brokerInfo.representativeName = String(brokerProfData.representative_name).trim();
    }
    if (profRes.data?.company) brokerInfo.company = profRes.data.company;
    if (profRes.data?.phone) brokerInfo.phone = profRes.data.phone;
    if (brokerProfData?.office_address) {
      brokerInfo.officeAddress = brokerProfData.office_address;
    }
    // 등록번호는 중개사무소 개설등록번호(office_reg_number)만 사용 (license_number 혼용 금지)
    if (brokerProfData?.office_reg_number) {
      brokerInfo.licenseNumber = `등록번호: ${brokerProfData.office_reg_number}`;
    }
    if (
      brokerProfData?.specialty_assets &&
      Array.isArray(brokerProfData.specialty_assets) &&
      brokerProfData.specialty_assets.length > 0
    ) {
      brokerInfo.specialty = `전문: ${brokerProfData.specialty_assets.join(', ')}`;
    }
  }

  let qrDataUri: string | undefined;
  try {
    let qrToken = token;
    if (!qrToken && isPrivilegedForExport) {
      try {
        const issued = await createShareLinkToken({
          buildingId,
          brokerId:
            buildingOwnerId ?? dbDoc?.owner_id ?? wsGuard.ownerId ?? viewer?.userId ?? null,
        });
        const minted = typeof issued === 'string' ? issued : issued?.token;
        if (minted) qrToken = minted;
      } catch {
        qrToken = null;
      }
    }
    const reqOrigin = req.nextUrl?.origin;
    const siteUrl =
      reqOrigin && !/localhost|127\.0\.0\.1/i.test(reqOrigin)
        ? reqOrigin.replace(/\/+$/, '')
        : getCanonicalSiteUrl();
    const viewerUrl = qrToken
      ? `${siteUrl}/im-lite/${encodeURIComponent(buildingId)}?token=${encodeURIComponent(qrToken)}`
      : `${siteUrl}/im-lite/${encodeURIComponent(buildingId)}`;
    qrDataUri = await QRCode.toDataURL(viewerUrl, { width: 120, margin: 1 });
  } catch {
    qrDataUri = undefined;
  }

  const content = doc.body as any;
  const formatParam = searchParams.get('format');
  const autoprint = searchParams.get('autoprint') === '1';

  const exportPolicy = extractImDisclosurePolicyFromBody(content);
  let exportDenyTokens = buildDisclosureDenyTokens({
    docBody: content,
    building,
    title: doc.title,
    broker: {
      office_address: brokerInfo.officeAddress,
      phone: brokerInfo.phone,
      company_name: brokerInfo.company,
      display_name: brokerInfo.displayName,
      representative_name: brokerInfo.representativeName,
      registration_no: brokerInfo.licenseNumber,
    },
    policy: exportPolicy,
  });

  const serializedExportDoc = JSON.stringify({ title: doc.title, body: content });
  const exportRawCanaryHits = serializedExportDoc.match(
    /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi,
  );
  if (exportRawCanaryHits && exportRawCanaryHits.length > 0) {
    const markerCount = new Set(exportRawCanaryHits.map((m) => m.toUpperCase())).size;
    log.warn({ code: 'EXPORT_CANARY_BLOCKED', phase: 'raw', markerCount }, '[public/im-lite/export] 422');
    return NextResponse.json(
      {
        ok: false,
        gateOutcome: '수정 필요',
        code: 'EXPORT_LEAK_DETECTED',
        errorCode: 'EXPORT_LEAK_DETECTED',
        markers: Array.from(new Set(exportRawCanaryHits.map((m) => m.toUpperCase()))),
        error: '비공개 식별 표식이 포함된 내보내기는 차단되었습니다.',
      },
      { status: 422 },
    );
  }

  let html: string | null = null;
  if (formatParam === 'slides') {
    const { resolveImLiteRenderRequest } = await import('@/lib/im-lite/resolve-im-pptx-input');
    const resolved = await resolveImLiteRenderRequest(req, buildingId, {
      rateLimitBucket: 'public_im_pdf',
      labelKo: '슬라이드 미리보기',
    });
    if (!resolved.ok) {
      return resolved.response;
    }
    exportDenyTokens = resolved.disclosureDenyTokens;
    try {
      const { MobileImPptxRenderer, resolveDeckVisualAssetsForPdf } = await import(
        '@/domain/building/mobile-im/pptx/pptx-renderer'
      );
      const { renderPreparedDeckToVectorHtml } = await import(
        '@/domain/building/mobile-im/pdf/basic-im-vector-html'
      );
      const deck = await new MobileImPptxRenderer().prepareDeck(resolved.pptxInput);
      await resolveDeckVisualAssetsForPdf(deck);
      html = await renderPreparedDeckToVectorHtml(deck, {
        embedFonts: true,
        autoprint,
      });
    } catch {
      html = null;
    }
  }

  if (!html) {
    html =
      formatParam === 'slides'
        ? buildSlidesHtmlExport({
            buildingId,
            title: doc.title ?? 'CREDEAL 모바일 투자설명서',
            content,
            building,
            brokerInfo,
            generatedAt: (content?.generated_at as string) ?? doc.created_at,
            qrDataUri,
          })
        : buildHtmlExport({
            buildingId,
            title: doc.title ?? 'CREDEAL 모바일 투자설명서',
            content,
            building,
            brokerInfo,
            generatedAt: (content?.generated_at as string) ?? doc.created_at,
            qrDataUri,
          });
  }

  const htmlScan = scanHtmlForLeaks(html, exportDenyTokens, exportPolicy);
  if (!htmlScan.ok) {
    log.warn({ code: 'EXPORT_HTML_LEAK_BLOCKED', leakCount: htmlScan.hits.length }, '[public/im-lite/export] 422');
    return NextResponse.json(buildExportLeakBlockedPayload(htmlScan), { status: 422 });
  }

  const canaryMatches = html.match(/\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi);
  if (canaryMatches && canaryMatches.length > 0) {
    const markerCount = new Set(canaryMatches.map((m) => m.toUpperCase())).size;
    log.warn({ code: 'EXPORT_CANARY_BLOCKED', phase: 'html', markerCount }, '[public/im-lite/export] 422');
    return NextResponse.json(
      {
        ok: false,
        gateOutcome: '수정 필요',
        code: 'EXPORT_LEAK_DETECTED',
        errorCode: 'EXPORT_LEAK_DETECTED',
        markers: Array.from(new Set(canaryMatches.map((m) => m.toUpperCase()))),
        error: '비공개 식별 표식이 포함된 내보내기는 차단되었습니다.',
      },
      { status: 422 },
    );
  }

  return new NextResponse(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
