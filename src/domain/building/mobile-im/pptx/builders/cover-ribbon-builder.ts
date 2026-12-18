export interface CoverRibbonBuilderParams {
  posture: string;
  metrics?: Array<{ label?: string; value?: string } | null> | null;
  heroStats?: Array<{ label?: string; value?: string } | null> | null;
  buildingPriceValue?: string | null;
  coverPriceBand?: string | null;
  complementaryLedgerRows?: Array<[string, string]> | null;
  fallbackLandSqm?: number;
  fallbackGfaSqm?: number;
  isV25?: boolean;
}

export interface CoverRibbonBuilderResult {
  ribbonText?: string;
  coverSummaryItems?: Array<{ label: string; value: string }>;
}

/**
 * 비-표준 에디션(Heritage, Sovereign, Editorial, Swiss Minimal, Deal Sheet)의
 * 상단 딜 리본 문자열과 표지 요약 테이블 3항목을 계산한다.
 */
export function buildEditionRibbonAndCoverSummary(params: CoverRibbonBuilderParams): CoverRibbonBuilderResult {
  const {
    posture,
    metrics,
    heroStats,
    buildingPriceValue,
    coverPriceBand,
    complementaryLedgerRows,
    fallbackLandSqm = 0,
    fallbackGfaSqm = 0,
  } = params;

  const sumMetrics: Array<{ label?: string; value?: string } | null> = Array.isArray(metrics)
    ? metrics
    : Array.isArray(heroStats)
      ? heroStats
      : [];
  const findStatVal = (re: RegExp, excludeRe?: RegExp) =>
    sumMetrics.find((m) => {
      const lbl = String(m?.label || '');
      return re.test(lbl) && (!excludeRe || !excludeRe.test(lbl));
    })?.value || '';

  const askDisp = buildingPriceValue || findStatVal(/매매|희망가|매각/, /평당|단가/) || coverPriceBand || '';
  const landDisp =
    findStatVal(/대지/, /평당|단가|매매가/) ||
    (fallbackLandSqm > 0 ? `${Number(fallbackLandSqm.toFixed(1)).toLocaleString('ko-KR')}㎡` : '');
  const gfaDisp =
    findStatVal(/연면적/, /평당|단가|매매가/) ||
    (fallbackGfaSqm > 0 ? `${Number(fallbackGfaSqm.toFixed(1)).toLocaleString('ko-KR')}㎡` : '');
  const yieldDisp = findStatVal(/수익률|Cap\s*Rate/i);
  const eqDisp = findStatVal(/보증금\s*(?:차감|승계)|실투입액|실투자금/);
  const compLedger: Array<[string, string]> = Array.isArray(complementaryLedgerRows) ? complementaryLedgerRows : [];
  const rawLandPyUnit =
    findStatVal(/토지\s*평당/) || compLedger.find(([k]) => /토지\s*평당/.test(String(k || '')))?.[1] || '';
  const landPyUnitDisp = String(rawLandPyUnit).replace(/\s*\([^)]*\)/g, '').trim();

  const normAskDisp = String(askDisp).replace(/\s*\(VAT\s*별도\)\s*/g, '').replace(/\s+/g, '').trim();
  const normEqDisp = String(eqDisp).replace(/\s+/g, '').trim();
  const showCoverEq =
    posture !== 'owner_occupied' && Boolean(eqDisp && eqDisp !== '-' && (!normAskDisp || normEqDisp !== normAskDisp));

  const thirdRibbonPart =
    posture === 'trading' && landPyUnitDisp
      ? `평당 ${landPyUnitDisp.replace(/\/평$/, '').trim()}`
      : yieldDisp && yieldDisp !== '-'
        ? `수익률 ${yieldDisp}`
        : gfaDisp
          ? `연면적 ${gfaDisp}`
          : '';
  const askRibbonPart = askDisp
    ? `매매 희망가 ${String(askDisp).replace(/\s*\(VAT\s*별도\)\s*/g, '').replace(/(\d)억원/g, '$1억 원').trim()}`
    : '';
  const subRibbonParts = [landDisp ? `대지 ${landDisp}` : '', thirdRibbonPart].filter(Boolean);

  let ribbonText: string | undefined;
  if (askRibbonPart && subRibbonParts.length > 0) {
    ribbonText = `${askRibbonPart}\n${subRibbonParts.join(' · ')}`;
  } else {
    const ribbonParts = [askRibbonPart, ...subRibbonParts].filter(Boolean);
    if (ribbonParts.length > 0) {
      ribbonText = ribbonParts.join(' · ');
    }
  }

  const coverAreaLabel = posture === 'development' ? '대지 · 기존 연면적' : '대지 · 연면적';
  const coverGfaDisp =
    posture === 'development' && fallbackGfaSqm > 0 ? `${fallbackGfaSqm.toLocaleString('ko-KR')}㎡` : gfaDisp;
  const fmtCoverMoney = (s: string) =>
    String(s)
      .replace(/\s*\(VAT\s*별도\)\s*/g, '')
      .replace(/(\d)억원/g, '$1억 원')
      .replace(/(\d)만원/g, '$1만 원')
      .trim();
  const coverEqDisp = eqDisp ? fmtCoverMoney(String(eqDisp)) : '';
  const trCoverThird =
    posture === 'trading' && landPyUnitDisp
      ? [{ label: '토지 평당 매매가', value: `${landPyUnitDisp.replace(/\/평$/, '').trim()}/평` }]
      : yieldDisp && yieldDisp !== '-'
        ? [{ label: '현행 임대수익률', value: yieldDisp }]
        : [];
  const formatCoverAreaPair = (land: string, gfa: string): string => {
    const normalizePyeongParens = (s: string): string =>
      s.replace(/\((\d[\d,]*\.\d{2,})평\)/g, (_m, numStr: string) => {
        const n = Number(numStr.replace(/,/g, ''));
        if (!Number.isFinite(n)) return _m;
        const oneDec = Number(n.toFixed(1));
        return `(${Number.isInteger(oneDec) ? oneDec.toLocaleString('ko-KR') : oneDec.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}평)`;
      });
    const parts = [land, gfa].filter(Boolean).map(normalizePyeongParens);
    const joined = parts.join(' / ');
    if (joined.length > 24 && /\([^)]*평\)/.test(joined)) {
      return joined.replace(/㎡\s+\(/g, '㎡(');
    }
    return joined;
  };
  const coverAreaVal = formatCoverAreaPair(landDisp, coverGfaDisp);
  const coverSummaryItems = [
    ...(askDisp ? [{ label: '매매 희망가', value: fmtCoverMoney(String(askDisp)) }] : []),
    ...(showCoverEq && posture !== 'trading'
      ? [{ label: params.isV25 ? '보증금 승계 후 실투입액' : '보증금 차감 매입가', value: coverEqDisp }]
      : []),
    ...(coverAreaVal ? [{ label: coverAreaLabel, value: coverAreaVal }] : []),
    ...trCoverThird,
  ].slice(0, 3);

  return {
    ...(ribbonText ? { ribbonText } : {}),
    coverSummaryItems,
  };
}
