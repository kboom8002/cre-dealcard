// src/domain/building/mobile-im/terminology-normalizer.ts
// [B3] CRE 금융 구어체 → 표준 투자 용어 정규화
//
// 목적: AI 또는 브로커가 입력한 비전문 표현을 CRE 업계 표준 용어로 자동 치환하여
//       투자자 신뢰도와 법적 안전성을 동시에 제고
//
// v3: DB 기반 동적 로딩 + 함수형 치환 Registry + 캐싱(5분) + hit_count 추적

import { createServiceClient } from "@/lib/supabase/service";
import { pyeongToSqm } from "@/lib/utils/area-conversion";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('terminology-normalizer');


export interface NormalizationResult {
  text: string;
  replaced: { original: string; normalized: string }[];
}

/** 치환 규칙 */
export type ReplacementRule = {
  id?: string;
  pattern: RegExp;
  replacement: string | ((match: string, ...groups: string[]) => string);
  category: string;
};

// ─── 함수형 치환 Registry (SOTA) ──────────────────────────────────────────────

const FUNCTIONAL_REPLACEMENTS: Record<string, (match: string, ...groups: string[]) => string> = {
  'fn:pyeongToSqm': (match: string, num: string, ...rest: unknown[]) => {
    const offset = rest.find((a): a is number => typeof a === 'number');
    const fullStr = rest.find((a): a is string => typeof a === 'string');
    if (typeof offset === 'number' && typeof fullStr === 'string') {
      if (offset > 0 && /[\d,.]/.test(fullStr[offset - 1])) {
        return match;
      }
      const before = fullStr.slice(Math.max(0, offset - 32), offset);
      if (/(?:㎡|m2|m²)\s*(?:[·,/(\s]|약)*$/i.test(before)) {
        return match;
      }
      const after = fullStr.slice(offset + match.length, offset + match.length + 28);
      if (/^\s*\((?:약\s*)?[\d,.]+\s*(?:㎡|m2|m²)\)/i.test(after)) {
        return match;
      }
    }
    const pyeong = parseFloat(String(num).replace(/,/g, ''));
    if (!Number.isFinite(pyeong) || pyeong <= 0) {
      return match;
    }
    const sqm = Math.round(pyeongToSqm(pyeong) * 10) / 10;
    return `${num}평(${sqm.toLocaleString('ko-KR')}㎡)`;
  },
  'fn:conjugateLease': (_match: string, suffix: string) => {
    const map: Record<string, string> = { '다': '하다', '고': '하고', '은': '한', '을': '할', '는': '하는' };
    return `임대${map[suffix] ?? suffix}`;
  },
  'fn:conjugateFill': (_match: string, suffix: string) => {
    const map: Record<string, string> = { '야': '해야', '서': '하여', '진': '된', '지': '되지' };
    return `임차인 유치${map[suffix] ?? ''}`;
  }
};

// ─── 하드코딩 Fallback Rules ──────────────────────────────────────────────────

export const HARDCODED_TERM_RULES: ReplacementRule[] = [
  // F-10: D56 용어 정합 및 금지어/과장표현/페르소나 정제
  // 주의: 현장 표준어인 '만실', '초역세권', '역세권', '평당가', '우량'을 파괴하던 과잉 규칙은 제거함
  { id: 'd56_value_up', pattern: /밸류업|밸류애드/g, replacement: '가치개선(Value-add)', category: 'CRE용어' },

  // Rule 1: 페르소나 직접 지칭 금지 (Implicit Persona Principle)
  { id: 'd56_persona_succession', pattern: /(?:자녀\s*세대\s*)?가업\s*승계(?:\s*용|\s*자산(?:\s*기반)?|\s*핵심(?:\s*자산화)?|\s*목적)?/g, replacement: '중장기 기업 자산 확보', category: '페르소나' },
  { id: 'd56_persona_60s', pattern: /60대\s*자산가(?:를\s*위한|용|맞춤)?/g, replacement: '전문 투자자', category: '페르소나' },
  { id: 'd56_persona_retired', pattern: /은퇴\s*자산가(?:를\s*위한|용|맞춤)?/g, replacement: '수익형 투자자', category: '페르소나' },
  { id: 'd56_persona_beginner', pattern: /초보\s*투자자용/g, replacement: '투자 검토용', category: '페르소나' },
  { id: 'd56_persona_corp_rep', pattern: /법인\s*대표\s*맞춤/g, replacement: '법인 실수요자 맞춤', category: '페르소나' },

  // D56 어휘 정합: 비전문 은어 및 B2C 퇴보 표현 정제
  { id: 'd56_my_money_yield', pattern: /내\s*돈\s*대비(?:\s*연\s*)?\s*수익률(?:\s*\(자기자본수익률\))?/g, replacement: '자기자본수익률(Leveraged Yield)', category: 'CRE용어' },
  { id: 'd56_my_money', pattern: /내\s*돈/g, replacement: '자기자본(Equity)', category: 'CRE용어' },
  { id: 'd56_downside_buffer', pattern: /땅값\s*비중\(원금\s*안전판\)|원금\s*안전판|\(안전판\)|(?<!하방\s*)안전판/g, replacement: '토지 평가액 기반 하방 안정성', category: 'CRE용어' },
  { id: 'd56_land_ratio', pattern: /땅값\s*비중/g, replacement: '토지 평가액 비중', category: 'CRE용어' },
  { id: 'd56_tenant_colloquial', pattern: /(?<!임차인\()세입자(?!\))/g, replacement: '임차인', category: 'CRE용어' },
  { id: 'd56_landlord_colloquial', pattern: /집주인|건물주/g, replacement: '소유자/임대인', category: 'CRE용어' },
  { id: 'd56_tenant_eng', pattern: /(?<!\()테넌트(?!\))/g, replacement: '임차인(Tenant)', category: 'CRE용어' },
  { id: 'd56_rent_roll_eng', pattern: /(?<!\()렌트롤(?!\))/g, replacement: '임대차 현황표(Rent Roll)', category: '임대' },
  { id: 'd56_rent_roll_kr', pattern: /임대차\s*명세서/g, replacement: '임대차 현황표', category: '임대' },
  { id: 'd56_registry_doc', pattern: /등기부등본|등기부(?!상)/g, replacement: '등기사항증명서', category: '공부' },
  { id: 'd56_registry_basis', pattern: /등기부상/g, replacement: '등기사항증명서상', category: '공부' },
  { id: 'd56_build_year', pattern: /준공년도/g, replacement: '건축연도', category: '건물' },
  { id: 'd56_asking_price_term', pattern: /매매\s*희망가|매각\s*희망가/g, replacement: '매도 희망가', category: '거래' },
  { id: 'd56_asking_price_num', pattern: /매매가(?=\s*[\d,]+억|\s*협의)/g, replacement: '매도 희망가', category: '거래' },
  { id: 'd56_loi', pattern: /투자의향서(?!\s*\(LOI\))/g, replacement: '매입의향서(LOI)', category: '거래' },
  { id: 'd56_illegal_building_exact', pattern: /불법\s*건축물/g, replacement: '위반건축물', category: '법률' },
  { id: 'd56_renewal', pattern: /리뉴얼/g, replacement: '시설개선', category: '건물상태' },

  // D56 금지어/과장표현 필터
  { id: 'd56_maximize_profit', pattern: /(수익(?:성)?|가치|마진|효율(?:성)?)\s*극대화/g, replacement: '$1 제고', category: '과장표현' },
  { id: 'd56_maximize_general', pattern: /극대화/g, replacement: '최적화', category: '과장표현' },
  { id: 'd56_safety_margin', pattern: /안전\s*마진/g, replacement: '가격 완충 여력', category: '과장표현' },
  { id: 'd56_guaranteed_safety', pattern: /안전\s*보장/g, replacement: '하방 위험 관리', category: '과장표현' },
  { id: 'd56_sure_profit', pattern: /확실한\s*수익/g, replacement: '예상 현금흐름', category: '과장표현' },
  { id: 'd56_no_risk', pattern: /리스크\s*없음/g, replacement: '위험요인 통제 가능', category: '과장표현' },

  {
    id: 'hardcoded_pyeongToSqm',
    pattern: /(?<![\d,.])(\d+(?:,\d{3})*(?:\.\d+)?)\s*평(?!\s*\((?:약\s*)?[\d,.]+\s*(?:㎡|m2|m²)|\s*\(약|당)/gi,
    replacement: FUNCTIONAL_REPLACEMENTS['fn:pyeongToSqm'],
    category: '면적',
  },
  {
    id: 'hardcoded_conjugateLease',
    pattern: /세놓(다|고|은|을|는)/g,
    replacement: FUNCTIONAL_REPLACEMENTS['fn:conjugateLease'],
    category: '면적',
  },
  { id: 'hardcoded_make_deal', pattern: /매물\s*내놓/g, replacement: '매각 의뢰', category: '거래' },
  { id: 'hardcoded_single_floor', pattern: /한\s*층\s*전체/g, replacement: '단일 층 전용', category: '면적' },
  { id: 'hardcoded_capex_repair', pattern: /건물\s*고치는\s*비용/g, replacement: '자본적 지출(CAPEX)', category: '비용' },
  { id: 'hardcoded_opex_repair', pattern: /수리\s*비용/g, replacement: '유지보수 비용(OPEX)', category: '비용' },
  { id: 'hardcoded_capex_remodel', pattern: /리모델링\s*비용/g, replacement: '리모델링 투자 비용(CAPEX)', category: '비용' },
  { id: 'hardcoded_master_lease', pattern: /통으로\s*빌려주는/g, replacement: '마스터리스(Master Lease) 구조', category: '임대' },
  { id: 'hardcoded_myeongdo_work', pattern: /방\s*빼는\s*(것|작업|절차)/g, replacement: '명도 프로세스', category: '임대' },
  { id: 'hardcoded_myeongdo_tenant', pattern: /임차인\s*내보내는/g, replacement: '명도 절차 진행', category: '임대' },
  { id: 'hardcoded_myeongdo_tenant2', pattern: /세입자\s*내보내/g, replacement: '명도 절차 진행', category: '임대' },
  { id: 'hardcoded_vacant_floor', pattern: /빈\s*층/g, replacement: '공실 층', category: '임대' },
  {
    id: 'hardcoded_conjugateFill',
    pattern: /채워(야|서|진|지)/g,
    replacement: FUNCTIONAL_REPLACEMENTS['fn:conjugateFill'],
    category: '임대',
  },
  { id: 'hardcoded_monthly_rent', pattern: /달세/g, replacement: '월 임대료', category: '임대' },
  { id: 'hardcoded_lease_handover', pattern: /임대차\s*승계/g, replacement: '기존 임대차계약 포괄 승계', category: '거래' },
  { id: 'hardcoded_credit_safe', pattern: /연체\s*(안\s*하는|적은|없는)/g, replacement: '신용 안정성이 높은', category: '신용' },
  { id: 'hardcoded_prime_tenant', pattern: /돈\s*잘\s*내는\s*임차인/g, replacement: '안정적 임차인(우수 신용도)', category: '신용' },
  { id: 'hardcoded_discount_deal', pattern: /급매/g, replacement: '시세 대비 할인 매각', category: '거래' },
  { id: 'hardcoded_nego', pattern: /네고\s*(가능|여지|있)/g, replacement: '가격 협상 $1', category: '거래' },
  { id: 'hardcoded_albakgi', pattern: /알박기/g, replacement: '잔존 권리관계', category: '거래' },
  { id: 'hardcoded_informal_broker', pattern: /떳다방/g, replacement: '비정규 중개 채널', category: '거래' },
  { id: 'hardcoded_old_building', pattern: /오래된\s*건물/g, replacement: '준공 후 상당 기간 경과한 건물', category: '건물상태' },
  { id: 'hardcoded_good_condition', pattern: /상태\s*좋(은|다)/g, replacement: '양호한 유지관리 상태', category: '건물상태' },
  { id: 'hardcoded_worn_out', pattern: /허름(한|하)/g, replacement: '리모델링 검토 대상', category: '건물상태' },
  { id: 'hardcoded_clean_state', pattern: /깨끗(한|하)/g, replacement: '관리 상태 양호', category: '건물상태' },
  { id: 'hardcoded_new_building', pattern: /새\s*건물/g, replacement: '준공 5년 이내 신축급', category: '건물상태' },
  { id: 'hardcoded_remodeled', pattern: /리모(한|됨|된)/g, replacement: '리모델링 완료', category: '건물상태' },
  { id: 'hardcoded_senior_debt', pattern: /근저당\s*많/g, replacement: '선순위 채권 부담이 큰', category: '법률' },
  { id: 'hardcoded_has_debt', pattern: /빚\s*(많|있)/g, replacement: '금융 부채가 존재하는', category: '법률' },
  { id: 'hardcoded_illegal_building', pattern: /위반\s*건축(?!물)/g, replacement: '건축법 위반 사항', category: '법률' },
  { id: 'hardcoded_illegal_expansion', pattern: /불법\s*증축/g, replacement: '무허가 증축(건축법 위반)', category: '법률' },
  { id: 'hardcoded_jeonse_right', pattern: /전세권\s*설정/g, replacement: '전세권 등기 설정', category: '법률' },
  { id: 'hardcoded_ads_best', pattern: /최고의|제일\s*좋은/g, replacement: '경쟁력 있는', category: '홍보' },
  { id: 'hardcoded_ads_awesome', pattern: /대박|놀라운|완벽한/g, replacement: '주목할 만한', category: '홍보' },
  { id: 'hardcoded_profitable', pattern: /돈\s*되는/g, replacement: '수익성이 있는', category: '투자' },
  { id: 'hardcoded_goldmine', pattern: /노다지/g, replacement: '수익성 양호 자산', category: '투자' },
  { id: 'hardcoded_premium_asset', pattern: /알짜/g, replacement: '투자 선호 자산', category: '투자' },
  { id: 'hardcoded_attractive_deal', pattern: /꿀\s*매물/g, replacement: '투자 매력도가 높은 매물', category: '투자' },
  { id: 'hardcoded_rising_area', pattern: /뜨는\s*동네/g, replacement: '신흥 상권', category: '투자' },
  { id: 'hardcoded_hotplace', pattern: /핫\s*플레이스/g, replacement: '상권 활성화 지역', category: '투자' },
  { id: 'hardcoded_guaranteed_return', pattern: /무조건\s*(수익|벌리는|됩니다)/g, replacement: '안정적 수익이 기대되는(실사 확인 필요)', category: '법적위험' },
  { id: 'hardcoded_principal_guaranteed', pattern: /원금\s*보장/g, replacement: '원금 손실 가능성 최소화 구조(보장 불가)', category: '법적위험' },
  { id: 'hardcoded_fixed_return', pattern: /확정\s*수익/g, replacement: '예상 수익(실제 조건에 따라 변동)', category: '법적위험' },
  { id: 'hardcoded_huge_profit', pattern: /떼돈/g, replacement: '상당한 투자 수익(리스크 병행 검토 필요)', category: '법적위험' },
  { id: 'hardcoded_no_loss', pattern: /절대\s*(안\s*)?손해/g, replacement: '원금 보전 가능성이 높은(리스크 존재)', category: '법적위험' },
  { id: 'hardcoded_stable_rent', pattern: /월세\s*따박따박/g, replacement: '안정적 월 임대 수익', category: '법적위험' },
  // D32 M-6: CRE 용어집 표준 (AGENTS.md §2)
  { id: 'd32_naming_rights', pattern: /네이밍\s*라이츠/g, replacement: '사옥 단독 명칭 표기(간판 설치권)', category: 'CRE용어' },
  { id: 'd32_branding_rights', pattern: /브랜딩\s*라이츠/g, replacement: '기업 단독 브랜딩', category: 'CRE용어' },
  { id: 'd32_cap_rate_kr', pattern: /캡레이트/g, replacement: '연 순수익률(Cap Rate)', category: 'CRE용어' },
  { id: 'd32_gop_kr', pattern: /(?<![실질\s(])GOP(?!\s*마진)/g, replacement: '실질 영업이익(GOP)', category: 'CRE용어' },
  { id: 'd32_ti_raw', pattern: /(?<!\()TI(?!\)|\s*\/)/g, replacement: '인테리어 지원금(TI)', category: 'CRE용어' },
  { id: 'd32_rent_free', pattern: /(?<!\()Rent\s*Free(?!\))/gi, replacement: '렌트프리(무상임대)', category: 'CRE용어' },
  { id: 'd32_my_money', pattern: /내\s*돈/g, replacement: '자기자본(Equity)', category: 'CRE용어' },
  // D33 M-B: 누락 CRE 용어 추가
  // 괄호 안에 이미 있는 용어("순영업소득(NOI)")는 재치환하지 않음 — 이중 래핑 방지
  { id: 'd33_noi_standalone', pattern: /(?<![순\s(])NOI(?!\s*기준|\s*\()/g, replacement: '순영업소득(NOI)', category: 'CRE용어' },
  { id: 'd33_cap_rate_en', pattern: /(?<![연\s(])Cap\s*Rate(?!\s*[,(])/gi, replacement: '연 순수익률(Cap Rate)', category: 'CRE용어' },
  { id: 'd33_nnn_lease', pattern: /NNN\s*리스/g, replacement: '삼중순임대(NNN Lease)', category: 'CRE용어' },
  { id: 'd33_sublease', pattern: /전대차/g, replacement: '전대(轉貸)임대차', category: 'CRE용어' },
  { id: 'd33_ltv_raw', pattern: /(?<!\()LTV(?!\))/g, replacement: '담보인정비율(LTV)', category: 'CRE용어' },
  { id: 'd33_dscr_raw', pattern: /(?<!\()DSCR(?!\))/g, replacement: '원리금상환비율(DSCR)', category: 'CRE용어' },
  { id: 'd33_irr_raw', pattern: /(?<!\()IRR(?!\))/g, replacement: '내부수익률(IRR)', category: 'CRE용어' },
  { id: 'd33_vacancy_informal', pattern: /비어\s*있는\s*방/g, replacement: '공실', category: 'CRE용어' },
  { id: 'd33_myeongdo_evict', pattern: /쫓아내/g, replacement: '명도 절차 진행', category: 'CRE용어' },
  { id: 'd33_deposit_colloquial', pattern: /보증금\s*때먹/g, replacement: '보증금 미반환', category: 'CRE용어' },
];

// ─── DB 캐싱 & 로드 로직 ──────────────────────────────────────────────────────

let dbRulesCache: ReplacementRule[] | null = null;
let cacheLoadedAt = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5분 캐시

async function getTerminologyRules(): Promise<ReplacementRule[]> {
  const now = Date.now();
  if (dbRulesCache && now - cacheLoadedAt < CACHE_TTL) {
    return dbRulesCache;
  }

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from('im_terminology_rules')
      .select('*')
      .eq('is_active', true)
      .order('priority', { ascending: true });

    if (error || !data || data.length === 0) {
      return HARDCODED_TERM_RULES;
    }

    interface DbRuleRow {
      id: string;
      pattern: string;
      is_regex: boolean;
      replacement: string;
      category: string;
    }

    const BLOCKED_DB_RULE_IDS = new Set([
      'd56_fully_leased',
      'd56_super_station',
      'd56_station_area',
      'd56_price_per_pyeong',
      'd56_prime',
      'd56_prime_tenant',
      'd56_prime_tenant_eng',
      'd56_prime_asset',
      'd56_prime_property',
    ]);

    const isDestructiveDbRule = (r: DbRuleRow): boolean => {
      if (BLOCKED_DB_RULE_IDS.has(r.id)) return true;
      if (r.replacement.includes('임대가능면적 전부 계약 중')) return true;
      if (r.replacement.includes('역세권(도보 5분 이내)')) return true;
      if (r.pattern === '만실' || r.pattern === '초역세권' || r.pattern === '평당가') return true;
      if (r.replacement === 'fn:pyeongToSqm') return true;
      if (/평/.test(r.pattern) && r.replacement.includes('pyeongToSqm')) return true;
      return false;
    };

    const rules: ReplacementRule[] = (data as DbRuleRow[])
      .filter((r) => !isDestructiveDbRule(r))
      .map(r => {
      // Regex 패턴 복원
      const regexFlags = 'g';
      const patternRegex = r.is_regex ? new RegExp(r.pattern, regexFlags) : new RegExp(escapeRegExp(r.pattern), regexFlags);

      // 함수형 치환 매핑 또는 정적 치환
      const replacementVal = FUNCTIONAL_REPLACEMENTS[r.replacement] || r.replacement;

      return {
        id: r.id,
        pattern: patternRegex,
        replacement: replacementVal,
        category: r.category,
      };
    });

    const safePyeongRule = HARDCODED_TERM_RULES.find((r) => r.id === 'hardcoded_pyeongToSqm');
    if (safePyeongRule) {
      rules.push(safePyeongRule);
    }

    dbRulesCache = rules;
    cacheLoadedAt = now;
    return rules;
  } catch (err) {
    log.warn('[terminology-normalizer] Failed to load rules from DB, using fallback:', err);
    return HARDCODED_TERM_RULES;
  }
}

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ─── Hit Count 비동기 배치 기록 (J3) ───────────────────────────────────────────

const hitBuffer: Map<string, number> = new Map();
let hitTimeout: NodeJS.Timeout | null = null;

function recordRuleHit(ruleId: string) {
  if (!ruleId || ruleId.startsWith('hardcoded_')) return;
  hitBuffer.set(ruleId, (hitBuffer.get(ruleId) || 0) + 1);

  if (!hitTimeout) {
    hitTimeout = setTimeout(flushRuleHits, 3000);
  }
}

async function flushRuleHits() {
  hitTimeout = null;
  const currentHits = new Map(hitBuffer);
  hitBuffer.clear();

  if (currentHits.size === 0) return;

  try {
    const supabase = createServiceClient();
    for (const [id, count] of currentHits.entries()) {
      const { error: rpcError } = await (supabase as any).rpc('increment_term_hit_count', { rule_id: id, amount: count });
      
      if (rpcError) {
        // Fallback if RPC is not available
        const { data } = await supabase
          .from('im_terminology_rules')
          .select('hit_count')
          .eq('id', id)
          .maybeSingle();

        const existingCount = data?.hit_count || 0;
        await supabase
          .from('im_terminology_rules')
          .update({
            hit_count: existingCount + count,
            last_hit_at: new Date().toISOString(),
          })
          .eq('id', id);
      }
    }
  } catch (err) {
    log.warn('[terminology-normalizer] Failed to flush rule hits:', err);
  }
}

// ─── Core Normalizer ─────────────────────────────────────────────────────────

/**
 * 입력 텍스트에서 구어체·비표준 표현을 CRE 표준 용어로 정규화합니다.
 * DB 연동 비동기 버전.
 */
export async function normalizeTerminologyAsync(text: string): Promise<NormalizationResult> {
  const rules = await getTerminologyRules();
  return applyRules(text, rules);
}

/**
 * 동기식 폴백 버전 (동기 컴포넌트나 static 환경용)
 */
export function normalizeTerminology(text: string): NormalizationResult {
  return applyRules(text, HARDCODED_TERM_RULES);
}

// ─── 보호 블록 (v1.5 §9.1) ───────────────────────────────────────────────────
// 결정적(deterministic) 렌트롤 표처럼 이미 표기 단위가 확정된 블록은 규칙 치환(예: hardcoded_pyeongToSqm 의
// 'N평' → 'N평(약 X㎡)')에서 제외한다. 마커는 사설영역 문자라 어떤 규칙에도 걸리지 않고, applyRules 가 항상 제거한다.

export const PROTECT_BEGIN = '\uE000RR_PROTECT_BEGIN\uE001';
export const PROTECT_END = '\uE000RR_PROTECT_END\uE001';
const PROTECT_SPLIT_RE = /\uE000RR_PROTECT_BEGIN\uE001([\s\S]*?)\uE000RR_PROTECT_END\uE001/g;

/** 블록을 규칙 치환에서 제외하도록 마커로 감싼다 */
export function protectBlock(block: string): string {
  return block ? `${PROTECT_BEGIN}${block}${PROTECT_END}` : block;
}

/** 남아 있는 보호 마커 제거 (치환 결과가 버려지는 경로에서 사용) */
export function stripProtectMarkers(text: string): string {
  return text ? text.replace(/\uE000RR_PROTECT_(?:BEGIN|END)\uE001/g, '') : text;
}

function applyRules(text: string, rules: ReplacementRule[]): NormalizationResult {
  if (text && text.includes(PROTECT_BEGIN)) {
    // 보호 구간은 그대로 두고 그 밖의 구간에만 규칙을 적용한다 (마커는 결과에서 제거)
    const replaced: { original: string; normalized: string }[] = [];
    let out = '';
    let last = 0;
    for (const m of text.matchAll(PROTECT_SPLIT_RE)) {
      const idx = m.index ?? 0;
      const seg = applyRulesPlain(text.slice(last, idx), rules);
      replaced.push(...seg.replaced);
      out += seg.text + m[1];
      last = idx + m[0].length;
    }
    const tail = applyRulesPlain(text.slice(last), rules);
    replaced.push(...tail.replaced);
    return { text: stripProtectMarkers(out + tail.text), replaced };
  }
  return applyRulesPlain(text, rules);
}

function applyRulesPlain(text: string, rules: ReplacementRule[]): NormalizationResult {
  const replaced: { original: string; normalized: string }[] = [];
  let result = text;

  for (const rule of rules) {
    const { id, pattern, replacement } = rule;
    const cloned = new RegExp(pattern.source, pattern.flags);
    const matches = [...result.matchAll(cloned)];

    if (matches.length === 0) continue;

    // Hit Count 추적
    if (id) {
      recordRuleHit(id);
    }

    if (typeof replacement === 'string') {
      for (const match of matches) {
        let resolved = replacement;
        match.forEach((group, idx) => {
          if (idx > 0 && group !== undefined) {
            resolved = resolved.replace(`$${idx}`, group);
          }
        });
        replaced.push({ original: match[0], normalized: resolved });
      }
      result = result.replace(pattern, replacement);
    } else {
      // 함수형 치환
      for (const match of matches) {
        const normalized = replacement(match[0], ...match.slice(1));
        replaced.push({ original: match[0], normalized });
      }
      result = result.replace(pattern, replacement as (...args: string[]) => string);
    }
  }

  // 8대 금지 패턴 방어: 중복 평-제곱미터 환산 표기 자동 정제
  result = result
    .replace(/(\d[\d,.]*㎡)\s*\(약\s*(\d[\d,.]*평)\(약\s*[\d,.]*㎡\)\)/g, '$1 ($2)')
    .replace(/(\d[\d,.]*㎡)\s*\(\s*(\d[\d,.]*평)\(약\s*[\d,.]*㎡\)\)/g, '$1 ($2)');

  return { text: result, replaced };
}

// ══════════════════════════════════════════════════════════════════════
// v0.5: 전역 텍스트 위생(Text Hygiene) 파이프라인
// ══════════════════════════════════════════════════════════════════════

/**
 * v0.5: SSoT → IM 데이터 브릿지 직전에 적용되는 전역 텍스트 위생 함수.
 * 마크다운 찌꺼기, 시스템 메시지, 어휘 중복, 이모지, dangling 기호를 선제 정제합니다.
 *
 * 이 함수는 렌더러(PPTX/웹/PDF)가 아닌 SSoT 데이터 레이어에서 호출되어,
 * 모든 하류 채널에 깨끗한 데이터를 보장합니다.
 */
export function sanitizeTextHygiene(text: string): string {
  if (!text) return '';

  return text
    // ── 마크다운 서식 제거 ──
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')      // 수평선(---, ***)
    .replace(/\*\*(.*?)\*\*/g, '$1')          // **bold**
    .replace(/\*(.*?)\*/g, '$1')              // *italic*
    .replace(/`(.*?)`/g, '$1')                // `code`
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')       // [link](url)
    .replace(/^>\s*/gm, '')                   // blockquote

    // ── HTML 태그 ──
    .replace(/<[^>]*>/g, '')

    // ── 이모지 ──
    .replace(/[🏢📍📊💰⚠️🎯📋✨🚇✓★▲●◇🔍📌📈📉🏗️🏠💼🔑📝✅❌⭐🏆🎉🚀💡🔥❗❓]/gu, '')

    // ── 내부 시스템 메시지 ──
    .replace(/>\s*🔍?\s*\*{0,2}건축물대장\s*조회\s*미완료\*{0,2}[^\n]*/g, '')
    .replace(/공공데이터\s*API\s*응답을\s*받지\s*못했습니다[^\n]*/g, '')
    .replace(/추후\s*업데이트\s*시\s*자동\s*반영됩니다\.?/g, '')

    // ── SSoT 내부 표기 정제 ──
    .replace(/\s*\(BSSoT\s*Lite[^)]*\)/gi, '')
    .replace(/\s*\(기재\s*공란\)/g, ' (미확인)')
    .replace(/근린생활시설\s*또는\s*상업용\s*건물로\s*추정\s*/g, '')
    .replace(/건축물대장상\s*확인\s*필요/g, '확인 필요')
    .replace(/(으로|로)\s*추정(되는|됨|)\s*/g, '')
    .replace(/인\s*것으로\s*(보임|판단됨|보여짐)\s*/g, '')
    .replace(/일\s*가능성이\s*있(음|습니다)\s*/g, '')
    .replace(/~?(으로|로)\s*보(임|입니다|여집니다)\s*/g, '')

    // ── 어휘 중복 정제 ──
    .replace(/(권역|입지|상권|역세권|대로변|인프라|교통|접근성)\s+\1/g, '$1')

    // ── 페르소나 및 비표준 구어체 정제 (Rule 1 & Rule 2) ──
    .replace(/(?:자녀\s*세대\s*)?가업\s*승계(?:\s*용|\s*자산(?:\s*기반)?|\s*핵심(?:\s*자산화)?|\s*목적)?/g, '중장기 기업 자산 확보')
    .replace(/(?:60대|은퇴)\s*자산가(?:를\s*위한|용|맞춤)?/g, '전문 투자자')
    .replace(/초보\s*투자자용/g, '투자 검토용')
    .replace(/법인\s*대표\s*맞춤/g, '법인 실수요자 맞춤')
    .replace(/내\s*돈\s*대비(?:\s*연\s*)?\s*수익률(?:\s*\(자기자본수익률\))?/g, '자기자본수익률(Leveraged Yield)')
    .replace(/내\s*돈\s*대비/g, '자기자본 대비')
    .replace(/내\s*돈/g, '자기자본')
    .replace(/원금\s*안전판/g, '하방 안정성')
    .replace(/땅값\s*비중/g, '토지 평가액 비중')
    .replace(/우량\s*테넌트/g, '안정적 임차인')
    .replace(/우량\s*임차인/g, '안정적 임차인')
    .replace(/수익성\s*극대화/g, '수익성 제고')

    // ── 문미 dangling 기호 ──
    .replace(/\s*[—–-]\s*$/gm, '')

    // ── 중복 평-제곱미터 환산 표기 정제 (8대 금지 패턴 방어) ──
    .replace(/(\d[\d,.]*㎡)\s*\(약\s*(\d[\d,.]*평)\(약\s*[\d,.]*㎡\)\)/g, '$1 ($2)')
    .replace(/(\d[\d,.]*㎡)\s*\(\s*(\d[\d,.]*평)\(약\s*[\d,.]*㎡\)\)/g, '$1 ($2)')

    // ── 공백 정규화 ──
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 생성된 섹션 마크다운 전체에 대해 D56 정규화 및 잔여 금지어/비표준어를 일괄 정제합니다.
 */
export function normalizeGeneratedMarkdown(markdown: string): string {
  if (!markdown) return '';
  const result = normalizeTerminology(markdown);
  return result.text;
}

/**
 * v0.5: 다수의 텍스트 필드에 일괄 적용하는 래퍼.
 * Record의 string 값 필드에만 sanitizeTextHygiene을 적용합니다.
 */
export function sanitizeRecordTextFields<T extends Record<string, unknown>>(record: T): T {
  const result = { ...record };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = sanitizeTextHygiene(value);
    }
  }
  return result;
}

