// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { isQaGatedPath } from '@/proxy';
import { parseTsvRentRoll } from '@/lib/rent-roll/tsv-parser';
import { parseMemoIntoCard4 } from '@/lib/deal-card/memo-pairing';
import { validateBlindPoints } from '@/lib/deal-card/blind-guard';
import {
  BETA_V4_MISSION_ITEMS,
  SYN_01_RENTROLL_TSV,
  SYN_01_WILD_MEMO,
  SYN_02_WON_TRAP_TSV,
  SYN_03_OWNER_TSV,
  SYN_04_WILD_MEMO,
  SYN_05_VACANT_TSV,
  buildBetaV4FeedbackMarkdown,
  createInitialBetaV4State,
  summarizeBetaV4State,
} from '@/lib/testguide/beta-v4-post-coevolution-data';
import QaBetaV4Page from '@/app/qa-beta-v4/page';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('Beta v4 Post-Co-Evolution Workbench & Synthetic Golden Kits (/qa-beta-v4)', () => {
  it('enforces proxy QA-gate protection on /qa-beta-v4', () => {
    expect(isQaGatedPath('/qa-beta-v4')).toBe(true);
    expect(isQaGatedPath('/qa-beta-v4/sub')).toBe(true);
  });

  it('verifies all 5 Golden-Derived Synthetic Wild-Input Kits (SYN-01..05) match pre-locked math & blind oracles', () => {
    // SYN-01: Blind memo masking + 5-row TSV with B1 integrated 0-won row
    const card01 = parseMemoIntoCard4(SYN_01_WILD_MEMO);
    const blind01 = validateBlindPoints(
      [
        ...card01.points,
        card01.region,
        card01.use,
        card01.area,
        card01.priceBand,
        card01.headline,
      ].filter((s): s is string => typeof s === 'string' && s.length > 0),
    );
    expect(blind01.violations).toHaveLength(0);
    const serialized01 = JSON.stringify(card01);
    expect(serialized01).not.toContain('316-44');
    expect(serialized01).not.toContain('010-3344-5566');

    const tsv01 = parseTsvRentRoll(SYN_01_RENTROLL_TSV, 1);
    expect(tsv01.rows).toHaveLength(5);
    const totalDep01 = tsv01.rows.reduce((s, r) => s + r.depositManwon, 0);
    const totalRent01 = tsv01.rows.reduce((s, r) => s + r.monthlyRentManwon, 0);
    expect(totalDep01).toBe(27000);
    expect(totalRent01).toBe(2120);
    const b1Row = tsv01.rows.find((r) => r.floor.includes('B1'));
    expect(b1Row?.status).toBe('occupied');

    // SYN-02: Won-unit (100,000,000) 10,000x explosion trap auto-corrected to manwon
    const tsv02 = parseTsvRentRoll(SYN_02_WON_TRAP_TSV, 1);
    expect(tsv02.hasUnitMistakes).toBe(true);
    const totalDep02 = tsv02.rows.reduce((s, r) => s + r.depositManwon, 0);
    const totalRent02 = tsv02.rows.reduce((s, r) => s + r.monthlyRentManwon, 0);
    expect(totalDep02).toBe(23000);
    expect(totalRent02).toBe(1350);

    // SYN-03: Owner-occupied upper floors != vacant
    const tsv03 = parseTsvRentRoll(SYN_03_OWNER_TSV, 1);
    const ownerRows = tsv03.rows.filter((r) => r.status === 'owner');
    const vacantRows03 = tsv03.rows.filter((r) => r.status === 'vacant');
    expect(ownerRows).toHaveLength(3);
    expect(vacantRows03).toHaveLength(0);

    // SYN-04: Redevelopment land site memo prioritizes land area ("토지 100평대") over old building floor area (110평)
    const card04 = parseMemoIntoCard4(SYN_04_WILD_MEMO);
    expect(card04.area).toBe('토지 100평대');

    // SYN-05: 100% vacant 0-won rent-roll parses cleanly without NaN
    const tsv05 = parseTsvRentRoll(SYN_05_VACANT_TSV, 1);
    expect(tsv05.rows).toHaveLength(3);
    expect(tsv05.rows.every((r) => r.status === 'vacant' && r.monthlyRentManwon === 0)).toBe(true);
  });

  it('renders /qa-beta-v4 interactive tabs, switches tracks, records verdicts, and builds feedback markdown', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => {
      root.render(<QaBetaV4Page />);
    });

    expect(container.textContent).toContain('BETA v4 · 실전 검증');
    expect(container.querySelector('[data-testid="betav4-card-M1-1"]')).not.toBeNull();
    expect(container.textContent).toContain('3자 대조 항목 (80억 기준)');

    // Click PASS on M1-1
    const passBtn = container.querySelector(
      '[data-testid="betav4-verdict-M1-1-PASS"]',
    ) as HTMLButtonElement | null;
    expect(passBtn).not.toBeNull();
    await act(async () => {
      passBtn?.click();
    });
    expect(container.textContent).toContain('통과 1');

    // Switch to Track 3-A (Synthetic Golden Wild-Input Kits)
    const tab3a = container.querySelector(
      '[data-testid="betav4-tab-track3a"]',
    ) as HTMLButtonElement | null;
    await act(async () => {
      tab3a?.click();
    });
    expect(container.querySelector('[data-testid="betav4-card-SYN-02"]')).not.toBeNull();
    expect(container.textContent).toContain('100,000,000');

    // Switch to Track 3-B (Real Property)
    const tab3b = container.querySelector(
      '[data-testid="betav4-tab-track3b"]',
    ) as HTMLButtonElement | null;
    await act(async () => {
      tab3b?.click();
    });
    expect(container.querySelector('[data-testid="betav4-card-REAL-01"]')).not.toBeNull();

    // Verify pure markdown builder
    const sampleState = createInitialBetaV4State('betav4-unit-test');
    sampleState.testerName = '테스트검수자';
    sampleState.records['M1-1'] = {
      status: 'PASS',
      elapsedSeconds: 48,
      hesitationNote: '없음',
    };
    const sum = summarizeBetaV4State(sampleState);
    expect(sum.total).toBe(BETA_V4_MISSION_ITEMS.length);
    expect(sum.pass).toBe(1);
    const md = buildBetaV4FeedbackMarkdown(sampleState);
    expect(md).toContain('테스트검수자');
    expect(md).toContain('소요 48초');

    await act(async () => {
      root.unmount();
    });
  });
});
