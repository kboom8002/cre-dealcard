/**
 * @file llm-memo-facts-extractor.ts
 * @description Case B Axis ①-A (T1) — Strict JSON LLM Primary Extractor for free-form broker memos.
 *
 * Extracts structured deal facts AND private entities in a single isolated `callLLM` roundtrip
 * (`sol` / `reasoningEffort: 'low'` / `responseFormat: 'json_object'` / `timeoutMs: 12_000`),
 * while keeping deterministic regex extractors strictly as fail-closed verifier / fallback.
 *
 * Never mutates `src/ai/prompts/broker-deal-card.ts` or `src/ai/schemas/broker-deal-card.ts`.
 */
import { z } from 'zod';
import { callLLM } from '@/ai/llm-client';
import { getModel } from '@/ai/model-selector';
import { ExtractedPrivateEntitiesSchema } from './private-entity-extractor';
import {
  applyLlmMemoFactsToDealCard,
  hasExplicitNegativeEvictionInMemo,
  isCompletionYearNewBuildOnlyMemo,
  type LlmMemoConstraints,
  type LlmMemoRentFree,
  type LlmMemoStation,
  type LlmMemoStructuredFacts,
  type LlmMemoVacancy,
} from './llm-memo-facts-reconciler';
export {
  applyLlmMemoFactsToDealCard,
  hasExplicitNegativeEvictionInMemo,
  isCompletionYearNewBuildOnlyMemo,
  type LlmMemoConstraints,
  type LlmMemoRentFree,
  type LlmMemoStation,
  type LlmMemoStructuredFacts,
  type LlmMemoVacancy,
};

export const LlmMemoVacancySchema = z.object({
  floor: z.string().trim().min(1).max(20),
  scope: z.enum(['full_floor', 'partial_floor', 'all_floors', 'unconfirmed']),
});

export const LlmMemoRentFreeSchema = z.object({
  months: z.number().nonnegative().max(36),
  recurrence: z.enum(['annual', 'first_year', 'one_time', 'unspecified']).default('unspecified'),
  scope: z.enum(['all', 'partial', 'unspecified']).default('unspecified'),
  stage: z.enum(['contracted', 'proposed']).default('contracted'),
  floor: z.string().trim().max(24).nullable().default(null),
  endDateText: z.string().trim().max(40).nullable().default(null),
});

export const LlmMemoConstraintsSchema = z.object({
  evictionUnagreed: z.boolean().default(false),
  evictionLitigation: z.boolean().default(false),
  permitUnconfirmed: z.boolean().default(false),
  demolitionPlanned: z.boolean().default(false),
  demolitionUnconfirmed: z.boolean().default(false),
  buyerEvictionBurden: z.boolean().default(false),
  tenantSuccessionNote: z.string().trim().max(80).nullable().default(null),
  handoverNote: z.string().trim().max(80).nullable().default(null),
});

export const LlmMemoStationSchema = z.object({
  name: z.string().trim().min(2).max(24),
  minutes: z.number().int().positive().max(60),
  hasExplicitWalkWord: z.boolean().default(false),
});

export const LlmMemoStructuredFactsSchema = z.object({
  posture: z.enum(['income', 'owner_occupied', 'value_add']).nullable().default(null),
  use: z.string().trim().max(40).nullable().default(null),
  askingPriceManwon: z.number().nonnegative().nullable().default(null),
  landAreaSqm: z.number().positive().nullable().default(null),
  landAreaPyeong: z.number().positive().nullable().default(null),
  gfaSqm: z.number().positive().nullable().default(null),
  gfaPyeong: z.number().positive().nullable().default(null),
  explicitTotalDepositManwon: z.number().nonnegative().nullable().default(null),
  explicitTotalMonthlyRentManwon: z.number().nonnegative().nullable().default(null),
  currentMonthlyRentManwon: z.number().nonnegative().nullable().default(null),
  managementFeeManwon: z.number().nonnegative().nullable().default(null),
  roadWidthM: z.number().positive().max(100).nullable().default(null),
  zoning: z.string().trim().max(40).nullable().default(null),
  hasJeonse: z.boolean().default(false),
  rentFree: LlmMemoRentFreeSchema.nullable()
    .default(null)
    .transform((rf) => (rf && (rf.months > 0 || Boolean(rf.endDateText)) ? rf : null)),
  vacancies: z.array(LlmMemoVacancySchema).max(12).default([]),
  constraints: LlmMemoConstraintsSchema.default({
    evictionUnagreed: false,
    evictionLitigation: false,
    permitUnconfirmed: false,
    demolitionPlanned: false,
    demolitionUnconfirmed: false,
    buyerEvictionBurden: false,
    tenantSuccessionNote: null,
    handoverNote: null,
  }),
  station: LlmMemoStationSchema.nullable().default(null),
});

export const DealCardMemoAuditLlmSchema = z.object({
  entities: ExtractedPrivateEntitiesSchema.partial().default({}),
  facts: LlmMemoStructuredFactsSchema.default({
    posture: null,
    use: null,
    askingPriceManwon: null,
    landAreaSqm: null,
    landAreaPyeong: null,
    gfaSqm: null,
    gfaPyeong: null,
    explicitTotalDepositManwon: null,
    explicitTotalMonthlyRentManwon: null,
    currentMonthlyRentManwon: null,
    managementFeeManwon: null,
    roadWidthM: null,
    zoning: null,
    hasJeonse: false,
    rentFree: null,
    vacancies: [],
    constraints: {
      evictionUnagreed: false,
      evictionLitigation: false,
      permitUnconfirmed: false,
      demolitionPlanned: false,
      demolitionUnconfirmed: false,
      buyerEvictionBurden: false,
      tenantSuccessionNote: null,
      handoverNote: null,
    },
    station: null,
  }),
});

export type DealCardMemoAuditLlm = z.infer<typeof DealCardMemoAuditLlmSchema>;

const MEMO_AUDIT_SYSTEM_PROMPT = [
  '당신은 한국 상업용 부동산 중개 메모를 (1) 비공개 식별 엔티티와 (2) 구조화 거래 사실로 분리 추출하는 엄격한 JSON 분류기입니다.',
  '반드시 순수 JSON 객체 하나만 출력하십시오. 설명·마크다운 금지.',
  '스키마:',
  '{"entities":{"tenants":[],"buildingNames":[],"addresses":[],"roadNames":[],"owners":[],"ownerContacts":[],"exactAmounts":[]},"facts":{"posture":"income|owner_occupied|value_add|null","use":null,"askingPriceManwon":null,"landAreaSqm":null,"landAreaPyeong":null,"gfaSqm":null,"gfaPyeong":null,"explicitTotalDepositManwon":null,"explicitTotalMonthlyRentManwon":null,"currentMonthlyRentManwon":null,"hasJeonse":false,"rentFree":null,"vacancies":[{"floor":"2층","scope":"full_floor|partial_floor|all_floors|unconfirmed"}],"constraints":{"evictionUnagreed":false,"demolitionPlanned":false,"demolitionUnconfirmed":false,"buyerEvictionBurden":false,"tenantSuccessionNote":null,"handoverNote":null},"station":{"name":"성수역","minutes":5,"hasExplicitWalkWord":false}}}',
  '규칙(절대 추측·창작 금지):',
  '1) entities:',
  '   - tenants: 고유 임차인·브랜드 상호(조사·㈜/(주)/주식회사 제거, 일반 업종명 "카페/치과/사무실/브랜드사옥/스포츠센터/절반/전면/후면" 제외)',
  '   - buildingNames: 고유 건물명(공백 포함 고유 시설명 "별하온 스포츠센터", 숙박/사옥 "금화장여관"/"한결브랜드사옥" 포함)',
  '   - addresses: 지번·도로명 건물번호("도로 4m", "880만으로 2028" 제외)',
  '   - roadNames: 번호를 뗀 도로/골목명("테헤란로25길", "연무장길")',
  '   - owners: 건물주/토지주 성명·법인명("박정호", "최다온", "이영숙", "세르빈홀딩스")',
  '   - ownerContacts: 숫자 7자리 이상 전화번호',
  '   - exactAmounts: 층별 정밀 보증금/월세/전세 원문("월 210만원", "전세 8천만원")',
  '2) facts:',
  '   - posture: 철거·나대지·신축부지·재건축 목적이 명시된 경우만 "value_add"(사옥이라는 단어가 함께 있어도 신축개발 목적이면 value_add. 단, "두필지 통매각 임대수익용"처럼 임대수익 목적·임차인·연면적이 있고 철거/신축부지가 없으면 반드시 "income", "2018년 신축"·"신축 5년차"·"신축급"처럼 이미 지어진 건물 준공연도 표현도 "income" 또는 "owner_occupied"로 분류), 사옥 실사용·입주 목적이면 "owner_occupied", 그 외 임대수익이면 "income"',
  '   - use: 개발/신축부지(value_add)만 "신축·개발 부지"(임대수익용 다필지 건물에는 절대 금지 → "근린생활시설"), 과반 의료가 아니면 "메디컬빌딩" 금지',
  '   - 모든 금액 단위는 만원(1억=10000). explicitTotalDepositManwon은 메모에 총/합/합계 보증금(전세 포함)이 명시됐을 때만 기재(개별 층 합산 금지!).',
  '   - explicitTotalMonthlyRentManwon은 계약 월세 총액(만원), currentMonthlyRentManwon은 렌트프리 등으로 현재 실제 수취하는 월세가 따로 적혀 있을 때만 기재.',
  '   - rentFree: 메모에 없으면 반드시 null. 있으면 {"months":1.5,"recurrence":"annual|first_year|one_time|unspecified","scope":"all|partial|unspecified","stage":"contracted|proposed","endDateText":null}. 공실 신규 임차인에게 제시·협의 중인 조건은 stage:"proposed", 기존 계약 약정은 stage:"contracted".',
  '   - vacancies: "일부/절반/후면/전면/호실 일부"가 있을 때만 "partial_floor", "2층 58평 공실"처럼 해당 층 자체면 "full_floor", 미확인이면 "unconfirmed".',
  '   - constraints: evictionUnagreed는 원문에 "미합의/합의 전/협의 안 됨/입주 불가/소송 중" 등 명시적 부정어가 있을 때만 true("매도인 명도 조건", "명도 협의 중 및 완료", "잔금 시 명도", "명도 협의 가능"은 반드시 false!). 철거 예정/철거 미확정/매수인 명도 부담/승계 임차 만기만 원문에 명시된 대로 기재.',
  '   - station: 원문에 "도보" 단어가 명시됐을 때만 hasExplicitWalkWord:true.',
].join('\n');

/**
 * Field-level salvage parser (Claude §1.1 & §1.3):
 * Ensures a single malformed sub-field (e.g. bad station or vacancy item) never discards
 * extracted private entities or the rest of the valid structured facts.
 */
export function salvageDealCardMemoAuditJson(raw: unknown): DealCardMemoAuditLlm | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const direct = DealCardMemoAuditLlmSchema.safeParse(raw);
  if (direct.success) return direct.data;

  const rec = raw as Record<string, unknown>;
  const rawEntities =
    rec.entities && typeof rec.entities === 'object' && !Array.isArray(rec.entities)
      ? (rec.entities as Record<string, unknown>)
      : {};
  const salvagedEntities: Record<string, string[]> = {};
  for (const key of [
    'tenants',
    'buildingNames',
    'addresses',
    'ownerContacts',
    'owners',
    'roadNames',
    'exactAmounts',
  ] as const) {
    const arr = rawEntities[key];
    if (Array.isArray(arr)) {
      salvagedEntities[key] = arr
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= 100)
        .map((x) => x.trim())
        .slice(0, 40);
    }
  }

  const rawFacts =
    rec.facts && typeof rec.facts === 'object' && !Array.isArray(rec.facts)
      ? (rec.facts as Record<string, unknown>)
      : {};
  const numField = (v: unknown, allowZero = false): number | null => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    if (allowZero ? v < 0 : v <= 0) return null;
    return v;
  };
  const validVacancies = Array.isArray(rawFacts.vacancies)
    ? rawFacts.vacancies
        .map((v) => LlmMemoVacancySchema.safeParse(v))
        .filter((r) => r.success)
        .map((r) => r.data)
        .slice(0, 12)
    : [];
  const rfParsed = LlmMemoRentFreeSchema.safeParse(rawFacts.rentFree);
  const stParsed = LlmMemoStationSchema.safeParse(rawFacts.station);
  const csParsed = LlmMemoConstraintsSchema.safeParse(rawFacts.constraints);

  return {
    entities: salvagedEntities,
    facts: {
      posture:
        rawFacts.posture === 'income' ||
        rawFacts.posture === 'owner_occupied' ||
        rawFacts.posture === 'value_add'
          ? rawFacts.posture
          : null,
      use: typeof rawFacts.use === 'string' && rawFacts.use.trim().length <= 40 ? rawFacts.use.trim() : null,
      askingPriceManwon: numField(rawFacts.askingPriceManwon, true),
      landAreaSqm: numField(rawFacts.landAreaSqm, false),
      landAreaPyeong: numField(rawFacts.landAreaPyeong, false),
      gfaSqm: numField(rawFacts.gfaSqm, false),
      gfaPyeong: numField(rawFacts.gfaPyeong, false),
      explicitTotalDepositManwon: numField(rawFacts.explicitTotalDepositManwon, true),
      explicitTotalMonthlyRentManwon: numField(rawFacts.explicitTotalMonthlyRentManwon, true),
      currentMonthlyRentManwon: numField(rawFacts.currentMonthlyRentManwon, true),
      managementFeeManwon: numField(rawFacts.managementFeeManwon, true),
      roadWidthM: numField(rawFacts.roadWidthM, false),
      zoning: typeof rawFacts.zoning === 'string' && rawFacts.zoning.trim().length <= 40 ? rawFacts.zoning.trim() : null,
      hasJeonse: Boolean(rawFacts.hasJeonse),
      rentFree: rfParsed.success && (rfParsed.data.months > 0 || Boolean(rfParsed.data.endDateText)) ? rfParsed.data : null,
      vacancies: validVacancies,
      constraints: csParsed.success
        ? csParsed.data
        : {
            evictionUnagreed: false,
            evictionLitigation: false,
            permitUnconfirmed: false,
            demolitionPlanned: false,
            demolitionUnconfirmed: false,
            buyerEvictionBurden: false,
            tenantSuccessionNote: null,
            handoverNote: null,
          },
      station: stParsed.success ? stParsed.data : null,
    },
  };
}

/**
 * Isolated single-shot LLM audit returning BOTH private entities and structured deal facts.
 * Returns `null` immediately in tests or on error/timeout so deterministic regexes act as fallback.
 */
export async function extractDealCardMemoAuditWithLlm(
  memoText: string,
): Promise<DealCardMemoAuditLlm | null> {
  const source = String(memoText || '').trim();
  if (source.length < 12) return null;
  if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return null;

  try {
    const llmRes = await callLLM(
      {
        systemPrompt: MEMO_AUDIT_SYSTEM_PROMPT,
        userPrompt: source.slice(0, 10_000),
        model: getModel('sol'),
        reasoningEffort: 'low',
        temperature: 0,
        maxTokens: 1400,
        responseFormat: 'json_object',
      },
      { allowMock: false, timeoutMs: 12_000 },
    );
    if ((llmRes as { isMock?: boolean }).isMock) return null;
    const rawContent = typeof llmRes.content === 'string' ? llmRes.content.trim() : '';
    if (!rawContent) return null;
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsedJson = JSON.parse(jsonMatch[0]) as unknown;
    const salvaged = salvageDealCardMemoAuditJson(parsedJson);
    if (!salvaged) return null;
    if (!hasExplicitNegativeEvictionInMemo(source)) {
      salvaged.facts.constraints.evictionUnagreed = false;
    }
    if (salvaged.facts.posture === 'value_add' && isCompletionYearNewBuildOnlyMemo(source)) {
      salvaged.facts.posture = /사옥|자가\s*사용/.test(source) ? 'owner_occupied' : 'income';
      if (salvaged.facts.use && /신축|개발/.test(salvaged.facts.use)) {
        salvaged.facts.use = null;
      }
    }
    return salvaged;
  } catch {
    return null;
  }
}
