import {
  maskImAddressInProse,
  maskImAddressToDong,
  maskImTenantCellPair,
  maskImTenantDisplay,
  resolveImDisclosurePolicy,
  type ImDisclosurePolicy,
} from '../disclosure-policy';
import {
  buildDisclosureDenyTokens,
  sanitizeTextWithDisclosurePolicy,
  type DisclosureDenyTokens,
} from '../export-leak-scanner';

type UnknownRecord = Record<string, unknown>;
type KvRow = [unknown, unknown];
type GenericRow = unknown[];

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
    const re = new RegExp(escapeRegExp(trimmed), 'gi');
    out = out.replace(re, (match, offset: number, full: string) => {
      const prevChar = offset > 0 ? (full[offset - 1] ?? '') : '';
      const nextChar = full[offset + match.length] ?? '';
      if (/[가-힣A-Za-z0-9]/.test(prevChar) || /[가-힣A-Za-z0-9]/.test(nextChar)) {
        return match;
      }
      return replacement;
    });
  }
  return out;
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
      typeof c === 'string' ? sanitizeTextWithDisclosurePolicy(c, 'prose', policy, deny) : c,
    );
  }
  const next = [...row];
  if (next.length >= 12) {
    const pair = maskImTenantCellPair(
      { tenant: String(next[3] ?? ''), use: String(next[2] ?? '') },
      policy,
    );
    next[3] = pair.tenant;
    if (pair.use && pair.use !== '-') next[2] = pair.use;
  } else {
    const hasProCols =
      Array.isArray(headers) && headers.length === 7 && headers[0] === '호실';
    if (hasProCols || (next.length === 7 && !headers)) {
      next[1] = maskImTenantDisplay({ use: String(next[1] ?? '') }, policy, '-');
    } else if (next.length >= 3) {
      const pair = maskImTenantCellPair(
        { tenant: String(next[1] ?? ''), use: String(next[2] ?? '') },
        policy,
      );
      next[1] = pair.tenant;
      next[2] = pair.use;
    }
  }
  return next.map((c) =>
    typeof c === 'string' ? sanitizeTextWithDisclosurePolicy(c, 'prose', policy, deny) : c,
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
        .map((l) => {
          const name = String(l.tenant_name ?? l.tenantName ?? l.tenant ?? '').trim();
          const use = String(l.use ?? l.tenant_type ?? l.sector ?? '').trim();
          return name && !/^(?:공실|자가사용|-)$/.test(name)
            ? ([name, { name, use }] as const)
            : null;
        })
        .filter((e): e is readonly [string, TenantCandidate] => Boolean(e)),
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
      if (/소재지|지번|주소|위치|도로/.test(String(k))) {
        return [k, maskAddressTextInString(String(v ?? ''), policy, rawAddresses, deny)];
      }
      return [k, maskProse(String(v ?? ''))];
    });

  // ── 1. Cover ──
  const cover = asRecord(dataMap['cover']);
  if (cover) {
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
    if (!loc) continue;
    if (policy.hideAddressDetail) {
      loc.isBlind = true;
    }
    if (loc.address) {
      loc.address = maskAddressTextInString(String(loc.address), policy, rawAddresses, deny);
    }
    if (loc.areaSignal) {
      loc.areaSignal = maskAddressTextInString(String(loc.areaSignal), policy, rawAddresses, deny);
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
      summary.keyPoints = summary.keyPoints.map((pt) => maskProse(String(pt ?? '')));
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
  for (const key of Object.keys(dataMap)) {
    if (key !== 'gallery' && !key.startsWith('gallery_')) continue;
    const gal = asRecord(dataMap[key]);
    if (!gal) continue;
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
      sec.rentrollFactsNote = maskProse(sec.rentrollFactsNote);
    }
    if (typeof sec.commonNote === 'string') {
      sec.commonNote = maskProse(sec.commonNote);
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
}
