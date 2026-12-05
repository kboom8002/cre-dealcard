/**
 * Playbook v0.5 Golden Suite #2: golden/issues.json (12개 호) & golden/items.jsonl (21개 항목)
 * 직결 검증 (R-TON-02, V-50~V-61, V-NL-M4-01, V-NL-M5-01, V-NL-M6-02).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EDITORIAL_TONE_STANCE,
  assignSignalTemp,
  computeMarketSignalMix,
  computeTextTemperatureScore,
  resolveToneDecision,
  type ClassifiedMarketSignal,
} from '@/domain/magazine/tone-signal-engine';
import { clusterArticlesIntoFiveIssues } from '@/domain/magazine/issue-clustering';
import {
  mapPlaybookCategoryToEventCode,
  mapEventCodeToPlaybookCategory,
  type PlaybookCategoryCode,
} from '@/domain/magazine/event-taxonomy-c1-c8';
import { buildMonthlyDashboard } from '@/domain/magazine/monthly-dashboard';
import {
  validateBottomUpNumericContainment,
} from '@/domain/magazine/quality-gate';

const GOLDEN_DIR = path.resolve(
  process.cwd(),
  'docs/cre-dealcard-newsletter-playbook-v0.5/newsletter-playbook/golden',
);

interface GoldenSignal {
  id: string;
  label: string;
  temp: 'warm' | 'cool' | 'none';
  must_carry?: boolean;
}

interface GoldenIssue {
  id: string;
  edition: 'daily' | 'weekly' | 'monthly';
  subject_body: string;
  lead_lines?: string[];
  items: Array<{
    id: string;
    item_key?: string;
    category: string;
    title: string;
    what: string;
    meaning?: string;
    check?: string;
  }>;
  tone: {
    intent: 'positive' | 'neutral' | 'negative';
    applied: 'positive' | 'neutral' | 'negative';
    market: { warm: number; cool: number; share: number | null; label: 'warm' | 'mixed' | 'cool' };
    gap: 0 | 1 | 2;
    pool_signal_ids: string[];
    must_carry?: string[];
    counter_signal_ids?: string[];
  };
  monthly_dashboard?: Array<{ category: string; status: string }>;
}

interface GoldenItemRecord {
  id: string;
  category: string;
  tone_intent: 'positive' | 'neutral' | 'negative';
  tone_applied: 'positive' | 'neutral' | 'negative';
  market: { warm: number; cool: number; share: number | null; label: 'warm' | 'mixed' | 'cool' };
  gap: 0 | 1 | 2;
  pool_signal_ids: string[];
  title: string;
  what: string;
  meaning?: string;
  check?: string;
}

const bundle = JSON.parse(fs.readFileSync(path.join(GOLDEN_DIR, 'issues.json'), 'utf8')) as {
  signals: GoldenSignal[];
  issues: GoldenIssue[];
};
const signalMap = new Map(bundle.signals.map((s) => [s.id, s]));
const items = fs
  .readFileSync(path.join(GOLDEN_DIR, 'items.jsonl'), 'utf8')
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line) as GoldenItemRecord);

describe('Playbook v0.5 Golden Tone & Issues (V-50~V-61)', () => {
  it('1. 기본 편집 톤은 neutral 이며, 지표×방향(R-TON-02) 부호표를 정확히 산정한다', () => {
    expect(DEFAULT_EDITORIAL_TONE_STANCE).toBe('neutral');
    expect(assignSignalTemp('deals', 'up')).toBe('warm');
    expect(assignSignalTemp('rent', 'up')).toBe('warm');
    expect(assignSignalTemp('vacancy', 'up')).toBe('cool');
    expect(assignSignalTemp('base_rate', 'up')).toBe('cool');
    expect(assignSignalTemp('loan_rate', 'up')).toBe('cool');
    expect(assignSignalTemp('construction_cost', 'up')).toBe('cool');
    expect(assignSignalTemp('confirmed_tax_burden', 'up')).toBe('cool');
    expect(assignSignalTemp('confirmed_tax_burden', 'down')).toBe('warm');
    expect(assignSignalTemp('rule_change', 'up', 'proposed')).toBe('none');
    expect(assignSignalTemp('rule_change', 'up', 'committee')).toBe('none');
    expect(assignSignalTemp('rule_change', 'up', 'effective')).toBe('cool');
  });

  it('2. golden/issues.json 12개 호의 신호 분포·톤 강등·간격이 engine 과 일치한다', () => {
    expect(bundle.issues).toHaveLength(12);

    for (const issue of bundle.issues) {
      const mappedSignals: ClassifiedMarketSignal[] = issue.tone.pool_signal_ids.map((sid) => {
        const sg = signalMap.get(sid);
        return {
          id: sid,
          indicator: 'deals',
          direction: sg?.temp === 'warm' ? 'up' : sg?.temp === 'cool' ? 'down' : 'mixed',
          temp: sg?.temp ?? 'none',
          mustCarry: sg?.must_carry,
        };
      });
      const mix = computeMarketSignalMix(mappedSignals);
      expect(mix.warm, issue.id).toBe(issue.tone.market.warm);
      expect(mix.cool, issue.id).toBe(issue.tone.market.cool);
      expect(mix.label, issue.id).toBe(issue.tone.market.label);

      const decision = resolveToneDecision({
        intent: issue.tone.intent,
        signals: mappedSignals,
      });
      expect(decision.applied, `${issue.id} applied`).toBe(issue.tone.applied);
      expect(decision.gap, `${issue.id} gap`).toBe(issue.tone.gap);
    }
  });

  it('3. golden/items.jsonl 21개 항목: C1~C8 왕복 매핑 + 혼합 신호 3톤 온도 점수 순서(V-59)', () => {
    expect(items).toHaveLength(21);

    // Every Playbook category round-trips cleanly with C1~C8 taxonomy
    const categories = Array.from(new Set(items.map((it) => it.category)));
    for (const cat of categories) {
      const cCode = mapPlaybookCategoryToEventCode(cat as PlaybookCategoryCode);
      expect(cCode).toMatch(/^C[1-8]$/);
      expect(mapPlaybookCategoryToEventCode(mapEventCodeToPlaybookCategory(cCode))).toBe(cCode);
    }

    // V-59: On mixed pools (price_deal, rent_district, location_dev), positive > neutral > negative temperature
    for (const mixedCat of ['price_deal', 'rent_district', 'location_dev']) {
      const byTone = new Map<string, GoldenItemRecord>();
      for (const it of items.filter((i) => i.category === mixedCat)) {
        byTone.set(it.tone_intent, it);
      }
      const pos = byTone.get('positive')!;
      const neu = byTone.get('neutral')!;
      const neg = byTone.get('negative')!;
      const posText = `${pos.title} ${pos.what} ${pos.meaning ?? ''}`;
      const neuText = `${neu.title} ${neu.what} ${neu.meaning ?? ''}`;
      const negText = `${neg.title} ${neg.what} ${neg.meaning ?? ''}`;

      expect(computeTextTemperatureScore(posText), mixedCat).toBeGreaterThan(
        computeTextTemperatureScore(neuText),
      );
      expect(computeTextTemperatureScore(neuText), mixedCat).toBeGreaterThan(
        computeTextTemperatureScore(negText),
      );
    }
  });

  it('4. V-54/V-53: 필수 소식(기준금리 인상)은 긍정 톤에서도 1~2번 슬롯 고정 및 반대 신호 보존', () => {
    const mockPool = [
      {
        id: 'rate-must',
        title: '한국은행, 기준금리 연 3.25%로 0.25%p 인상 결정',
        summary: '한은이 올해 세 번째 기준금리 인상을 확정했습니다. 50억 대출 이자는 연 1,250만 원 늘어납니다.',
        sentiment: 'bearish',
        channel: 'economy_finance',
        mustCarry: true,
        importance_score: 7,
      },
      {
        id: 'tx-pos-1',
        title: '300억 원 이상 대형 빌딩 거래 전달보다 36.4% 증가',
        summary: '강남·서초 핵심지 300억 이상 통건물 거래가 전달 대비 늘었습니다.',
        sentiment: 'bullish',
        channel: 'real_estate',
        importance_score: 9,
      },
      {
        id: 'rent-pos-2',
        title: '서울 상가 임대료 전 분기보다 0.43% 상승',
        summary: '뚝섬 상권 등 역세권 임대료가 올랐습니다.',
        sentiment: 'bullish',
        channel: 'commercial_trend',
        importance_score: 8,
      },
      {
        id: 'tax-neu-1',
        title: '꼬마빌딩 상속·증여 감정평가 2곳 평균 선제 신고 기준 정리',
        summary: '추정 시가와 기준시가 차액 5억·10% 기준을 사전 검토해야 합니다.',
        sentiment: 'neutral',
        channel: 'tax_wealth',
        importance_score: 7,
      },
      {
        id: 'tx-neg-2',
        title: '100억~300억 원 구간 거래 전달보다 23.5% 감소',
        summary: '전체 상업용 거래량은 890건으로 1.1% 줄어 가격대별 엇갈림이 확인됩니다.',
        sentiment: 'bearish',
        channel: 'real_estate',
        importance_score: 8,
      },
    ];

    const clustered = clusterArticlesIntoFiveIssues(mockPool, {
      cadence: 'weekly',
      toneStance: 'positive',
    });
    expect(clustered).toHaveLength(5);
    const mustIdx = clustered.findIndex((c) => c.id === 'rate-must');
    expect(mustIdx).toBeGreaterThanOrEqual(0);
    expect(mustIdx).toBeLessThanOrEqual(1); // 1번 또는 2번 슬롯 고정!
    // 반대 신호(bearish) 최소 1개 포함
    expect(clustered.some((c) => c.sentiment === 'bearish')).toBe(true);
  });

  it('5. V-61 & V-26: 월간 전 분류 점검표는 톤 무관 불변이며, 제목·요약 수치는 본문에 100% 존재한다', () => {
    const dash = buildMonthlyDashboard({
      flowSummary: '기준금리는 올랐고 전체 거래량은 소폭 줄었습니다.',
      rowsByCategory: {
        C1: { status: '엇갈림', summaryText: '전체 890건(-1.1%), 300억+ +36.4%' },
        C5: { status: '부담 커짐', summaryText: '기준금리 연 3.25% (+0.25%p)' },
      },
      upcomingSchedule: [
        { id: 's1', dateYmd: '2026-12-15', title: '차기 금통위 정례회의', certainty: 'expected' },
      ],
    });
    expect(dash.checklistRows).toHaveLength(8);
    expect(dash.checklistRows.find((r) => r.categoryCode === 'C2')?.status).toBe('소식 없음');
    expect(dash.upcomingSchedule[0].title).toContain('(예상)');

    // V-26 numerical containment on daily/weekly golden issues
    const firstIssue = bundle.issues[0];
    const bodyText = firstIssue.items.map((it) => `${it.what} ${it.meaning ?? ''}`).join(' ');
    const containment = validateBottomUpNumericContainment({
      title: firstIssue.subject_body,
      leadLines: firstIssue.lead_lines,
      bodyText,
    });
    expect(containment.passed).toBe(true);
  });
});
