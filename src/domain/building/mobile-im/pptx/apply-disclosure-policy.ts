import {
  maskImAddressInProse,
  maskImAddressToDong,
  maskImTenantCellPair,
  maskImTenantDisplay,
  type ImDisclosurePolicy,
} from '../disclosure-policy';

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
): string {
  if (!raw || !policy.hideAddressDetail) return raw;
  let out = raw;
  for (const cand of rawAddresses) {
    if (!cand || cand.length < 4) continue;
    const masked = maskImAddressToDong(cand, policy);
    if (masked && masked !== cand && out.includes(cand)) {
      out = out.split(cand).join(masked);
    }
  }
  const lines = out.split('\n').map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (/^\([^)]*(?:로|길)\s+\d+(?:-\d+)?[^)]*\)$/.test(trimmed)) {
      return `(${maskImAddressToDong(trimmed.slice(1, -1), policy)})`;
    }
    return maskImAddressToDong(trimmed, policy);
  });
  return lines.join('\n');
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
    const replacement = trimmedUse && trimmedUse !== '-' && trimmedUse !== trimmed ? trimmedUse : '임차업종';
    const re = new RegExp(escapeRegExp(trimmed), 'gi');
    out = out.replace(re, (match, offset: number, full: string) => {
      const prevChar = offset > 0 ? full[offset - 1] ?? '' : '';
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
): GenericRow {
  if (!Array.isArray(row) || row.length === 0) return row;
  const firstCell = String(row[0] ?? '').trim();
  if (/^(?:합계|총계|소계|Total|Summary)$/i.test(firstCell)) return row;
  const next = [...row];
  if (next.length >= 12) {
    const pair = maskImTenantCellPair(
      { tenant: String(next[3] ?? ''), use: String(next[2] ?? '') },
      policy,
    );
    next[3] = pair.tenant;
    if (pair.use && pair.use !== '-') next[2] = pair.use;
    return next;
  }
  const hasProCols =
    Array.isArray(headers) && headers.length === 7 && headers[0] === '호실';
  if (hasProCols || (next.length === 7 && !headers)) {
    next[1] = maskImTenantDisplay({ use: String(next[1] ?? '') }, policy, '-');
    return next;
  }
  if (next.length >= 3) {
    const pair = maskImTenantCellPair(
      { tenant: String(next[1] ?? ''), use: String(next[2] ?? '') },
      policy,
    );
    next[1] = pair.tenant;
    next[2] = pair.use;
  }
  return next;
}

export function applyImDisclosurePolicyToDeck(
  dataMap: Record<string, unknown>,
  policy: ImDisclosurePolicy,
  docBody?: UnknownRecord | null,
  building?: UnknownRecord | null,
): void {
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
        heroCard?.address,
        building?.address,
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
    ...(Array.isArray(docBody?.expected_rent_roll) ? docBody.expected_rent_roll : []),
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

  const maskKvRows = (rows: unknown[]): KvRow[] =>
    rows.map((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) {
        return [undefined, undefined];
      }
      const [k, v] = entry;
      return /소재지|지번|주소|위치/.test(String(k))
        ? [k, maskAddressTextInString(String(v ?? ''), policy, rawAddresses)]
        : [k, v];
    });

  if (policy.hideAddressDetail) {
    const cover = asRecord(dataMap['cover']);
    if (cover) {
      if (cover.address) {
        cover.address = maskAddressTextInString(String(cover.address), policy, rawAddresses);
      }
      if (cover.title) {
        cover.title = maskAddressTextInString(String(cover.title), policy, rawAddresses);
      }
    }

    const buildingSection = asRecord(dataMap['building']);
    if (buildingSection) {
      if (buildingSection.address) {
        buildingSection.address = maskAddressTextInString(
          String(buildingSection.address),
          policy,
          rawAddresses,
        );
      }
      if (Array.isArray(buildingSection.overviewRows)) {
        buildingSection.overviewRows = maskKvRows(buildingSection.overviewRows);
      }
      if (Array.isArray(buildingSection.rows)) {
        buildingSection.rows = maskKvRows(buildingSection.rows);
      }
      const left = asRecord(buildingSection.left);
      if (left && Array.isArray(left.rows)) {
        left.rows = maskKvRows(left.rows);
      }
      const right = asRecord(buildingSection.right);
      if (right && Array.isArray(right.rows)) {
        right.rows = maskKvRows(right.rows);
      }
    }

    for (const locKey of ['location', 'commute']) {
      const loc = asRecord(dataMap[locKey]);
      if (!loc) continue;
      loc.isBlind = true;
      if (loc.address) {
        loc.address = maskAddressTextInString(String(loc.address), policy, rawAddresses);
      }
      const locLeft = asRecord(loc.left);
      if (locLeft?.twoLineAddress) {
        locLeft.twoLineAddress = maskAddressTextInString(
          String(locLeft.twoLineAddress),
          policy,
          rawAddresses,
        );
      }
      const locRight = asRecord(loc.right);
      if (locRight && Array.isArray(locRight.rows)) {
        locRight.rows = locRight.rows.map((entry) => {
          if (!Array.isArray(entry) || entry.length < 2) return entry;
          const [k, v] = entry;
          return /소재지|지번|주소/.test(String(k))
            ? [k, maskAddressTextInString(String(v ?? ''), policy, rawAddresses)]
            : [k, v];
        });
      }
    }

    const land = asRecord(dataMap['land']);
    if (land) {
      if (land.address) {
        land.address = maskAddressTextInString(String(land.address), policy, rawAddresses);
      }
      if (land.jibunAddress) {
        land.jibunAddress = maskAddressTextInString(String(land.jibunAddress), policy, rawAddresses);
      }
      if (Array.isArray(land.overviewRows)) {
        land.overviewRows = land.overviewRows.map((entry) => {
          if (!Array.isArray(entry) || entry.length < 2) return entry;
          const [k, v] = entry;
          return /소재지|지번|주소/.test(String(k))
            ? [k, maskAddressTextInString(String(v ?? ''), policy, rawAddresses)]
            : [k, v];
        });
      }
      if (Array.isArray(land.multiParcels)) {
        land.multiParcels = land.multiParcels.map((p, idx) => {
          const parcelRec = asRecord(p);
          return parcelRec
            ? { ...parcelRec, jibun: `필지 ${idx + 1} (번지 비공개)` }
            : { jibun: `필지 ${idx + 1} (번지 비공개)` };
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
          return copy;
        });
      }
    }

    const yieldFormula = asRecord(dataMap['yieldFormula']);
    if (yieldFormula?.address) {
      yieldFormula.address = maskAddressTextInString(
        String(yieldFormula.address),
        policy,
        rawAddresses,
      );
    }

    const summary = asRecord(dataMap['summary']);
    if (summary) {
      if (Array.isArray(summary.metrics)) {
        summary.metrics = summary.metrics.map((m) => {
          const rec = asRecord(m);
          if (rec && /소재지|주소/.test(String(rec.label || ''))) {
            return {
              ...rec,
              value: maskAddressTextInString(String(rec.value || ''), policy, rawAddresses),
            };
          }
          return m;
        });
      }
      if (Array.isArray(summary.keyPoints)) {
        summary.keyPoints = summary.keyPoints.map((pt) =>
          maskImAddressInProse(String(pt), policy),
        );
      }
      if (typeof summary.leadSentence === 'string') {
        summary.leadSentence = maskImAddressInProse(summary.leadSentence, policy);
      }
    }
  }

  if (policy.hideTenantNames) {
    for (const key of Object.keys(dataMap)) {
      if (key !== 'rentRoll' && !key.startsWith('rentRoll_') && key !== 'expectedRentRoll') {
        continue;
      }
      const sec = asRecord(dataMap[key]);
      if (!sec) continue;
      const firstTable = Array.isArray(sec.tables) ? asRecord(sec.tables[0]) : null;
      const headers: string[] | undefined = Array.isArray(sec.tableHead)
        ? sec.tableHead.map((h) => String(h ?? ''))
        : Array.isArray(firstTable?.headers)
          ? firstTable.headers.map((h) => String(h ?? ''))
          : undefined;
      if (Array.isArray(sec.tableRows)) {
        sec.tableRows = sec.tableRows.map((r) =>
          Array.isArray(r) ? maskRentRollRowArray(r, headers, policy) : r,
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
                  Array.isArray(r) ? maskRentRollRowArray(r, tableHeaders, policy) : r,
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
            Array.isArray(r) ? maskRentRollRowArray(r, headers, policy) : r,
          );
        }
      }
      if (Array.isArray(sec.stackingPlan)) {
        sec.stackingPlan = sec.stackingPlan.map((f) => {
          const rec = asRecord(f);
          if (!rec) return f;
          return {
            ...rec,
            tenant: maskImTenantDisplay(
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
            ),
          };
        });
      }
      if (Array.isArray(sec.brokerPostAcquisitionPlan)) {
        sec.brokerPostAcquisitionPlan = sec.brokerPostAcquisitionPlan.map((line) =>
          maskKnownTenantNamesInText(String(line), tenantNames, policy),
        );
      }
    }

    const summary = asRecord(dataMap['summary']);
    if (summary) {
      if (Array.isArray(summary.keyPoints)) {
        summary.keyPoints = summary.keyPoints.map((pt) =>
          maskKnownTenantNamesInText(String(pt), tenantNames, policy),
        );
      }
      if (typeof summary.leadSentence === 'string') {
        summary.leadSentence = maskKnownTenantNamesInText(
          summary.leadSentence,
          tenantNames,
          policy,
        );
      }
    }
  }
}
