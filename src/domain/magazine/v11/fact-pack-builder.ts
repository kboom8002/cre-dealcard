/**
 * src/domain/magazine/v11/fact-pack-builder.ts
 *
 * Builds server-owned FactPackV11 instances from live DB rows
 * (`external_news`, `external_transactions`, `market_macro_series`)
 * with exact raw-area BigInt won/py calculations, canonical SHA-256 packHash,
 * and strict temporal role separation (`lead` vs `context` vs `comparison`).
 */

import { resolveCanonicalStatPeriodMeta } from "@/domain/editorial";
import {
  matchCanonicalRegionsInText,
  stripNewsWireDateline,
} from "@/domain/market/region-keys";
import { computeFactPackHash } from "./gates-g01-g06";
import { leadIssues, wonPerPyFromSqm } from "./math-and-slots";
import type { FactPackV11, FactV11, RuleV11, SourceV11 } from "./types";

export interface RawNewsRow {
  id?: string | number;
  title?: string | null;
  summary?: string | null;
  content?: string | null;
  url?: string | null;
  source?: string | null;
  published_at?: string | null;
  created_at?: string | null;
  regions?: string[] | null;
  event_cluster_id?: string | null;
  channel?: string | null;
  license_kind?: string | null;
  coverage_count?: number | null;
  fact_atoms?: Record<string, unknown> | null;
  cluster_sources?: ReadonlyArray<{
    source?: string | null;
    url?: string | null;
    publishedAt?: string | null;
    licenseKind?: string | null;
  }> | null;
  /** V-CR-03: 다매체 클러스터에서 원문 서술문 없이 합성된 비문장 팩트 도시에 */
  dossier_override?: string | null;
}

export interface RawTransactionRow {
  id?: string | number;
  district?: string | null;
  dong?: string | null;
  address?: string | null;
  transaction_price?: number | string | null;
  building_area?: number | string | null;
  land_area?: number | string | null;
  transaction_date?: string | null;
  usage_type?: string | null;
  building_type?: string | null;
  cdeal_type?: string | null;
  share_dealing_type?: string | null;
  is_provisional?: boolean | null;
  sigungu_code?: string | null;
}

export interface RawMacroRow {
  id?: string | number;
  provider?: string | null;
  series_code?: string | null;
  region_key?: string | null;
  period_type?: string | null;
  period_label?: string | null;
  value?: number | string | null;
  unit?: string | null;
  is_provisional?: boolean | null;
  source_citation?: string | null;
  fetched_at?: string | null;
}

export interface BuildFactPackInput {
  id: string;
  mode: "live" | "fixture";
  cutoffIso: string;
  region: string;
  lowNews?: boolean;
  newsRows?: readonly RawNewsRow[];
  txRows?: readonly RawTransactionRow[];
  macroRows?: readonly RawMacroRow[];
  extraSources?: readonly SourceV11[];
  extraFacts?: readonly FactV11[];
  extraRules?: readonly RuleV11[];
}

function toIso(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T00:00:00.000Z`;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

function isOfficialGovUrl(url: string): boolean {
  return /\.(go\.kr|or\.kr)(\/|$)/i.test(url);
}

const SIGUNGU_TO_REGION_KEY: Readonly<Record<string, string>> = {
  "11680": "gbd", // 강남구
  "11650": "gbd", // 서초구
  "11200": "seongsu", // 성동구
  "11215": "seongsu", // 광진구
  "11560": "ybd", // 영등포구
  "11440": "mapo", // 마포구
  "11170": "mapo", // 용산구
  "11110": "cbd", // 종로구
  "11140": "cbd", // 중구
  "11710": "songpa", // 송파구
  "11740": "songpa", // 강동구
  "41135": "bundang", // 성남시 분당구
};

const DISTRICT_TO_REGION_KEY: Readonly<Record<string, string>> = {
  강남구: "gbd",
  서초구: "gbd",
  성동구: "seongsu",
  광진구: "seongsu",
  영등포구: "ybd",
  마포구: "mapo",
  용산구: "mapo",
  종로구: "cbd",
  중구: "cbd",
  송파구: "songpa",
  강동구: "songpa",
  분당구: "bundang",
  "성남시 분당구": "bundang",
};

const V11_REGION_ALIAS_MAP: Readonly<Record<string, string>> = {
  gbd: "gbd",
  gangnam: "gbd",
  seocho: "gbd",
  gangnam_seocho: "gbd",
  cbd: "cbd",
  jongno: "cbd",
  junggu: "cbd",
  jongno_jung: "cbd",
  ybd: "ybd",
  yeouido: "ybd",
  yeongdeungpo: "ybd",
  yeouido_yeongdeungpo: "ybd",
  seongsu: "seongsu",
  seongdong: "seongsu",
  gwangjin: "seongsu",
  seongsu_gwangjin: "seongsu",
  mapo: "mapo",
  mapo_yongsan: "mapo",
  hongdae: "mapo",
  yongsan: "mapo",
  songpa: "songpa",
  songpa_gangdong: "songpa",
  jamsil: "songpa",
  gangdong: "songpa",
  bundang: "bundang",
  bundang_pangyo: "bundang",
  pangyo: "bundang",
  seoul_all: "all",
  seoul: "all",
  all: "all",
  seoul_other: "other",
  other: "other",
  west_gyeonggi: "other",
};

/**
 * Canonical v11.5 region key normalizer.
 * Bridges compound collector DB keys (`mapo_yongsan`, `songpa_gangdong`, `bundang_pangyo`)
 * and alias tokens to the 7 canonical v11.5 region keys.
 */
export function normalizeV11RegionKey(raw: string | null | undefined): string {
  const key = String(raw ?? "").trim().toLowerCase();
  if (!key) return "all";
  return V11_REGION_ALIAS_MAP[key] ?? key;
}

/**
 * Resolves a transaction row's district/sigungu_code (including compound names like
 * "성남시 분당구", "서울특별시 강남구") into a canonical v11.5 region key.
 */
export function resolveDistrictRegionKey(
  district: string | null | undefined,
  sigunguCode?: string | null,
  fallback = "all",
): string {
  const code = String(sigunguCode ?? "").trim();
  if (code && SIGUNGU_TO_REGION_KEY[code]) {
    return SIGUNGU_TO_REGION_KEY[code];
  }
  const raw = String(district ?? "").trim();
  if (!raw) return fallback;
  if (DISTRICT_TO_REGION_KEY[raw]) {
    return DISTRICT_TO_REGION_KEY[raw];
  }
  const stripped = raw
    .replace(/^(?:서울특별시|서울시|서울|경기도|경기|성남시|용인시)\s+/u, "")
    .trim();
  if (DISTRICT_TO_REGION_KEY[stripped]) {
    return DISTRICT_TO_REGION_KEY[stripped];
  }
  for (const [k, v] of Object.entries(DISTRICT_TO_REGION_KEY)) {
    if (k !== "성남시 분당구" && raw.includes(k)) {
      return v;
    }
  }
  return raw || fallback;
}

/**
 * Resolves all canonical sub-regions for a news row (reading EVERY entry of `row.regions`,
 * normalizing compound DB keys, and falling back to text entity inference on `"all"`/`"seoul_other"`).
 */
export function resolveNewsFactRegions(row: RawNewsRow): string[] {
  const canonical = new Set<string>();
  const titleMatched = matchCanonicalRegionsInText(row.title, "");
  if (titleMatched.length === 1 && titleMatched[0] === "seoul_other") {
    return [];
  }
  if (titleMatched.length === 1 && titleMatched[0] === "provincial") {
    return ["provincial"];
  }
  for (const tm of titleMatched) {
    if (tm !== "all" && tm !== "seoul_all" && tm !== "seoul_other" && tm !== "provincial") {
      canonical.add(normalizeV11RegionKey(tm));
    }
  }
  if (canonical.size > 0) {
    return [...canonical];
  }

  const bestBody =
    String(row.content ?? "").trim().length >= String(row.summary ?? "").trim().length
      ? row.content
      : row.summary;
  const textMatched = matchCanonicalRegionsInText(row.title, bestBody);
  // 제목에 서울 비7대 외곽 자치구(강북구 미아동 등)가 명시되어 seoul_other로 판별된 경우 잘못 저장된 row.regions(송파 등)를 무시한다
  if (textMatched.length === 1 && textMatched[0] === "seoul_other") {
    return [];
  }
  if (textMatched.length === 1 && textMatched[0] === "provincial") {
    return ["provincial"];
  }
  for (const tm of textMatched) {
    if (tm !== "all" && tm !== "seoul_all" && tm !== "seoul_other") {
      canonical.add(normalizeV11RegionKey(tm));
    }
  }
  if (canonical.size === 0) {
    const rawList = Array.isArray(row.regions) ? row.regions : [];
    for (const entry of rawList) {
      if (typeof entry !== "string" || !entry.trim()) continue;
      const norm = normalizeV11RegionKey(entry);
      if (norm && norm !== "all" && norm !== "other") {
        canonical.add(norm);
      }
    }
  }
  return [...canonical];
}

/** 비-수도권 단독 지명 판별 패턴 (수도권 8대 권역 1면 리드 오귀속 차단용 SSOT) */
export const PROVINCIAL_NON_METRO_RE =
  /(?:세종(?:시|특별자치시)?|한솔동|부산(?:시|광역시)?|대구(?:시|광역시)?|광주(?:광역시|일보)?|대전(?:시|광역시)?|울산(?:시|광역시)?|제주(?:도|시)?|경북|경남|전북|전남|충북|충남|강원(?:도)?)/;

const REGION_ENTITY_PATTERNS: Readonly<Record<string, RegExp>> = {
  gbd: /(강남|서초|역삼|테헤란로|신사동|신사역|청담|압구정|방배|논현|도산대로|센터필드|수서|삼성동|대치|교대|양재|반포|개포|도곡)/,
  seongsu: /(성수|뚝섬|서울숲|성동|왕십리|구의동|동서울|광진|건대|자양|화양|옥수|금호|행당)/,
  ybd: /(여의도|영등포|당산|양평동|문래|신길|선유도|타임스퀘어)/,
  mapo: /(마포|홍대|합정|서교|연남|동교|망원|공덕|상암|용산|한남|이태원|신용산|삼각지)/,
  cbd: /(종로|중구|광화문|서촌|북촌|경복궁|회현|명동|을지로|충무로|시청|종각|소공|남대문|삼청|익선|세운)/,
  songpa: /(송파|잠실|문정|강동|풍납|길동|천호|암사|방이|석촌|가락|송리단|고덕|둔촌)/,
  bundang: /(분당|판교|백현|서현|정자|수내|삼평|야탑|궁내|구미|대장|동원|성남)/,
};

/** 7대 핵심 권역별 세부 지명 매칭 정규식 (G11 및 권역 앵커 SSOT) */
export function getRegionEntityPattern(regionKey: string | null | undefined): RegExp | null {
  const norm = normalizeV11RegionKey(regionKey);
  return REGION_ENTITY_PATTERNS[norm] ?? null;
}

export function resolveNewsFactRegion(row: RawNewsRow, targetRegion?: string): string {
  const targetNorm = targetRegion ? normalizeV11RegionKey(targetRegion) : "all";
  const matched = resolveNewsFactRegions(row);
  if (matched.length === 1 && matched[0] === "provincial") {
    return "provincial";
  }
  if (targetNorm !== "all" && targetNorm !== "other" && matched.includes(targetNorm)) {
    return targetNorm;
  }
  if (matched.length > 0) {
    const titleOnly = matchCanonicalRegionsInText(row.title, "").filter(
      (r) => r !== "all" && r !== "seoul_all" && r !== "seoul_other" && r !== "provincial",
    );
    if (
      titleOnly.length === 0 &&
      (matched.length >= 2 ||
        /(?:서울\s*[·ㆍ,]\s*분당|수도권|전국|공공기관\s*지방|공유오피스|개발앵커리츠|오피스\s*매물|오피스\s*시장|상업용\s*부동산)/.test(
          String(row.title ?? ""),
        ))
    ) {
      return "all";
    }
    return matched[0]!;
  }
  const cleanBlob = stripNewsWireDateline(`${row.title ?? ""} ${row.summary ?? ""}`);
  if (PROVINCIAL_NON_METRO_RE.test(cleanBlob) && !/서울|수도권/.test(cleanBlob)) {
    return "provincial";
  }
  return "all";
}

const ENGLISH_PUBLISHER_ALIAS_MAP: Readonly<Record<string, string>> = {
  BREAKNEWS: "브레이크뉴스",
  FNNEWS: "파이낸셜뉴스",
  HANKYUNG: "한국경제",
  MK: "매일경제",
  MAEKJUNG: "매일경제",
  SEDAILY: "서울경제",
  SED: "서울경제",
  EDAILY: "이데일리",
  ASIAE: "아시아경제",
  CHOSUN: "조선일보",
  CHOSUNBIZ: "조선비즈",
  HERALDK: "헤럴드경제",
  HERALDCORP: "헤럴드경제",
  MT: "머니투데이",
  MONEYTODAY: "머니투데이",
  NEWSIS: "뉴시스",
  NEWS1: "뉴스1",
  YONHAP: "연합뉴스",
  YNA: "연합뉴스",
  YONHAPINFOMAX: "연합인포맥스",
  EINFOMAX: "연합인포맥스",
  SEGYE: "세계일보",
  STRAIGHTNEWS: "스트레이트뉴스",
  HANSBIZ: "한스경제",
  SHINAILBO: "신아일보",
  AJUNEWS: "아주경제",
  NEWSPIM: "뉴스핌",
  DAILIAN: "데일리안",
  ETODAY: "이투데이",
  DEALSITE: "딜사이트",
  BIZWATCH: "비즈워치",
  THEBELL: "더벨",
  PINPOINTNEWS: "핀포인트뉴스",
  KUKINEWS: "쿠키뉴스",
  MI: "매일일보",
};

export function normalizeKoreanPublisherDisplay(rawSource: string | null | undefined, url = ""): string {
  const s = String(rawSource ?? "").trim();
  if (s && !/^https?:\/\//i.test(s) && s !== "경제·업계 보도" && s !== "news" && s !== "뉴스") {
    const aliasKey = s.toUpperCase().replace(/[^A-Z0-9가-힣]/g, "");
    if (ENGLISH_PUBLISHER_ALIAS_MAP[aliasKey]) {
      return ENGLISH_PUBLISHER_ALIAS_MAP[aliasKey]!;
    }
    if (!/^[A-Z0-9._-]+$/.test(s) || s === "SBS Biz" || s === "CBRE" || s === "JLL") {
      return s;
    }
  }
  const hostFrom = (candidate: string): string => {
    try {
      return new URL(candidate).hostname.replace(/^www\./i, "").toLowerCase();
    } catch {
      return "";
    }
  };
  const rawHost = /^https?:\/\//i.test(s) ? hostFrom(s) : "";
  const urlHost = hostFrom(url);
  const host = rawHost && rawHost !== "news.google.com" ? rawHost : urlHost !== "news.google.com" ? urlHost : "";

  if (host.includes("breaknews")) return "브레이크뉴스";
  if (host.includes("chosun")) return host.includes("realty") ? "땅집고" : "조선비즈";
  if (host.includes("sedaily")) return "서울경제";
  if (host.includes("edaily")) return "이데일리";
  if (host.includes("thebell")) return "더벨";
  if (host.includes("mt.co.kr")) return "머니투데이";
  if (host.includes("dealsite")) return "딜사이트";
  if (host.includes("bizwatch")) return "비즈워치";
  if (host.includes("heraldk")) return "헤럴드경제";
  if (host.includes("newsis")) return "뉴시스";
  if (host.includes("sbs.co.kr")) return "SBS Biz";
  if (host.includes("seoul.go.kr")) return "서울특별시";
  if (host.includes("molit.go.kr")) return "국토교통부";
  if (host.includes("asiae")) return "아시아경제";
  if (host.includes("mk.co.kr")) return "매일경제";
  if (host.includes("fnnews")) return "파이낸셜뉴스";
  if (host.includes("segye")) return "세계일보";
  if (host.includes("sejungilbo")) return "세정일보";
  if (host.includes("pinpointnews")) return "핀포인트뉴스";
  if (host.includes("joongangenews")) return "중앙이코노미뉴스";
  if (host.includes("yna.co.kr")) return "연합뉴스";
  if (host.includes("einfomax")) return "연합인포맥스";
  if (host.includes("etoday")) return "이투데이";
  if (host.includes("news1")) return "뉴스1";
  if (host.includes("korea.kr")) return "대한민국 정책브리핑";
  if (host.includes("bok.or.kr")) return "한국은행";
  if (host.includes("reb.or.kr")) return "한국부동산원";
  if (host.includes("nts.go.kr")) return "국세청";
  if (host.includes("newscenterkorea")) return "뉴스센터코리아";
  if (host.includes("lkp.news")) return "LKP뉴스";
  if (host.includes("dailian")) return "데일리안";
  if (host.includes("newspim")) return "뉴스핌";
  if (host.includes("hansbiz")) return "한스경제";
  if (host.includes("shinailbo")) return "신아일보";
  if (host.includes("straightnews")) return "스트레이트뉴스";
  if (host.includes("m-i.kr")) return "매일일보";
  if (host.includes("ajunews")) return "아주경제";
  if (host.includes("kukinews")) return "쿠키뉴스";
  if (host.includes("hankyung")) return "한국경제";
  if (host.includes("economist")) return "이코노미스트";
  if (host.includes("donga")) return "동아일보";
  if (host.includes("the-biz")) return "더비즈";
  if (host.includes("newstopkorea")) return "뉴스톱";
  if (host.includes("cstimes")) return "컨슈머타임스";
  if (host.includes("kmib")) return "국민일보";
  if (host.includes("khan")) return "경향신문";
  if (host.includes("hani")) return "한겨레";
  if (host.includes("dt.co.kr")) return "디지털타임스";
  if (host.includes("wikileaks-kr")) return "위키리크스한국";
  if (host.includes("mhnse")) return "MHN";
  if (host.includes("joongang") && !host.includes("joongangenews")) return "중앙일보";
  const label = host ? host.split(".")[0] ?? "" : "";
  if (label) {
    const mapped = ENGLISH_PUBLISHER_ALIAS_MAP[label.toUpperCase().replace(/[^A-Z0-9]/g, "")];
    if (mapped) return mapped;
  }
  return isOfficialGovUrl(url) ? "공공 보도자료" : "언론 보도";
}

function resolvePublisherLabel(rawSource: string | null | undefined, url: string): string {
  return normalizeKoreanPublisherDisplay(rawSource, url);
}

/**
 * Hyper-local Korean CRE sub-region entity tagger (resolves legacy `regions: ['all']` news).
 */
export function inferStandardRegionFromText(text: string): string | null {
  if (!text) return null;
  const matched = matchCanonicalRegionsInText(text, "");
  for (const rk of matched) {
    if (rk !== "all" && rk !== "seoul_all" && rk !== "seoul_other" && rk !== "provincial") {
      return rk;
    }
  }
  return null;
}

/**
 * 헌법 §3 금액 표준 포매터:
 *  - 1억 원 미만: `만 원` 단위 (`5,400만 원`, `0.xx억` 금지)
 *  - 1억 원 이상 ~ 10억 원 미만: 소수 1자리 허용 (`1.4억 원`, `6.1억 원`, 정수면 `5억 원`)
 *  - 10억 원 이상 ~ 1조 원 미만: 소수점 억 금지 (`91억 9,000만 원`, `411억 3,000만 원`, 정수면 `230억 원`)
 *  - 1조 원(10,000억 원) 이상: `조 + 정수 억` 변환 (`1조 500억 원`, `2조 원`)
 */
export function formatKoreanWonShort(won: bigint): string {
  const abs = won < BigInt(0) ? -won : won;
  const sign = won < BigInt(0) ? "-" : "";
  const JO = BigInt("1000000000000");
  const TEN_EOK = BigInt("1000000000");
  const EOK = BigInt(100_000_000);
  const MAN = BigInt(10_000);

  if (abs >= JO) {
    const totalEokRounded = Math.round(Number(abs) / 100_000_000);
    const jo = Math.floor(totalEokRounded / 10_000);
    const remEok = totalEokRounded % 10_000;
    return remEok > 0
      ? `${sign}${jo.toLocaleString("ko-KR")}조 ${remEok.toLocaleString("ko-KR")}억 원`
      : `${sign}${jo.toLocaleString("ko-KR")}조 원`;
  }

  if (abs >= TEN_EOK) {
    // Round to nearest 1,000만 원 (0.1억) so 91.9억 -> 91억 9,000만 원, 9999.96억 -> 1조 원
    const totalCheonMan = Math.round(Number(abs) / 10_000_000);
    if (totalCheonMan >= 100_000) {
      const jo = Math.floor(totalCheonMan / 100_000);
      const remEok = Math.round((totalCheonMan % 100_000) / 10);
      return remEok > 0
        ? `${sign}${jo.toLocaleString("ko-KR")}조 ${remEok.toLocaleString("ko-KR")}억 원`
        : `${sign}${jo.toLocaleString("ko-KR")}조 원`;
    }
    const eokInt = Math.floor(totalCheonMan / 10);
    const remMan = (totalCheonMan % 10) * 1_000;
    return remMan > 0
      ? `${sign}${eokInt.toLocaleString("ko-KR")}억 ${remMan.toLocaleString("ko-KR")}만 원`
      : `${sign}${eokInt.toLocaleString("ko-KR")}억 원`;
  }

  if (abs >= EOK) {
    const eokNum = Number(abs) / 100_000_000;
    const rounded1 = Math.round(eokNum * 10) / 10;
    if (rounded1 >= 10) {
      return `${sign}10억 원`;
    }
    const formatted =
      Number.isInteger(rounded1) || Math.abs(eokNum - Math.round(eokNum)) < 0.05
        ? Math.round(eokNum).toLocaleString("ko-KR")
        : rounded1.toLocaleString("ko-KR", {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          });
    return `${sign}${formatted}억 원`;
  }

  if (abs >= MAN) {
    return `${sign}${Math.round(Number(abs) / 10_000).toLocaleString("ko-KR")}만 원`;
  }
  return `${sign}${abs.toLocaleString("ko-KR")}원`;
}

/**
 * 2026년 기본 세법 규칙 SSOT (종부세 분납 2구간).
 */
export const DEFAULT_TAX_RULES_2026: readonly RuleV11[] = [
  {
    id: "rule-cret-2026-installment",
    sourceId: "src-nts-cret-2026",
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    effectiveTo: "2026-12-31T23:59:59.000Z",
    taxYear: 2026,
    scope: "종합부동산세 정기분(농어촌특별세 포함) 분납 상한: 300만~600만 원은 300만 원 초과분, 600만 원 초과는 50%",
    deadline: "2026-12-15T14:59:59.000Z", // 2026-12-15 23:59:59 KST
    calculatorVersion: "installmentCap2026/1.0",
  },
];

export function buildFactPackFromRows(input: BuildFactPackInput): FactPackV11 {
  const sources: SourceV11[] = [...(input.extraSources ?? [])];
  const facts: FactV11[] = [...(input.extraFacts ?? [])];
  const rules: RuleV11[] = [...(input.extraRules ?? [])];

  if (!sources.some((s) => s.id === "src-nts-cret-2026")) {
    sources.push({
      id: "src-nts-cret-2026",
      url: "https://www.nts.go.kr/",
      publisher: "국세청",
      publishedAt: "2026-11-23T00:00:00.000Z",
      fetchedAt: input.cutoffIso,
      locator: "종합부동산세 정기분 납부·분납 안내",
      snapshotHash: "nts-cret-2026-rule",
      rights: "facts-only",
      attribution: "국세청",
    });
  }
  if (!rules.some((r) => r.id === "rule-cret-2026-installment")) {
    rules.push(...DEFAULT_TAX_RULES_2026);
  }

  const seenSourceIds = new Set(sources.map((s) => s.id));
  const addSource = (s: SourceV11) => {
    if (!seenSourceIds.has(s.id)) {
      seenSourceIds.add(s.id);
      sources.push(s);
    }
  };

  // 1) external_news -> Fact
  for (const row of input.newsRows ?? []) {
    const title = String(row.title ?? "").trim();
    if (!title) continue;
    const url = String(row.url ?? "").trim() || "https://credeal.net";
    const pubIso = toIso(row.published_at ?? row.created_at, input.cutoffIso);
    const sid = `src-news-${String(row.id ?? facts.length)}`;
    const publisher = resolvePublisherLabel(row.source, url);

    addSource({
      id: sid,
      url,
      publisher,
      publishedAt: pubIso,
      fetchedAt: input.cutoffIso,
      locator: title.slice(0, 80),
      snapshotHash: `${sid}:${pubIso.slice(0, 10)}`,
      rights: "facts-only",
      attribution: publisher,
    });

    const factSourceIds: string[] = [sid];
    if (Array.isArray(row.cluster_sources) && row.cluster_sources.length > 1) {
      const seenPubUrls = new Set<string>([`${publisher}::${url}`]);
      let extraIdx = 2;
      for (const cs of row.cluster_sources) {
        if (factSourceIds.length >= 3) break;
        const csUrl = String(cs?.url ?? "").trim();
        if (!csUrl) continue;
        const csPub = resolvePublisherLabel(cs?.source ?? null, csUrl);
        if (csPub === "언론 보도") continue;
        const dedupeKey = `${csPub}::${csUrl}`;
        if (seenPubUrls.has(dedupeKey)) continue;
        seenPubUrls.add(dedupeKey);
        const csSid = `${sid}-c${extraIdx}`;
        extraIdx += 1;
        const csPubIso = toIso(cs?.publishedAt ?? row.published_at ?? row.created_at, input.cutoffIso);
        addSource({
          id: csSid,
          url: csUrl,
          publisher: csPub,
          publishedAt: csPubIso,
          fetchedAt: input.cutoffIso,
          locator: title.slice(0, 80),
          snapshotHash: `${csSid}:${csPubIso.slice(0, 10)}`,
          rights: "facts-only",
          attribution: csPub,
        });
        factSourceIds.push(csSid);
      }
    }

    const inferredRegion = resolveNewsFactRegion(row, input.region);
    const isOfficialRow =
      row.license_kind === "gov_notice_fact" ||
      row.license_kind === "public_stat_open" ||
      isOfficialGovUrl(url);
    // V-CR-02: 민간 언론 기사는 절대 row.content 장문 본문을 읽지 않으며, 다매체 비문장 dossier_override 우선 사용
    const rawBodyForFact =
      typeof row.dossier_override === "string" && row.dossier_override.trim().length > 0
        ? row.dossier_override.trim()
        : isOfficialRow && String(row.content ?? "").trim().length >= String(row.summary ?? "").trim().length
          ? String(row.content ?? "").replace(/\s+/g, " ").trim()
          : String(row.summary ?? "").replace(/\s+/g, " ").trim();
    const enrichedMetric =
      rawBodyForFact.length > 0 && !title.includes(rawBodyForFact)
        ? `${title}\n${rawBodyForFact.slice(0, 2200)}`
        : title;

    const fact: FactV11 = {
      id: `fact-news-${String(row.id ?? facts.length)}`,
      sourceIds: factSourceIds,
      eventId: String(row.event_cluster_id || `ev-news-${row.id ?? facts.length}`),
      region: inferredRegion,
      asset: String(row.channel ?? "commercial"),
      stage: "observation",
      structure: "other",
      metric: enrichedMetric,
      denominator: "보도 사실 원문 기준",
      sample: { kind: "event" },
      status: "final",
      eventAt: pubIso,
      firstPublicAt: pubIso,
      asOf: pubIso,
      cause: null,
    };
    const issues = leadIssues(fact, input.cutoffIso, Boolean(input.lowNews));
    fact.comparisonMode = issues.length === 0 ? "lead" : "context";
    facts.push(fact);
  }

  // 2) external_transactions -> Fact (filter out cancelled & share deals strictly)
  for (const tx of input.txRows ?? []) {
    if (tx.cdeal_type === "O" || tx.share_dealing_type === "지분") continue;
    if (tx.usage_type === "집합" || tx.building_type === "집합") continue;
    const priceNum = Number(tx.transaction_price ?? 0);
    if (!Number.isFinite(priceNum) || priceNum <= 0) continue;

    const txDateIso = toIso(tx.transaction_date, input.cutoffIso);
    const won = BigInt(Math.round(priceNum));
    const landSqm = Number(tx.land_area ?? 0);
    const bldgSqm = Number(tx.building_area ?? 0);
    const hasLand = Number.isFinite(landSqm) && landSqm > 0;
    const landWonPerPy = hasLand ? wonPerPyFromSqm(won, landSqm) : null;
    const sid = `src-molit-${String(tx.id ?? facts.length)}`;

    addSource({
      id: sid,
      url: "https://rt.molit.go.kr/",
      publisher: "국토교통부 실거래가 공개시스템",
      publishedAt: txDateIso,
      fetchedAt: input.cutoffIso,
      locator: `${tx.district ?? ""} ${tx.dong ?? ""} ${tx.transaction_date ?? ""}`.trim(),
      snapshotHash: `${sid}:${tx.transaction_price}`,
      rights: "facts-only",
      attribution: "국토교통부",
    });

    const regionMapped = resolveDistrictRegionKey(
      tx.district,
      tx.sigungu_code,
      normalizeV11RegionKey(input.region),
    );

    const cutoffMsForTx = Date.parse(input.cutoffIso);
    const txDateMs = Date.parse(txDateIso);
    // 헌법 §4: 계약일 후 30일 이내 거래는 원천 is_provisional=false여도 항상 'provisional'로 분류
    const within30DayReportingLag =
      Number.isFinite(cutoffMsForTx) &&
      Number.isFinite(txDateMs) &&
      cutoffMsForTx - txDateMs < 30 * 86_400_000;

    const fact: FactV11 = {
      id: `fact-tx-${String(tx.id ?? facts.length)}`,
      sourceIds: [sid],
      eventId: `ev-tx-${String(tx.id ?? `${tx.dong}-${tx.transaction_date}-${tx.transaction_price}`)}`,
      region: regionMapped,
      place: String(tx.dong ?? tx.district ?? "").trim() || undefined,
      asset: String(tx.usage_type ?? "일반건축물"),
      stage: "contract",
      structure: "assetDeal",
      metric: `${tx.district ?? ""} ${tx.dong ?? ""} ${tx.usage_type ?? "통건물"} ${formatKoreanWonShort(won)}${hasLand ? ` (대지 ${landSqm.toFixed(1)}㎡/${Math.round(landSqm / 3.305785)}평)` : ""}${landWonPerPy !== null ? `, 대지 평당 ${formatKoreanWonShort(landWonPerPy)}` : ""}`.trim(),
      denominator: hasLand ? "대지 원시 면적(㎡) 기준" : "거래금액 원화 총액 기준",
      sample: { kind: "case", n: 1, row: String(tx.id ?? "tx") },
      status: Boolean(tx.is_provisional) || within30DayReportingLag ? "provisional" : "final",
      eventAt: txDateIso,
      firstPublicAt: txDateIso,
      contractAt: txDateIso,
      asOf: txDateIso,
      amountKrw: won.toString(),
      rawAreaSqm: hasLand ? landSqm : bldgSqm > 0 ? bldgSqm : undefined,
      quantity: landWonPerPy !== null
        ? { decimal: landWonPerPy.toString(), unit: "KRW/land-py" }
        : { decimal: won.toString(), unit: "KRW" },
      parties: "third-party",
      cause: null,
      // R6 K6: 취재 맥락 없는 단일 실거래 CSV 행은 독립 스토리 카드 리드 승격을 금지하고 전광판·비교 맥락으로만 사용한다.
      comparisonMode: "context",
    };
    facts.push(fact);
  }

  // 3) market_macro_series -> Fact
  for (const m of input.macroRows ?? []) {
    const val = Number(m.value);
    if (!Number.isFinite(val)) continue;
    const provider = String(m.provider ?? "공공통계").trim();
    const seriesCode = String(m.series_code ?? "series").trim();
    const periodLabel = String(m.period_label ?? "").trim();
    const fetchedIso = toIso(m.fetched_at, input.cutoffIso);
    const statPeriod = resolveCanonicalStatPeriodMeta(periodLabel, fetchedIso);
    const sid = `src-macro-${provider}-${seriesCode}-${periodLabel}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const citation = String(m.source_citation ?? provider).trim();

    addSource({
      id: sid,
      url: provider.toLowerCase().includes("bok")
        ? "https://ecos.bok.or.kr/"
        : provider.toLowerCase().includes("reb") || provider.toLowerCase().includes("r-one")
          ? "https://www.reb.or.kr/r-one/"
          : "https://kosis.kr/",
      publisher: `${citation} (${statPeriod.naturalPeriodKo} 기준)`,
      publishedAt: statPeriod.periodAsOfIso,
      fetchedAt: input.cutoffIso,
      locator: `${seriesCode} (${statPeriod.naturalPeriodKo})`,
      snapshotHash: `${sid}:${val}`,
      rights: "facts-only",
      attribution: citation,
    });

    facts.push({
      id: `fact-macro-${String(m.id ?? `${seriesCode}-${periodLabel}`)}`.replace(/[^a-zA-Z0-9_-]/g, "_"),
      sourceIds: [sid],
      eventId: `ev-macro-${seriesCode}-${periodLabel}`,
      region: String(m.region_key ?? "national"),
      asset: "macro",
      stage: "observation",
      structure: "macro",
      metric: `${seriesCode} (${statPeriod.naturalPeriodKo})`,
      denominator: `${m.unit ?? "%"} 공식 집계`,
      sample: { kind: "series" },
      status: m.is_provisional ? "provisional" : "final",
      eventAt: statPeriod.periodAsOfIso,
      firstPublicAt: statPeriod.periodAsOfIso,
      asOf: periodLabel || statPeriod.periodAsOfIso,
      seriesId: seriesCode,
      quantity: {
        decimal: String(val),
        unit: m.unit === "bp" ? "bp" : m.unit === "%p" ? "pp" : m.unit === "건" ? "count" : "pct",
      },
      cause: null,
      comparisonMode: "context",
    });
  }

  const basePack = {
    id: input.id,
    mode: input.mode,
    cutoff: input.cutoffIso,
    lowNews: input.lowNews,
    sources,
    facts,
    rules,
  };
  return {
    ...basePack,
    packHash: computeFactPackHash(basePack),
  };
}
