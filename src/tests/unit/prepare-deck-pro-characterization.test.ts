/**
 * W4 S0 — prepareDeck 분해 보호용 특성화(characterization) 테스트.
 *
 * W0 기준선(Basic 8케이스×2프로필)이 덮지 못하는 Pro 덱 경로(`credeal_pro`, isPro)를 해시로 고정한다.
 * 분해 단계(S1~S7)에서 출력(PreparedSlideDeck)이 1바이트라도 달라지면 실패한다.
 *
 * 의도된 변경 시 갱신:
 *   $env:UPDATE_PRO_BASELINE='1'; npx vitest run src/tests/unit/prepare-deck-pro-characterization.test.ts
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MobileImPptxRenderer } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { withLayoutProfile } from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import { buildSyntheticMobileImInput, IM_V2_COLD_HOLDOUT_SEEDS } from '@/lib/qa/im-v2-cold-holdout-seeds';

const FIXTURE = path.join(process.cwd(), 'src', 'tests', 'fixtures', 'im-characterization', 'pro-deck.json');
const CASES = ['IM-LIVE-01', 'IM-LIVE-03', 'IM-LIVE-04', 'IM-LIVE-06'] as const;
const PROFILES = ['v2.0', 'v2.5'] as const;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('W4 S0: Pro 덱 prepareDeck 특성화', () => {
  const renderer = new MobileImPptxRenderer();
  const current: Record<string, { slides: number; deckHash: string }> = {};

  it.each(CASES.flatMap((c) => PROFILES.map((p) => [c, p] as const)))('%s / %s', async (cid, profile) => {
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    try {
      const seed = IM_V2_COLD_HOLDOUT_SEEDS.find((x) => x.caseId === cid)!;
      expect(seed).toBeDefined();
      setOfflineEnrichment(seed.offlineEnrichment ?? null);
      const input = buildSyntheticMobileImInput(seed, { layoutProfile: profile });
      if (profile === 'v2.5') input.doc = { ...input.doc, body: withLayoutProfile(input.doc.body ?? {}, 'v2.5') };
      // Pro 경로 강제: Basic 프리셋 해제 + isPro
      const proInput = { ...input, preset: 'credeal_pro', visualPreset: undefined, isPro: true } as typeof input;
      const deck = await renderer.prepareDeck(proInput);
      const json = JSON.stringify(deck, (_k, v) => (typeof v === 'function' ? '[fn]' : v));
      current[`${cid}/${profile}`] = { slides: deck.sequence?.length ?? -1, deckHash: sha(json) };
    } finally {
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  });

  it('기준선 일치', () => {
    if (process.env.UPDATE_PRO_BASELINE === '1') {
      fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
      fs.writeFileSync(FIXTURE, JSON.stringify(current, null, 2) + '\n', 'utf8');
      return;
    }
    const baseline = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
    expect(current).toEqual(baseline);
  });
});
