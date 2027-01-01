import {
  formatCanonicalBlindAreaBand,
  formatBlindOfficialLandPriceBand,
  formatNonInflatingBlindParking,
  getCanonicalBlindAreaBoundsPy,
  maskBlindHighlightSpecProse,
  maskImAddressInProse,
  maskImAddressToDong,
  maskImTenantCellPair,
  maskImTenantDisplay,
  replaceTenantBrandInKoreanProse,
  resolveImDisclosurePolicy,
  scrubExactAreasInProse,
  type ImDisclosurePolicy,
} from '../disclosure-policy';
import { projectImDisplaySnapshot } from '../im-snapshot-projector';
import {
  buildDisclosureDenyTokens,
  sanitizeTextWithDisclosurePolicy,
  type DisclosureDenyTokens,
} from '../export-leak-scanner';
import { formatPyeong } from '@/lib/utils/area-conversion';
import { LIVE_LAND_SOURCE_LABEL } from './binder/data-provenance';
import { stripTrailingKoreanParticle } from '@/lib/deal-card/memo-redaction-chips';

type UnknownRecord = Record<string, unknown>;
type KvRow = [unknown, unknown];
type GenericRow = unknown[];

const antiTriangulatedSections = new WeakSet<object>();

interface TenantCandidate {
  name: string;
  use: string;
}

const GENERIC_TENANT_OR_USE_TERMS = new Set([
  '자가',
  '자가사용',
  '공실',
  '임대',
  '임대중',
  '근린생활',
  '근린생활시설',
  '근생',
  '사무실',
  '오피스',
  '상가',
  '학원',
  '약국',
  '병원',
  '의원',
  '카페',
  '음식점',
  '식당',
  '미용실',
  '제과점',
  '편의점',
  '은행',
  '주차장',
  '창고',
  '고시원',
  '소매점',
  '매장',
  '점포',
  '기타',
  '업무시설',
  '판매시설',
  '교육연구시설',
  '의료시설',
  '임차업종',
  '상호 비공개',
  '미확인',
  '확인 중',
  '확인중',
  '미입력',
  '미기재',
  '해당없음',
  '해당 없음',
  '전세',
  '전세(월세 없음)',
  '무상',
  '임대료 미확인',
  '임대 여부 미확인',
  '임대 중',
  '-',
  '—',
]);

const PROTECTED_BROKER_KEYS = new Set([
  'brokerContact',
  'brokerName',
  'representativeName',
  'companyName',
  'brokerPhone',
  'brokerEmail',
  'registrationNo',
  'officeAddress',
  'logoUrl',
  'coverImageUrl',
  'photoUrl',
  'mapImageUrl',
  'cadastralImage',
  'zoningMapImage',
  'resolvedCoverImageUri',
  'resolvedPhotoUri',
  'resolvedMapDataUri',
  'resolvedCadastralDataUri',
  'url',
  'resolvedUri',
]);

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskAddressTextInString(
  raw: string,
  policy: ImDisclosurePolicy,
  rawAddresses: string[],
  deny: DisclosureDenyTokens,
): string {
  if (!raw) return raw;
  let out = raw;
  if (policy.hideAddressDetail) {
    for (const cand of rawAddresses) {
      if (!cand || cand.length < 4) continue;
      const masked = maskImAddressToDong(cand, policy);
      if (masked && masked !== cand && out.includes(cand)) {
        out = out.split(cand).join(masked === '상세 위치 비공개' ? '' : masked);
      }
    }
  }
  return sanitizeTextWithDisclosurePolicy(out, 'address', policy, deny);
}

export function collapseRepeatedBlindTenantPlaceholders(text: string): string {
  if (!text) return text;
  let out = String(text);
  // Collapse repeated blind placeholders (e.g. "임차업종·임차업종·임차업종·임차업종 업종이" -> "복수 임차 업종이")
  out = out.replace(
    /(?:임차업종|임차인\(상호\s*비공개\)|비공개\s*임차인)(?:\s*[·,/]\s*(?:임차업종|임차인\(상호\s*비공개\)|비공개\s*임차인))+/g,
    '복수 임차인',
  );
  out = out.replace(/복수\s*임차인\s*업종이/g, '복수 임차 업종이');
  out = out.replace(/복수\s*임차인\s*업종/g, '복수 임차 업종');
  // Deduplicate consecutive identical sector tokens separated by middle dot
  out = out.replace(/([가-힣A-Za-z0-9]{2,10})(?:·\1)+/g, '$1');
  return out;
}

function maskKnownTenantNamesInText(
  raw: string,
  tenantNames: readonly TenantCandidate[],
  policy: ImDisclosurePolicy,
): string {
  if (!raw || !policy.hideTenantNames || tenantNames.length === 0) return raw;
  const sorted = [...tenantNames].sort((a, b) => b.name.trim().length - a.name.trim().length);
  let out = raw;
  for (const { name, use } of sorted) {
    const trimmed = name.trim();
    const trimmedUse = use.trim();
    if (
      trimmed.length < 2 ||
      GENERIC_TENANT_OR_USE_TERMS.has(trimmed) ||
      (trimmedUse && trimmed === trimmedUse)
    ) {
      continue;
    }
    const replacement =
      trimmedUse && trimmedUse !== '-' && trimmedUse !== trimmed ? trimmedUse : '임차업종';
    out = replaceTenantBrandInKoreanProse(out, trimmed, replacement);
  }
  return collapseRepeatedBlindTenantPlaceholders(out);
}

function maskIntegratedContractNoteInBlind(
  raw: string,
  policy: ImDisclosurePolicy,
): string {
  if (!raw || !policy.hideTenantNames) return raw;
  return raw.replace(
    /([가-힣A-Za-z0-9&().-]{2,20})\s+(통합\s*(?:계약|임대)|일괄\s*(?:계약|임대))/g,
    (match, candidate: string, contractKind: string) => {
      const cleaned = candidate.trim();
      const compactKind = contractKind.replace(/\s+/g, '');
      if (
        !cleaned ||
        GENERIC_TENANT_OR_USE_TERMS.has(cleaned) ||
        /^(?:지하|지상|전층|복층|옥탑|임차인|비공개|B?\d+(?:[~-]\d+)?층?)$/i.test(cleaned)
      ) {
        return match;
      }
      return `${compactKind}(상호 비공개)`;
    },
  );
}

function maskRentRollRowArray(
  row: GenericRow,
  headers: readonly string[] | undefined,
  policy: ImDisclosurePolicy,
  deny: DisclosureDenyTokens,
): GenericRow {
  if (!Array.isArray(row) || row.length === 0) return row;
  const firstCell = String(row[0] ?? '').trim();
  if (/^(?:합계|총계|소계|Total|Summary)$/i.test(firstCell)) {
    return row.map((c) =>
      typeof c === 'string'
        ? maskIntegratedContractNoteInBlind(
            sanitizeTextWithDisclosurePolicy(c, 'prose', policy, deny),
            policy,
          )
        : c,
    );
  }
  const next = [...row];
  const rowHasUnconfirmed = row.some((c) => /미확인/.test(String(c ?? '')));
  if (next.length >= 12) {
    const pair = maskImTenantCellPair(
      {
        tenant: String(next[3] ?? ''),
        use: String(next[2] ?? ''),
        ...(rowHasUnconfirmed ? { status: 'unconfirmed' } : {}),
      },
      policy,
    );
    next[3] = pair.tenant;
    if (pair.use && pair.use !== '-') next[2] = pair.use;
  } else {
    const hasProCols =
      Array.isArray(headers) && headers.length === 7 && headers[0] === '호실';
    if (hasProCols || (next.length === 7 && !headers)) {
      next[1] = maskImTenantDisplay(
        { use: String(next[1] ?? ''), ...(rowHasUnconfirmed ? { status: 'unconfirmed' } : {}) },
        policy,
        '-',
      );
    } else if (next.length >= 3) {
      const pair = maskImTenantCellPair(
        {
          tenant: String(next[1] ?? ''),
          use: String(next[2] ?? ''),
          ...(rowHasUnconfirmed ? { status: 'unconfirmed' } : {}),
        },
        policy,
      );
      next[1] = pair.tenant;
      next[2] = pair.use;
    }
  }
  return next.map((c) =>
    typeof c === 'string'
      ? maskIntegratedContractNoteInBlind(
          sanitizeTextWithDisclosurePolicy(c, 'prose', policy, deny),
          policy,
        )
      : c,
  );
}

function sanitizeImageCaption(
  rawCaption: unknown,
  policy: ImDisclosurePolicy,
  deny: DisclosureDenyTokens,
  fallback = '현장 사진',
): string {
  const s = String(rawCaption ?? '').trim();
  if (!s) return '';
  const cleaned = sanitizeTextWithDisclosurePolicy(s, 'caption', policy, deny);
  return cleaned || fallback;
}

function sanitizeGenericSectionDeep(
  value: unknown,
  policy: ImDisclosurePolicy,
  tenantNames: readonly TenantCandidate[],
  rawAddresses: string[],
  deny: DisclosureDenyTokens,
  keyHint = '',
  depth = 0,
): unknown {
  if (depth > 6 || value == null) return value;
  if (PROTECTED_BROKER_KEYS.has(keyHint)) return value;

  if (typeof value === 'string') {
    if (/^(?:https?:\/\/|data:image\/|\/api\/|\/test-images\/)/i.test(value.trim())) {
      return value;
    }
    const withTenants = maskKnownTenantNamesInText(value, tenantNames, policy);
    if (/소재지|지번|주소|위치|location|address/i.test(keyHint)) {
      return maskAddressTextInString(withTenants, policy, rawAddresses, deny);
    }
    return sanitizeTextWithDisclosurePolicy(withTenants, 'prose', policy, deny);
  }

  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizeGenericSectionDeep(item, policy, tenantNames, rawAddresses, deny, keyHint, depth + 1),
    );
  }

  const rec = asRecord(value);
  if (rec) {
    const out: UnknownRecord = {};
    for (const [k, v] of Object.entries(rec)) {
      if (PROTECTED_BROKER_KEYS.has(k)) {
        out[k] = v;
        continue;
      }
      if (/^(?:private_memo|privateMemo|internal_memo|internalMemo|owner_phone|ownerPhone)$/i.test(k)) {
        continue;
      }
      if (policy.hideOwnerContact && k === 'sellerContact') {
        continue;
      }
      out[k] = sanitizeGenericSectionDeep(v, policy, tenantNames, rawAddresses, deny, k, depth + 1);
    }
    return out;
  }

  return value;
}

export function applyImDisclosurePolicyToDeck(
  dataMap: Record<string, unknown>,
  rawPolicy: Partial<ImDisclosurePolicy> | null | undefined,
  docBody?: UnknownRecord | null,
  building?: UnknownRecord | null,
  broker?: UnknownRecord | null,
): void {
  const policy = resolveImDisclosurePolicy(rawPolicy);
  const ssot = asRecord(docBody?.ssot_summary) ?? {};
  const heroCard = asRecord(docBody?.heroCard);
  const rawAddresses = Array.from(
    new Set(
      [
        ssot.address,
        ssot.road_address,
        ssot.jibun_address,
        docBody?.resolved_address,
        docBody?.address,
        docBody?.road_address,
        docBody?.jibun_address,
        heroCard?.address,
        building?.address,
        building?.raw_address,
        building?.road_address,
        building?.jibun_address,
      ]
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => v.length >= 4),
    ),
  ).sort((a, b) => b.length - a.length);

  const floorLeases: UnknownRecord[] = [
    ...(Array.isArray(docBody?.floor_leases) ? docBody.floor_leases : []),
    ...(Array.isArray(docBody?.rent_roll) ? docBody.rent_roll : []),
    ...(Array.isArray(docBody?.rentRoll) ? docBody.rentRoll : []),
    ...(Array.isArray(docBody?.expected_rent_roll) ? docBody.expected_rent_roll : []),
    ...(Array.isArray(docBody?.expectedRentRoll) ? docBody.expectedRentRoll : []),
  ]
    .map((item) => asRecord(item))
    .filter((item): item is UnknownRecord => item !== null);

  const tenantNames: TenantCandidate[] = Array.from(
    new Map(
      floorLeases
        .flatMap((l) => {
          const rawName = String(l.tenant_name ?? l.tenantName ?? l.tenant ?? '').trim();
          const rawUse = String(l.use ?? l.tenant_type ?? l.sector ?? '').trim();
          if (!rawName || /^(?:공실|자가사용|-)$/.test(rawName)) return [];
          const strippedArea = rawName
            .replace(/^\d+(?:,\d{3})*(?:\.\d+)?\s*(?:평|㎡|m2|m²)\s*/i, '')
            .trim();
          const coreBrand = stripTrailingKoreanParticle(strippedArea);
          const safeUse =
            rawUse && rawUse !== rawName && rawUse !== coreBrand && GENERIC_TENANT_OR_USE_TERMS.has(rawUse)
              ? rawUse
              : '임차업종';
          const pairs: Array<readonly [string, TenantCandidate]> = [];
          for (const variant of [rawName, strippedArea, coreBrand]) {
            if (variant.length >= 2 && !GENERIC_TENANT_OR_USE_TERMS.has(variant)) {
              pairs.push([variant, { name: variant, use: safeUse }] as const);
            }
          }
          return pairs;
        }),
    ).values(),
  ).sort((a, b) => b.name.length - a.name.length);

  const closingContact = asRecord(asRecord(dataMap['closing'])?.brokerContact);
  const deny = buildDisclosureDenyTokens({
    docBody,
    building,
    title: asRecord(dataMap['cover'])?.title as string | undefined,
    broker: broker ?? closingContact,
    policy,
  });

  const maskProse = (text: string): string => {
    const t = policy.hideTenantNames
      ? maskKnownTenantNamesInText(text, tenantNames, policy)
      : text;
    const m = policy.hideAddressDetail ? maskImAddressInProse(t, policy) : t;
    return sanitizeTextWithDisclosurePolicy(m, 'prose', policy, deny);
  };

  const maskKvRows = (rows: unknown[]): KvRow[] =>
    rows.map((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) {
        return [undefined, undefined];
      }
      const [k, v] = entry;
      const kStr = String(k);
      if (/소재지|지번|주소|위치|도로/.test(kStr)) {
        return [k, maskAddressTextInString(String(v ?? ''), policy, rawAddresses, deny)];
      }
      // F-09: 사용승인일은 일반 지번/문자 스크러빙 전에 연대 구간으로 안전 변환 (2019-05-30 -> -30 절단 방지)
      if (/사용승인/.test(kStr) && policy.hideAddressDetail) {
        const rawDate = String(v ?? '').trim();
        if (rawDate.includes('년대')) {
          return [k, rawDate.replace(/\s*\([^)]*NDA 후[^)]*\)/g, '').trim()];
        }
        const yrMatch = rawDate.match(/((?:19|20)\d{2})/);
        const yr = yrMatch ? Number(yrMatch[1]) : Number(ssot.built_year ?? ssot.use_apr_year ?? 0);
        const dl = bracketYearDecadeLabel(yr);
        return [k, dl || (rawDate && !/^-\d{1,2}$/.test(rawDate) ? rawDate : '연대 정보 비공개')];
      }
      return [k, maskProse(String(v ?? ''))];
    });

  // ── 1. Cover ──
  const cover = asRecord(dataMap['cover']);
  if (cover) {
    if (policy.hideAddressDetail) {
      cover.isBlind = true;
      cover.disclosureScopeLabel = '동 단위 비공개';
    }
    if (cover.address) {
      cover.address = maskAddressTextInString(String(cover.address), policy, rawAddresses, deny);
    }
    if (cover.title) {
      cover.title = sanitizeTextWithDisclosurePolicy(
        maskKnownTenantNamesInText(String(cover.title), tenantNames, policy),
        'title',
        policy,
        deny,
      );
    }
    if (cover.subtitle) {
      cover.subtitle = maskProse(String(cover.subtitle));
    }
    if (cover.coverPhotoCaption) {
      cover.coverPhotoCaption = sanitizeImageCaption(cover.coverPhotoCaption, policy, deny);
    }
  }

  // ── 2. Building ──
  const buildingSection = asRecord(dataMap['building']);
  if (buildingSection) {
    if (buildingSection.address) {
      buildingSection.address = maskAddressTextInString(
        String(buildingSection.address),
        policy,
        rawAddresses,
        deny,
      );
    }
    if (buildingSection.photoCaption) {
      buildingSection.photoCaption = sanitizeImageCaption(buildingSection.photoCaption, policy, deny);
    }
    if (typeof buildingSection.content === 'string') {
      buildingSection.content = maskProse(buildingSection.content);
    }
    if (Array.isArray(buildingSection.assetHighlights)) {
      buildingSection.assetHighlights = buildingSection.assetHighlights.map((h) =>
        maskProse(String(h ?? '')),
      );
    }
    if (Array.isArray(buildingSection.overviewRows)) {
      buildingSection.overviewRows = maskKvRows(buildingSection.overviewRows);
    }
    if (Array.isArray(buildingSection.rows)) {
      buildingSection.rows = maskKvRows(buildingSection.rows);
    }
    const left = asRecord(buildingSection.left);
    if (left) {
      if (typeof left.sub === 'string') left.sub = maskProse(left.sub);
      if (Array.isArray(left.rows)) left.rows = maskKvRows(left.rows);
    }
    const right = asRecord(buildingSection.right);
    if (right) {
      if (typeof right.sub === 'string') right.sub = maskProse(right.sub);
      if (Array.isArray(right.rows)) right.rows = maskKvRows(right.rows);
    }
  }

  // ── 3. Location & Commute ──
  for (const locKey of ['location', 'commute']) {
    const loc = asRecord(dataMap[locKey]);
    if (!loc || antiTriangulatedSections.has(loc)) continue;
    if (policy.hideAddressDetail) {
      // P01 F-01: 동까지만 비공개 시 실제 핀 지도 좌표/이미지/근접 상점 POI를 무조건 제거
      loc.isBlind = true;
      delete loc.coordinates;
      delete loc.mapImageUrl;
      delete loc.brokerMapImage;
      delete loc.brokerMapCaption;
      delete loc.poiSpots;
      delete loc.poiCandidates;
      delete loc.macroTransitImage;
      delete loc.macroTransitLabels;
    }
    if (loc.address) {
      loc.address = maskAddressTextInString(String(loc.address), policy, rawAddresses, deny);
    }
    if (loc.areaSignal) {
      loc.areaSignal = maskAddressTextInString(String(loc.areaSignal), policy, rawAddresses, deny);
    }
    if (typeof loc.sub === 'string') {
      loc.sub = maskProse(loc.sub);
    }
    if (typeof loc.callout === 'string') {
      loc.callout = maskProse(loc.callout);
    }
    if (typeof loc.locationCallout === 'string') {
      loc.locationCallout = maskProse(loc.locationCallout);
    }
    if (Array.isArray(loc.rows)) {
      loc.rows = maskKvRows(loc.rows);
    }
    if (Array.isArray(loc.mentionTexts)) {
      loc.mentionTexts = loc.mentionTexts.map((t) => maskProse(String(t ?? '')));
    }
    const locLeft = asRecord(loc.left);
    if (locLeft) {
      if (locLeft.twoLineAddress) {
        locLeft.twoLineAddress = maskAddressTextInString(
          String(locLeft.twoLineAddress),
          policy,
          rawAddresses,
          deny,
        );
      }
      if (typeof locLeft.sub === 'string') {
        locLeft.sub = maskAddressTextInString(locLeft.sub, policy, rawAddresses, deny);
      }
      if (typeof locLeft.caption === 'string') {
        locLeft.caption = sanitizeImageCaption(locLeft.caption, policy, deny);
      }
    }
    const locRight = asRecord(loc.right);
    if (locRight) {
      if (typeof locRight.sub === 'string') {
        locRight.sub = maskProse(locRight.sub);
      }
      if (typeof locRight.callout === 'string') {
        locRight.callout = maskProse(locRight.callout);
      }
      if (Array.isArray(locRight.rows)) {
        locRight.rows = maskKvRows(locRight.rows);
      }
      if (Array.isArray(locRight.locationGrades)) {
        locRight.locationGrades = (locRight.locationGrades as UnknownRecord[]).map((g) => {
          if (!g || typeof g !== 'object') return g;
          return {
            ...g,
            ...(typeof g.label === 'string' ? { label: maskProse(g.label) } : {}),
            ...(typeof g.basis === 'string' ? { basis: maskProse(g.basis) } : {}),
          };
        });
      }
      if (typeof locRight.locationGradesNote === 'string') {
        locRight.locationGradesNote = maskProse(locRight.locationGradesNote);
      }
    }
  }

  // ── 4. Land ──
  const land = asRecord(dataMap['land']);
  if (land) {
    if (land.address) {
      land.address = maskAddressTextInString(String(land.address), policy, rawAddresses, deny);
    }
    if (land.jibunAddress) {
      land.jibunAddress = maskAddressTextInString(
        String(land.jibunAddress),
        policy,
        rawAddresses,
        deny,
      );
    }
    if (typeof land.areaSignal === 'string') {
      land.areaSignal = maskAddressTextInString(land.areaSignal, policy, rawAddresses, deny);
    }
    if (Array.isArray(land.overviewRows)) {
      land.overviewRows = maskKvRows(land.overviewRows);
    }
    if (policy.hideAddressDetail) {
      delete land.nativeLotBadge;
      delete land.ordinanceReference;
      if (Array.isArray(land.multiParcels)) {
        land.multiParcels = land.multiParcels.map((p, idx) => {
          const parcelRec = asRecord(p);
          return parcelRec
            ? { ...parcelRec, jibun: `필지 ${idx + 1} (번지 비공개)` }
            : { jibun: `필지 ${idx + 1} (번지 비공개)` };
        });
      }
      if (Array.isArray(land.parcelRows)) {
        land.parcelRows = land.parcelRows.map((p, idx) => {
          const parcelRec = asRecord(p);
          return parcelRec
            ? { ...parcelRec, jibun: `필지 ${idx + 1} (번지 비공개)` }
            : p;
        });
      }
      if (Array.isArray(land.tableRows)) {
        land.tableRows = land.tableRows.map((r, idx) => {
          if (!Array.isArray(r) || r.length === 0) return r;
          const head = String(r[0] ?? '').trim();
          if (/^(?:합계|총계|소계)$/.test(head)) return r;
          const copy = [...r];
          if (/\d+(?:-\d+)?/.test(head)) {
            copy[0] = `필지 ${idx + 1} (번지 비공개)`;
          }
          return copy.map((c) => (typeof c === 'string' ? maskProse(c) : c));
        });
      }
    }
    const luc = asRecord(land.landUseConfirm);
    if (luc?.jibunAddress) {
      land.landUseConfirm = {
        ...luc,
        jibunAddress: maskAddressTextInString(String(luc.jibunAddress), policy, rawAddresses, deny),
      };
    }
    // Sanitize nested ssot / building / body refs on land so A27 never pulls raw unmasked strings
    for (const refKey of ['ssot', 'ssot_summary', 'building', 'body']) {
      const refObj = asRecord(land[refKey]);
      if (refObj) {
        const cloned: UnknownRecord = { ...refObj };
        delete cloned.private_memo;
        delete cloned.privateMemo;
        delete cloned.internal_memo;
        delete cloned.owner_phone;
        delete cloned.ownerPhone;
        if (typeof cloned.address === 'string') {
          cloned.address = maskAddressTextInString(cloned.address, policy, rawAddresses, deny);
        }
        if (typeof cloned.road_address === 'string') {
          cloned.road_address = maskAddressTextInString(cloned.road_address, policy, rawAddresses, deny);
        }
        if (typeof cloned.jibun_address === 'string') {
          cloned.jibun_address = maskAddressTextInString(cloned.jibun_address, policy, rawAddresses, deny);
        }
        if (typeof cloned.building_name === 'string') {
          cloned.building_name = sanitizeTextWithDisclosurePolicy(cloned.building_name, 'title', policy, deny);
        }
        if (typeof cloned.raw_text === 'string') {
          cloned.raw_text = maskProse(cloned.raw_text);
        }
        land[refKey] = cloned;
      }
    }
  }

  // ── 5. Yield Formula ──
  const yieldFormula = asRecord(dataMap['yieldFormula']);
  if (yieldFormula) {
    if (yieldFormula.address) {
      yieldFormula.address = maskAddressTextInString(
        String(yieldFormula.address),
        policy,
        rawAddresses,
        deny,
      );
    }
    if (typeof yieldFormula.areaSignal === 'string') {
      yieldFormula.areaSignal = maskAddressTextInString(
        yieldFormula.areaSignal,
        policy,
        rawAddresses,
        deny,
      );
    }
    if (typeof yieldFormula.stabilizedAssumption === 'string') {
      yieldFormula.stabilizedAssumption = maskProse(yieldFormula.stabilizedAssumption);
    }
    if (Array.isArray(yieldFormula.marketComps)) {
      yieldFormula.marketComps = yieldFormula.marketComps.map((c) => {
        const rec = asRecord(c);
        if (!rec) return c;
        return {
          ...rec,
          ...(typeof rec.location === 'string'
            ? { location: maskAddressTextInString(rec.location, policy, rawAddresses, deny) }
            : {}),
          ...(typeof rec.address === 'string'
            ? { address: maskAddressTextInString(rec.address, policy, rawAddresses, deny) }
            : {}),
          ...(typeof rec.name === 'string' ? { name: maskProse(rec.name) } : {}),
          ...(typeof rec.note === 'string' ? { note: maskProse(rec.note) } : {}),
        };
      });
    }
  }

  // ── 6. Summary ──
  const summary = asRecord(dataMap['summary']);
  if (summary) {
    if (Array.isArray(summary.metrics)) {
      summary.metrics = summary.metrics.map((m) => {
        const rec = asRecord(m);
        if (!rec) return m;
        const isAddrMetric = /소재지|주소|위치/.test(String(rec.label || ''));
        return {
          ...rec,
          value: isAddrMetric
            ? maskAddressTextInString(String(rec.value || ''), policy, rawAddresses, deny)
            : maskProse(String(rec.value || '')),
          ...(typeof rec.sub === 'string' ? { sub: maskProse(rec.sub) } : {}),
        };
      });
    }
    if (Array.isArray(summary.keyPoints)) {
      summary.keyPoints = summary.keyPoints.map((pt) => {
        let masked = maskProse(String(pt ?? ''));
        if (policy.hideTenantNames && /(?:복수\s*임차|임차업종)[\s\S]{0,20}업종이\s*임대차\s*명부에\s*기재돼\s*있습니다/.test(masked)) {
          const sectorList = Array.from(
            new Set(
              tenantNames
                .map((t) => t.use)
                .filter((u) => u && u !== '임차업종' && GENERIC_TENANT_OR_USE_TERMS.has(u)),
            ),
          ).slice(0, 3);
          const uniqueBrandCount = new Set(tenantNames.map((t) => stripTrailingKoreanParticle(t.name))).size;
          const summaryPhrase =
            sectorList.length > 0
              ? `${sectorList.join('·')}${uniqueBrandCount > sectorList.length ? ` 등 ${uniqueBrandCount}개` : ''} 임차인이`
              : '복수 임차인이';
          masked = masked.replace(
            /[^,.!?]{0,100}?(?:복수\s*임차|임차업종)[^,.!?]{0,40}?업종이\s*임대차\s*명부에\s*기재돼\s*있습니다/,
            `${summaryPhrase} 임대차 명부에 기재돼 있습니다`,
          );
        }
        return collapseRepeatedBlindTenantPlaceholders(masked);
      });
    }
    if (Array.isArray(summary.callouts)) {
      summary.callouts = summary.callouts.map((c) => maskProse(String(c ?? '')));
    }
    if (typeof summary.leadSentence === 'string') {
      summary.leadSentence = maskProse(summary.leadSentence);
    }
    if (typeof summary.content === 'string') {
      summary.content = maskProse(summary.content);
    }
    if (Array.isArray(summary.complementaryLedgerRows)) {
      summary.complementaryLedgerRows = maskKvRows(summary.complementaryLedgerRows);
    }
    const sumHero = asRecord(summary.heroCard);
    if (sumHero) {
      summary.heroCard = {
        ...sumHero,
        ...(typeof sumHero.address === 'string'
          ? { address: maskAddressTextInString(sumHero.address, policy, rawAddresses, deny) }
          : {}),
        ...(typeof sumHero.hookText === 'string'
          ? { hookText: maskProse(sumHero.hookText) }
          : {}),
        ...(typeof sumHero.title === 'string'
          ? { title: sanitizeTextWithDisclosurePolicy(sumHero.title, 'title', policy, deny) }
          : {}),
        ...(Array.isArray(sumHero.keyPoints)
          ? { keyPoints: sumHero.keyPoints.map((p) => maskProse(String(p ?? ''))) }
          : {}),
      };
    }
    const sumSsot = asRecord(summary.ssot_summary);
    if (sumSsot) {
      const cloned: UnknownRecord = { ...sumSsot };
      delete cloned.private_memo;
      delete cloned.privateMemo;
      delete cloned.internal_memo;
      delete cloned.owner_phone;
      delete cloned.ownerPhone;
      if (typeof cloned.address === 'string') {
        cloned.address = maskAddressTextInString(cloned.address, policy, rawAddresses, deny);
      }
      if (typeof cloned.road_address === 'string') {
        cloned.road_address = maskAddressTextInString(cloned.road_address, policy, rawAddresses, deny);
      }
      if (typeof cloned.jibun_address === 'string') {
        cloned.jibun_address = maskAddressTextInString(cloned.jibun_address, policy, rawAddresses, deny);
      }
      if (typeof cloned.building_name === 'string') {
        cloned.building_name = sanitizeTextWithDisclosurePolicy(cloned.building_name, 'title', policy, deny);
      }
      summary.ssot_summary = cloned;
    }
  }

  // ── 7. Gallery ──
  const maskedBldgLeftRows = Array.isArray(asRecord(asRecord(dataMap['building'])?.left)?.rows)
    ? (asRecord(asRecord(dataMap['building'])?.left)!.rows as unknown[])
    : null;
  for (const key of Object.keys(dataMap)) {
    if (key !== 'gallery' && !key.startsWith('gallery_')) continue;
    const gal = asRecord(dataMap[key]);
    if (!gal) continue;
    if (typeof gal.content === 'string' && gal.content) {
      gal.content = maskProse(gal.content);
    }
    if (Array.isArray(gal.specRows)) {
      gal.specRows = maskedBldgLeftRows ? [...maskedBldgLeftRows] : maskKvRows(gal.specRows);
    }
    if (policy.hideTenantNames && Array.isArray(gal.rentRollRows)) {
      const rrSec = asRecord(dataMap['rentRoll']);
      const rrHeaders = Array.isArray(rrSec?.tableHead)
        ? rrSec.tableHead.map((h) => String(h ?? ''))
        : undefined;
      gal.rentRollRows = gal.rentRollRows.map((r) =>
        Array.isArray(r) ? maskRentRollRowArray(r, rrHeaders, policy, deny) : r,
      );
    }
    if (Array.isArray(gal.photos)) {
      gal.photos = gal.photos.map((p) => {
        const rec = asRecord(p);
        if (!rec) return p;
        return {
          ...rec,
          ...(typeof rec.caption === 'string'
            ? { caption: sanitizeImageCaption(rec.caption, policy, deny) }
            : {}),
          ...(typeof rec.name === 'string'
            ? { name: sanitizeImageCaption(rec.name, policy, deny) }
            : {}),
        };
      });
    }
  }

  // ── 8. Rent Roll & Expected Rent Roll ──
  for (const key of Object.keys(dataMap)) {
    if (key !== 'rentRoll' && !key.startsWith('rentRoll_') && key !== 'expectedRentRoll') {
      continue;
    }
    const sec = asRecord(dataMap[key]);
    if (!sec) continue;
    if (policy.hideTenantNames) {
      const firstTable = Array.isArray(sec.tables) ? asRecord(sec.tables[0]) : null;
      const headers: string[] | undefined = Array.isArray(sec.tableHead)
        ? sec.tableHead.map((h) => String(h ?? ''))
        : Array.isArray(firstTable?.headers)
          ? firstTable.headers.map((h) => String(h ?? ''))
          : undefined;
      if (Array.isArray(sec.tableRows)) {
        sec.tableRows = sec.tableRows.map((r) =>
          Array.isArray(r) ? maskRentRollRowArray(r, headers, policy, deny) : r,
        );
      }
      if (Array.isArray(sec.tables)) {
        sec.tables = sec.tables.map((t) => {
          const tableRec = asRecord(t);
          if (!tableRec) return t;
          const tableHeaders = Array.isArray(tableRec.headers)
            ? tableRec.headers.map((h) => String(h ?? ''))
            : headers;
          return {
            ...tableRec,
            rows: Array.isArray(tableRec.rows)
              ? tableRec.rows.map((r) =>
                  Array.isArray(r) ? maskRentRollRowArray(r, tableHeaders, policy, deny) : r,
                )
              : tableRec.rows,
          };
        });
      }
      for (const arrKey of [
        'fullTableRowsForStacking',
        'fullTableRowsForColumns',
        'fullTableRowsForSummary',
        'baselineRows',
      ]) {
        const rows = sec[arrKey];
        if (Array.isArray(rows)) {
          sec[arrKey] = rows.map((r) =>
            Array.isArray(r) ? maskRentRollRowArray(r, headers, policy, deny) : r,
          );
        }
      }
      if (Array.isArray(sec.stackingPlan)) {
        sec.stackingPlan = sec.stackingPlan.map((f) => {
          const rec = asRecord(f);
          if (!rec) return f;
          const maskedTenant = maskImTenantDisplay(
            {
              tenant: typeof rec.tenant === 'string' ? rec.tenant : undefined,
              use:
                typeof rec.use === 'string'
                  ? rec.use
                  : typeof rec.category === 'string'
                    ? rec.category
                    : undefined,
              isVacant: Boolean(rec.isVacant),
            },
            policy,
            '-',
          );
          return {
            ...rec,
            tenant: sanitizeTextWithDisclosurePolicy(maskedTenant, 'prose', policy, deny),
          };
        });
      }
    }
    if (Array.isArray(sec.brokerPostAcquisitionPlan)) {
      sec.brokerPostAcquisitionPlan = sec.brokerPostAcquisitionPlan.map((line) =>
        maskProse(String(line ?? '')),
      );
    }
    if (typeof sec.brokerPostAcquisitionTitle === 'string') {
      sec.brokerPostAcquisitionTitle = maskProse(sec.brokerPostAcquisitionTitle);
    }
    if (typeof sec.rentrollFactsNote === 'string') {
      sec.rentrollFactsNote = maskIntegratedContractNoteInBlind(
        maskProse(sec.rentrollFactsNote),
        policy,
      );
    }
    if (typeof sec.commonNote === 'string') {
      sec.commonNote = maskIntegratedContractNoteInBlind(
        maskProse(sec.commonNote),
        policy,
      );
    }
    const v25Panel = asRecord(sec.v25IncomePanel);
    if (v25Panel) {
      if (typeof v25Panel.concentrationHeadline === 'string') {
        v25Panel.concentrationHeadline = maskProse(v25Panel.concentrationHeadline);
      }
      if (typeof v25Panel.concentrationDetail === 'string') {
        v25Panel.concentrationDetail = maskProse(v25Panel.concentrationDetail);
      }
      if (Array.isArray(v25Panel.bars)) {
        v25Panel.bars = v25Panel.bars.map((bar) => {
          const rec = asRecord(bar);
          return rec && typeof rec.label === 'string'
            ? { ...rec, label: maskProse(rec.label) }
            : bar;
        });
      }
    }
  }

  // ── 9. Closing ──
  const closing = asRecord(dataMap['closing']);
  if (closing) {
    if (typeof closing.closingLine === 'string') {
      closing.closingLine = maskProse(closing.closingLine);
    }
    if (typeof closing.disclaimer === 'string') {
      closing.disclaimer = maskProse(closing.disclaimer);
    }
    if (policy.hideOwnerContact) {
      delete closing.sellerContact;
    }
    if (typeof closing.footerText === 'string') {
      closing.footerText = maskProse(closing.footerText);
    }
  }

  // ── 10. Broker-extras / Risk / Generic / Remaining sections ──
  const alreadyHandled = new Set([
    'cover',
    'building',
    'location',
    'commute',
    'land',
    'yieldFormula',
    'summary',
    'closing',
    'rentRoll',
    'expectedRentRoll',
    '_yield',
  ]);
  for (const key of Object.keys(dataMap)) {
    if (
      alreadyHandled.has(key) ||
      key.startsWith('rentRoll_') ||
      key.startsWith('gallery')
    ) {
      continue;
    }
    dataMap[key] = sanitizeGenericSectionDeep(
      dataMap[key],
      policy,
      tenantNames,
      rawAddresses,
      deny,
      key,
    );
  }

  // ── 11. Blind Mode Anti-Triangulation Bracketization ──
  const isBlindMode = Boolean(
    (rawPolicy as Record<string, unknown> | null | undefined)?.isBlind ||
      policy.hideBuildingName ||
      policy.hideAddressDetail ||
      docBody?.is_blind ||
      docBody?.blind,
  );
  if (isBlindMode) {
    // Strip explicit '건물명' row from building overview & remove real exterior photos (signage/facade leak prevention, Constitution §1)
    const bldgSec = dataMap.building as {
      isBlind?: boolean;
      left?: { rows?: unknown[] };
      right?: Record<string, unknown>;
      photoUrl?: unknown;
      candidatePhotoUrls?: unknown;
      allowMapFallbackPhoto?: unknown;
      photoCaption?: unknown;
      photos?: unknown;
      resolvedPhotoUri?: unknown;
      fallbackLocationCoords?: unknown;
    } | undefined;
    if ((rawPolicy as Record<string, unknown> | null | undefined)?.hideBuildingName && Array.isArray(bldgSec?.left?.rows)) {
      bldgSec.left.rows = bldgSec.left.rows.filter(
        (r: unknown) => !(Array.isArray(r) && String(r[0] ?? '').replace(/\s+/g, '') === '건물명'),
      );
    }
    const covForPhoto = asRecord(dataMap['cover']);
    if (covForPhoto) {
      delete covForPhoto.coverImageUrl;
      delete covForPhoto.photoUrl;
      delete covForPhoto.coverPhotoCaption;
      delete covForPhoto.primaryPhotoUrl;
    }
    const isRealPhotoUrlLike = (u: unknown): boolean =>
      typeof u === 'string' &&
      u.trim().length > 0 &&
      !/\/api\/public\/map\//i.test(u) &&
      /^(?:https?:\/\/|data:image\/)/i.test(u.trim());
    const hasUploadedPhotos = Boolean(
      isRealPhotoUrlLike(bldgSec?.photoUrl) ||
        isRealPhotoUrlLike(bldgSec?.resolvedPhotoUri) ||
        (Array.isArray(bldgSec?.photos) && bldgSec.photos.some((p) => isRealPhotoUrlLike(typeof p === 'string' ? p : asRecord(p)?.url))) ||
        (Array.isArray(docBody?.photos_v2) && docBody.photos_v2.some((p) => isRealPhotoUrlLike(typeof p === 'string' ? p : asRecord(p)?.url))) ||
        (Array.isArray(docBody?.photos) && docBody.photos.some((p) => isRealPhotoUrlLike(typeof p === 'string' ? p : asRecord(p)?.url))) ||
        (Array.isArray(building?.photos) && building.photos.some((p) => isRealPhotoUrlLike(typeof p === 'string' ? p : asRecord(p)?.url))) ||
        Object.keys(dataMap).some((k) => {
          if (k !== 'gallery' && !k.startsWith('gallery_')) return false;
          const g = asRecord(dataMap[k]);
          return Array.isArray(g?.photos) && g.photos.some((p) => isRealPhotoUrlLike(typeof p === 'string' ? p : asRecord(p)?.url));
        }),
    );
    if (bldgSec) {
      bldgSec.isBlind = true;
      (bldgSec as Record<string, unknown>).hasUploadedPhotos = hasUploadedPhotos;
      delete bldgSec.photoUrl;
      delete bldgSec.candidatePhotoUrls;
      delete bldgSec.allowMapFallbackPhoto;
      delete bldgSec.photoCaption;
      delete bldgSec.photos;
      delete bldgSec.resolvedPhotoUri;
      delete bldgSec.fallbackLocationCoords;
      if (bldgSec.right && typeof bldgSec.right === 'object') {
        delete bldgSec.right.photoUrl;
        delete bldgSec.right.imageUrl;
        delete bldgSec.right.photoCaption;
        delete bldgSec.right.photos;
        (bldgSec.right as Record<string, unknown>).callouts = [];
      }
    }
    applyBlindAntiTriangulation(dataMap, docBody, building);
    // Sync single-photo gallery slides (gallery / gallery_0..N) with post-anti-triangulation building.left.rows & rentRoll.tableRows
    // and strip real photos so blind decks render buildGalleryFallbackViewModel({ isBlind: true, elevatorCount })
    const finalBlindBldgRows = Array.isArray(bldgSec?.left?.rows) ? bldgSec.left.rows : null;
    const finalBlindRentRows = Array.isArray(asRecord(dataMap['rentRoll'])?.tableRows)
      ? (asRecord(dataMap['rentRoll'])!.tableRows as unknown[])
      : null;
    for (const key of Object.keys(dataMap)) {
      if (key !== 'gallery' && !key.startsWith('gallery_')) continue;
      const gal = asRecord(dataMap[key]);
      if (!gal) continue;
      gal.isBlind = true;
      gal.photos = [];
      gal.photoUrls = [];
      delete gal.resolvedPhotos;
      if (Array.isArray(gal.specRows)) {
        gal.specRows = finalBlindBldgRows
          ? [...finalBlindBldgRows]
          : maskKvRows(gal.specRows).filter(
              (r) => !(Array.isArray(r) && String(r[0] ?? '').replace(/\s+/g, '') === '건물명'),
            );
      }
      if (Array.isArray(gal.rentRollRows) && finalBlindRentRows) {
        gal.rentRollRows = [...finalBlindRentRows];
      }
    }
  }
}

function bracketSqmRange(sqm: number, _step = 10): string {
  const b = getCanonicalBlindAreaBoundsPy(sqm);
  if (b) {
    if (b.maxPy <= 50) return '약 165㎡ 미만';
    const loSqm = Math.round((b.minPy * 3.305785) / 5) * 5;
    const hiSqm = Math.round((b.maxPy * 3.305785) / 5) * 5;
    return `약 ${loSqm.toLocaleString('ko-KR')}~${hiSqm.toLocaleString('ko-KR')}㎡`;
  }
  const lo = Math.max(50, Math.floor(sqm / 50) * 50);
  const hi = lo + 50;
  return `약 ${lo.toLocaleString('ko-KR')}~${hi.toLocaleString('ko-KR')}㎡`;
}

function bracketPyeongLabel(sqm: number): string {
  const b = getCanonicalBlindAreaBoundsPy(sqm);
  return b ? b.label : formatCanonicalBlindAreaBand(sqm);
}

function roundToNearestFive(n: number): number {
  return Math.max(5, Math.round(n / 5) * 5);
}

function formatOutwardUnitRangePerPy(askManwon: number, minPy: number, maxPy: number): string {
  if (!Number.isFinite(askManwon) || askManwon <= 0 || !Number.isFinite(minPy) || !Number.isFinite(maxPy) || minPy <= 0 || maxPy < minPy) {
    return '-';
  }
  const rawLo = askManwon / maxPy;
  const rawHi = askManwon / minPy;
  if (rawLo >= 10_000) {
    const lo = Math.floor((rawLo / 10_000) * 10) / 10;
    const hi = Math.ceil((rawHi / 10_000) * 10) / 10;
    return `약 ${lo.toFixed(1)}~${Math.max(lo, hi).toFixed(1)}억 원/평`;
  }
  const lo = Math.max(100, Math.floor(rawLo / 100) * 100);
  const hi = Math.max(lo + 100, Math.ceil(rawHi / 100) * 100);
  return `약 ${lo.toLocaleString('ko-KR')}~${hi.toLocaleString('ko-KR')}만 원/평`;
}

function bracketSqmBounds(sqm: number, step = 10): { lo: number; hi: number } {
  const lo = Math.max(step, Math.floor((sqm - step) / step) * step);
  const hi = Math.max(lo + step, Math.ceil((sqm + 7) / step) * step);
  return { lo, hi };
}

function bracketYearDecadeLabel(yr: number): string {
  if (!Number.isFinite(yr) || yr < 1900) return '';
  const decade = Math.floor(yr / 10) * 10;
  const half = yr % 10 >= 5 ? '후반' : '초반';
  return `${decade}년대 ${half}`;
}

function bracketPyeongBounds(sqm: number): { label: string; minPy: number; maxPy: number } {
  const b = getCanonicalBlindAreaBoundsPy(sqm);
  if (b) return { label: b.label, minPy: b.minPy, maxPy: b.maxPy };
  const py = Math.max(10, sqm / 3.305785);
  return { label: '상세 공개 시 제공', minPy: py, maxPy: py };
}

function extractFirstNumber(raw: string): number {
  const m = String(raw || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

function applyBlindAntiTriangulation(
  dataMap: Record<string, unknown>,
  docBody?: UnknownRecord | null,
  building?: UnknownRecord | null,
): void {
  const blindSqmFromRows = (rows: unknown[]): { landSqm: number; gfaSqm: number } => {
    let landSqm = 0;
    let gfaSqm = 0;
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 2) continue;
      const k = String(r[0] ?? '');
      const v = String(r[1] ?? '');
      if (v.includes('NDA 후') || v.includes('~')) continue;
      if (k.includes('대지') && !landSqm) landSqm = extractFirstNumber(v);
      if (k.includes('연면적') && !gfaSqm) gfaSqm = extractFirstNumber(v);
    }
    return { landSqm, gfaSqm };
  };
  const ssotMeta = asRecord(docBody?.ssot_summary) ?? {};
  const bldgMeta = asRecord(building) ?? {};
  const blindSnap = projectImDisplaySnapshot(docBody ?? null, 'blind');
  const ssotLandSqm = Number(ssotMeta.land_area_sqm ?? ssotMeta.plat_area_sqm ?? bldgMeta.land_area_sqm ?? 0) || 0;
  const ssotGfaSqm = Number(ssotMeta.total_gross_area_sqm ?? bldgMeta.total_area_sqm ?? 0) || 0;
  const ssotBcr = Number(ssotMeta.bcr_pct ?? bldgMeta.bcr_pct ?? 0) || 0;
  const ssotFar = Number(ssotMeta.far_pct ?? bldgMeta.far_pct ?? 0) || 0;
  const ssotBuiltYear = Number(ssotMeta.completion_year ?? bldgMeta.built_year ?? 0) || 0;

  // 1) Cover
  const cov = asRecord(dataMap['cover']);
  if (cov && !antiTriangulatedSections.has(cov)) {
    if (typeof cov.title === 'string') {
      cov.title = cov.title.replace(/근생\s*빌딩/g, '근린생활시설');
    }
    if (Array.isArray(cov.coverSummaryItems)) {
      cov.coverSummaryItems = cov.coverSummaryItems.map((it) => {
        const rec = asRecord(it);
        if (!rec) return it;
        const lbl = String(rec.label || '');
        if (/대지|연면적/.test(lbl)) {
          const nums = String(rec.value || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? [];
          if (nums.length >= 2) {
            return {
              ...rec,
              value: `${bracketPyeongLabel(Number(nums[0]))} / ${bracketPyeongLabel(Number(nums[1]))}`,
            };
          }
        }
        return rec;
      });
    }
    antiTriangulatedSections.add(cov);
  }

  // 2) Building (Slide 03)
  const bldg = asRecord(dataMap['building']);
  const leftForInit = asRecord(bldg?.left);
  const initExtracted = blindSqmFromRows(Array.isArray(leftForInit?.rows) ? (leftForInit.rows as KvRow[]) : []);
  const knownLandSqm = ssotLandSqm || initExtracted.landSqm;
  const knownGfaSqm = ssotGfaSqm || initExtracted.gfaSqm;
  let knownBcrApprox = ssotBcr > 0 ? roundToNearestFive(ssotBcr) : 0;
  let knownFarApprox = ssotFar > 0 ? Math.round(ssotFar / 10) * 10 : 0;
  if (bldg && !antiTriangulatedSections.has(bldg)) {
    bldg.isBlind = true;
    const bldgRight = asRecord(bldg.right);
    if (bldgRight) {
      bldgRight.callouts = [];
    }
    const left = asRecord(bldg.left);
    const rows = Array.isArray(left?.rows) ? (left.rows as KvRow[]) : [];
    if (left && rows.length > 0) {
      left.sub = '건축물 개요';
      left.rows = rows.map(([k, v]) => {
        const key = String(k ?? '');
        const val = String(v ?? '');
        if (/소재지/.test(key)) {
          const deduped = val
            .replace(/\s*\(\s*([가-힣0-9]+동(?:\d+가)?)\s*\)/g, (_m, dong) => (val.includes(dong) && val.indexOf(dong) < val.indexOf('(') ? '' : _m))
            .replace(/\s*\(\s*\)\s*/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
          return [key, deduped];
        }
        if (val.includes('~') || val.includes('평대')) {
          return [k, val.replace(/\s*·\s*NDA 후 공개/g, '').trim()];
        }
        if (/대지면적/.test(key)) {
          const sqm = knownLandSqm || extractFirstNumber(val);
          return sqm > 0 ? [key, `${bracketSqmRange(sqm)} (${bracketPyeongLabel(sqm)})`] : [key, val];
        }
        if (/연면적/.test(key)) {
          const sqm = knownGfaSqm || extractFirstNumber(val);
          return sqm > 0 ? [key, `${bracketSqmRange(sqm)} (${bracketPyeongLabel(sqm)})`] : [key, val];
        }
        if (/건폐율.*용적률/.test(key)) {
          const nums = val.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? [];
          if (nums.length >= 2) {
            const bcrApprox = roundToNearestFive(Number(nums[0]));
            const farApprox = Math.round(Number(nums[1]) / 10) * 10;
            knownBcrApprox = bcrApprox;
            knownFarApprox = farApprox;
            return [key, `약 ${bcrApprox}% / 약 ${farApprox}%`];
          }
          return [key, val];
        }
        if (/사용승인/.test(key)) {
          if (val.includes('년대')) return [key, val.replace(/\s*\([^)]*NDA 후[^)]*\)/g, '').trim()];
          const yrMatch = val.match(/(\d{4})/);
          const yr = ssotBuiltYear || (yrMatch ? Number(yrMatch[1]) : 0);
          const decadeLbl = bracketYearDecadeLabel(yr);
          return decadeLbl ? [key, `${decadeLbl}`] : [key, val];
        }
        if (/층수/.test(key)) {
          const abMatch = val.match(/지상\s*(\d+)\s*층/);
          const ab = abMatch ? Number(abMatch[1]) : 0;
          const hasBmt = /지하/.test(val);
          if (ab > 0) {
            return [key, `지상 ${ab}층 내외${hasBmt ? ' · 지하층 있음' : ''}`];
          }
          return [key, val];
        }
        if (/주차|승강기/.test(key)) {
          const hasNoElev = /승강기\s*없음|승강기\s*0대|^없음$/.test(val);
          const pMatch = val.match(/(\d+)\s*대/);
          const park = pMatch ? Number(pMatch[1]) : 0;
          const approxLabel = park > 0 ? `주차 ${formatNonInflatingBlindParking(park)}` : '';
          if (hasNoElev && approxLabel) return [key, `${approxLabel} / 승강기 없음`];
          if (hasNoElev) return [key, '승강기 없음'];
          if (approxLabel) return [key, approxLabel];
          return [key, '상세 제원 NDA 후 안내'];
        }
        return [key, val.replace(/\s*\([^)]*NDA 후[^)]*\)/g, '').trim() || val];
      });
    }
    const p2 = asRecord(bldg.priceTable2);
    const p1 = asRecord(bldg.priceTable);
    const askMan =
      blindSnap.askingPriceManwon ||
      Number(ssotMeta.asking_price_manwon ?? docBody?.asking_price_manwon ?? 0) ||
      (p1 ? extractFirstNumber(String(p1.value || '')) * 10_000 : 0);
    if (p2 && askMan > 0 && knownLandSqm > 0) {
      const landB = bracketPyeongBounds(knownLandSqm);
      const landUnitDisp =
        blindSnap.unitPrice.landDisplay !== '-'
          ? blindSnap.unitPrice.landDisplay
          : formatOutwardUnitRangePerPy(askMan, landB.minPy, landB.maxPy);
      if (knownGfaSqm > 0) {
        const gfaB = bracketPyeongBounds(knownGfaSqm);
        const gfaUnitDisp =
          blindSnap.unitPrice.gfaDisplay !== '-'
            ? blindSnap.unitPrice.gfaDisplay
            : formatOutwardUnitRangePerPy(askMan, gfaB.minPy, gfaB.maxPy);
        p2.value = `토지 ${landUnitDisp} · 연면적 ${gfaUnitDisp} (개략)`;
      } else {
        p2.value = `${landUnitDisp} (개략)`;
      }
    }
    antiTriangulatedSections.add(bldg);
  }

  // 3) Summary (Slide 02)
  const rawLeaseArr = Array.isArray(docBody?.floor_leases)
    ? docBody.floor_leases
    : Array.isArray(docBody?.rent_roll)
      ? docBody.rent_roll
      : [];
  const leasedCountBlind = rawLeaseArr.filter((item: any) => {
    if (!item || typeof item !== 'object') return false;
    if (item.is_vacant === true) return false;
    const st = String(item.lease_state ?? item.tenant_name ?? '').trim();
    return !/^(?:공실|비임대|기계실|주차장|공용부)$/.test(st);
  }).length;
  const sum = asRecord(dataMap['summary']);
  if (sum && !antiTriangulatedSections.has(sum)) {
    if (Array.isArray(sum.metrics)) {
      sum.metrics = sum.metrics.map((m) => {
        const rec = asRecord(m);
        if (!rec) return m;
        const lbl = String(rec.label || '');
        const curVal = String(rec.value || '');
        const curSub = String(rec.sub || '');
        if (curVal.includes('~') || curVal.includes('평대')) {
          return {
            ...rec,
            ...(curSub.includes('NDA 후') ? { sub: curSub.replace(/\s*·\s*NDA 후 공개/g, '').trim() } : {}),
          };
        }
        if (/대지면적/.test(lbl)) {
          const rawSqm = curVal.includes('㎡')
            ? extractFirstNumber(curVal)
            : curVal.includes('평')
              ? extractFirstNumber(curVal) / 0.3025
              : 0;
          const sqm = knownLandSqm || rawSqm;
          if (sqm > 0) {
            return { ...rec, value: bracketPyeongLabel(sqm), sub: bracketSqmRange(sqm) };
          }
        }
        if (/연면적/.test(lbl)) {
          const rawSqm = curVal.includes('㎡')
            ? extractFirstNumber(curVal)
            : curVal.includes('평')
              ? extractFirstNumber(curVal) / 0.3025
              : 0;
          const sqm = knownGfaSqm || rawSqm;
          if (sqm > 0) {
            return { ...rec, value: bracketPyeongLabel(sqm), sub: bracketSqmRange(sqm) };
          }
        }
        if (/토지\s*평당/.test(lbl)) {
          const askM = Array.isArray(sum.metrics)
            ? (sum.metrics as UnknownRecord[]).find((x) => /매매|희망가/.test(String(x?.label || '')))
            : null;
          const askMan =
            blindSnap.askingPriceManwon ||
            Number(ssotMeta.asking_price_manwon ?? docBody?.asking_price_manwon ?? 0) ||
            (askM ? extractFirstNumber(String(askM.value || '')) * 10_000 : 0);
          if (askMan > 0 && knownLandSqm > 0) {
            const landB = bracketPyeongBounds(knownLandSqm);
            const landDisp =
              blindSnap.unitPrice.landDisplay !== '-'
                ? blindSnap.unitPrice.landDisplay
                : formatOutwardUnitRangePerPy(askMan, landB.minPy, landB.maxPy);
            return { ...rec, value: landDisp, sub: '개략 단가 구간' };
          }
        }
        return rec;
      });
    }
    const scrubExactAreasInText = (txt: string): string => {
      let out = scrubExactAreasInProse(String(txt || ''));
      out = out
        .replace(/경의선\s*숲길\s*공원에?\s*정면(?:으로)?\s*접[해하고][^\s,.]*/g, '인근 공원에 인접하고')
        .replace(/경의선\s*숲길\s*(?:공원\s*)?정면/g, '공원 인접')
        .replace(/경의선\s*숲길\s*공원/g, '인근 공원')
        .replace(
          /대지\s*단차로\s*공부상\s*지하\s*1층이\s*공원\s*(?:레벨|쪽에서는)\s*지상\s*1층(?:으로|처럼)\s*직접\s*출입되는/g,
          '대지 단차를 활용해 지하층 일부가 지상에서 직접 출입되는',
        )
        .replace(/(약\s*[\d,]+\s*~\s*[\d,]+\s*평)\s*\(\s*\1[^)]*\)/g, '$1')
        .replace(/(약\s*50평\s*미만)\s*\(\s*\1[^)]*\)/g, '$1')
        .replace(/(\d{4})년\s*준공/g, (_m, yStr) => {
          const dl = bracketYearDecadeLabel(Number(yStr));
          return dl ? `${dl} 사용승인` : _m;
        })
        .replace(/도보\s*(\d{1,2})\s*분(?:\s*(?:이내|거리))?/g, (_m, minStr) => {
          const m = Number(minStr);
          if (!Number.isFinite(m) || m <= 0) return _m;
          const bucket = Math.ceil(m / 5) * 5;
          return `도보 ${bucket}분 이내`;
        })
        .replace(/\s*\([^)]*NDA 후[^)]*\)/g, '')
        .replace(/\s*·\s*약\s*\d+m/g, '')
        .replace(/\s*\(약\s*\d+m\)/g, '');
      return out.trim();
    };
    if (typeof sum.leadSentence === 'string') {
      sum.leadSentence = scrubExactAreasInText(sum.leadSentence);
    }
    if (Array.isArray(sum.keyPoints)) {
      const blindCatchmentPt = (() => {
        const stName = String(ssotMeta.station_name || '').trim();
        const stWalk = Number(ssotMeta.station_walk_min || 0);
        const locObj = asRecord(dataMap['location']) ?? asRecord(dataMap['commute']);
        const locR = asRecord(locObj?.right);
        const locRows = Array.isArray(locR?.rows) ? (locR.rows as KvRow[]) : [];
        const hhRow = locRows.find(([k]) => /배후|상권/.test(String(k ?? '')));
        const hhRaw = String(hhRow?.[1] ?? '').replace(/,/g, '');
        const hhMatch = hhRaw.match(/아파트\s*(\d+)\s*세대/);
        const hhNum = hhMatch ? Number(hhMatch[1]) : 0;
        const hhBand =
          hhNum >= 500
            ? `반경 1km 아파트 ${(Math.floor(hhNum / 500) * 500).toLocaleString('ko-KR')}세대 이상`
            : hhNum >= 100
              ? `반경 1km 아파트 ${(Math.floor(hhNum / 100) * 100).toLocaleString('ko-KR')}세대 이상`
              : '';
        if (stName && stWalk > 0 && hhBand) {
          const stDisplay = stName.replace(/\s*역세권$/, ' 역');
          return `역세권 · 배후 — ${stDisplay} 도보 ${stWalk}분 이내 접근성과 ${hhBand.replace(/(\d{4})/, (m) => Number(m).toLocaleString('ko-KR'))} 배후 수요를 갖추고 있습니다.`;
        }
        return '역세권 · 수요 기반 — 대중교통 도보 접근성과 배후 주거·상업 수요를 기반으로 안정적 임차 운용이 가능합니다.';
      })();
      const bandExactParkingInBlindProse = (raw: string): string =>
        maskBlindHighlightSpecProse(raw).replace(
          /(자주식\s*|기계식\s*)?(주차|차량)\s*(?:총\s*)?(\d{1,3})\s*대(?!\s*(?:미만|이상|내외|대))(?:\s*확보)?/g,
          (_m, kindPrefix: string | undefined, noun: string, cntStr: string) => {
            const park = Number(cntStr);
            const prefix = kindPrefix ? kindPrefix : '';
            const label = formatNonInflatingBlindParking(park);
            if (!label) return _m;
            return `${prefix}${noun} ${label}`;
          },
        );
      if (typeof sum.lead === 'string') {
        sum.lead = bandExactParkingInBlindProse(sum.lead);
      }
      if (Array.isArray(sum.points)) {
        sum.points = sum.points.map((pt) =>
          typeof pt === 'string' ? bandExactParkingInBlindProse(scrubExactAreasInText(pt)) : pt,
        );
      }
      sum.keyPoints = sum.keyPoints.map((pt) => {
        const s = String(pt ?? '');
        if (/^건축\s*규모\s*[—·:-]/.test(s)) {
          return blindCatchmentPt;
        }
        return bandExactParkingInBlindProse(scrubExactAreasInText(s));
      });
      sum.hasBrokerInput = true;
      sum.brokerProvenanceNote =
        '※ 상세 정보 비공개 원칙에 따라 임차인별 계약서 사본·정밀 공부·관리비 정산 내역은 NDA 체결 후 제공합니다.';
    }
    antiTriangulatedSections.add(sum);
  }

  // 4) Location (Slide 04)
  for (const locKey of ['location', 'commute']) {
    const loc = asRecord(dataMap[locKey]);
    if (!loc || antiTriangulatedSections.has(loc)) continue;
    // P01 F-01: 동까지만 비공개 시 실제 건물 핀 좌표·카카오 정적 지도·중개인 제공 위치도·초근접 상점 POI를
    // 완전히 제거하여 상세 공개본과 SHA-256 동일한 핀 지도가 삽입되는 것을 원천 차단한다.
    loc.isBlind = true;
    delete loc.coordinates;
    delete loc.mapImageUrl;
    delete loc.brokerMapImage;
    delete loc.brokerMapCaption;
    delete loc.poiSpots;
    delete loc.poiCandidates;
    delete loc.macroTransitImage;
    delete loc.macroTransitLabels;
    const locLeft = asRecord(loc.left);
    if (locLeft) {
      const dongHint = String(ssotMeta.address || bldgMeta.address || '')
        .match(/([가-힣0-9]+동(?:\d+가)?)/)?.[1];
      locLeft.source = dongHint
        ? `※ ${dongHint} 일대 교통 안내 · 정확한 위치는 비밀유지계약 후 안내합니다.`
        : '※ 정확한 위치는 비밀유지계약 체결 후 안내합니다.';
    }
    const locRight = asRecord(loc.right);
    if (locRight) {
      if (Array.isArray(locRight.rows)) {
        locRight.rows = (locRight.rows as KvRow[])
          .filter(([k, v]) => {
            const key = String(k ?? '');
            const val = String(v ?? '');
            // 초근접 상점 도보 분(예: '라성마트 도보 3분')은 위치 삼각측량 단서이므로 비공개 제거
            if (/주요시설|랜드마크|편의시설/.test(key) && /도보\s*[1-5]분/.test(val)) return false;
            return true;
          })
          .map(([k, v]) => {
            const key = String(k ?? '');
            const val = String(v ?? '');
            if (/소재지/.test(key)) {
              const deduped = val
                .replace(/\s*\(\s*([가-힣0-9]+동(?:\d+가)?)\s*\)/g, (_m, dong) => (val.includes(dong) && val.indexOf(dong) < val.indexOf('(') ? '' : _m))
                .replace(/\s*\(\s*\)\s*/g, '')
                .trim();
              return [key, deduped];
            }
            if (/대중교통/.test(key)) {
              // 비공개 모드에서는 정밀 미터(약 327m, 약 593m) 제거 및 도보 시간 구간화
              const maskedTransit = val
                .replace(/\s*\(약\s*[\d,.]+\s*m\)/gi, '')
                .replace(/도보\s*(\d{1,2})\s*분/g, (_m, minStr) => {
                  const m = Number(minStr);
                  if (m <= 5) return '도보 5분 이내';
                  if (m <= 10) return '도보 10분 이내';
                  return '도보 15분 이내';
                })
                .replace(/\s{2,}/g, ' ')
                .trim();
              return [key, maskedTransit];
            }
            if (/도로/.test(key)) {
              return [key, '상세 접도 현황은 비밀유지계약 체결 후 안내합니다.'];
            }
            if (/공시지가/.test(key)) {
              const rawNum = Number(val.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/)?.[1] || 0);
              if (rawNum >= 100_000) {
                const banded = formatBlindOfficialLandPriceBand(rawNum);
                if (banded) return [key, banded];
              }
            }
            if (/배후|상권/.test(key)) {
              const hhMatch = val.replace(/,/g, '').match(/아파트\s*(\d+)\s*세대/);
              const totMatch = val.match(/총\s*(\d+)\s*곳/);
              const hh = hhMatch ? Number(hhMatch[1]) : 0;
              const tot = totMatch ? Number(totMatch[1]) : 0;
              const parts: string[] = [];
              if (hh >= 500) {
                const hhFloor = Math.floor(hh / 500) * 500;
                parts.push(`반경 1km 아파트 ${hhFloor.toLocaleString('ko-KR')}세대 이상`);
              } else if (hh >= 100) {
                const hhFloor = Math.floor(hh / 100) * 100;
                parts.push(`반경 1km 아파트 ${hhFloor.toLocaleString('ko-KR')}세대 이상`);
              }
              const totBand = tot >= 10 ? Math.floor(tot / 10) * 10 : tot;
              if (totBand > 0) {
                parts.push(`반경 500m 상가 약 ${totBand}곳`);
              }
              return [key, parts.length > 0 ? parts.join(' · ') : '배후 상권 세부 현황은 비밀유지계약 후 안내'];
            }
            if (/주요시설|랜드마크/.test(key)) {
              const cleanName =
                val
                  .replace(/도보\s*(\d{1,2})\s*분(?:\s*(?:이내|거리))?/g, (_m, minStr) => {
          const m = Number(minStr);
          if (!Number.isFinite(m) || m <= 0) return _m;
          const bucket = Math.ceil(m / 5) * 5;
          return `도보 ${bucket}분 이내`;
        })
        .replace(/\s*\([^)]*NDA 후[^)]*\)/g, '')
                  .replace(/\s*도보\s*\d+분.*$/, '')
                  .replace(/^인근\s+/, '')
                  .trim() || '주요 시설';
              return [key, cleanName.endsWith('인접') ? cleanName : `${cleanName} 인접`];
            }
            return [key, val.replace(/\s*\([^)]*NDA 후[^)]*\)/g, '').trim() || val];
          });
      }
      if (Array.isArray(locRight.locationGrades)) {
        locRight.locationGrades = (locRight.locationGrades as UnknownRecord[]).map((g) => {
          if (!g || typeof g !== 'object') return g;
          if (g.key === 'commercial') {
            const b = String(g.basis || '');
            const totMatch = b.match(/상가\s*(\d+)\s*곳/);
            const hhMatch = b.replace(/,/g, '').match(/(\d+)\s*세대/);
            const parts: string[] = [];
            if (totMatch && Number(totMatch[1]) > 0) {
              const totBand = Math.max(10, Math.floor(Number(totMatch[1]) / 10) * 10);
              parts.push(`주변 상가 약 ${totBand}곳`);
            }
            const hhVal = hhMatch ? Number(hhMatch[1]) : 0;
            if (hhVal >= 500) {
              parts.push(`${(Math.floor(hhVal / 500) * 500).toLocaleString('ko-KR')}세대 이상`);
            } else if (hhVal >= 100) {
              parts.push(`${(Math.floor(hhVal / 100) * 100).toLocaleString('ko-KR')}세대 이상`);
            }
            return { ...g, basis: parts.length > 0 ? parts.join(' · ') : '상권 현황 비공개' };
          }
          if (g.key === 'transit') {
            const cleanedTransitBasis = String(g.basis || '')
              .replace(/(?:폭\s*8m\s*미만\s*소로[^·]*·\s*)?세로한면\s*·?\s*(?:\([가-힣]\)|[가-힣])?/g, '상세 접도 비공개')
              .replace(/폭\s*8m\s*미만\s*소로[^·]*/g, '상세 접도 비공개')
              .replace(/(상세 접도 비공개)(?:\s*·\s*\1)+/g, '$1')
              .replace(/\s*·\s*·\s*/g, ' · ')
              .trim();
            return {
              ...g,
              basis: cleanedTransitBasis || '광역 교통 접근성 안내',
            };
          }
          const basisClean = String(g.basis || '')
            .replace(/도보\s*(\d{1,2})\s*분(?:\s*(?:이내|거리))?/g, (_m, minStr) => {
          const m = Number(minStr);
          if (!Number.isFinite(m) || m <= 0) return _m;
          const bucket = Math.ceil(m / 5) * 5;
          return `도보 ${bucket}분 이내`;
        })
        .replace(/\s*\([^)]*NDA 후[^)]*\)/g, '')
            .replace(/도보\s*(\d+)분\s*내외/g, '도보 $1분 이내')
            .trim();
          let finalBasis = basisClean;
          if (g.key === 'walk') {
            const wm = basisClean.match(/도보\s*(\d+)\s*분/);
            if (wm) {
              const bucketMin = Math.ceil(Number(wm[1]) / 5) * 5;
              finalBasis = basisClean.replace(/도보\s*\d+\s*분(?:\s*이내)?/, `도보 ${bucketMin}분 이내`);
            }
          }
          return finalBasis && finalBasis !== g.basis ? { ...g, basis: finalBasis } : g;
        });
      }
    }
    antiTriangulatedSections.add(loc);
  }

  // 5) Land (Slide 05) — buildBasicLandSlideData runs after pass 1 and resets overviewRows, so keep idempotent without WeakSet lock
  const land = asRecord(dataMap['land']);
  if (land) {
    land.isBlind = true;
    land.cadastralImage = null;
    land.zoningMapImage = null;
    land.mapImageUrl = null;
    land.coordinates = null;
    delete land.sitePhysicalSummary;
    delete land.nativeLotBadge;
    if (Array.isArray(land.parcelRows)) {
      land.parcelRows = (land.parcelRows as Array<Record<string, unknown>>).map((row, idx) => ({
        ...row,
        jibun: `필지 ${idx + 1}`,
        areaText: '합산 범위 참조',
        priceText: '비공개',
      }));
    }
    if (Array.isArray(land.overviewRows)) {
      land.overviewRows = (land.overviewRows as KvRow[]).map(([k, v]) => {
        const key = String(k ?? '');
        const val = String(v ?? '');
        if (/공시지가/.test(key)) {
          const rawNum = Number(val.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/)?.[1] || 0);
          if (rawNum >= 100_000) {
            const banded = formatBlindOfficialLandPriceBand(rawNum);
            if (banded) return [key, banded];
          }
        }
        if (val.includes('~') || val.includes('평대')) return [k, v];
        if (/면적/.test(key)) {
          const sqm = knownLandSqm || extractFirstNumber(val);
          return sqm > 0 ? [key, `${bracketSqmRange(sqm)} (${bracketPyeongLabel(sqm)})`] : [key, val];
        }
        if (/소재지/.test(key)) {
          const deduped = val
            .replace(/\s*\(\s*([가-힣0-9]+동(?:\d+가)?)\s*\)/g, (_m, dong) => (val.includes(dong) && val.indexOf(dong) < val.indexOf('(') ? '' : _m))
            .replace(/\s*\(\s*\)\s*/g, '')
            .trim();
          return [key, deduped];
        }
        return [k, v];
      });
    }
    const fallbackBcr = Number(land.buildingCoverageRatio ?? 0);
    const fallbackFar = Number(land.floorAreaRatio ?? 0);
    const bcrFinal = knownBcrApprox > 0 ? knownBcrApprox : (fallbackBcr > 0 ? roundToNearestFive(fallbackBcr) : 0);
    const farFinal = knownFarApprox > 0 ? knownFarApprox : (fallbackFar > 0 ? Math.round(fallbackFar / 10) * 10 : 0);
    land.blindDensityLabel = bcrFinal > 0 && farFinal > 0
      ? `건폐율 약 ${bcrFinal}% / 용적률 약 ${farFinal}% (건축물대장 기재값 별도 확인)`
      : '법정 상한 및 기재값은 비밀유지계약 후 안내';
    if (land.brokerRegulationText) {
      const curSrc = String(land.source || LIVE_LAND_SOURCE_LABEL).trim();
      if (!curSrc.includes('중개인 제공 항목 제외') && !curSrc.includes('중개인 제기 규제 별도')) {
        land.source =
          curSrc.includes('조회 전') && curSrc.endsWith(')')
            ? `${curSrc.slice(0, -1)} · 중개인 제기 규제 별도)`
            : `${curSrc} (중개인 제공 항목 제외)`;
      }
    }
  }

  // 6) Rent Roll (Slide 06+)
  for (const key of Object.keys(dataMap)) {
    if (key !== 'rentRoll' && !key.startsWith('rentRoll_') && key !== 'expectedRentRoll') continue;
    const sec = asRecord(dataMap[key]);
    if (!sec || antiTriangulatedSections.has(sec)) continue;
    sec.isBlindAreaRounded = true;
    const round10 = (v: unknown): string => {
      const n = Number(String(v ?? '').replace(/,/g, '').replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(n) || n <= 0) return String(v ?? '-');
      return `약 ${(Math.round(n / 10) * 10).toLocaleString('en-US')}`;
    };
    const firstTbl = Array.isArray(sec.tables) ? asRecord(sec.tables[0]) : null;
    const hdrList: string[] = Array.isArray(sec.tableHead)
      ? sec.tableHead.map((h) => String(h ?? ''))
      : Array.isArray(firstTbl?.headers)
        ? firstTbl.headers.map((h) => String(h ?? ''))
        : [];
    const areaColIndices = hdrList.length > 0
      ? hdrList
          .map((h, idx) => (/면적|㎡/.test(h) ? idx : -1))
          .filter((idx) => idx >= 0)
      : [3];
    const effectiveAreaCols = areaColIndices.length > 0 ? areaColIndices : [3];
    const primaryAreaIdx = effectiveAreaCols[0] ?? 3;
    const depColIdx = hdrList.findIndex((h) => /보증금/.test(h));
    const rentColIdx = hdrList.findIndex((h) => /월임대료|월세/.test(h));
    const sourceRowsForSum = Array.isArray(sec.tableRows)
      ? (sec.tableRows as unknown[]).filter((r): r is unknown[] => Array.isArray(r) && !/^(?:합계|총계|소계|Total|Summary)/.test(String(r[0] ?? '').trim()))
      : [];
    const dataRowCount = sourceRowsForSum.length;
    const maskIndividualUnitsDeeply = dataRowCount > 0 && dataRowCount <= 2;
    const rowLeasedAreaSum = sourceRowsForSum.reduce(
      (s: number, r) => s + extractFirstNumber(String(r[primaryAreaIdx] ?? '')),
      0,
    );
    const unconfirmedCnt = sourceRowsForSum.filter((r) =>
      r.some((cell) => /미확인/.test(String(cell ?? ''))),
    ).length;
    if (unconfirmedCnt > 0) {
      const confirmedCnt = Math.max(0, dataRowCount - unconfirmedCnt);
      const existingLbl = String(sec.summaryUnitCountLabel ?? '');
      if (!/확인\s*\d+\/\d+호실/.test(existingLbl)) {
        sec.summaryUnitCountLabel = `확인 ${confirmedCnt}/${dataRowCount}호실 (미확인 ${unconfirmedCnt}호실 제외)`;
      }
    }
    if (maskIndividualUnitsDeeply) {
      if (unconfirmedCnt === 0) {
        sec.summaryUnitCountLabel = `${dataRowCount}개 호실`;
      }
      sec.blindAreaColumnHeader = '계약면적(㎡)';
      sec.blindTotalAreaLabel = rowLeasedAreaSum > 0 ? '비공개' : '-';
    } else {
      if (rowLeasedAreaSum > 0) {
        sec.blindTotalAreaLabel = bracketSqmRange(rowLeasedAreaSum).replace(/㎡$/, '');
      } else {
        delete sec.blindTotalAreaLabel;
      }
      if (!sec.summaryUnitCountLabel && dataRowCount > 0) {
        const mergedCnt = sourceRowsForSum.filter((r) => {
          const joined = r.map((cell) => String(cell ?? '')).join(' ');
          return /통합\s*포함|금액\s*합산|에\s*합산|〃|merged_contract/i.test(joined);
        }).length;
        const contractCnt = Math.max(1, dataRowCount - mergedCnt);
        sec.summaryUnitCountLabel = mergedCnt > 0 ? `${dataRowCount}개 호실 · ${contractCnt}계약` : `${dataRowCount}개 호실`;
      }
    }
    const noteColIdx = hdrList.findIndex((h) => /비고/.test(h));
    const maskRowBlind = (r: unknown, rIdx: number): unknown => {
      if (!Array.isArray(r) || r.length < 4) return r;
      const copy = [...r];
      const head = String(copy[0] ?? '').trim();
      if (/^(?:합계|총계|소계|Total|Summary)/.test(head)) return copy;
      if (maskIndividualUnitsDeeply) {
        copy[0] = `임차 호실 ${rIdx + 1}`;
        copy[1] = '상호 비공개';
        if (copy.length >= 3 && String(copy[2] ?? '').trim() !== '-') {
          copy[2] = '용도 비공개';
        }
        for (const colIdx of effectiveAreaCols) {
          if (colIdx < copy.length) copy[colIdx] = '비공개';
        }
        if (depColIdx >= 0 && depColIdx < copy.length) copy[depColIdx] = '비공개';
        if (rentColIdx >= 0 && rentColIdx < copy.length) copy[rentColIdx] = '비공개';
      } else {
        for (const colIdx of effectiveAreaCols) {
          if (colIdx < copy.length && extractFirstNumber(String(copy[colIdx])) > 0) {
            copy[colIdx] = round10(copy[colIdx]);
          }
        }
      }
      if (noteColIdx >= 0 && noteColIdx < copy.length) {
        const rawNoteStr = String(copy[noteColIdx] ?? '');
        const cleanedNote = rawNoteStr
          .replace(/공원\s*기준\s*B?\d+F?\s*/gi, '')
          .replace(/^\s*·\s*|\s*·\s*$/g, '')
          .trim();
        copy[noteColIdx] =
          cleanedNote === '(합산)' && /^B1/i.test(head)
            ? 'B1·B2 통합계약'
            : cleanedNote || '-';
      }
      return copy;
    };
    if (Array.isArray(sec.tableRows)) {
      sec.tableRows = sec.tableRows.map((r, idx) => maskRowBlind(r, idx));
    }
    if (Array.isArray(sec.tables)) {
      sec.tables = sec.tables.map((t) => {
        const rec = asRecord(t);
        if (!rec || !Array.isArray(rec.rows)) return t;
        return { ...rec, rows: rec.rows.map((r: unknown, idx: number) => maskRowBlind(r, idx)) };
      });
    }
    if (depColIdx >= 0 && !sec.blindTotalDepositLabel) {
      const sumDep = sourceRowsForSum.reduce((s: number, r) => s + extractFirstNumber(String(r[depColIdx] ?? '')), 0);
      if (sumDep > 0) sec.blindTotalDepositLabel = Math.round(sumDep).toLocaleString('en-US');
    }
    if (rentColIdx >= 0 && !sec.blindTotalRentLabel) {
      const sumRent = sourceRowsForSum.reduce((s: number, r) => s + extractFirstNumber(String(r[rentColIdx] ?? '')), 0);
      if (sumRent > 0) sec.blindTotalRentLabel = Math.round(sumRent).toLocaleString('en-US');
    }
    const blindAreaNote = maskIndividualUnitsDeeply
      ? '※ 호실별 층·업종·면적은 비공개이며, 보증금·월세 합계만 표시했습니다. 상세 내역은 비밀유지계약 체결 후 안내합니다.'
      : rowLeasedAreaSum > 0
        ? '※ 면적은 범위로 표기했으며, 정확한 면적은 비밀유지계약 체결 후 안내합니다.'
        : '※ 상세 임대차 계약 조건은 비밀유지계약 체결 후 안내합니다.';
    sec.rentrollFactsNote = blindAreaNote;
    antiTriangulatedSections.add(sec);
  }

  // 7) Yield (Slide 07)
  const yld = asRecord(dataMap['yieldFormula']);
  if (yld && !antiTriangulatedSections.has(yld)) {
    yld.isBlind = true;
    const askWon = Number(yld.askingPrice ?? 0);
    const askManwon = askWon > 0 ? askWon / 10_000 : 0;
    const lSqm = knownLandSqm || Number(yld.landAreaSqm ?? 0);
    const gSqm = knownGfaSqm || Number(yld.gfaSqm ?? yld.grossFloorAreaSqm ?? 0);
    if (askManwon > 0 && lSqm > 0) {
      const landB = bracketPyeongBounds(lSqm);
      yld.blindLandUnitLabel = formatOutwardUnitRangePerPy(askManwon, landB.minPy, landB.maxPy);
    }
    if (askManwon > 0 && gSqm > 0) {
      const gfaB = bracketPyeongBounds(gSqm);
      yld.blindGfaUnitLabel = `${formatOutwardUnitRangePerPy(askManwon, gfaB.minPy, gfaB.maxPy)} (개략)`;
      yld.blindGfaSubLabel = `연면적 ${gfaB.label} 기준`;
    }
    antiTriangulatedSections.add(yld);
  }

  // 8) Closing (Slide 09)
  const closing = asRecord(dataMap['closing']);
  if (closing && !antiTriangulatedSections.has(closing)) {
    const bc = asRecord(closing.brokerContact);
    if (bc) {
      bc.ndaDeskGuide = 'NDA 접수: 담당 중개사에게 자료번호 기준 회신';
    }
    antiTriangulatedSections.add(closing);
  }
}
