const COVER_SIDO_PREFIX_RE =
  /^(?:서울특별시|서울시|서울|부산광역시|부산시|부산|대구광역시|대구시|대구|인천광역시|인천시|인천|광주광역시|광주시|광주|대전광역시|대전시|대전|울산광역시|울산시|울산|세종특별자치시|세종시|세종|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도|제주)\s+/;

export function normalizeBasicCoverPurpose(rawPurpose?: string | null): string {
  const s = String(rawPurpose ?? '').trim();
  if (!s || s === '기타' || s === '미분류' || s === '미상' || s === '-') return '빌딩';
  if (/근린생활|근생/.test(s)) return '근생';
  if (/업무|오피스/.test(s)) return '오피스';
  if (/숙박|호텔|모텔/.test(s)) return '숙박';
  if (/판매|상가/.test(s)) return '상가';
  if (/의료|병원/.test(s)) return '의료';
  if (/교육|학원/.test(s)) return '교육';
  if (/지식산업/.test(s)) return '지산';
  return s.replace(/시설$/, '').trim() || '빌딩';
}

export function formatBasicCoverPrice(krw?: number | null, manwon?: number | null): string {
  const won =
    typeof krw === 'number' && Number.isFinite(krw) && krw > 0
      ? krw
      : typeof manwon === 'number' && Number.isFinite(manwon) && manwon > 0
        ? manwon * 10000
        : 0;
  if (!won || !Number.isFinite(won)) return '';
  if (won >= 1_0000_0000) {
    const eok = won / 1_0000_0000;
    const rounded = Number(eok.toFixed(1));
    return `${rounded.toLocaleString('ko-KR', { maximumFractionDigits: Number.isInteger(rounded) ? 0 : 1 })}억`;
  }
  return `${Math.round(won / 10000).toLocaleString('en-US')}만`;
}

/**
 * 표지 제목 중복 행정구역 토큰·다중 공백 정규화기 (VIM-M01):
 * 예: "영등포구 양평동4가 영등포구 양평동  더레드빌딩 (오피스, 250억)"
 *  → "영등포구 양평동4가 더레드빌딩 (오피스, 250억)"
 */
export function sanitizeCoverTitleText(rawTitle?: string | null): string {
  const collapsed = String(rawTitle ?? '')
    .replace(COVER_SIDO_PREFIX_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return '';

  const trailingParenMatch = collapsed.match(/^(.*?)\s*(\([^()]+\))\s*$/);
  const headRaw = (trailingParenMatch ? trailingParenMatch[1] : collapsed).trim();
  const parenTail = trailingParenMatch ? trailingParenMatch[2].replace(/\s+/g, ' ').trim() : '';

  const tokens = headRaw.split(' ').filter(Boolean);
  const isSiCity = (t: string) =>
    /^[가-힣]{2,5}시$/.test(t) &&
    !/^(?:도시|전시|임시|고시|공시|표시|명시|제시|매시|일시|상시|수시|즉시|동시|당시|원시|감시)$/.test(t);
  const isSigungu = (t: string) =>
    /^[가-힣]{1,5}(?:시|군|구)$/.test(t) &&
    !/^(?:오피스|빌딩|상가|사옥|도시|전시|임시|고시|공시|표시|명시|제시|매시|일시|상시|수시|즉시|동시|당시|원시|감시)$/.test(t);
  const isDong = (t: string) => /^[가-힣0-9]{1,8}(?:읍|면|동(?:\d*가)?|리|\d+가)$/.test(t);
  const dongStemOf = (t: string) => t.replace(/\d+가$/, '');

  const preferredDongByStem = new Map<string, string>();
  for (const tok of tokens) {
    if (!isDong(tok)) continue;
    const stem = dongStemOf(tok);
    const prev = preferredDongByStem.get(stem);
    if (!prev || (/\d+가$/.test(tok) && !/\d+가$/.test(prev)) || tok.length > prev.length) {
      preferredDongByStem.set(stem, tok);
    }
  }

  const seenSigungu = new Set<string>();
  const seenDongStem = new Set<string>();
  const deduped: string[] = [];

  for (const tok of tokens) {
    if (isSigungu(tok)) {
      if (seenSigungu.has(tok)) continue;
      seenSigungu.add(tok);
      deduped.push(tok);
      continue;
    }
    if (isDong(tok)) {
      const stem = dongStemOf(tok);
      if (seenDongStem.has(stem)) continue;
      seenDongStem.add(stem);
      deduped.push(preferredDongByStem.get(stem) ?? tok);
      continue;
    }
    deduped.push(tok);
  }

  // Hoist any misplaced Korean city token (*시) that appeared after a 구/군/동 token
  // e.g. "기흥구 보정동 용인시 근생빌딩" -> "용인시 기흥구 보정동 근생빌딩"
  const firstSubAdminIdx = deduped.findIndex((t) => /^[가-힣]{1,5}(?:구|군)$/.test(t) || isDong(t));
  if (firstSubAdminIdx >= 0) {
    const lateSiIdx = deduped.findIndex((t, i) => i > firstSubAdminIdx && isSiCity(t));
    if (lateSiIdx > firstSubAdminIdx) {
      const [siTok] = deduped.splice(lateSiIdx, 1);
      deduped.splice(firstSubAdminIdx, 0, siTok);
    }
  }

  const cleanHead = deduped.join(' ').replace(/\s+/g, ' ').trim();
  return parenTail ? `${cleanHead} ${parenTail}` : cleanHead;
}

export function normalizeInstitutionalCoverPurpose(rawPurpose?: string | null): string {
  const s = String(rawPurpose ?? '').trim();
  if (!s || s === '기타' || s === '미분류' || s === '미상' || s === '-') return '빌딩';
  if (/근린생활/.test(s) && /업무|오피스/.test(s)) {
    return s.indexOf('근린생활') <= s.search(/업무|오피스/) ? '근린생활·업무' : '업무·근린생활';
  }
  if (/근린생활/.test(s)) return '근린생활시설';
  return normalizeBasicCoverPurpose(rawPurpose);
}

/**
 * Basic IM 표지 제목 표준 공식:
 * `{시군구} {읍면동} {건물명|주용도 빌딩} ({용도}, {매매가})`
 */
export function formatBasicCoverTitle(params: {
  address?: string | null;
  buildingName?: string | null;
  mainPurpose?: string | null;
  askingPriceKrw?: number | null;
  askingPriceManwon?: number | null;
  institutionalCoverStyle?: boolean;
}): string {
  const addrRaw = String(params.address ?? '').trim().replace(COVER_SIDO_PREFIX_RE, '');
  const parenDongMatch = addrRaw.match(/\(([^)]*(?:동|읍|면|리|\d*가))\)/);
  const cleanedAddr = addrRaw.replace(/\([^)]*\)/g, ' ').trim();
  const tokens = cleanedAddr.split(/\s+/).filter(Boolean);

  const siToken = tokens.find((t) => /^[가-힣]{2,5}시$/.test(t)) ?? '';
  const guGunToken = tokens.find((t) => /(?:구|군)$/.test(t)) ?? '';
  const dongFromTokens = tokens.find((t) => /(?:동|읍|면|리|\d+가)$/.test(t)) ?? '';
  const dongToken = dongFromTokens || (parenDongMatch ? parenDongMatch[1].trim() : '');
  const locPrefix = [siToken, guGunToken, dongToken].filter(Boolean).join(' ');

  const isInstCover = Boolean(params.institutionalCoverStyle);
  const shortPurpose = isInstCover
    ? normalizeInstitutionalCoverPurpose(params.mainPurpose)
    : normalizeBasicCoverPurpose(params.mainPurpose);
  const rawBldgNameCollapsed = String(params.buildingName ?? '')
    .replace(COVER_SIDO_PREFIX_RE, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:좋은\s*선택지|추천\s*매물|급매물?)\s*$/i, '')
    .trim();

  const dongStem = dongToken.replace(/\d+가$/, '');
  const rawNameTokens = rawBldgNameCollapsed.split(' ').filter(Boolean);
  while (rawNameTokens.length > 1) {
    const headTok = rawNameTokens[0];
    const headStem = headTok.replace(/\d+가$/, '');
    if (
      (siToken && headTok === siToken) ||
      (guGunToken && headTok === guGunToken) ||
      (dongToken && (headTok === dongToken || (dongStem.length >= 2 && headStem === dongStem)))
    ) {
      rawNameTokens.shift();
    } else {
      break;
    }
  }
  const rawBldgName = rawNameTokens.join(' ').trim();
  const invalidBldgNames = new Set(['', '기타', '미분류', '미상', '-', '건물', '빌딩']);
  const buildingLabel = !invalidBldgNames.has(rawBldgName)
    ? rawBldgName.replace(/숙박\s*빌딩/g, '숙박시설')
    : shortPurpose === '빌딩'
      ? '상업용 빌딩'
      : shortPurpose === '숙박'
        ? '숙박시설'
        : shortPurpose.endsWith('빌딩')
          ? shortPurpose
          : `${shortPurpose} 빌딩`;

  const basePriceStr = formatBasicCoverPrice(params.askingPriceKrw, params.askingPriceManwon);
  const priceStr = isInstCover && basePriceStr
    ? basePriceStr.replace(/(억|만)$/, '$1 원')
    : basePriceStr;
  const labelAlreadyHasPurpose =
    (/개발\s*부지/.test(buildingLabel) && shortPurpose === '빌딩') ||
    (Boolean(shortPurpose) &&
      new RegExp(shortPurpose.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(buildingLabel));
  const metaParts = [labelAlreadyHasPurpose ? '' : shortPurpose, priceStr].filter(Boolean);
  const head = [locPrefix, buildingLabel].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const assembled = metaParts.length > 0 ? `${head} (${metaParts.join(', ')})` : head;
  return sanitizeCoverTitleText(assembled);
}
