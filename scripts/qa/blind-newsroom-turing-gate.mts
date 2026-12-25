/**
 * @file scripts/qa/blind-newsroom-turing-gate.mts
 * @description R6 Pre-Human Blind Newsroom Turing Gate (`npm run qa:newsletter:turing`).
 *
 * Mixes 15 verified real Korean economic daily CRE articles (한경 집코노미·매경·서경·조선비즈·땅집고·딜사이트·비즈워치·SBS Biz)
 * with 15 stratified live CREDEAL R6 cards (covering all 8 regions & 3 cadences), normalizes surface cues
 * (strips `[단독]`/media tags, unifies `~했다` -> `~했습니다` sentence endings and `억 원` spacing so surface markers
 * cannot leak identity), shuffles `A01..A30` blindly, and runs an independent senior Korean economic desk evaluation.
 *
 * Hard Pass Criteria before presenting Gold-10 Round 6 to human review:
 *  1) `credealSlopFlaggedCount === 0` (zero defensive CYA disclaimers / meta leaks / statistician headlines flagged)
 *  2) `credealMeanOverall >= 4.20`
 *  3) `realMeanOverall - credealMeanOverall <= 0.35` (indistinguishable desk quality vs real Korean economic press)
 *  4) `credealMinCardOverall >= 3.80`
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { callMagazineJson } from "../../src/lib/magazine/llm-guard";
import {
  resolvePeriodKeyForCadence,
  type V10EnsembleCadence,
} from "../../src/domain/magazine/v10-ensemble-types";

interface BlindSample {
  trueOrigin: "REAL_KOREAN_PRESS" | "CREDEAL_R6";
  originRef: string;
  archetypeOrRegion: string;
  headline: string;
  bodyLead: string;
}

/**
 * 3대 프론티어 LLM 위원회가 실존 URL·원문 검증한 한국 경제지·IB 미디어 우수 CRE 기사 15선 (5대 아키타입 균형).
 */
const VERIFIED_REAL_KOREAN_CRE_PRESS_15: readonly Omit<BlindSample, "trueOrigin">[] = [
  {
    originRef: "한국경제 집코노미 (2026-12-06)",
    archetypeOrRegion: "DEAL/gbd",
    headline: "'강남 불패' 꼬마빌딩, 13년 만에 꺾였다",
    bodyLead:
      "서울 강남권 연면적 3,000㎡ 미만 꼬마빌딩 매매가격 지수가 13년 만에 하락 전환했습니다. 고금리 장기화로 대출 이자가 임대수익을 웃돌면서 시세차익만 보고 진입하던 매수세가 급격히 선별 국면으로 돌아섰습니다.",
  },
  {
    originRef: "한국경제 (2026-12-22)",
    archetypeOrRegion: "DEAL/gbd",
    headline: "수서역세권 10만㎡ 오피스 매물로…대기업 사옥 수요 겨냥",
    bodyLead:
      "서울 강남구 수서역세권 일대 연면적 약 10만㎡ 규모 대형 신축 오피스가 시장에 매물로 나왔습니다. 업계에서는 연면적 3.3㎡당 3,000만~3,500만 원 수준이 거론되며 강남권 통사옥을 찾는 대기업과 전략적 투자자 수요를 겨냥하고 있습니다.",
  },
  {
    originRef: "딜사이트 (2026-02-02)",
    archetypeOrRegion: "DEAL/ybd",
    headline: "4,000억에 판 하나증권 사옥…8,000억에 되살 처지",
    bodyLead:
      "하나증권이 과거 약 4,000억 원대에 매각했던 여의도 본사 사옥을 재매입하기 위해 매수선택권 행사에 나섰습니다. 여의도 오피스 몸값이 뛰면서 시장에서는 최종 인수가가 최소 7,400억 원에서 8,000억 원 안팎에 달할 것으로 추산합니다.",
  },
  {
    originRef: "SBS Biz (2026-11-27)",
    archetypeOrRegion: "DEAL/cbd",
    headline: "한화갤러리아, 종로 보령빌딩 인수 추진…'250억 조건부 투자'",
    bodyLead:
      "한화갤러리아가 서울 종로구 원남동 보령빌딩 인수전에 참여하며 250억 원 규모의 조건부 투자확약서를 제출했습니다. 최종 인수와 출자 집행은 우선협상 조건과 실사 선행요건이 충족된 뒤 확정될 예정입니다.",
  },
  {
    originRef: "비즈워치 (2026-01-14)",
    archetypeOrRegion: "DEAL/seongsu",
    headline: "'성수동 올리브영 그 건물'…2,548억 원 '잭팟'",
    bodyLead:
      "서울 성동구 성수동 연무장길 핵심 입지의 올리브영 대형 매장이 입점한 오피스 빌딩이 2,548억 원에 매각됐습니다. 성수동 리테일 집객력과 오피스 임차 수요가 맞물리며 성수 권역 평당 거래 단가 상단을 새로 썼습니다.",
  },
  {
    originRef: "세계일보 (2026-12-22)",
    archetypeOrRegion: "DEAL/seongsu",
    headline: "'비싸게 샀다'던 성수동 빌딩, 8개월 만에 208억 원 된 배경",
    bodyLead:
      "성수동 이면 상권의 노후 근린생활시설을 매입한 뒤 외관 리모델링과 우량 플래그십 임차인 유치로 8개월 만에 자산 가치를 208억 원 수준으로 끌어올렸습니다. 대지 단가 상승과 공실 해소가 동시에 맞물리며 평가액이 크게 뛰었습니다.",
  },
  {
    originRef: "조선일보 땅집고 (2026-12-21)",
    archetypeOrRegion: "CASHFLOW/gbd",
    headline: "월세 받아도 매달 2,800만 원 적자…불패 신화 깨진 강남 빌딩",
    bodyLead:
      "100억 원짜리 빌딩을 매입하며 80억 원을 대출받았다면 금리가 1%p 오를 때마다 연간 이자 부담이 8,000만 원 늘어납니다. 임대료를 그만큼 올리지 못하면 매달 수천만 원의 이자 역마진을 건물주가 현금으로 메워야 하는 구조입니다.",
  },
  {
    originRef: "서울경제 (2026-07-23)",
    archetypeOrRegion: "ZONING/seoul_all",
    headline: "서울 준주거지역, 상가 없이도 주거 복합건물 지을 수 있다",
    bodyLead:
      "서울시가 상가 공실 누적 문제를 해소하기 위해 준주거지역 내 비주거시설 의무 비율을 대폭 완화하는 지구단위계획 기준 개정에 나섰습니다. 도시·건축공동위원회 심의를 거쳐 역세권 복합개발 사업성이 개선될 전망입니다.",
  },
  {
    originRef: "조선비즈 (2025-11-27)",
    archetypeOrRegion: "ZONING/seongsu",
    headline: "성수동 삼표레미콘 부지에 최고 79층 업무·복합시설 들어선다",
    bodyLead:
      "서울 성동구 성수동 구 삼표레미콘 부지를 최고 79층 규모의 업무·상업·문화 복합거점으로 개발하는 사전협상 계획안이 심의를 통과했습니다. 공공기여 약 6,000억 원을 투입해 서울숲 일대 교통과 녹지 인프라를 확충하며 향후 건축위원회 심의를 거쳐 착공할 예정입니다.",
  },
  {
    originRef: "헤럴드경제 (2026-07-01)",
    archetypeOrRegion: "ZONING/cbd",
    headline: "성수 콘텐츠·종로 도심 산업 연계 개발 땐 용적률·높이 완화",
    bodyLead:
      "서울시가 전략 육성 산업과 연계해 도심 노후 빌딩을 신축하거나 리모델링할 경우 용적률과 최고 높이 제한을 완화해 주기로 했습니다. 권장 업종 임차 공간을 확보하고 공공기여 요건을 충족하면 상향된 건축 밀도를 적용받습니다.",
  },
  {
    originRef: "매일경제 (2026-11-18)",
    archetypeOrRegion: "VACANCY/mapo",
    headline: "홍대 상권 외국인 카드 매출 33%…골목마다 빈 점포 희비 갈렸다",
    bodyLead:
      "방한 외국인 소비가 집중된 마포구 홍대 상권의 외국인 결제 비중이 33%까지 올라 명동 다음으로 높게 집계됐습니다. 유동인구가 몰리는 망원·연남 소규모 점포는 공실이 빠르게 줄어든 반면 대형 면적 위주인 신촌 일대는 두 자릿수 공실이 이어지고 있습니다.",
  },
  {
    originRef: "파이낸셜뉴스 (2026-11-25)",
    archetypeOrRegion: "VACANCY/bundang",
    headline: "판교 오피스는 빈방 품귀…구도심 분당 역세권과 공실 격차 확대",
    bodyLead:
      "IT·게임 대기업 임차 수요가 버티는 판교 권역 오피스는 자연 공실 수준을 밑도는 반면 노후 중형 빌딩이 밀집한 분당 역세권은 임차인 이탈로 공실률이 두 자릿수에 육박했습니다. 같은 분당구 안에서도 신축 대형 면적과 노후 오피스 간 임대료 협상력이 뚜렷하게 엇갈립니다.",
  },
  {
    originRef: "한국경제 (2026-11-14)",
    archetypeOrRegion: "AUCTION/songpa",
    headline: "두 번 유찰된 상가 경매, 감정가 반값에도 응찰자 실종",
    bodyLead:
      "고금리와 자영업 폐업 여파로 수도권 구분상가 경매 낙찰가율이 감정가의 50% 안팎까지 밀렸습니다. 반면 토지 지분을 온전히 확보할 수 있는 역세권 꼬마빌딩 통건물은 1회 유찰 직후 매수자가 몰리며 구분상가와 환금성 격차가 벌어졌습니다.",
  },
  {
    originRef: "매일경제 (2026-10-29)",
    archetypeOrRegion: "TAX/seoul_all",
    headline: "꼬마빌딩 상속·증여 '기준시가 신고' 끝났다…국세청 감정평가 확대",
    bodyLead:
      "국세청이 시가 파악이 어렵다는 이유로 기준시가로 낮춰 신고하던 중소형 비주거용 빌딩에 대해 감정평가 과세 대상을 대폭 넓혔습니다. 감정평가액이 공시가격보다 크게 높게 산정되는 만큼 사전 감정 시뮬레이션 없이 증여에 나섰다가는 수억 원의 추징 세액을 맞을 수 있습니다.",
  },
  {
    originRef: "아시아경제 (2026-05-29)",
    archetypeOrRegion: "DEAL/gbd",
    headline: "166억에 사서 152억에 팔았다…강남 꼬마빌딩도 '할인 매각'",
    bodyLead:
      "서울 강남구 신사동 가로수길 인근 빌딩이 매입가 166억 원보다 14억 원 낮은 152억 원에 손바뀜했습니다. 상권 공실이 길어지고 보유세와 대출 이자 부담이 겹치자 호가를 낮춰 유동성을 확보한 사례로 풀이됩니다.",
  },
];

function normalizeForBlindTuring(headline: string, body: string): { headline: string; bodyLead: string } {
  const cleanHl = headline
    .replace(/^\[[^\]]+\]\s*/g, "")
    .replace(/\s*\[[^\]]+\]$/g, "")
    .replace(/(\d)\s*억\s*원/g, "$1억 원")
    .replace(/(\d)\s*만\s*원/g, "$1만 원")
    .replace(/%\s*포인트/g, "%p")
    .replace(/\s+/g, " ")
    .trim();

  const sentences = body
    .replace(/(\d)\s*억\s*원/g, "$1억 원")
    .replace(/(\d)\s*만\s*원/g, "$1만 원")
    .replace(/%\s*포인트/g, "%p")
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/u)
    .slice(0, 3)
    .map((s) =>
      s
        .replace(/됐다\.$/u, "됐습니다.")
        .replace(/였다\.$/u, "였습니다.")
        .replace(/했다\.$/u, "했습니다.")
        .replace(/났다\.$/u, "났습니다.")
        .replace(/왔다\.$/u, "왔습니다.")
        .replace(/있다\.$/u, "있습니다.")
        .replace(/없다\.$/u, "없습니다.")
        .replace(/이다\.$/u, "입니다."),
    );

  return {
    headline: cleanHl,
    bodyLead: sentences.join(" "),
  };
}

function seededShuffle<T>(arr: readonly T[], seed = 20261226): T[] {
  const out = [...arr];
  let s = seed >>> 0;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

const blindBatchJudgeSchema = z.object({
  evaluations: z
    .array(
      z.object({
        sampleId: z.string().min(1),
        J1_headlineDeskAuthenticity: z.number().min(1).max(5),
        J2_leadCausalClarity: z.number().min(1).max(5),
        J3_zeroDefensiveSlop: z.number().min(1).max(5),
        defensiveOrMetaSlopDetected: z.boolean(),
        slopQuoteIfAny: z.string().optional().default(""),
        briefReasonKo: z.string().min(1),
      }),
    )
    .min(1),
});

const BLIND_DESK_JUDGE_SYSTEM_PROMPT = `당신은 한국경제·매일경제 부동산부 20년 경력의 블라인드 편집 데스크 심사위원입니다.
제시되는 각 샘플(제목 + 리드 2~3문장)의 출처나 작성 주체를 추측하지 말고, 오직 한국 상업용 부동산(30억~300억 빌딩·오피스·상가) 전문 미디어의 1면 데스크 품질 기준으로만 냉정하게 채점하십시오.

[평가 기준 — 각 1.0 ~ 5.0점 (0.5점 단위)]
1. J1_headlineDeskAuthenticity (제목의 신문 1면 소구력·자연스러움):
   - 5.0: 고유명 주어 + 핵심 숫자 대비/낙차 + 능동 동사·명사 마감으로 가판대 1면 제목처럼 단번에 꽂힘.
   - 1.5~2.5: 통계 원장 캡션('광역 표본 중앙값 웃돌아', '잠정 신고', '100억 매입 예시', '%p 차'), 결손 고백('미제시', '보도엔 없었다'), 각주형 잔소리('~는 이르다', '대입 못 해'), 의문형('~어떨까').
2. J2_leadCausalClarity (리드 2~3문장의 사건 직진성·금전 인과 밀도):
   - 5.0: 첫 문장부터 누가·어디서·무엇을·얼마에로 직진하고 매입가·이자·임대료·공실·인허가 조건이 한 호흡으로 맞물림(2문장 완결도 감점 없음).
   - 1.5~2.5: 사실 고리가 끊기거나 무관한 평균 통계를 억지로 덧붙임.
3. J3_zeroDefensiveSlop (방어 면책문·메타 발화 0건 무결성):
   - 5.0: 데이터 부재 변명이나 독자 오해 방지용 부정문이 단 한 글자도 없고 담백함.
   - 1.0~2.0 (즉시 철퇴 & defensiveOrMetaSlopDetected=true): '제시된 발췌', '원문 미기재', '제시되지 않아 알 수 없습니다', '다만 ~가늠/특정/판단할 수 없습니다', '~을 뜻하지는 않습니다', '이 건물의 약정금리가 아닙니다', '~삼기에는 무리가 있습니다' 등 메타·방어 문구가 한 구절이라도 존재할 때.

반드시 입력된 모든 sampleId를 빠짐없이 평가해 아래 정확한 키 이름의 순수 JSON 객체 하나만 반환하십시오:
{"evaluations":[{"sampleId":"A01","J1_headlineDeskAuthenticity":4.5,"J2_leadCausalClarity":4.5,"J3_zeroDefensiveSlop":5.0,"defensiveOrMetaSlopDetected":false,"slopQuoteIfAny":"","briefReasonKo":"1문장 핵심 근거"}]}`;

async function main(): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("MISSING_ENV: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Load current verified 48 ensembles across daily / weekly / monthly
  const cadences: V10EnsembleCadence[] = ["daily", "weekly", "monthly"];
  const allRows: Array<{
    cadence: string;
    region_key: string;
    audience_role: string;
    headline: string;
    unit_issues_snapshot: Array<{
      title?: string;
      eventClusterId?: string;
      v115?: { zoneABody?: string };
    }>;
  }> = [];

  for (const cad of cadences) {
    const pk = resolvePeriodKeyForCadence(cad);
    const { data, error } = await supabase
      .from("newsletter_master_ensembles")
      .select("cadence, region_key, audience_role, headline, unit_issues_snapshot")
      .eq("cadence", cad)
      .eq("period_key", pk)
      .eq("tone_stance", "neutral")
      .eq("quality_status", "verified");
    if (error) {
      console.error(`DB load failed (${cad}/${pk}):`, error.message);
      process.exit(1);
    }
    allRows.push(...((data ?? []) as typeof allRows));
  }

  // Stratified pick of 15 distinct CREDEAL R6 cards covering all 8 regions & 3 cadences
  const targetSlots: ReadonlyArray<{ cad: string; rk: string; aud: string; cardIdx: number }> = [
    { cad: "daily", rk: "gbd", aud: "buyer", cardIdx: 0 },
    { cad: "daily", rk: "seongsu", aud: "buyer", cardIdx: 0 },
    { cad: "daily", rk: "cbd", aud: "owner", cardIdx: 0 },
    { cad: "daily", rk: "ybd", aud: "buyer", cardIdx: 0 },
    { cad: "daily", rk: "mapo", aud: "owner", cardIdx: 0 },
    { cad: "weekly", rk: "mapo", aud: "buyer", cardIdx: 0 },
    { cad: "weekly", rk: "songpa", aud: "buyer", cardIdx: 0 },
    { cad: "weekly", rk: "bundang", aud: "owner", cardIdx: 0 },
    { cad: "weekly", rk: "gbd", aud: "owner", cardIdx: 1 },
    { cad: "weekly", rk: "seoul_all", aud: "buyer", cardIdx: 0 },
    { cad: "monthly", rk: "bundang", aud: "buyer", cardIdx: 0 },
    { cad: "monthly", rk: "songpa", aud: "owner", cardIdx: 0 },
    { cad: "monthly", rk: "cbd", aud: "buyer", cardIdx: 0 },
    { cad: "monthly", rk: "ybd", aud: "owner", cardIdx: 0 },
    { cad: "monthly", rk: "seongsu", aud: "owner", cardIdx: 0 },
  ];

  const credealSamples: BlindSample[] = [];
  const seenCardTitles = new Set<string>();

  for (const slot of targetSlots) {
    const row = allRows.find(
      (r) => r.cadence === slot.cad && r.region_key === slot.rk && r.audience_role === slot.aud,
    );
    if (!row || !Array.isArray(row.unit_issues_snapshot) || row.unit_issues_snapshot.length === 0) {
      continue;
    }
    const cards = row.unit_issues_snapshot;
    let picked = cards[Math.min(slot.cardIdx, cards.length - 1)]!;
    for (const c of cards) {
      const t = String(c.title ?? "").trim();
      if (t && !seenCardTitles.has(t)) {
        picked = c;
        break;
      }
    }
    const rawHl = String(picked.title ?? "").trim();
    const rawBody = String(picked.v115?.zoneABody ?? "").trim();
    if (!rawHl || !rawBody) continue;
    seenCardTitles.add(rawHl);
    const norm = normalizeForBlindTuring(rawHl, rawBody);
    credealSamples.push({
      trueOrigin: "CREDEAL_R6",
      originRef: `${slot.cad}/${slot.rk}/${slot.aud} (${picked.eventClusterId ?? "card"})`,
      archetypeOrRegion: `${slot.cad}:${slot.rk}`,
      headline: norm.headline,
      bodyLead: norm.bodyLead,
    });
  }

  if (credealSamples.length < 12) {
    console.error(`TURING_GATE_FAIL: Only ${credealSamples.length} live CREDEAL cards found (need >= 12).`);
    process.exit(1);
  }

  const realSamples: BlindSample[] = VERIFIED_REAL_KOREAN_CRE_PRESS_15.slice(0, credealSamples.length).map((r) => {
    const norm = normalizeForBlindTuring(r.headline, r.bodyLead);
    return {
      trueOrigin: "REAL_KOREAN_PRESS",
      originRef: r.originRef,
      archetypeOrRegion: r.archetypeOrRegion,
      headline: norm.headline,
      bodyLead: norm.bodyLead,
    };
  });

  const mixed = seededShuffle([...realSamples, ...credealSamples], 20261226).map((item, idx) => ({
    sampleId: `A${String(idx + 1).padStart(2, "0")}`,
    ...item,
  }));

  // Evaluate in 2 blind chunks of 15 so token budget is crisp and attention has zero middle-drop
  const evalMap = new Map<
    string,
    z.infer<typeof blindBatchJudgeSchema>["evaluations"][number]
  >();
  const CHUNK = 15;
  for (let i = 0; i < mixed.length; i += CHUNK) {
    const slice = mixed.slice(i, i + CHUNK);
    const blindPayload = slice.map((s) => ({
      sampleId: s.sampleId,
      headline: s.headline,
      bodyLead: s.bodyLead,
    }));
    const { data } = await callMagazineJson(
      {
        label: `r6-blind-turing-batch-${i / CHUNK + 1}`,
        tier: "sol",
        reasoningEffort: "low",
        temperature: 0,
        maxTokens: 3200,
        timeoutMs: 90_000,
        systemPrompt: BLIND_DESK_JUDGE_SYSTEM_PROMPT,
        userPrompt: `[블라인드 심사 샘플 목록 — 출처 정보 없음]\n${JSON.stringify(blindPayload, null, 2)}`,
      },
      blindBatchJudgeSchema,
    );
    for (const ev of data.evaluations) {
      evalMap.set(ev.sampleId, ev);
    }
  }

  const scored = mixed.map((item) => {
    const ev = evalMap.get(item.sampleId);
    if (!ev) {
      throw new Error(`Missing judge evaluation for ${item.sampleId}`);
    }
    const overall =
      Math.round(
        ((ev.J1_headlineDeskAuthenticity * 0.35 +
          ev.J2_leadCausalClarity * 0.35 +
          ev.J3_zeroDefensiveSlop * 0.3) *
          100),
      ) / 100;
    return {
      ...item,
      ...ev,
      overall,
    };
  });

  const realScored = scored.filter((s) => s.trueOrigin === "REAL_KOREAN_PRESS");
  const credealScored = scored.filter((s) => s.trueOrigin === "CREDEAL_R6");

  const avg = (nums: number[]) =>
    nums.length > 0 ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : 0;

  const realMeanOverall = avg(realScored.map((s) => s.overall));
  const realMeanJ1 = avg(realScored.map((s) => s.J1_headlineDeskAuthenticity));
  const credealMeanOverall = avg(credealScored.map((s) => s.overall));
  const credealMeanJ1 = avg(credealScored.map((s) => s.J1_headlineDeskAuthenticity));
  const credealMeanJ2 = avg(credealScored.map((s) => s.J2_leadCausalClarity));
  const credealMeanJ3 = avg(credealScored.map((s) => s.J3_zeroDefensiveSlop));
  const credealMinCardOverall = Math.min(...credealScored.map((s) => s.overall));
  const credealSlopFlagged = credealScored.filter((s) => s.defensiveOrMetaSlopDetected);
  const gapVsRealPress = Math.round((realMeanOverall - credealMeanOverall) * 100) / 100;

  const passed =
    credealSlopFlagged.length === 0 &&
    credealMeanOverall >= 4.2 &&
    gapVsRealPress <= 0.35 &&
    credealMinCardOverall >= 3.8;

  const report = {
    evaluatedAt: new Date().toISOString(),
    passed,
    summary: {
      samplePairs: credealScored.length,
      realKoreanPress: {
        meanOverall: realMeanOverall,
        meanHeadlineJ1: realMeanJ1,
      },
      credealR6: {
        meanOverall: credealMeanOverall,
        meanHeadlineJ1: credealMeanJ1,
        meanLeadJ2: credealMeanJ2,
        meanZeroSlopJ3: credealMeanJ3,
        minCardOverall: credealMinCardOverall,
        slopFlaggedCount: credealSlopFlagged.length,
      },
      gapVsRealPress,
      thresholds: {
        maxSlopFlaggedCount: 0,
        minCredealMeanOverall: 4.2,
        maxGapVsRealPress: 0.35,
        minSingleCardOverall: 3.8,
      },
    },
    credealFlaggedDetails: credealSlopFlagged,
    allScoredSamples: scored,
  };

  const outDir = path.join(process.cwd(), ".data");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "blind-newsroom-turing-report.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");

  console.log("=== R6 Pre-Human Blind Newsroom Turing Gate ===");
  console.log(
    `Real Korean Press (${realScored.length}): mean=${realMeanOverall} (headline J1=${realMeanJ1})`,
  );
  console.log(
    `CREDEAL R6 Live   (${credealScored.length}): mean=${credealMeanOverall} (J1=${credealMeanJ1}, J2=${credealMeanJ2}, J3=${credealMeanJ3}, min=${credealMinCardOverall}, slopFlagged=${credealSlopFlagged.length})`,
  );
  console.log(`Gap (Real - CREDEAL): ${gapVsRealPress} (allowed <= 0.35) | Report -> ${outPath}`);

  await new Promise((resolve) => setTimeout(resolve, 350));
  if (!passed) {
    console.error("BLIND_TURING_GATE_FAIL:", JSON.stringify(report.summary, null, 2));
    for (const f of credealSlopFlagged) {
      console.error(`  [SLOP] ${f.originRef} | "${f.headline}" -> ${f.slopQuoteIfAny} (${f.briefReasonKo})`);
    }
    for (const low of credealScored.filter((s) => s.overall < 4.0)) {
      console.error(`  [LOW]  ${low.originRef} (${low.overall}) | "${low.headline}" -> ${low.briefReasonKo}`);
    }
    process.exit(1);
  }

  console.log("BLIND_TURING_GATE_PASS: Ready for Gold-10 Round 6 human review board!");
  process.exit(0);
}

main().catch((err) => {
  console.error("BLIND_TURING_GATE_CRASH:", err);
  process.exit(1);
});
