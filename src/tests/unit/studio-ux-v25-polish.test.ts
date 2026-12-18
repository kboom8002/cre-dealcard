import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import JSZip from 'jszip';

const capturedPdfHtml: string[] = [];

function buildMinimalValidPdfBuffer(text = 'CREDEAL Basic IM Studio Vector PDF'): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let out = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += obj;
  }
  const xrefPos = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

vi.mock('@/lib/pdf/chromium-pdf-renderer', () => ({
  renderHtmlToVectorPdf: vi.fn(async (html: string) => {
    capturedPdfHtml.push(html);
    return buildMinimalValidPdfBuffer('CREDEAL Studio Vector PDF Export OK');
  }),
}));

import {
  canonicalizePptxZipTimestamps,
  canonicalizePptxZipWithReport,
} from '@/domain/building/mobile-im/pptx/deterministic-zip';
import { withLayoutProfile } from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { studioService } from '@/domain/building/pptx-studio/studio-service';
import {
  clearStudioTelemetryBuffer,
  extractSafeEditedFieldKeys,
  getRecentStudioTelemetryEvents,
  recordStudioTelemetryEvent,
  summarizeStudioTelemetryEvents,
} from '@/domain/building/pptx-studio/studio-telemetry';
import { GET as downloadStudioGet } from '@/app/api/broker/basic-im-studio/[id]/download/route';
import { PATCH as patchStudioRoute } from '@/app/api/broker/basic-im-studio/[id]/route';
import { POST as postStudioAiTextRoute } from '@/app/api/broker/basic-im-studio/[id]/ai-text/route';
import { IM_V2_COLD_HOLDOUT_SEEDS } from '@/lib/qa/im-v2-cold-holdout-seeds';

describe('Basic IM Studio UX 2순위 (폰트 리포트 · 1:1 인쇄/PDF 정합 · PII-안전 텔레메트리)', () => {
  const prevOffline = process.env.OFFLINE_RENDER;

  beforeEach(() => {
    process.env.OFFLINE_RENDER = '1';
    capturedPdfHtml.length = 0;
    clearStudioTelemetryBuffer();
    const seed = IM_V2_COLD_HOLDOUT_SEEDS.find((x) => x.caseId === 'IM-LIVE-01');
    setOfflineEnrichment(seed?.offlineEnrichment ?? null);
  });

  afterEach(() => {
    if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
    else process.env.OFFLINE_RENDER = prevOffline;
  });

  it('canonicalizePptxZipWithReport는 기존 canonicalizePptxZipTimestamps와 바이트가 100% 동일하고 폰트 임베딩 리포트를 반환한다', async () => {
    const zip = new JSZip();
    zip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>'
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
    );
    zip.file(
      'ppt/presentation.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"></p:presentation>'
    );
    zip.file(
      'ppt/slides/slide1.xml',
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:rPr><a:latin typeface="Pretendard"/></a:rPr><a:t>테스트</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
    );
    zip.file(
      'docProps/core.xml',
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dcterms="http://purl.org/dc/terms/"><dcterms:created>2025-01-01T00:00:00Z</dcterms:created><dcterms:modified>2025-01-01T00:00:00Z</dcterms:modified></cp:coreProperties>'
    );

    const raw = await zip.generateAsync({ type: 'nodebuffer' });
    const legacyBuf = await canonicalizePptxZipTimestamps(raw, '2026-06-01T12:00:00Z');
    const reportRes = await canonicalizePptxZipWithReport(raw, '2026-06-01T12:00:00Z');

    expect(reportRes.buffer.equals(legacyBuf)).toBe(true);
    expect(reportRes.fontEmbedResult).not.toBeNull();
    expect(reportRes.fontEmbedResult?.embeddedFamilies).toContain('Pretendard');
    expect((reportRes.fontEmbedResult?.embeddedFiles.length ?? 0)).toBeGreaterThan(0);
  });

  it('Studio download 라우트는 format=html(1:1 인쇄 미리보기), format=pdf, format=pptx 모두에 Studio 편집 내용과 폰트·프로파일 헤더를 반영한다', async () => {
    const dealId = `studio-ux-export-${Date.now()}`;
    const docBody = withLayoutProfile(
      {
        investment_posture: 'owner_occupied',
        disclosure_policy: {
          hideAddressDetail: false,
          hideTenantNames: false,
        },
        ssot_summary: {
          building_name: 'Studio 테스트 사옥빌딩',
          address: '서울특별시 한빛구 테헤란로 120',
          asking_price_manwon: 1_850_000,
          land_area_sqm: 520,
          total_gross_area_sqm: 1_650,
          zoning: '제3종일반주거지역',
          floors: '지하 1층 / 지상 5층',
          parking_count: 18,
          occupancy_pct: 100,
        },
      },
      'v2.5'
    );

    const project = await studioService.createBasicImProject(dealId, 'Studio 테스트 사옥빌딩', docBody);
    const coverSlide = project.slides.find((s) => s.dataKey === 'cover');
    const highlightsSlide = project.slides.find((s) => s.dataKey === 'highlights');
    expect(coverSlide).toBeDefined();
    expect(highlightsSlide).toBeDefined();

    await studioService.patchSlideOverrides(project.id, coverSlide!.id, {
      title: '커스텀 표지 수정 테스트 사옥',
    });
    await studioService.patchSlideOverrides(project.id, highlightsSlide!.id, {
      leadSentence: 'Studio에서 직접 편집한 핵심 사옥 투자포인트 문구입니다.',
    });

    // 1. format=html (1:1 인쇄 미리보기)
    const htmlReq = new NextRequest(
      `http://localhost:3000/api/broker/basic-im-studio/${project.id}/download?format=html&editorialEdition=heritage_comfort&layoutProfile=v2.5`,
      { headers: { 'x-test-bypass': '1' } }
    );
    const htmlRes = await downloadStudioGet(htmlReq, { params: Promise.resolve({ id: project.id }) });
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('Content-Type')).toContain('text/html');
    expect(htmlRes.headers.get('X-Layout-Profile')).toBe('v2.5');
    expect(htmlRes.headers.get('X-Editorial-Edition')).toBe('heritage_comfort');
    expect(decodeURIComponent(htmlRes.headers.get('X-Embedded-Fonts') || '')).toContain('Gowun Batang');
    expect(Number(htmlRes.headers.get('X-Slide-Count') || '0')).toBeGreaterThanOrEqual(7);

    const htmlBody = await htmlRes.text();
    expect(htmlBody).toContain('studio-print-bar');
    expect(htmlBody).toContain('실제 출력 1:1 미리보기');
    expect(htmlBody).toContain('@font-face');
    expect(htmlBody).toContain('커스텀 표지 수정 테스트 사옥');
    expect(htmlBody).toContain('Studio에서 직접 편집한 핵심 사옥 투자포인트 문구입니다.');

    // 2. format=pdf (Studio 편집 반영 Vector PDF)
    const pdfReq = new NextRequest(
      `http://localhost:3000/api/broker/basic-im-studio/${project.id}/download?format=pdf&editorialEdition=heritage_comfort&layoutProfile=v2.5`,
      { headers: { 'x-test-bypass': '1' } }
    );
    const pdfRes = await downloadStudioGet(pdfReq, { params: Promise.resolve({ id: project.id }) });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('Content-Type')).toBe('application/pdf');
    expect(pdfRes.headers.get('X-Pdf-Engine')).toBe('chromium-vector');
    expect(pdfRes.headers.get('X-Layout-Profile')).toBe('v2.5');
    expect(capturedPdfHtml.length).toBe(1);
    expect(capturedPdfHtml[0]).toContain('커스텀 표지 수정 테스트 사옥');
    expect(capturedPdfHtml[0]).toContain('Studio에서 직접 편집한 핵심 사옥 투자포인트 문구입니다.');

    // 3. format=pptx (내장 서체 헤더 노출)
    const pptxReq = new NextRequest(
      `http://localhost:3000/api/broker/basic-im-studio/${project.id}/download?editorialEdition=heritage_comfort&layoutProfile=v2.5`,
      { headers: { 'x-test-bypass': '1' } }
    );
    const pptxRes = await downloadStudioGet(pptxReq, { params: Promise.resolve({ id: project.id }) });
    expect(pptxRes.status).toBe(200);
    expect(pptxRes.headers.get('X-Layout-Profile')).toBe('v2.5');
    expect(pptxRes.headers.get('X-Editorial-Edition')).toBe('heritage_comfort');
    expect(Number(pptxRes.headers.get('X-Embedded-Font-Count') || '0')).toBeGreaterThan(0);
    expect(decodeURIComponent(pptxRes.headers.get('X-Embedded-Fonts') || '')).toContain('Pretendard');

    // 4. invalid format guard
    const badReq = new NextRequest(
      `http://localhost:3000/api/broker/basic-im-studio/${project.id}/download?format=docx`,
      { headers: { 'x-test-bypass': '1' } }
    );
    const badRes = await downloadStudioGet(badReq, { params: Promise.resolve({ id: project.id }) });
    expect(badRes.status).toBe(400);

    // Verify export telemetry captured all 3 channels cleanly without PII
    const events = getRecentStudioTelemetryEvents();
    expect(events.map((e) => e.action)).toEqual([
      'export_print_preview',
      'export_pdf',
      'export_pptx',
    ]);
    expect(events.map((e) => e.channel)).toEqual(['html_preview', 'pdf', 'pptx']);
  });

  it('Studio telemetry는 원문 텍스트/전화번호/이메일 등 PII를 저장하지 않고 diff 필드와 요약을 정확히 집계한다', async () => {
    const changed = extractSafeEditedFieldKeys(
      {
        leadSentence: '민감한 원문 텍스트 홍길동 010-1234-5678',
        askingPrice: '190억 원',
        'unsafe field key!': 'ignored',
      },
      {
        leadSentence: '기존 문구',
        askingPrice: '190억 원',
      }
    );
    expect(changed).toEqual(['leadSentence']);

    const rec = recordStudioTelemetryEvent({
      action: 'slide_override',
      dealId: 'broker@test.com-010-9999-8888',
      dataKey: 'highlights',
      editedFieldKeys: ['leadSentence', 'bad key!'],
      layoutProfile: 'v2.5',
      editorialEdition: 'heritage_comfort',
      posture: 'owner_occupied',
      skipDbPersist: true,
    });
    expect(rec.dealId).not.toContain('broker@test.com');
    expect(rec.dealId).not.toContain('010-9999-8888');
    expect(rec.editedFieldKeys).toEqual(['leadSentence']);

    const summary = summarizeStudioTelemetryEvents([
      rec,
      recordStudioTelemetryEvent({
        action: 'ai_text_refine',
        dealId: 'deal-1',
        dataKey: 'highlights',
        editedFieldKeys: ['leadSentence'],
        aiTone: 'balanced',
        aiSource: 'deterministic_fallback',
        l0AutoRepairedCount: 2,
        layoutProfile: 'v2.5',
        editorialEdition: 'heritage_comfort',
        skipDbPersist: true,
      }),
      recordStudioTelemetryEvent({
        action: 'export_pdf',
        dealId: 'deal-1',
        channel: 'pdf',
        layoutProfile: 'v2.5',
        editorialEdition: 'heritage_comfort',
        slideCount: 9,
        skipDbPersist: true,
      }),
    ]);

    expect(summary.totalEvents).toBe(3);
    expect(summary.topEditedSlides[0]).toEqual({ dataKey: 'highlights', count: 2 });
    expect(summary.topEditedFields[0]).toEqual({ field: 'highlights.leadSentence', count: 2 });
    expect(summary.layoutProfileShare['v2.5']).toBe(3);
    expect(summary.exportChannelShare['pdf']).toBe(1);
    expect(summary.aiRefineStats).toEqual({
      totalCalls: 1,
      llmCount: 0,
      fallbackCount: 1,
      totalL0AutoRepaired: 2,
    });
  });

  it('PATCH 및 ai-text API 호출 시 텔레메트리가 자동 기록되고 원문 본문 값은 누출되지 않는다', async () => {
    const dealId = `studio-telemetry-routes-${Date.now()}`;
    const project = await studioService.createBasicImProject(dealId, '텔레메트리 검증 빌딩', {
      investment_posture: 'income',
      ssot_summary: {
        address: '서울특별시 한빛구 미래로 55',
        asking_price_manwon: 1_200_000,
      },
    });
    const slide = project.slides.find((s) => s.dataKey === 'highlights')!;
    const secretText = '매도인 개인연락처 010-5555-7777 비밀메모 원문';

    const patchReq = new NextRequest(
      `http://localhost:3000/api/broker/basic-im-studio/${project.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-test-bypass': '1' },
        body: JSON.stringify({
          action: 'override',
          slideId: slide.id,
          overrides: { leadSentence: secretText },
        }),
      }
    );
    const patchRes = await patchStudioRoute(patchReq, { params: Promise.resolve({ id: project.id }) });
    expect(patchRes.status).toBe(200);

    const aiReq = new NextRequest(
      `http://localhost:3000/api/broker/basic-im-studio/${project.id}/ai-text`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-bypass': '1' },
        body: JSON.stringify({
          slideId: slide.id,
          dataKey: 'highlights',
          fieldKey: 'leadSentence',
          currentText: '안정적인 임대수익형 자산입니다.',
          tone: 'balanced',
        }),
      }
    );
    const aiRes = await postStudioAiTextRoute(aiReq, { params: Promise.resolve({ id: project.id }) });
    expect(aiRes.status).toBe(200);

    const events = getRecentStudioTelemetryEvents();
    expect(events).toHaveLength(2);
    expect(events[0].action).toBe('slide_override');
    expect(events[0].dataKey).toBe('highlights');
    expect(events[0].editedFieldKeys).toContain('leadSentence');
    expect(JSON.stringify(events)).not.toContain('010-5555-7777');
    expect(JSON.stringify(events)).not.toContain('비밀메모 원문');

    expect(events[1].action).toBe('ai_text_refine');
    expect(events[1].aiSource).toBe('deterministic_fallback');
    expect(events[1].editedFieldKeys).toEqual(['leadSentence']);
  });

  it('비공개(블라인드) Studio 1:1 인쇄 미리보기 요청 시 상세 지번은 마스킹되고 200 OK 및 isBlind 텔레메트리가 기록된다', async () => {
    setOfflineEnrichment(null);
    const dealId = `studio-blind-html-${Date.now()}`;
    const blindBody = withLayoutProfile(
      {
        investment_posture: 'income',
        is_blind: true,
        disclosure_policy: {
          hideAddressDetail: true,
          hideTenantNames: true,
        },
        ssot_summary: {
          building_name: '비공개 강남 빌딩',
          address: '서울특별시 강남구 역삼동 123-45',
          asking_price_manwon: 1_400_000,
          land_area_sqm: 450,
          total_gross_area_sqm: 1_350,
          zoning: '제2종일반주거지역',
        },
      },
      'v2.0'
    );
    const project = await studioService.createBasicImProject(dealId, '비공개 강남 빌딩', blindBody);
    const htmlReq = new NextRequest(
      `http://localhost:3000/api/broker/basic-im-studio/${project.id}/download?format=html&layoutProfile=v2.0`,
      { headers: { 'x-test-bypass': '1' } }
    );
    const htmlRes = await downloadStudioGet(htmlReq, { params: Promise.resolve({ id: project.id }) });
    expect(htmlRes.status).toBe(200);
    const htmlBody = await htmlRes.text();
    expect(htmlBody).not.toContain('123-45');

    const events = getRecentStudioTelemetryEvents();
    const lastEvent = events[events.length - 1];
    expect(lastEvent?.action).toBe('export_print_preview');
    expect(lastEvent?.isBlind).toBe(true);
  });
});
