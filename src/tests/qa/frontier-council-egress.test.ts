import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditEgressText, IM_POSTURES } from '@/lib/qa/frontier-council';
import { fictionalizeShowcaseTextForEgress } from '@/lib/qa/frontier-council/showcase-22-council';
import { collectSourceGoldenNeedles } from '../../../scripts/qa/council-fixtures/fictionalize-golden';
import { renderFictionalNewsletterHtmls } from '../../../scripts/qa/council-fixtures/newsletter-fictional';
import { writeCouncilEvidenceBundleFiles } from '../../../scripts/qa/council-pack/bundle';
import { runFinalPackEgressAudit } from '../../../scripts/qa/council-pack/egress';

describe('Frontier Council — CC-05 External Egress Gate & Fictionalized Fixtures', () => {
  it('detects jibun, road numbers, phones, emails, PNU, lat/lng, brokerage regno, tokens, and source needles without false-positiving on ISO dates or floats', () => {
    const poisonedSamples: Array<{ label: string; text: string; expectedKind: string }> = [
      { label: 'jibun_lot', text: '소재지: 서울 서초구 서초동 1364-28 매각', expectedKind: 'jibun_lot' },
      { label: 'road_no', text: '도로명: 서울 강남구 테헤란로 318 빌딩', expectedKind: 'road_no' },
      { label: 'phone', text: '담당자 연락처 010-3482-9104 문의', expectedKind: 'phone' },
      { label: 'email', text: '이메일 hanseong@credeal.co.kr 접수', expectedKind: 'email' },
      { label: 'pnu', text: '필지 고유번호 1165010800113640028 조회', expectedKind: 'pnu' },
      { label: 'latlng', text: '위경도 37.4856705, 127.0305271 위치', expectedKind: 'latlng' },
      { label: 'regno', text: '중개등록번호 11680-2025-04719 표기', expectedKind: 'broker_regno' },
      { label: 'token', text: '공유 링크 slk.eyJhbGciOiJIUzI1NiJ9 유출', expectedKind: 'token' },
      { label: 'needle', text: '에이치에비뉴호텔 외관 사진', expectedKind: 'needle' },
    ];

    for (const s of poisonedSamples) {
      const hits = auditEgressText(s.text, s.label, { needles: ['에이치에비뉴호텔'] });
      expect(hits.length, `expected hit for ${s.label}`).toBeGreaterThan(0);
      expect(
        hits.some((h) => h.kind === s.expectedKind),
        `${s.label}: got ${JSON.stringify(hits)}`,
      ).toBe(true);
    }

    // Benign ISO dates, floor ranges, dimensions, and WACC floats must have 0 hits
    const cleanText =
      '2026-12-06 기준 지하 1~5층 성수역 5분 거리로 3층 공실 390x844 뷰포트 WACC 0.07590732142857143 샘플구 샘플동 (상세 지번 비공개)';
    expect(auditEgressText(cleanText, 'clean')).toEqual([]);

    // Instrumental particle "사옥으로 3~6층" must NEVER turn into "사옥으로 일대~6층" while raw road numbers still scrub
    const floorSafe = fictionalizeShowcaseTextForEgress(
      '언주역 대로변 사옥으로 3~6층은 잔금 시 입주 가능합니다.',
    );
    expect(floorSafe).toContain('사옥으로 3~6층은');
    expect(floorSafe).not.toContain('일대~6층');

    const roadScrubbed = fictionalizeShowcaseTextForEgress(
      '서울 강남구 테헤란로 318 서초동 1364-28',
    );
    expect(roadScrubbed).toContain('일대');
    expect(roadScrubbed).not.toContain('318');
    expect(roadScrubbed).not.toContain('1364-28');
  });

  it('verifies all 5 committed fictionalized IM snapshots and 3 fictional newsletters have ZERO egress hits against live source needles', () => {
    const rootDir = process.cwd();
    const needles = collectSourceGoldenNeedles(rootDir);
    expect(needles.length).toBeGreaterThan(30);

    const fictionalDir = path.join(rootDir, 'e2e', 'golden-snapshots', 'council-fictional');
    for (const posture of IM_POSTURES) {
      const p = path.join(fictionalDir, `${posture}.json`);
      expect(fs.existsSync(p)).toBe(true);
      const raw = fs.readFileSync(p, 'utf8');
      const hits = auditEgressText(raw, `council-fictional/${posture}.json`, {
        needles,
        allowDemoSeedUuids: true,
      });
      expect(hits).toEqual([]);
    }

    const newsletters = renderFictionalNewsletterHtmls();
    expect(newsletters).toHaveLength(3);
    for (const nl of newsletters) {
      const hits = auditEgressText(nl.html, `nl-${nl.edition}.html`, {
        needles,
        allowDemoSeedUuids: true,
      });
      expect(hits).toEqual([]);
    }
  });

  it('deletes prompts and writes EGRESS_AUDIT.md when a poisoned needle enters a pack', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cre-council-egress-test-'));
    try {
      const { writtenFiles } = writeCouncilEvidenceBundleFiles({
        packDir: tmpDir,
        packId: 'test-pack',
        generatedAtIso: '2026-12-06T00:00:00.000Z',
        buildStamp: 'test',
        captureMode: 'skip_capture',
        surfacesIncluded: ['web'],
        catalog: [
          {
            surfaceKey: '/broker/w/dealcards',
            surfaceKind: 'web',
            knownAnchors: ['ws-dealcard-list'],
            visibleTextExcerpt: '유출 사고 테스트: 서초동 1364-28 010-9999-8888',
          },
        ],
        webSheetWritten: false,
        artifactSheetWritten: false,
      });

      const res = runFinalPackEgressAudit({
        rootDir: process.cwd(),
        packDir: tmpDir,
        writtenFiles,
      });

      expect(res.passed).toBe(false);
      expect(fs.existsSync(path.join(tmpDir, 'EGRESS_AUDIT.md'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, 'prompt-claude.md'))).toBe(false);
      expect(fs.existsSync(path.join(tmpDir, 'evidence-bundle.md'))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
