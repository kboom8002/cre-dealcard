import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { GET as getQaCouncil, POST as postQaCouncil } from '@/app/api/public/qa-council/route';
import { buildFixtureCouncilRawReplies } from '@/lib/qa/frontier-council';

describe('/api/public/qa-council — 3-Tier RBAC, Server Re-Compile & Verdict Persistence', () => {
  beforeEach(() => {
    process.env.CRE_ENFORCE_QA_GATE = '1';
    process.env.QA_ACCESS_KEY = 'test_master_key_001';
    process.env.QA_TESTER_ACCESS_KEY = 'test_tester_key_002';
    process.env.QA_BROKER_ACCESS_KEY = 'test_broker_key_003';
    globalThis.__CRE_QA_EVOLUTION_EVENTS__ = [];
  });

  it('returns 404 without key, blocks broker on preview (403), blocks tester on commit (403), and requires rationale for master commit (400)', async () => {
    // 1) Unauthenticated -> 404
    const unauth = await getQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?mode=status'),
    );
    expect(unauth.status).toBe(404);

    // 2) Broker key -> status 200 (canPreview=false), prompts 403, loop_preview 403
    const brokerStatus = await getQaCouncil(
      new NextRequest(
        'http://localhost:3000/api/public/qa-council?mode=status&qaKey=test_broker_key_003',
      ),
    );
    expect(brokerStatus.status).toBe(200);
    const brokerJson = await brokerStatus.json();
    expect(brokerJson.canPreview).toBe(false);
    expect(brokerJson.canCommit).toBe(false);

    const brokerPreview = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_broker_key_003', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'loop_preview', rawReplies: {} }),
      }),
    );
    expect(brokerPreview.status).toBe(403);
    expect((await brokerPreview.json()).code).toBe('FORBIDDEN_COUNCIL_ROLE');

    // 3) Tester key -> loop_preview 200, commit_verdict 403 FORBIDDEN_COUNCIL_MASTER_ONLY
    const testerPreview = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_tester_key_002', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'loop_preview',
          rawReplies: buildFixtureCouncilRawReplies(),
        }),
      }),
    );
    expect(testerPreview.status).toBe(200);

    const testerCommit = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_tester_key_002', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'commit_verdict',
          rationaleNote: '테스터 커밋 시도',
          rawReplies: buildFixtureCouncilRawReplies(),
        }),
      }),
    );
    expect(testerCommit.status).toBe(403);
    expect((await testerCommit.json()).code).toBe('FORBIDDEN_COUNCIL_MASTER_ONLY');

    // 4) Master without rationaleNote -> 400 COUNCIL_RATIONALE_REQUIRED
    const masterNoReason = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_master_key_001', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'commit_verdict',
          rationaleNote: '',
          rawReplies: buildFixtureCouncilRawReplies(),
        }),
      }),
    );
    expect(masterNoReason.status).toBe(400);
    expect((await masterNoReason.json()).code).toBe('COUNCIL_RATIONALE_REQUIRED');
  });

  it('enforces 200KB reply cap (413), ignores spoofed client report, and persists master commit_verdict into shared ring buffer', async () => {
    // 1) >200KB single reply -> 413
    const hugeRes = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_tester_key_002', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'loop_preview',
          rawReplies: { claude: 'x'.repeat(200_100) },
        }),
      }),
    );
    expect(hugeRes.status).toBe(413);

    // 2) Client sends empty rawReplies + spoofed `report` with 99 consensus clusters -> server MUST ignore spoofed report and compute 0 clusters!
    const spoofedRes = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_tester_key_002', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'loop_preview',
          rawReplies: {},
          report: { consensusClusters: [{ clusterId: 'FAKE-999' }] },
        }),
      }),
    );
    expect(spoofedRes.status).toBe(200);
    const spoofedJson = await spoofedRes.json();
    expect(spoofedJson.councilReport.consensusClusters).toHaveLength(0);

    // 3) Master commit_verdict -> 200, writes to `__CRE_QA_EVOLUTION_EVENTS__`, reflected in GET status & calibration_preview
    const commitRes = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_master_key_001', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'commit_verdict',
          builderProvider: 'gemini',
          rationaleNote: '1회차 3사 교차 비평 합의 스냅샷 확정',
          rawReplies: buildFixtureCouncilRawReplies(),
        }),
      }),
    );
    expect(commitRes.status).toBe(200);
    const commitJson = await commitRes.json();
    expect(commitJson.verdict.builderExcluded).toBe('gemini');
    expect(commitJson.verdict.consensusClusters).toHaveLength(2);
    expect(globalThis.__CRE_QA_EVOLUTION_EVENTS__).toHaveLength(1);

    const statusAfter = await getQaCouncil(
      new NextRequest(
        'http://localhost:3000/api/public/qa-council?mode=status&qaKey=test_tester_key_002',
      ),
    );
    const statusJson = await statusAfter.json();
    expect(statusJson.latestVerdict?.verdictId).toBe(commitJson.verdict.verdictId);

    const calPreview = await postQaCouncil(
      new NextRequest('http://localhost:3000/api/public/qa-council?qaKey=test_tester_key_002', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'calibration_preview' }),
      }),
    );
    expect(calPreview.status).toBe(200);
    const calJson = await calPreview.json();
    expect(calJson.weightUpdate.mode).toBe('PROPOSE_ONLY');
    expect(Object.keys(calJson.stubs).length).toBe(2);
  });
});
