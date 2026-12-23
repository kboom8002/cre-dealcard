import {
  SPECIFIC_NEWS_CHANNELS,
  isSpecificNewsChannelId,
  type SpecificNewsChannelId,
} from "./news-channels";

export interface BrokerRegionPreset {
  id: string;
  label: string;
  shortLabel: string;
  keywords: readonly string[];
}

export const BROKER_REGION_PRESETS: readonly BrokerRegionPreset[] = [
  {
    id: "gbd",
    label: "강남·서초",
    shortLabel: "강남·서초",
    keywords: [
      "강남",
      "서초",
      "역삼",
      "삼성",
      "대치",
      "테헤란로",
      "논현",
      "신사",
      "압구정",
      "청담",
      "양재",
      "교대",
      "반포",
      "방배",
      "GBD",
    ],
  },
  {
    id: "mapo",
    label: "마포·홍대·합정",
    shortLabel: "마포·홍대",
    keywords: [
      "마포",
      "홍대",
      "합정",
      "연남",
      "동교",
      "서교",
      "상수",
      "망원",
      "공덕",
      "상암",
    ],
  },
  {
    id: "seongsu",
    label: "성수·왕십리",
    shortLabel: "성수·성동",
    keywords: ["성수", "성동", "왕십리", "뚝섬", "서울숲", "금호", "옥수", "건대", "광진"],
  },
  {
    id: "ybd",
    label: "여의도·영등포·당산",
    shortLabel: "여의도·YBD",
    keywords: ["여의도", "영등포", "당산", "문래", "양평", "구로", "가산", "마곡", "YBD"],
  },
  {
    id: "cbd",
    label: "종로·중구·용산",
    shortLabel: "도심·용산",
    keywords: [
      "종로",
      "중구",
      "을지로",
      "광화문",
      "명동",
      "충무로",
      "용산",
      "한남",
      "이태원",
      "삼각지",
      "서울역",
      "CBD",
    ],
  },
  {
    id: "songpa",
    label: "잠실·송파·강동",
    shortLabel: "잠실·송파",
    keywords: ["잠실", "송파", "문정", "가락", "방이", "석촌", "강동", "천호", "길동"],
  },
  {
    id: "bundang",
    label: "분당·판교·용인",
    shortLabel: "분당·판교",
    keywords: ["분당", "판교", "성남", "정자", "서현", "수내", "용인", "수지", "기흥", "광교", "수원"],
  },
  {
    id: "west_gyeonggi",
    label: "부천·인천·경기서부",
    shortLabel: "부천·인천",
    keywords: ["부천", "원미", "상동", "중동", "인천", "송도", "부평", "김포", "일산", "고양", "광명", "안양"],
  },
] as const;

export const DEFAULT_PREFERRED_REGIONS: readonly string[] = ["강남·서초", "마포·홍대·합정"] as const;

/**
 * L9-P02-F10: 중개인이 별도 관심 권역을 저장하지 않은 경우 사무소 소재지(`office_address`)에 맞는
 * 1순위 기본 뉴스 권역을 결정론적으로 추론한다 (예: 영등포구 → 여의도·영등포·당산).
 */
export function inferPreferredRegionsFromOfficeAddress(
  officeAddress?: string | null,
): string[] | null {
  const raw = String(officeAddress ?? "").trim();
  if (!raw) return null;
  for (const preset of BROKER_REGION_PRESETS) {
    if (preset.keywords.some((kw) => kw.length >= 2 && raw.includes(kw))) {
      return [preset.label];
    }
  }
  return null;
}

export const DEFAULT_PREFERRED_CHANNELS: readonly SpecificNewsChannelId[] = [
  "real_estate",
  "economy_finance",
  "tax_wealth",
  "commercial_trend",
] as const;

export interface BrokerNewsletterPreferences {
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  updatedAt?: string | null;
}

export function normalizePreferredRegions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 32) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
    if (cleaned.length >= 8) break;
  }
  return cleaned;
}

export function normalizePreferredChannels(raw: unknown): SpecificNewsChannelId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_PREFERRED_CHANNELS];
  const cleaned: SpecificNewsChannelId[] = [];
  const seen = new Set<SpecificNewsChannelId>();
  for (const item of raw) {
    if (!isSpecificNewsChannelId(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    cleaned.push(item);
  }
  return cleaned.length > 0 ? cleaned : [...DEFAULT_PREFERRED_CHANNELS];
}

export function normalizeBrokerPreferences(raw: unknown): BrokerNewsletterPreferences {
  if (!raw || typeof raw !== "object") {
    return {
      preferredRegions: [...DEFAULT_PREFERRED_REGIONS],
      preferredChannels: [...DEFAULT_PREFERRED_CHANNELS],
      updatedAt: null,
    };
  }
  const record = raw as Record<string, unknown>;
  const regions = normalizePreferredRegions(record.preferredRegions ?? record.specialty_regions);
  const channels = normalizePreferredChannels(record.preferredChannels ?? record.news_channels);
  return {
    preferredRegions: regions.length > 0 ? regions : [...DEFAULT_PREFERRED_REGIONS],
    preferredChannels: channels,
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : null,
  };
}

const DISTRICT_SUBZONE_SYNONYMS: Record<string, readonly string[]> = {
  강남: ["강남", "역삼", "삼성", "대치", "테헤란로", "논현", "신사", "압구정", "청담", "수서", "개포", "도곡", "GBD"],
  서초: ["서초", "반포", "방배", "양재", "교대", "잠원"],
  마포: ["마포", "홍대", "합정", "연남", "동교", "서교", "상수", "망원", "공덕", "상암"],
  홍대: ["마포", "홍대", "합정", "연남", "동교", "서교", "상수", "망원"],
  합정: ["마포", "홍대", "합정", "서교", "망원", "상수"],
  서교: ["마포", "홍대", "합정", "서교", "연남", "망원"],
  성수: ["성수", "성동", "왕십리", "뚝섬", "서울숲", "금호", "옥수"],
  성동: ["성수", "성동", "왕십리", "뚝섬", "서울숲", "금호", "옥수"],
  서울숲: ["성수", "성동", "뚝섬", "서울숲"],
  광진: ["광진", "건대", "구의", "자양", "화양"],
  여의도: ["여의도", "영등포", "YBD", "국회의사당"],
  영등포: ["여의도", "영등포", "당산", "문래", "양평", "YBD"],
  종로: ["종로", "광화문", "북촌", "서촌", "삼청동", "인사동", "경희궁길", "종각", "CBD"],
  중구: ["중구", "을지로", "명동", "충무로", "신당", "시청", "CBD"],
  용산: ["용산", "한남", "이태원", "삼각지", "신용산", "전자상가", "서울역"],
  한남: ["용산", "한남", "이태원", "삼각지"],
  송파: ["송파", "잠실", "문정", "가락", "방이", "석촌", "풍납", "신천"],
  잠실: ["송파", "잠실", "문정", "가락", "방이", "석촌", "신천"],
  강동: ["강동", "천호", "길동", "둔촌", "고덕", "명일", "암사"],
  분당: ["분당", "판교", "성남", "정자", "서현", "수내"],
  판교: ["분당", "판교", "성남", "정자"],
};

/**
 * 권역 라벨 목록(예: ["강남·서초", "마포·홍대·합정", "동교동"])을
 * 클러스터링 및 프롬프트 매칭용 세부 행정동/권역 키워드 배열로 확장합니다.
 * - 정확한 권역 프리셋("종로·중구·용산")을 지정한 경우에만 광역 프리셋 전체를 확장하고,
 *   단일 자치구/권역("용산", "송파", "성수")을 지정한 경우에는 인접 타 자치구("종로", "강동", "광진")로
 *   과잉 확장하지 않고 해당 자치구 내부 하위 지명만 정밀 확장합니다(v6 Policy 3-B).
 */
export function expandRegionKeywords(regions: readonly string[]): string[] {
  const result = new Set<string>();
  for (const rawRegion of regions) {
    const trimmed = rawRegion.trim();
    if (!trimmed) continue;
    result.add(trimmed);

    const tokens = trimmed
      .split(/[·,/|\s]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    const candidateTerms = new Set<string>([trimmed]);
    for (const token of tokens) {
      result.add(token);
      candidateTerms.add(token);
      const stripped = token.replace(/(?:구|동|시|군|역)$/, "");
      if (stripped.length >= 2) {
        result.add(stripped);
        candidateTerms.add(stripped);
      }
    }

    const exactPresets = BROKER_REGION_PRESETS.filter(
      (p) => p.label === trimmed || p.id === trimmed || p.shortLabel === trimmed,
    );
    if (exactPresets.length > 0) {
      for (const preset of exactPresets) {
        for (const kw of preset.keywords) {
          result.add(kw);
        }
      }
      continue;
    }

    let matchedDistrict = false;
    for (const term of candidateTerms) {
      const subzones = DISTRICT_SUBZONE_SYNONYMS[term];
      if (subzones) {
        matchedDistrict = true;
        for (const kw of subzones) result.add(kw);
      }
    }
    if (matchedDistrict) continue;

    const matchedPresets = BROKER_REGION_PRESETS.filter((p) =>
      p.keywords.some((kw) => candidateTerms.has(kw)),
    );
    for (const preset of matchedPresets) {
      for (const kw of preset.keywords) {
        result.add(kw);
      }
    }
  }
  return Array.from(result);
}

/**
 * 보유 매물 주소/제목에서 권역 프리셋 또는 지역 키워드를 자동 추출합니다.
 */
export function extractRegionsFromDeals(
  deals: ReadonlyArray<{ title?: string | null; address?: string | null }>,
): string[] {
  const matchedPresets = new Set<string>();
  const extraTokens = new Set<string>();

  for (const deal of deals) {
    const text = `${deal.title ?? ""} ${deal.address ?? ""}`.trim();
    if (!text) continue;

    for (const preset of BROKER_REGION_PRESETS) {
      if (preset.keywords.some((kw) => text.includes(kw))) {
        matchedPresets.add(preset.label);
      }
    }

    const addrParts = (deal.address ?? "")
      .split(/\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2 && /[구동시]$/.test(p));
    for (const part of addrParts.slice(0, 2)) {
      extraTokens.add(part);
    }
  }

  return Array.from(new Set([...matchedPresets, ...extraTokens]));
}

export function getPreferredChannelLabels(channels: readonly SpecificNewsChannelId[]): string[] {
  return channels.map((id) => {
    const meta = SPECIFIC_NEWS_CHANNELS.find((c) => c.id === id);
    return meta ? meta.shortLabel : id;
  });
}

const brokerPreferencesMemoryStore = new Map<string, BrokerNewsletterPreferences>();

export function getBrokerPreferencesFromMemory(brokerId: string): BrokerNewsletterPreferences {
  const key = String(brokerId || "").trim();
  const cached = key ? brokerPreferencesMemoryStore.get(key) : undefined;
  if (cached) {
    return {
      preferredRegions: [...cached.preferredRegions],
      preferredChannels: [...cached.preferredChannels],
      updatedAt: cached.updatedAt ?? null,
    };
  }
  return {
    preferredRegions: [...DEFAULT_PREFERRED_REGIONS],
    preferredChannels: [...DEFAULT_PREFERRED_CHANNELS],
    updatedAt: null,
  };
}

export function saveBrokerPreferencesToMemory(
  brokerId: string,
  prefs: Partial<BrokerNewsletterPreferences>,
): BrokerNewsletterPreferences {
  const normalized = normalizeBrokerPreferences({
    ...prefs,
    updatedAt: prefs.updatedAt ?? new Date().toISOString(),
  });
  const key = String(brokerId || "").trim();
  if (key) {
    brokerPreferencesMemoryStore.set(key, normalized);
  }
  return normalized;
}

