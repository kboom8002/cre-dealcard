import { CapRateBasis } from '../financials';

export interface DisclosurePolicy {
  dcf: 'hidden' | 'summary' | 'full';
  irr: 'hidden' | 'summary' | 'full';
  sensitivity: 'hidden' | 'full';
  totalReturn: 'hidden' | 'summary' | 'full';
  capRateBases: CapRateBasis[];
}

export const DISCLOSURE_DEFAULT: Record<'basic' | 'pro', DisclosurePolicy> = {
  basic: {
    dcf: 'hidden',
    irr: 'hidden',
    sensitivity: 'hidden',
    totalReturn: 'hidden',
    capRateBases: ['broker_equity', 'noi_price'],
  },
  pro: {
    dcf: 'summary',
    irr: 'summary',
    sensitivity: 'full',
    totalReturn: 'full',
    capRateBases: ['broker_price', 'broker_equity', 'noi_price', 'noi_total_cost'],
  },
};

export interface ImDisclosurePolicy {
  hideAddressDetail: boolean;
  hideTenantNames: boolean;
}

export const DEFAULT_IM_DISCLOSURE_POLICY: ImDisclosurePolicy = {
  hideAddressDetail: true,
  hideTenantNames: true,
};

export function resolveImDisclosurePolicy(
  raw?: Partial<ImDisclosurePolicy> | Record<string, unknown> | null,
): ImDisclosurePolicy {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_IM_DISCLOSURE_POLICY };
  }
  const obj = raw as Record<string, unknown>;
  const hideAddressDetail =
    typeof obj.hideAddressDetail === 'boolean'
      ? obj.hideAddressDetail
      : typeof obj.hide_address_detail === 'boolean'
        ? obj.hide_address_detail
        : DEFAULT_IM_DISCLOSURE_POLICY.hideAddressDetail;
  const hideTenantNames =
    typeof obj.hideTenantNames === 'boolean'
      ? obj.hideTenantNames
      : typeof obj.hide_tenant_names === 'boolean'
        ? obj.hide_tenant_names
        : DEFAULT_IM_DISCLOSURE_POLICY.hideTenantNames;
  return { hideAddressDetail, hideTenantNames };
}

export function extractExplicitImDisclosurePolicyFromBody(
  body?: Record<string, unknown> | null,
): ImDisclosurePolicy | null {
  if (!body || typeof body !== 'object') {
    return null;
  }
  const candidate =
    (body.disclosurePolicy as Record<string, unknown> | undefined) ??
    (body.disclosure_policy as Record<string, unknown> | undefined) ??
    ((body.ssot_summary as Record<string, unknown> | undefined)?.disclosure_policy as
      | Record<string, unknown>
      | undefined) ??
    ((body.ssotSummary as Record<string, unknown> | undefined)?.disclosurePolicy as
      | Record<string, unknown>
      | undefined) ??
    ((body.broker_extras as Record<string, unknown> | undefined)?.disclosure_policy as
      | Record<string, unknown>
      | undefined) ??
    ((body.brokerExtrasForm as Record<string, unknown> | undefined)?.disclosurePolicy as
      | Record<string, unknown>
      | undefined);
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }
  return resolveImDisclosurePolicy(candidate);
}

export function extractImDisclosurePolicyFromBody(
  body?: Record<string, unknown> | null,
): ImDisclosurePolicy {
  return extractExplicitImDisclosurePolicyFromBody(body) ?? { ...DEFAULT_IM_DISCLOSURE_POLICY };
}

export function formatImDisclosureScopeLabel(policy?: Partial<ImDisclosurePolicy> | null): string {
  const p = resolveImDisclosurePolicy(policy);
  const addrLabel = p.hideAddressDetail ? '동까지만' : '상세 번지 공개';
  const tenantLabel = p.hideTenantNames ? '임차상호 비공개' : '임차상호 공개';
  return `${addrLabel}, ${tenantLabel}`;
}

export function maskImAddressToDong(
  rawAddress: string | null | undefined,
  policy?: Partial<ImDisclosurePolicy> | null,
): string {
  const raw = String(rawAddress ?? '').trim();
  if (!raw || raw === '-') return raw;
  const resolved = resolveImDisclosurePolicy(policy);
  if (!resolved.hideAddressDetail) return raw;

  const parcelSuffixMatch = raw.match(/\s+외\s+(\d+)\s*필지\s*$/);
  const parcelSuffix = parcelSuffixMatch ? ` 외 ${parcelSuffixMatch[1]}필지` : '';
  let cleaned = raw
    .replace(/\s*\([^)]*(?:로|길|번지|\d+-\d+)[^)]*\)/g, '')
    .replace(/\s+외\s+\d+\s*필지\s*$/g, '')
    .trim();

  cleaned = cleaned.replace(
    /([가-힣0-9]+(?:동(?:\d+가)?|읍|면|리|가))\s+(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?(?:\s*[,/·]\s*(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?)*.*$/,
    '$1',
  );
  cleaned = cleaned.replace(
    /([가-힣0-9]+(?:로|길))\s+\d+(?:-\d+)?(?:\s+.*)?$/,
    '$1',
  );
  cleaned = cleaned.replace(/\s+(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?$/, '').trim();
  return `${cleaned || raw}${parcelSuffix}`.trim();
}

export function maskImAddressInProse(
  prose: string,
  policy: ImDisclosurePolicy = DEFAULT_IM_DISCLOSURE_POLICY,
): string {
  const raw = String(prose || '');
  if (!raw || !policy.hideAddressDetail) return raw;
  return raw
    .replace(
      /([가-힣0-9]+(?:동(?:\d+가)?|읍|면|리|가))\s+(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?(?:\s*[,/·]\s*(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?)*/g,
      '$1',
    )
    .replace(/([가-힣0-9]+(?:로|길))\s+\d+(?:-\d+)?/g, '$1');
}

function escapeRegExpLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractCleanUseWithoutTenant(rawUse: string, rawTenant: string): string {
  let cleanUse = String(rawUse || '').trim();
  const tenant = String(rawTenant || '').trim();
  if (cleanUse && /\s+\/\s+/.test(cleanUse)) {
    const parts = cleanUse.split(/\s+\/\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      if (tenant && parts[0] === tenant) {
        cleanUse = parts.slice(1).join(' / ');
      } else if (tenant && parts[parts.length - 1] === tenant) {
        cleanUse = parts.slice(0, -1).join(' / ');
      } else {
        cleanUse = parts[0];
      }
    }
  }
  if (tenant && cleanUse) {
    cleanUse = cleanUse
      .replace(new RegExp(`\\s*[（(]\\s*${escapeRegExpLiteral(tenant)}\\s*[)）]`, 'g'), '')
      .replace(new RegExp(escapeRegExpLiteral(tenant), 'g'), '')
      .replace(/^\s*[-·/]\s*|\s*[-·/]\s*$/g, '')
      .trim();
  }
  return cleanUse;
}

export function maskImTenantDisplay(
  row: {
    tenantName?: unknown;
    tenant_name?: unknown;
    tenant?: unknown;
    use?: unknown;
    tenant_type?: unknown;
    sector?: unknown;
    purpose?: unknown;
    status?: unknown;
    lease_state?: unknown;
    is_vacant?: unknown;
    isVacant?: unknown;
  },
  policy?: Partial<ImDisclosurePolicy> | null,
  fallback = '—',
): string {
  const resolved = resolveImDisclosurePolicy(policy);
  const rawTenant = String(row.tenantName ?? row.tenant_name ?? row.tenant ?? '').trim();
  const rawUse = String(row.use ?? row.tenant_type ?? row.sector ?? row.purpose ?? '').trim();
  const stateStr = String(row.lease_state ?? row.status ?? '').trim();
  const isVacant =
    Boolean(row.is_vacant) ||
    stateStr === 'vacant' ||
    stateStr === '공실' ||
    rawTenant === '공실';
  const isOwner =
    stateStr === 'owner' || stateStr === '자가사용' || rawTenant === '자가사용';

  if (isVacant) return '공실';
  if (isOwner) {
    const cleanUse = extractCleanUseWithoutTenant(rawUse, rawTenant);
    return cleanUse && cleanUse !== '자가사용' ? `자가사용 (${cleanUse})` : '자가사용';
  }

  const cleanUse = extractCleanUseWithoutTenant(rawUse, rawTenant);
  if (!resolved.hideTenantNames) {
    if (rawTenant && cleanUse && rawTenant !== cleanUse) {
      return `${rawTenant} (${cleanUse})`;
    }
    return rawTenant || cleanUse || fallback;
  }

  return cleanUse || '임대중';
}

export function maskImTenantCellPair(
  row: {
    tenant?: unknown;
    tenantName?: unknown;
    tenant_name?: unknown;
    use?: unknown;
    tenant_type?: unknown;
    status?: unknown;
    lease_state?: unknown;
    is_vacant?: unknown;
    isVacant?: unknown;
  },
  policy?: Partial<ImDisclosurePolicy> | null,
): { tenant: string; use: string } {
  const resolved = resolveImDisclosurePolicy(policy);
  const rawTenant = String(row.tenantName ?? row.tenant_name ?? row.tenant ?? '').trim();
  const rawUse = String(row.use ?? row.tenant_type ?? '').trim();
  const stateStr = String(row.lease_state ?? row.status ?? '').trim();
  const isVacant =
    Boolean(row.is_vacant) ||
    stateStr === 'vacant' ||
    stateStr === '공실' ||
    rawTenant === '공실';
  const isOwner =
    stateStr === 'owner' || stateStr === '자가사용' || rawTenant === '자가사용';

  if (isVacant) {
    return { tenant: '공실', use: extractCleanUseWithoutTenant(rawUse, rawTenant) || '-' };
  }
  if (isOwner) {
    const cu = extractCleanUseWithoutTenant(rawUse, rawTenant);
    return { tenant: '자가사용', use: cu && cu !== '자가사용' ? cu : '-' };
  }

  const cleanUse = extractCleanUseWithoutTenant(rawUse, rawTenant);
  if (!resolved.hideTenantNames) {
    return {
      tenant: rawTenant || cleanUse || '-',
      use: rawTenant && cleanUse && cleanUse !== rawTenant ? cleanUse : '-',
    };
  }

  return {
    tenant: '상호 비공개',
    use: cleanUse || (rawTenant ? '임대중' : '-'),
  };
}

