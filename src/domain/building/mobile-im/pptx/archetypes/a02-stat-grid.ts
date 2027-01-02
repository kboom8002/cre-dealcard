import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, KR, NUM } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { formatPyeong } from '@/lib/utils/area-conversion';
import { isBoilerplateHighlight, isNearDuplicate } from '../summary-highlights';
import { stationNameOnly } from '../binder/station-name';
import { YIELD_LABELS, summaryCapRateSub } from '../../yield-set';
import { fmtFixed } from '@/lib/format/safe-number';

export interface ArchetypeInput {
  pres: PptxGenJS;
  slideNum: number;
  docno: string;
  watermarkText?: string;
  data: Record<string, any>;
  grade: 'A' | 'B' | 'C';
  provenance: Record<string, ProvenanceKind>;
}

export interface ArchetypeOutput {
  slide: ReturnType<PptxGenJS['addSlide']>;
  warnings: string[];
}

export function splitHighlightHierarchy(rawPt: string): { head: string; tail: string } {
  const clean = String(rawPt || '').trim();
  const dashMatch = clean.match(/^([^—–]{2,44})\s*[—–]\s*(.+)$/);
  if (dashMatch) {
    const [, tag, rest] = dashMatch;
    return { head: tag.trim(), tail: `  ·  ${rest.trim()}` };
  }
  const sepMatch = clean.match(/^(.{6,30}?)\s*(?:[—–:]|\s·\s|(?<!\d),\s+)\s*(.+)$/);
  if (sepMatch) {
    return { head: sepMatch[1].trim(), tail: `  ·  ${sepMatch[2].trim()}` };
  }
  return { head: clean, tail: '' };
}

const abbrBasis = (raw: string): string => {
  const s = raw.trim();
  if (/순영업소득|NOI/.test(s)) return 'NOI';
  if (/유효총소득|EGI/.test(s)) return '유효총소득';
  if (/총임대료|GPI/.test(s)) return '총임대료';
  if (/보증금/.test(s)) return '매매가−보증금';
  if (/매매가/.test(s)) return '매매가';
  return s;
};

/**
 * Wave 9.3 (b안) / D10: 요약 카드 라벨에 산출 기준을 짧게 병기한다 (수익률 슬라이드 A23와 같은 이름 — YIELD_LABELS).
 * - "연 순수익률(Cap Rate, 기준: 순영업소득 ÷ 매매가격)" → "Cap Rate (NOI 기준)"
 * - "연 수익률(Cap Rate, 기준: NOI)" → "Cap Rate (NOI 기준)"
 * - "연 수익률(Cap Rate, 기준: 총임대료 ÷ 매매가격)" → "임대수익률 (Gross, 매매가 대비)"  (총임대료 기준은 Cap Rate로 부르지 않음)
 * - "실투자금" / "필요 실투자금" → "실투자금 (취득비용 포함)"
 */
export function normalizeSummaryLabel(label: string): string {
  const full = label.match(/Cap Rate,\s*기준:\s*([^÷)]+?)\s*÷\s*([^)]+?)\)/);
  if (full) {
    const basis = abbrBasis(full[1]);
    const denom = abbrBasis(full[2]);
    if (basis === 'NOI') return YIELD_LABELS.noiCapRate;
    if (basis === '총임대료') return denom === '매매가−보증금' ? YIELD_LABELS.grossNetOfDeposit : YIELD_LABELS.grossOnPrice;
    return `Cap Rate (${basis}÷${denom})`;
  }
  const numOnly = label.match(/Cap Rate,\s*기준:\s*([^)]+?)\)/);
  if (numOnly) {
    const basis = abbrBasis(numOnly[1]);
    if (basis === 'NOI') return YIELD_LABELS.noiCapRate;
    if (basis === '총임대료') return YIELD_LABELS.grossOnPrice;
    return `Cap Rate (${basis}÷매매가)`;
  }
  if (/^\s*(필요\s*)?실투자금\s*$/.test(label)) return '실투자금 (취득비용 포함)';
  return label.replace(/,\s*기준:.*?\)/, ')');
}

/** B1/F10, B2/12F, 지하 0층/지상 N층, 환산 잔여 소수 평(980.01평 → 980평) 등 요약 카드 표기 정규화 */
export function normalizeFloorScaleDisplay(rawVal: string): string {
  return String(rawVal || '')
    .replace(/\bB0F?\s*\/\s*F?(\d+)F?\b/gi, (_m, above) => `지상 ${above}층`)
    .replace(/\bB(\d+)F?\s*\/\s*F?(\d+)F?\b/gi, (_m, below, above) => `B${below}F / ${above}F`)
    .replace(/지하\s*0층\s*\/\s*지상\s*(\d+층)/g, '지상 $1')
    .replace(/(\d[\d,]*\.\d{2,})(\s*평)/g, (m, num: string, suf: string) => {
      const v = Number(num.replace(/,/g, ''));
      if (!Number.isFinite(v) || v <= 0) return m;
      if (Math.abs(v - Math.round(v)) <= 0.05) {
        return `${Math.round(v).toLocaleString('ko-KR')}${suf}`;
      }
      return m;
    });
}

/**
 * 요약 슬라이드 내 단독 ㎡ 표기(예: '1개 호실 · 422㎡', '대지면적 518.7㎡')에
 * 한국 중개인 표준인 평(㎡) 병기를 자동 보충한다. 이미 주변에 '평'이 병기된 경우는 유지한다.
 */
export function enrichBareSqmWithPyeong(text: string): string {
  if (!text || !text.includes('㎡')) return text;
  return text.replace(
    /(?:(\d[\d,]*(?:\.\d+)?)\s*~\s*)?(\d[\d,]*(?:\.\d+)?)\s*㎡/g,
    (match, loStr, hiStr, offset, fullStr) => {
      const windowStart = Math.max(0, Number(offset) - 18);
      const windowEnd = Math.min(fullStr.length, Number(offset) + match.length + 18);
      const nearby = fullStr.slice(windowStart, windowEnd);
      if (nearby.includes('평') || nearby.includes('/㎡') || nearby.includes('당')) {
        return match;
      }
      if (loStr) {
        const loVal = Number(String(loStr).replace(/,/g, ''));
        const hiVal = Number(String(hiStr).replace(/,/g, ''));
        if (!Number.isFinite(loVal) || !Number.isFinite(hiVal) || loVal <= 0 || hiVal <= 0) {
          return match;
        }
        return `${formatPyeong(loVal, 1)}~${formatPyeong(hiVal, 1)}평 (${loStr}~${hiStr}㎡)`;
      }
      const sqmVal = Number(String(hiStr).replace(/,/g, ''));
      if (!Number.isFinite(sqmVal) || sqmVal <= 0) return match;
      const prevChar = Number(offset) > 0 ? fullStr[Number(offset) - 1] : '';
      const nextChar = fullStr[Number(offset) + match.length] ?? '';
      if (prevChar === '(' && nextChar === ')') {
        return `${formatPyeong(sqmVal, 1)}평 · ${hiStr}㎡`;
      }
      return `${formatPyeong(sqmVal, 1)}평 (${hiStr}㎡)`;
    },
  );
}

export function buildA02StatGrid(input: ArchetypeInput): ArchetypeOutput {
  const slide = L.light(input.pres);
  const warnings: string[] = [];
  const editionId = L.getEditionId();
  const edSpec = L.getEditionSpec();
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const layoutVariant = String(input.data?.layoutVariant || '').trim();
  
  L.head(slide, input.slideNum, input.data.kicker || 'SECTION', input.data.title || '제목');
  
  // Lead sentence
  let leadSentence = input.data.leadSentence || '';
  // D-JSON-LEAK: leadSentence가 JSON 리터럴이면 비움 (AI 환각 최종 방어)
  if (leadSentence && /^\{["\s]/.test(leadSentence.trim()) && /"[^"]+"\s*:/.test(leadSentence)) {
    leadSentence = '';
  }
  let startY = 1.50;
  if (leadSentence) {
    const hero = input.data.heroCard;
    const ssotManwon = hero?.asking_price_manwon ?? input.data.asking_price_manwon ?? input.data.ssot_summary?.asking_price_manwon;
    const numManwon = typeof ssotManwon === 'number'
      ? ssotManwon
      : (ssotManwon ? Number(String(ssotManwon).replace(/[^\d.-]/g, '')) : NaN);
    let exactAsk = (Number.isFinite(numManwon) && numManwon > 0)
      ? `${(numManwon / 10000).toLocaleString(undefined, { maximumFractionDigits: 1 })}억 원`
      : null;
    if (!exactAsk && Array.isArray(hero?.stats)) {
      const priceStat = hero.stats.find((s: any) => s.label?.includes('매매') || s.label?.includes('희망가') || s.label?.includes('매각'));
      if (priceStat?.value && !priceStat.value.includes('억대') && !priceStat.value.includes('NaN')) exactAsk = priceStat.value;
    }
    if (!exactAsk && hero?.askingPriceDisplay && !hero.askingPriceDisplay.includes('억대') && !hero.askingPriceDisplay.includes('NaN')) {
      exactAsk = hero.askingPriceDisplay;
    }
    if (!exactAsk && input.data.askingPrice && !input.data.askingPrice.includes('억대') && !input.data.askingPrice.includes('NaN')) {
      exactAsk = input.data.askingPrice;
    }
    if (!exactAsk && Array.isArray(input.data.metrics)) {
      const mStat = input.data.metrics.find((s: any) => s.label?.includes('매매') || s.label?.includes('희망가') || s.label?.includes('매각'));
      if (mStat?.value && !mStat.value.includes('억대') && !mStat.value.includes('NaN')) exactAsk = mStat.value;
    }
    if (exactAsk && (exactAsk.includes('NaN') || exactAsk.includes('undefined') || exactAsk.includes('null'))) {
      exactAsk = null;
    }
    if (exactAsk) {
      leadSentence = leadSentence.replace(/\d+\s*억\s*대/g, exactAsk);
    } else {
      // Rule 52: 실수치가 없을 경우에도 모호한 밴드(N억대) 표현은 제거
      leadSentence = leadSentence.replace(/,?\s*희망가\s*\d+\s*억\s*대/g, '').replace(/\d+\s*억\s*대/g, '');
    }

    // Basic IM 동어 반복 억제: 하단 6대 KPI 카드에 이미 표시되는 대지면적·연면적·희망가 수치 구절이 리드 문장에 단순 나열된 경우 핵심 포지셔닝 문장만 남김
    if (L.THEME_META.presetId === 'credeal_basic') {
      leadSentence = leadSentence
        .replace(/,\s*대지면적\s*[\d,.]+\s*(?:㎡|평)(?:\s*\([^)]*\))?/g, '')
        .replace(/,\s*연면적\s*[\d,.]+\s*(?:㎡|평)(?:\s*\([^)]*\))?/g, '')
        .replace(/,\s*(?:매매|매각)?\s*희망가\s*[\d,.]+\s*억\s*원?/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }

    if (editionId !== 'editorial_monograph') {
      const minLeadFs = editionId === 'heritage_comfort' ? 13.0 : 12.6;
      const maxLeadFs = editionId === 'heritage_comfort' ? 14.5 : 14.0;
      const leadFit = L.fitTextToBox(leadSentence, cw * 0.90, 0.54, { minFontSize: minLeadFs, maxFontSize: maxLeadFs, targetLines: 2 });
      const leadH = Math.max(0.32, (leadFit.lines.length * leadFit.fontSize * 1.32) / 72);
      slide.addText(leadFit.displayText, {
        x: mx, y: 1.26, w: cw, h: leadH,
        color: C.ink2, fontFace: KR, fontSize: leadFit.fontSize, bold: true,
        shrinkText: true,
        margin: 0,
      });
      const lineY = 1.26 + leadH + 0.07;
      slide.addShape('line', {
        x: mx, y: lineY, w: cw, h: 0,
        line: { color: editionId === 'swiss_minimal_modern' ? C.line : C.brass, width: editionId === 'swiss_minimal_modern' ? 0.6 : 1.5 },
      });
      startY = lineY + 0.14;
    }
  }
  
  // Stat grid
  let metrics = Array.isArray(input.data.metrics) ? input.data.metrics : [];

  // 1. heroCard 데이터 우선 바인딩
  const hero = input.data.heroCard;
  if (hero && (!metrics || metrics.length === 0)) {
    metrics = [];
    if (Array.isArray(hero.stats) && hero.stats.length > 0) {
      metrics = [...hero.stats];
    } else {
      const isFinitePos = (v: any): boolean => {
        if (v == null) return false;
        const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.-]/g, ''));
        return Number.isFinite(n) && n > 0;
      };
      const isFiniteNum = (v: any): boolean => {
        if (v == null) return false;
        const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.-]/g, ''));
        return Number.isFinite(n);
      };
      if (hero.askingPriceDisplay) metrics.push({ label: '매매 희망가', value: hero.askingPriceDisplay });
      if (isFinitePos(hero.equityRequiredBil)) metrics.push({ label: '필요 실투자금', value: `약 ${parseFloat(String(hero.equityRequiredBil).replace(/[^0-9.-]/g, ''))}억 원` });
      if (L.THEME_META.presetId === 'credeal_basic' && isFinitePos(hero.grossYieldPct)) {
        metrics.push({
          label: YIELD_LABELS.grossNetOfDeposit,
          value: fmtFixed(parseFloat(String(hero.grossYieldPct).replace(/[^0-9.-]/g, '')), 2, '%'),
          sub: '운영비 차감 전 · 보증금 승계',
        });
      } else if (isFinitePos(hero.capRateBase)) {
        metrics.push({ label: '연 수익률(Cap Rate, 기준: NOI)', value: fmtFixed(parseFloat(String(hero.capRateBase).replace(/[^0-9.-]/g, '')), 2, '%'), sub: summaryCapRateSub(hero) });
      }
      const levNum = parseFloat(String(hero.leveragedYieldPct ?? '').replace(/[^0-9.-]/g, ''));
      if (isFiniteNum(hero.leveragedYieldPct) && levNum > -100 && levNum < 1000) {
        metrics.push({ label: '자기자본수익률', value: `${levNum}%` });
      }
      const landM2 = parseFloat(String(hero.landAreaM2 || '').replace(/,/g, ''));
      if (metrics.length < 6 && Number.isFinite(landM2) && landM2 > 0) metrics.push({ label: '대지면적', value: `${formatPyeong(landM2, 1)}평` });
      const gfaM2 = parseFloat(String(hero.totalGrossAreaM2 || '').replace(/,/g, ''));
      if (metrics.length < 6 && Number.isFinite(gfaM2) && gfaM2 > 0) metrics.push({ label: '연면적', value: `${formatPyeong(gfaM2, 1)}평` });
      if (metrics.length < 6 && hero.zoning) metrics.push({ label: '용도지역', value: hero.zoning });
    }
  }

  // Basic IM 또는 표준 6대 핵심 지표 보충 (스펙 §2 #2)
  if (hero && metrics.length < 6) {
    if (!metrics.some((m: any) => m.label && (m.label.includes('매매') || m.label.includes('매각')))) {
      const ask = hero.askingPriceDisplay || hero.askingPrice || '-';
      metrics.unshift({ label: '매매 희망가', value: ask });
    }
    if (!metrics.some((m: any) => m.label && (m.label.includes('수익률') || m.label.includes('Cap Rate')))) {
      const ssotGrossNum = parseFloat(
        String(hero.grossYieldPct ?? input.data.ssot_summary?.gross_yield_pct ?? '').replace(/[^0-9.-]/g, ''),
      );
      const capNum = parseFloat(String(hero.capRateBase ?? '').replace(/[^0-9.-]/g, ''));
      const isPosGross = Number.isFinite(ssotGrossNum) && ssotGrossNum > 0;
      const isPosCap = Number.isFinite(capNum) && capNum > 0;
      if (L.THEME_META.presetId === 'credeal_basic' && isPosGross) {
        metrics.push({
          label: YIELD_LABELS.grossNetOfDeposit,
          value: fmtFixed(ssotGrossNum, 2, '%'),
          sub: '운영비 차감 전 · 보증금 승계',
        });
      } else {
        const cap = isPosCap ? fmtFixed(capNum, 2, '%') : (hero.grossYieldDisplay && !String(hero.grossYieldDisplay).includes('Infinity') ? hero.grossYieldDisplay : '-');
        // capRateBase = NOI(base) ÷ 매매가 (FinancialCalculator). grossYieldDisplay는 기준 불명 → 일반 라벨
        metrics.push(isPosCap
          ? { label: YIELD_LABELS.noiCapRate, value: cap, sub: summaryCapRateSub(hero) }
          : { label: '연 수익률', value: cap });
      }
    }
    if (!metrics.some((m: any) => m.label && m.label.includes('실투자금'))) {
      const eqNum = parseFloat(String(hero.equityRequiredBil ?? '').replace(/[^0-9.-]/g, ''));
      const isPosEq = Number.isFinite(eqNum) && eqNum > 0;
      const eq = isPosEq ? `약 ${eqNum}억 원` : '-';
      metrics.push({ label: '실투자금', value: eq });
    }
    if (!metrics.some((m: any) => m.label && m.label.includes('연면적'))) {
      const ssotSummary = input.data.ssot_summary ?? {};
      const regGfa = Number(ssotSummary.total_gross_area_sqm ?? input.data.enrichment?.buildingRegister?.totalArea ?? input.data.enrichment?.buildingRegister?.totArea ?? 0);
      const gfaM2 = parseFloat(String(hero.totalGrossAreaM2 || '').replace(/,/g, '')) || regGfa;
      const gfa = hero.totalGrossAreaPyeong
        ? `${hero.totalGrossAreaPyeong}평`
        : (Number.isFinite(gfaM2) && gfaM2 > 0
            ? `${Number.isInteger(gfaM2) ? gfaM2.toLocaleString('ko-KR') : gfaM2.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
            : '-');
      metrics.push({ label: '연면적', value: gfa });
    }
    if (!metrics.some((m: any) => m.label && m.label.includes('대지면적'))) {
      const ssotSummary = input.data.ssot_summary ?? {};
      const regLand = Number(ssotSummary.land_area_sqm ?? ssotSummary.plat_area_sqm ?? input.data.enrichment?.buildingRegister?.platArea ?? 0);
      const landM2 = parseFloat(String(hero.landAreaM2 || '').replace(/,/g, '')) || regLand;
      const site = hero.landAreaPyeong
        ? `${hero.landAreaPyeong}평`
        : (Number.isFinite(landM2) && landM2 > 0
            ? `${Number.isInteger(landM2) ? landM2.toLocaleString('ko-KR') : landM2.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
            : '-');
      metrics.push({ label: '대지면적', value: site });
    }
    if (!metrics.some((m: any) => m.label && m.label.includes('공실'))) {
      const vac = hero.vacancyDisplay && hero.vacancyDisplay !== '확인 중' ? hero.vacancyDisplay : '-';
      metrics.push({ label: '공실 현황', value: vac });
    }
  }
  
  // 2. metrics가 비어있으면 tables/content에서 추출
  if (metrics.length === 0 && input.data.tables && input.data.tables.length > 0) {
    const t = input.data.tables[0];
    for (const row of (t.rows || [])) {
      if (row.length >= 2 && metrics.length < 8) {
        const label = String(row[0] || '').replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1');
        const value = String(row[1] || '').replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1');
        if (label && value) metrics.push({ label, value, unit: row[2] || '' });
      }
    }
  }
  
  // 3. 그래도 없으면 content에서 key:value 패턴 추출
  if (metrics.length === 0 && input.data.content) {
    const lines = String(input.data.content).split('\n');
    for (const line of lines) {
      const match = line.match(/\*\*(.*?)\*\*\s*[：:|]\s*(.*)/);
      if (match && metrics.length < 8) {
        metrics.push({ label: match[1].trim(), value: match[2].trim(), unit: '' });
      }
    }
  }
  
  // Basic IM 방어: 요약 슬라이드에서 역레버리지 경고 카드 제거 (자본구조 슬라이드 전용)
  metrics = metrics.filter((m: any) => !String(m?.label || '').includes('역레버리지'));

  // 동의어/중복 라벨 제거 (예: '연면적(총)' vs '연면적', '매각 희망가' vs '매매 희망가')
  const canonicalMetricKey = (rawLabel: unknown): string => {
    const s = String(rawLabel ?? '')
      .replace(/\(총\)/g, '')
      .replace(/\s+/g, '')
      .trim();
    if (s === '매각희망가' || s === '매매희망가') return '매매희망가';
    return s;
  };
  const hasExplicitUnit = (m: any): boolean =>
    /[㎡평억만원%층호대]/.test(String(m?.value ?? '')) || /[㎡평억만원%층호대]/.test(String(m?.unit ?? ''));
  const dedupedByKey = new Map<string, number>();
  const dedupedMetrics: any[] = [];
  for (const m of metrics) {
    const key = canonicalMetricKey(m?.label);
    if (!key) {
      dedupedMetrics.push(m);
      continue;
    }
    const existingIdx = dedupedByKey.get(key);
    if (existingIdx == null) {
      dedupedByKey.set(key, dedupedMetrics.length);
      dedupedMetrics.push(
        String(m?.label ?? '').includes('연면적(총)')
          ? { ...m, label: String(m.label).replace(/연면적\(총\)/g, '연면적') }
          : m,
      );
    } else if (!hasExplicitUnit(dedupedMetrics[existingIdx]) && hasExplicitUnit(m)) {
      dedupedMetrics[existingIdx] = String(m?.label ?? '').includes('연면적(총)')
        ? { ...m, label: String(m.label).replace(/연면적\(총\)/g, '연면적') }
        : m;
    }
  }
  metrics = dedupedMetrics;

  // Basic IM (Rule 47): 6대 핵심 지표(3열 × 2행) 표준 유지 — 7~8개 유입 시 리드 문장·물건 개요와 중복되는 '소재지'·'건폐율/용적률' 우선 제외
  if (L.THEME_META.presetId === 'credeal_basic' && metrics.length > 6) {
    const withoutAddr = metrics.filter((m: any) => !/^소재지$|^위치$|^주소$/.test(String(m?.label || '').trim()));
    metrics = withoutAddr.length >= 6 ? withoutAddr : metrics;
    if (metrics.length > 6) {
      const withoutBcr = metrics.filter((m: any) => !/건폐율|용적률/.test(String(m?.label || '').trim()));
      metrics = withoutBcr.length >= 6 ? withoutBcr : metrics;
    }
    if (metrics.length > 6) {
      const yieldItem = metrics.slice(6).find((m: any) => /수익률|Cap\s*Rate/i.test(String(m?.label || '')));
      metrics = metrics.slice(0, 6);
      if (yieldItem && !metrics.some((m: any) => /수익률|Cap\s*Rate/i.test(String(m?.label || '')))) {
        metrics[5] = yieldItem;
      }
    }
  }

  // 투자 핵심 포인트 선행 추출 (에디션별·구도별 통합 렌더링을 위해 먼저 정규화)
  let keyPoints: string[] = input.data.keyPoints || input.data.heroCard?.keyPoints || [];
  keyPoints = keyPoints.flatMap(pt => String(pt).split(/\n+(?=[0-9]+[\.)]|[-•·])/)).map(s => s.trim().replace(/^([0-9]+[\.)]|[-•·])\s*/, '')).filter(Boolean);
  keyPoints = keyPoints.filter(pt => !/^\{["\s]/.test(pt.trim()) || !/"[^"]+"\s*:/.test(pt));
  if (keyPoints.length === 0 && input.data.content) {
    const bullets = String(input.data.content).split('\n')
      .map((l: string) => l.trim())
      .filter((l: string) => (l.startsWith('•') || l.startsWith('-') || l.startsWith('·')) && l.length > 8)
      .map((l: string) => l.replace(/^[•\-·]\s*/, ''))
      .slice(0, 3);
    keyPoints.push(...bullets);
  }

  const SPEC_TERMS = /^(대지면적|연면적|건축규모|용적률|건폐율|지상|지하|총\s*층수|주차|승강기|엘리베이터)\s*[:：]/;
  const INTERNAL_MONOLOGUE = /(내적|사료됨|판단됨|실사\s*점검|정밀\s*진단|공부\s*확인|권리관계\s*정밀|검토(\s*필요)?$|안정적\s*수요\s*검토|의견으로는|자료입니다|수준의\s*가격대)/;
  const VERIFIABLE_ANCHOR = /(역|도보|호선|도로|접면|대로|%|Cap|억|만\s*원?|월세|임대수익|실투자금|평당|평|㎡|공실|만실|사옥|임대료|임차|업종|분산|우량|호실|수익률|지분|공시지가|용적률|준공|준공업|상업지역|주거지역|권역|리모델링|코너|랜드마크|실전검증|수동편집|객실|리노베이션|위탁|숙박)/i;
  const hasExplicitBrokerAxiosPoints = Boolean((input.data as any).hasExplicitBrokerAxiosPoints);
  const filteredKP = keyPoints
    .filter((pt) => {
      const trimmed = pt.trim();
      if (hasExplicitBrokerAxiosPoints) {
        return trimmed.length >= 4 && !SPEC_TERMS.test(trimmed) && !INTERNAL_MONOLOGUE.test(trimmed);
      }
      return (
        trimmed.length >= 8 &&
        !SPEC_TERMS.test(trimmed) &&
        !INTERNAL_MONOLOGUE.test(trimmed) &&
        VERIFIABLE_ANCHOR.test(trimmed) &&
        !isBoilerplateHighlight(pt) &&
        !(leadSentence && isNearDuplicate(leadSentence, pt))
      );
    })
    .filter((pt, i, arr) =>
      hasExplicitBrokerAxiosPoints ? true : arr.findIndex((o) => isNearDuplicate(o, pt)) === i
    );
  keyPoints.length = 0;
  keyPoints.push(
    ...(hasExplicitBrokerAxiosPoints
      ? filteredKP
      : filteredKP.map((pt) => enrichBareSqmWithPyeong(normalizeFloorScaleDisplay(pt)))),
  );

  if (keyPoints.length < 3) {
    const area = input.data.areaSignal || input.data.heroCard?.areaSignal || '도심 비즈니스 권역';
    const ssotFb = input.data.ssot_summary ?? {};
    const grossYieldFb = parseFloat(
      String(hero?.grossYieldPct ?? ssotFb.gross_yield_pct ?? ssotFb.gross_yield ?? '').replace(/[^0-9.-]/g, ''),
    );
    const capNumFb = parseFloat(String(hero?.capRateBase ?? ssotFb.cap_rate_pct ?? '').replace(/[^0-9.-]/g, ''));
    const hasNetYield = Number.isFinite(grossYieldFb) && grossYieldFb > 0;
    const isPosCap = Number.isFinite(capNumFb) && capNumFb > 0;
    const yieldBullet = hasNetYield
      ? `실투자 수익률 ${grossYieldFb.toFixed(2)}%`
      : isPosCap
        ? `연 순수익률(Cap Rate) ${capNumFb}%`
        : '';
    const gfaSqmFb = Number(hero?.totalGrossAreaM2 ?? ssotFb.total_gross_area_sqm ?? 0);
    const landSqmFb = Number(hero?.landAreaM2 ?? ssotFb.land_area_sqm ?? 0);
    const gfaPyeong =
      hero?.totalGrossAreaPyeong ||
      (gfaSqmFb > 0 ? formatPyeong(gfaSqmFb, 1) : '') ||
      (metrics.find((m) => m.label.includes('연면적'))?.value ?? '');
    const landPyeong =
      hero?.landAreaPyeong ||
      (landSqmFb > 0 ? formatPyeong(landSqmFb, 1) : '') ||
      (metrics.find((m) => m.label.includes('대지면적'))?.value ?? '');

    const locPoi = input.data.enrichment?.locationPoi ?? input.data.locationPoi;
    const nearestSt = locPoi?.nearestStation;
    const rawSt = input.data.station_name || hero?.nearestStation || nearestSt?.name || nearestSt?.stationName || '';
    const stationName = rawSt ? stationNameOnly(String(rawSt)) : '';
    const distNum = typeof nearestSt?.distanceM === 'number'
      ? nearestSt.distanceM
      : parseFloat(String(nearestSt?.distanceM || '').replace(/[^\d.]/g, ''));
    const distMin = !isNaN(distNum) && distNum > 0 ? Math.max(1, Math.round(distNum / 80)) : undefined;
    const stMin = input.data.station_walk_min ?? nearestSt?.walkMinutes ?? distMin;
    const stationPart = stationName && stMin
      ? `${stationName} 도보 ${stMin}분 역세권`
      : stationName
        ? `${stationName} 역세권`
        : '대중교통 역세권 입지';

    const formatAreaScale = (val: unknown) => {
      const s = String(val || '').trim();
      if (!s) return '';
      return /평|㎡/.test(s) ? s : `${s}평`;
    };
    const landPart = formatAreaScale(landPyeong);
    const gfaPart = formatAreaScale(gfaPyeong);
    const askMetric = metrics.find((m) => m.label.includes('매매') || m.label.includes('매입가'))?.value;
    const fallbackPool = [
      stationName ? `입지 — ${stationPart}` : '',
      yieldBullet,
      gfaPart && landPart ? `자산 규모 — 대지 ${landPart} · 연면적 ${gfaPart}` : '',
      askMetric ? `매입 조건 — ${askMetric} 기준 단독 필지·건물 일괄 매각` : '',
    ].filter(Boolean);
    void area;
    for (const fb of fallbackPool) {
      if (keyPoints.length >= 3) break;
      const isLocFb = fb.startsWith('입지 —');
      const alreadyHasLoc = isLocFb && keyPoints.some(kp => kp.includes('역세권') || kp.includes('입지 —') || (stationName && kp.includes(stationName)));
      if (!alreadyHasLoc && !keyPoints.some(kp => kp.startsWith(fb.substring(0, 5)))) {
        keyPoints.push(fb);
      }
    }
  }

  const normalizeUnitPriceDisplay = (valStr: string): string => {
    const m = valStr.match(/^(약\s*)?(\d[\d,]*)[\s\u00A0]*만\s*원\/평$/);
    if (!m) return valStr;
    const prefix = m[1] ? '약 ' : '';
    const man = Number(m[2].replace(/,/g, ''));
    if (!Number.isFinite(man) || man <= 0) return valStr;
    if (man >= 10_000) {
      const eok = Math.floor(man / 10_000);
      const rem = man % 10_000;
      return rem > 0
        ? `${prefix}${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만\u00A0원/평`
        : `${prefix}${eok.toLocaleString('ko-KR')}억\u00A0원/평`;
    }
    return `${prefix}${man.toLocaleString('ko-KR')}만\u00A0원/평`;
  };
  const rawSummaryZoningShares: any[] =
    (Array.isArray((input.data as any).zoningShares) && (input.data as any).zoningShares) ||
    (Array.isArray(input.data?.enrichment?.landUsePlan?.zoningShares) && input.data.enrichment.landUsePlan.zoningShares) ||
    [];
  const mixedZoningSubSummary =
    rawSummaryZoningShares.length >= 2
      ? `${rawSummaryZoningShares
          .slice(0, 2)
          .map((z: any) => {
            const zn = String(z?.zone || z?.zoneName || '')
              .replace(/^제(\d+종)/, '$1')
              .replace(/일반주거지역$/, '일반주거')
              .replace(/전용주거지역$/, '전용주거')
              .replace(/지역$/, '')
              .trim();
            const pct = Number(z?.sharePct ?? z?.ratioPct ?? 0);
            return zn && pct > 0 ? `${zn} ${pct.toFixed(1)}%` : '';
          })
          .filter(Boolean)
          .join(' · ')} (개별 적용)`
      : '';
  const summaryRfYieldPct = Number((input.data as any).rentFreeEffectiveYieldPct ?? 0);
  const summaryRfLabel = String((input.data as any).rentFreeYieldLabel || '렌트프리 반영 시');
  const summaryRfSteadyPct = Number((input.data as any).rentFreeSteadyStateYieldPct ?? 0);

  let preparedMetrics = metrics.slice(0, 8).filter(Boolean).map((m: any) => {
    const cleanLabel = normalizeSummaryLabel(String(m.label || ''));
    const rawCardVal = normalizeUnitPriceDisplay(
      String(m.value || '').replace(/\s*\([^()]*미기재[^()]*\)/g, '').trim(),
    );
    let rawCardSub = String(m.sub || '')
      .replace(/\s*\([^()]*미기재[^()]*\)/g, '')
      .replace(/^[^()]*미기재[^()]*$/, '')
      .trim();
    if (mixedZoningSubSummary && /용도지역/.test(cleanLabel) && !/%/.test(rawCardSub)) {
      rawCardSub = mixedZoningSubSummary;
    }
    if (
      summaryRfYieldPct > 0 &&
      /실투자\s*수익률|임대수익률/.test(cleanLabel) &&
      !/렌트프리/.test(rawCardSub)
    ) {
      const mainNum = parseFloat(rawCardVal.replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(mainNum) && Math.abs(mainNum - summaryRfYieldPct) >= 0.01) {
        rawCardSub =
          summaryRfSteadyPct > 0 && Math.abs(summaryRfSteadyPct - summaryRfYieldPct) >= 0.01
            ? `${summaryRfLabel} ${summaryRfYieldPct.toFixed(2)}% · 2년차부터 ${summaryRfSteadyPct.toFixed(2)}%`
            : `${summaryRfLabel} ${summaryRfYieldPct.toFixed(2)}% · 보증금 승계`;
      }
    }
    const isAreaMainCard = /대지면적|연면적|건축면적/.test(cleanLabel) && /\d/.test(rawCardSub);
    let finalCardVal = normalizeFloorScaleDisplay(
      isAreaMainCard ? rawCardVal : enrichBareSqmWithPyeong(rawCardVal),
    );
    let finalCardSub = normalizeFloorScaleDisplay(
      isAreaMainCard ? rawCardSub : enrichBareSqmWithPyeong(rawCardSub),
    );
    if (
      editionId === 'institutional_standard' &&
      /^(?:현황\s*)?(?:대지면적|연면적)$/.test(cleanLabel) &&
      finalCardVal &&
      finalCardVal !== '-'
    ) {
      const ssotAreaRef = (input.data?.ssot_summary || {}) as Record<string, any>;
      const isLandLbl = /대지/.test(cleanLabel);
      const exactSqmRef = Number(
        isLandLbl
          ? ssotAreaRef.land_area_sqm ?? ssotAreaRef.plat_area_sqm ?? 0
          : ssotAreaRef.total_gross_area_sqm ?? 0,
      );
      const combinedMatch = finalCardVal.match(/^([\d,.]+)\s*평\s*\(([\d,.]+)\s*㎡\)$/);
      const barePyMatch = finalCardVal.match(/^([\d,.]+)\s*평$/);
      const bareSqmMatch = finalCardVal.match(/^([\d,.]+)\s*㎡$/);
      const fmtExactSqm = (n: number): string =>
        Number.isInteger(n)
          ? `${n.toLocaleString('ko-KR')}㎡`
          : `${n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`;
      if (combinedMatch) {
        const sqmStr = exactSqmRef > 0
          ? fmtExactSqm(exactSqmRef)
          : `${combinedMatch[2]}㎡`;
        finalCardVal = sqmStr;
        finalCardSub = finalCardSub && !finalCardSub.includes('평')
          ? `${combinedMatch[1]}평 · ${finalCardSub}`
          : `${combinedMatch[1]}평`;
      } else if (barePyMatch) {
        const pyNum = Number(barePyMatch[1].replace(/,/g, ''));
        const sqmVal = exactSqmRef > 0 ? exactSqmRef : pyNum * 3.305785;
        if (Number.isFinite(sqmVal) && sqmVal > 0) {
          finalCardVal = fmtExactSqm(sqmVal);
          finalCardSub = finalCardSub && !finalCardSub.includes('평')
            ? `${barePyMatch[1]}평 · ${finalCardSub}`
            : `${barePyMatch[1]}평`;
        }
      } else if (bareSqmMatch && !finalCardSub.includes('평')) {
        const sqmNum = Number(bareSqmMatch[1].replace(/,/g, ''));
        if (Number.isFinite(sqmNum) && sqmNum > 0) {
          const pyDisp = formatPyeong(sqmNum, 1);
          finalCardVal = fmtExactSqm(exactSqmRef > 0 ? exactSqmRef : sqmNum);
          finalCardSub = finalCardSub ? `${pyDisp}평 · ${finalCardSub}` : `${pyDisp}평`;
        }
      }
    }
    return {
      cleanLabel,
      normCardVal: finalCardVal || '-',
      unit: String(m.unit || ''),
      normCardSub: finalCardSub,
    };
  });
  const nonEmptyMetrics = preparedMetrics.filter((pm) => pm.normCardVal !== '-' && pm.normCardVal !== '');
  if (nonEmptyMetrics.length >= 3) {
    preparedMetrics = nonEmptyMetrics;
  }

  const hasBrokerInput = input.data.hasBrokerInput === true || Boolean(input.data.brokerProvenanceNote);

  // ══════════════════════════════════════════════════════════════════════
  // [VMP-M05] 슬라이드별 세부 구도: A02_EXECUTIVE (1×4 상단 KPI 리본 + 2열 대형 테제 카드)
  // ══════════════════════════════════════════════════════════════════════
  if (layoutVariant === 'executive' && preparedMetrics.length > 0) {
    const ribbonCols = Math.min(4, preparedMetrics.length);
    const rGap = 0.16;
    const rW = (cw - rGap * (ribbonCols - 1)) / ribbonCols;
    const rH = 1.12;
    for (let i = 0; i < ribbonCols; i++) {
      const pm = preparedMetrics[i];
      L.stat(slide, mx + i * (rW + rGap), startY, rW, pm.cleanLabel, pm.normCardVal, pm.unit, pm.normCardSub, { h: rH });
    }
    const thesisTop = startY + rH + 0.24;
    L.sub(slide, mx, thesisTop, cw, '핵심 투자 포인트');
    const cardTop = thesisTop + 0.36;
    const topPts = keyPoints.slice(0, 3);
    if (topPts.length > 0) {
      const colGap = 0.20;
      const halfW = (cw - colGap) / 2;
      const topCardH = topPts.length >= 3 ? 1.18 : 2.20;
      topPts.slice(0, 2).forEach((pt, idx) => {
        const cx = mx + idx * (halfW + colGap);
        const { head, tail } = splitHighlightHierarchy(pt);
        slide.addShape('rect', {
          x: cx, y: cardTop, w: halfW, h: topCardH,
          fill: { color: edSpec.surfaceHex }, line: { color: C.line, width: 0.7 },
        });
        slide.addShape('rect', { x: cx, y: cardTop, w: halfW, h: 0.05, fill: { color: idx === 0 ? C.brass : C.ink } });
        slide.addText(`POINT 0${idx + 1}`, {
          x: cx + 0.18, y: cardTop + 0.12, w: halfW - 0.36, h: 0.22,
          fontFace: NUM, fontSize: 9.5, bold: true, color: C.brass, margin: 0,
        });
        slide.addText(
          tail
            ? [
                { text: head, options: { fontFace: KR, fontSize: 12.0, bold: true, color: C.ink } },
                { text: tail, options: { fontFace: KR, fontSize: 10.5, bold: false, color: C.body } },
              ]
            : [{ text: head, options: { fontFace: KR, fontSize: 12.0, bold: true, color: C.ink } }],
          { x: cx + 0.18, y: cardTop + 0.38, w: halfW - 0.36, h: topCardH - 0.46, valign: 'middle', shrinkText: true, margin: 0 },
        );
      });
      if (topPts[2]) {
        const y3 = cardTop + topCardH + 0.14;
        const h3 = Math.min(0.96, 6.42 - y3);
        const { head, tail } = splitHighlightHierarchy(topPts[2]);
        slide.addShape('rect', {
          x: mx, y: y3, w: cw, h: h3,
          fill: { color: C.tint }, line: { color: C.line, width: 0.7 },
        });
        slide.addShape('rect', { x: mx, y: y3, w: 0.06, h: h3, fill: { color: C.ink } });
        slide.addText(`POINT 03  |  ${head}${tail}`, {
          x: mx + 0.20, y: y3 + 0.08, w: cw - 0.36, h: h3 - 0.16,
          fontFace: KR, fontSize: 11.5, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
        });
      }
    }
    if (input.watermarkText) L.watermark(slide, input.watermarkText, edSpec.isDarkCanvas);
    L.foot(slide, input.slideNum, input.docno);
    return { slide, warnings };
  }

  // ══════════════════════════════════════════════════════════════════════
  // [VMP-M01] 신규 5종 SOTA 지면 편집 에디션별 전용 요약(01 Summary) 위상 렌더링
  // ══════════════════════════════════════════════════════════════════════
  if (editionId !== 'institutional_standard' && preparedMetrics.length > 0) {
    // ① 스위스 미니멀 모던: 무박스 수평 헤어라인 스탯 + 3단 수직 매거진 칼럼
    if (editionId === 'swiss_minimal_modern') {
      const sCols = preparedMetrics.length >= 6 ? 3 : Math.min(4, preparedMetrics.length);
      const sGapX = 0.32;
      const sGapY = 0.18;
      const sCardW = (cw - sGapX * (sCols - 1)) / sCols;
      const sCardH = 1.04;
      preparedMetrics.slice(0, 6).forEach((pm, i) => {
        const r = Math.floor(i / sCols);
        const c = i % sCols;
        const isKoreanHeavySw = /[가-힣]/.test(pm.normCardVal) && pm.normCardVal.length >= 5 && !/\d+(?:\.\d+)?(?:%|억)/.test(pm.normCardVal);
        L.stat(
          slide,
          mx + c * (sCardW + sGapX),
          startY + r * (sCardH + sGapY),
          sCardW,
          pm.cleanLabel,
          pm.normCardVal,
          pm.unit,
          pm.normCardSub,
          { h: sCardH, vs: isKoreanHeavySw ? 17.5 : 22.0 },
        );
      });
      const rowsUsed = Math.ceil(Math.min(6, preparedMetrics.length) / sCols);
      const colTop = Math.max(startY + rowsUsed * (sCardH + sGapY) + 0.14, 4.16);
      L.sub(slide, mx, colTop, cw, '핵심 투자 포인트');
      const vGap = 0.34;
      const vColW = (cw - vGap * 2) / 3;
      const vStartY = colTop + 0.38;
      const vColH = Math.max(1.20, 6.42 - vStartY);
      keyPoints.slice(0, 3).forEach((pt, idx) => {
        const vx = mx + idx * (vColW + vGap);
        if (idx > 0) {
          slide.addShape('line', {
            x: vx - vGap / 2, y: vStartY, w: 0, h: vColH,
            line: { color: 'CBD5E1', width: 0.85 },
          });
        }
        slide.addText(`0${idx + 1}`, {
          x: vx, y: vStartY, w: vColW, h: 0.36,
          fontFace: NUM, fontSize: 18, bold: true, color: C.brass, margin: 0,
        });
        const { head, tail } = splitHighlightHierarchy(pt);
        slide.addText(
          tail
            ? [
                { text: `${head}\n`, options: { fontFace: KR, fontSize: 11.0, bold: true, color: C.ink } },
                { text: tail.replace(/^\s*[—·]\s*/, ''), options: { fontFace: KR, fontSize: 9.8, bold: false, color: C.body } },
              ]
            : [{ text: head, options: { fontFace: KR, fontSize: 11.0, bold: true, color: C.ink } }],
          {
            x: vx, y: vStartY + 0.40, w: vColW, h: vColH - 0.44,
            valign: 'top', shrinkText: true, lineSpacingMultiple: 1.24, margin: 0,
          },
        );
      });
      if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
      L.foot(slide, input.slideNum, input.docno);
      return { slide, warnings };
    }

    // ② 프레스티지 컴포트: 2×2 특대형 4대 핵심 원장 카드(24.5pt) + 여유형 3단 고배율 포인트(12pt+)
    if (editionId === 'heritage_comfort') {
      // 4대 핵심 의사결정 지표 엄선 (매매가 · 실투자금 · 수익률 · 대지/연면적 병합)
      const askM = preparedMetrics.find((m) => /매매|희망가|매각/.test(m.cleanLabel));
      const eqM = preparedMetrics.find((m) => /실투자금/.test(m.cleanLabel));
      const yldM = preparedMetrics.find((m) => /수익률|Cap/i.test(m.cleanLabel));
      const landM = preparedMetrics.find((m) => /대지/.test(m.cleanLabel) && !/평당|단가/.test(m.cleanLabel));
      const gfaM = preparedMetrics.find((m) => /연면적/.test(m.cleanLabel) && !/평당|단가/.test(m.cleanLabel));
      const splitPySqm = (m: (typeof preparedMetrics)[number]) => {
        const match = m.normCardVal.match(/^(.+?평)\s*\(([^()]+㎡)\)$/);
        return {
          py: match ? match[1].trim() : m.normCardVal,
          sqm: match ? match[2].trim() : (m.normCardSub || ''),
        };
      };
      const areaCombined =
        landM && gfaM
          ? (() => {
              const l = splitPySqm(landM);
              const g = splitPySqm(gfaM);
              return {
                cleanLabel: '대지면적 · 연면적',
                normCardVal: `${l.py} / ${g.py}`,
                unit: '',
                normCardSub: [l.sqm ? `대지 ${l.sqm}` : '', g.sqm ? `연면적 ${g.sqm}` : ''].filter(Boolean).join(' · '),
              };
            })()
          : (landM || gfaM);
      const curated4 = [askM, eqM, yldM, areaCombined].filter(Boolean) as typeof preparedMetrics;
      for (const extra of preparedMetrics) {
        if (curated4.length >= 4) break;
        if (!curated4.includes(extra) && extra !== landM && extra !== gfaM) curated4.push(extra);
      }

      const hGapX = 0.22;
      const hGapY = 0.14;
      const hCardW = (cw - hGapX) / 2;
      const hCardH = 1.08;
      curated4.slice(0, 4).forEach((pm, i) => {
        const r = Math.floor(i / 2);
        const c = i % 2;
        L.stat(
          slide,
          mx + c * (hCardW + hGapX),
          startY + r * (hCardH + hGapY),
          hCardW,
          pm.cleanLabel,
          pm.normCardVal,
          pm.unit,
          pm.normCardSub,
          { h: hCardH, vs: 24.5, labelFontSize: 11.5 },
        );
      });

      const hlY = startY + 2 * hCardH + hGapY + 0.16;
      L.sub(slide, mx, hlY, cw, '핵심 투자 포인트');
      const cardStart = hlY + 0.36;
      const maxBot = hasBrokerInput ? 6.26 : 6.48;
      const pts = keyPoints.slice(0, 3);
      const pGap = 0.08;
      const pH = Math.max(0.46, Math.min(0.60, (maxBot - cardStart - pGap * Math.max(0, pts.length - 1)) / Math.max(1, pts.length)));

      pts.forEach((pt, idx) => {
        const ry = cardStart + idx * (pH + pGap);
        slide.addShape('rect', {
          x: mx, y: ry, w: cw, h: pH,
          fill: { color: edSpec.surfaceHex },
          line: { color: C.line, width: 0.8 },
        });
        slide.addShape('rect', {
          x: mx, y: ry, w: 0.56, h: pH,
          fill: { color: C.ink2 },
        });
        slide.addText(`${idx + 1}`, {
          x: mx, y: ry, w: 0.56, h: pH,
          fontFace: L.TITLE_KR, fontSize: 13.0, bold: true, color: 'FAF7F0', align: 'center', valign: 'middle', margin: 0,
        });
        const { head, tail } = splitHighlightHierarchy(pt);
        slide.addText(
          tail
            ? [
                { text: head, options: { fontFace: KR, fontSize: 11.8, bold: true, color: C.ink } },
                { text: tail, options: { fontFace: KR, fontSize: 11.0, bold: false, color: C.body } },
              ]
            : [{ text: head, options: { fontFace: KR, fontSize: 11.8, bold: true, color: C.ink } }],
          {
            x: mx + 0.72, y: ry + 0.03, w: cw - 0.88, h: pH - 0.06,
            valign: 'middle', shrinkText: true, lineSpacingMultiple: 1.20, margin: 0,
          },
        );
      });

      if (hasBrokerInput) {
        const provNote = typeof input.data.brokerProvenanceNote === 'string' && input.data.brokerProvenanceNote.trim()
          ? input.data.brokerProvenanceNote.trim()
          : '● 중개인입력 · 일부 지표(시세 비교·임차 경과연수·전환 가정)는 중개인 제공 자료를 포함합니다.';
        slide.addText(provNote, {
          x: mx, y: 6.36, w: cw, h: 0.24,
          color: C.mute, fontFace: KR, fontSize: 9.6, margin: 0, valign: 'middle',
        });
      }
      if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
      L.foot(slide, input.slideNum, input.docno);
      return { slide, warnings };
    }

    // ③ 아키텍처 매거진: 좌측 에디토리얼 리드 레일(Pull-Quote + 테제 노트) + 우측 2×3 린넨 스탯 그리드
    if (editionId === 'editorial_monograph') {
      const railW = 4.48;
      const stageGap = 0.38;
      const stageX = mx + railW + stageGap;
      const stageW = cw - railW - stageGap;
      const topContentY = 1.38;

      slide.addShape('line', {
        x: mx + railW + stageGap / 2, y: topContentY, w: 0, h: 5.05,
        line: { color: C.line, width: 0.6 },
      });

      slide.addText('투자 요약 메모', {
        x: mx, y: topContentY, w: railW, h: 0.22,
        fontFace: L.TITLE_KR, fontSize: 9.2, bold: true, color: C.brass, margin: 0,
      });
      const pullQuote = leadSentence || keyPoints[0] || '핵심 상업·업무 권역 소재 우량 자산';
      slide.addText(pullQuote, {
        x: mx, y: topContentY + 0.28, w: railW, h: 1.18,
        fontFace: L.TITLE_KR, fontSize: 12.6, bold: true, color: C.ink,
        valign: 'top', shrinkText: true, lineSpacingMultiple: 1.28, margin: 0,
      });
      slide.addShape('line', {
        x: mx, y: topContentY + 1.56, w: railW, h: 0,
        line: { color: C.brass, width: 1.2 },
      });

      const numerals = ['I.', 'II.', 'III.'];
      keyPoints.slice(0, 3).forEach((pt, idx) => {
        const py = topContentY + 1.74 + idx * 1.08;
        const { head, tail } = splitHighlightHierarchy(pt);
        slide.addText(numerals[idx] || `${idx + 1}.`, {
          x: mx, y: py, w: 0.42, h: 0.30,
          fontFace: L.TITLE_KR, fontSize: 12.5, bold: true, color: C.brass, margin: 0,
        });
        slide.addText(
          tail
            ? [
                { text: head, options: { fontFace: KR, fontSize: 10.8, bold: true, color: C.ink } },
                { text: tail, options: { fontFace: KR, fontSize: 9.8, bold: false, color: C.body } },
              ]
            : [{ text: head, options: { fontFace: KR, fontSize: 10.8, bold: true, color: C.ink } }],
          {
            x: mx + 0.44, y: py, w: railW - 0.44, h: 0.96,
            valign: 'top', shrinkText: true, lineSpacingMultiple: 1.20, margin: 0,
          },
        );
      });

      const mCols = 2;
      const mGapX = 0.20;
      const mGapY = 0.16;
      const mCardW = (stageW - mGapX) / mCols;
      const mCardH = 1.18;
      preparedMetrics.slice(0, 6).forEach((pm, i) => {
        const r = Math.floor(i / mCols);
        const c = i % mCols;
        L.stat(
          slide,
          stageX + c * (mCardW + mGapX),
          topContentY + r * (mCardH + mGapY),
          mCardW,
          pm.cleanLabel,
          pm.normCardVal,
          pm.unit,
          pm.normCardSub,
          { h: mCardH, ...(i === 0 ? { fill: 'FBF6EC', lineCol: C.brass } : {}) },
        );
      });
      if (hasBrokerInput) {
        const provNote = typeof input.data.brokerProvenanceNote === 'string' && input.data.brokerProvenanceNote.trim()
          ? input.data.brokerProvenanceNote.trim()
          : '● 중개인입력 · 일부 지표(시세 비교·임차 경과연수·전환 가정)는 중개인 제공 자료를 포함합니다.';
        slide.addText(provNote, {
          x: mx, y: 6.38, w: cw, h: 0.22,
          color: C.mute, fontFace: KR, fontSize: 8.5, margin: 0, valign: 'middle',
        });
      }
      if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
      L.foot(slide, input.slideNum, input.docno);
      return { slide, warnings };
    }

    // ④ 소버린 다크 프라이빗: 비대칭 다크 벤토 대시보드 (좌 1 Hero 타일 + 우 4 서브 타일 + 다크 골드 테제)
    if (editionId === 'sovereign_dark_prestige') {
      const heroW = 4.25;
      const bGap = 0.18;
      const rightGridX = mx + heroW + bGap;
      const rightGridW = cw - heroW - bGap;
      const subW = (rightGridW - bGap) / 2;
      const subH = 1.06;
      const heroH = subH * 2 + bGap;

      const heroMetric = preparedMetrics[0];
      const sixthMetric = preparedMetrics[5];
      slide.addShape('roundRect', {
        x: mx, y: startY, w: heroW, h: heroH, rectRadius: 0.08,
        fill: { color: '16213A' }, line: { color: C.brass, width: 1.0 },
      });
      slide.addText(heroMetric.cleanLabel, {
        x: mx + 0.22, y: startY + 0.18, w: heroW - 0.44, h: 0.26,
        fontFace: KR, fontSize: 10.5, bold: true, color: C.brass, margin: 0,
      });
      slide.addText(heroMetric.normCardVal, {
        x: mx + 0.22, y: startY + 0.52, w: heroW - 0.44, h: 0.68,
        fontFace: KR, fontSize: 28, bold: true, color: 'F8FAFC', shrinkText: true, margin: 0,
      });
      if (sixthMetric) {
        slide.addShape('line', {
          x: mx + 0.22, y: startY + 1.38, w: heroW - 0.44, h: 0,
          line: { color: C.line, width: 0.6 },
        });
        slide.addText(
          [
            { text: `${sixthMetric.cleanLabel} · `, options: { fontFace: KR, fontSize: 11.0, bold: true, color: 'CBD5E1' } },
            { text: sixthMetric.normCardVal, options: { fontFace: KR, fontSize: 11.0, bold: true, color: 'E2B75B' } },
          ],
          {
            x: mx + 0.22, y: startY + 1.50, w: heroW - 0.44, h: 0.42,
            shrinkText: true, margin: 0,
          },
        );
      }

      preparedMetrics.slice(1, 5).forEach((pm, idx) => {
        const r = Math.floor(idx / 2);
        const c = idx % 2;
        L.stat(
          slide,
          rightGridX + c * (subW + bGap),
          startY + r * (subH + bGap),
          subW,
          pm.cleanLabel,
          pm.normCardVal,
          pm.unit,
          pm.normCardSub,
          { h: subH },
        );
      });

      const hlTop = startY + heroH + 0.16;
      L.sub(slide, mx, hlTop, cw, '핵심 투자 포인트');
      const stripStart = hlTop + 0.34;
      const stripH = 0.52;
      const stripGap = 0.08;
      keyPoints.slice(0, 3).forEach((pt, idx) => {
        const ry = stripStart + idx * (stripH + stripGap);
        if (ry + stripH <= 6.52) {
          slide.addShape('roundRect', {
            x: mx, y: ry, w: cw, h: stripH, rectRadius: 0.06,
            fill: { color: edSpec.surfaceHex }, line: { color: C.line, width: 0.7 },
          });
          slide.addShape('roundRect', {
            x: mx + 0.14, y: ry + 0.10, w: 0.46, h: stripH - 0.20, rectRadius: 0.05,
            fill: { color: '262012' }, line: { color: C.brass, width: 0.7 },
          });
          slide.addText(`0${idx + 1}`, {
            x: mx + 0.14, y: ry + 0.10, w: 0.46, h: stripH - 0.20,
            fontFace: NUM, fontSize: 10.0, bold: true, color: C.brass, align: 'center', valign: 'middle', margin: 0,
          });
          const { head, tail } = splitHighlightHierarchy(pt);
          slide.addText(
            tail
              ? [
                  { text: head, options: { fontFace: KR, fontSize: 11.2, bold: true, color: 'F8FAFC' } },
                  { text: tail, options: { fontFace: KR, fontSize: 10.6, bold: false, color: 'E2E8F0' } },
                ]
              : [{ text: head, options: { fontFace: KR, fontSize: 11.2, bold: true, color: 'F8FAFC' } }],
            { x: mx + 0.74, y: ry + 0.04, w: cw - 0.90, h: stripH - 0.08, valign: 'middle', shrinkText: true, margin: 0 },
          );
        }
      });
      if (input.watermarkText) L.watermark(slide, input.watermarkText, true);
      L.foot(slide, input.slideNum, input.docno);
      return { slide, warnings };
    }

    // ⑤ 투자심의 팩트시트: 상단 1×6 고밀도 KPI 스트립 + 하단 2열 투자심의 매트릭스
    if (editionId === 'deal_sheet_compact') {
      const stripCount = Math.min(6, preparedMetrics.length);
      const cGap = 0.10;
      const cCardW = (cw - cGap * (stripCount - 1)) / stripCount;
      const cCardH = 1.08;
      for (let i = 0; i < stripCount; i++) {
        const pm = preparedMetrics[i];
        const compactLabel = pm.cleanLabel.replace(/\s*\((?:매매가|보증금)[^)]*\)/g, '').trim();
        L.stat(
          slide,
          mx + i * (cCardW + cGap),
          startY,
          cCardW,
          compactLabel,
          pm.normCardVal,
          pm.unit,
          pm.normCardSub,
          { h: cCardH, vs: 17.5, labelFontSize: 9.2 },
        );
      }

      const matTop = startY + cCardH + 0.22;
      const matGap = 0.28;
      const leftMatW = cw * 0.62;
      const rightMatX = mx + leftMatW + matGap;
      const rightMatW = cw - leftMatW - matGap;

      L.sub(slide, mx, matTop, leftMatW, '핵심 투자 포인트');
      const ptStart = matTop + 0.34;
      const ptH = 0.88;
      const ptGap = 0.10;
      keyPoints.slice(0, 3).forEach((pt, idx) => {
        const ry = ptStart + idx * (ptH + ptGap);
        if (ry + ptH <= 6.52) {
          slide.addShape('rect', {
            x: mx, y: ry, w: leftMatW, h: ptH,
            fill: { color: idx % 2 === 0 ? 'FFFFFF' : 'F8FAFC' },
            line: { color: C.line, width: 0.6 },
          });
          slide.addShape('rect', { x: mx, y: ry, w: 0.42, h: ptH, fill: { color: C.ink } });
          slide.addText(`0${idx + 1}`, {
            x: mx, y: ry, w: 0.42, h: ptH,
            fontFace: NUM, fontSize: 10.5, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', margin: 0,
          });
          const { head, tail } = splitHighlightHierarchy(pt);
          slide.addText(
            tail
              ? [
                  { text: head, options: { fontFace: KR, fontSize: 11.0, bold: true, color: C.ink } },
                  { text: tail, options: { fontFace: KR, fontSize: 9.8, bold: false, color: C.body } },
                ]
              : [{ text: head, options: { fontFace: KR, fontSize: 11.0, bold: true, color: C.ink } }],
            { x: mx + 0.56, y: ry + 0.06, w: leftMatW - 0.70, h: ptH - 0.12, valign: 'middle', shrinkText: true, margin: 0 },
          );
        }
      });

      L.sub(slide, rightMatX, matTop, rightMatW, '주요 제원 요약');
      const customLedger: L.RowEntry[] = Array.isArray(input.data.complementaryLedgerRows)
        ? (input.data.complementaryLedgerRows as Array<[string, string]>)
            .filter((r) => Array.isArray(r) && r.length >= 2 && r[0] && r[1])
            .slice(0, 6)
            .map(([k, v]) => [String(k), String(v)])
        : [];
      const summaryLedgerRows: L.RowEntry[] =
        customLedger.length > 0
          ? customLedger
          : preparedMetrics.slice(0, 6).map((pm) => [
              pm.cleanLabel.replace(/\s*\((?:매매가|보증금)[^)]*\)/g, '').trim(),
              pm.normCardVal,
            ]);
      L.rows(slide, rightMatX, ptStart, rightMatW, summaryLedgerRows, {
        rh: 0.44,
        fs: 10.0,
        labRatio: 0.36,
        openTableStyle: true,
      });

      if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
      L.foot(slide, input.slideNum, input.docno);
      return { slide, warnings };
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // 기준본 (institutional_standard) — 기존 골든 오라클 100% 보존 경로
  // ══════════════════════════════════════════════════════════════════════
  const isCompact = metrics.length > 4;
  const cardH = isCompact ? 1.06 : 1.36;
  const gap = 0.16;
  const cols = metrics.length === 6 ? 3 : Math.max(2, Math.min(4, metrics.length || 4));

  if (metrics.length > 0) {
    const cardW = L.col(cols, gap);
    for (let i = 0; i < preparedMetrics.length; i++) {
      const pm = preparedMetrics[i];
      const row = Math.floor(i / cols);
      const colIdx = i % cols;
      const x = L.colX(colIdx, cardW, gap);
      const y = startY + row * (cardH + gap);
      L.stat(slide, x, y, cardW, pm.cleanLabel, pm.normCardVal, pm.unit, pm.normCardSub, { h: cardH });
    }
  } else {
    if (input.data.content) {
      const lines = String(input.data.content).split('\n')
        .map((l: string) => l.trim())
        .filter((l: string) => l.length > 5 && !l.startsWith('#') && !l.startsWith('|')
          && !(/"[^"]+"\s*:/.test(l) && /^\{/.test(l)));
      const rowEntries: [string, string][] = lines.slice(0, 10).map((l: string) => {
        const stripped = l.replace(/\*\*(.*?)\*\*/g, '$1').replace(/[`\[\]]/g, '');
        return [stripped, ''] as [string, string];
      });
      if (rowEntries.length > 0) {
        L.rows(slide, M, startY, CW, rowEntries, { rh: 0.36, fs: 12 });
      }
    }
  }
  
  if (metrics.length === 0 && !input.data.content) {
    const placeholders = [
      { label: '매각 희망가', value: '—', unit: '' },
      { label: '총 수익률', value: '—', unit: '' },
      { label: '연면적', value: '—', unit: '' },
      { label: '공실률', value: '—', unit: '' },
    ];
    const pGap = 0.20;
    const cardW = L.col(4, pGap);
    for (let i = 0; i < 4; i++) {
      const x = L.colX(i, cardW, pGap);
      L.stat(slide, x, startY, cardW, placeholders[i].label, placeholders[i].value, '', '', { h: 1.4, vs: 20 });
    }
    warnings.push('Summary 메트릭 데이터 없음 — 플레이스홀더 표시');
  }

  const kpiRows = Math.ceil(Math.min(8, metrics.length || 4) / cols);
  const kpiEndY = startY + kpiRows * (cardH + gap);
  const hlStartY = Math.max(kpiEndY + 0.10, 3.50);

  const hlMaxBottom = hasBrokerInput ? 6.36 : 6.56;
  const availableH = hlMaxBottom - hlStartY - 0.34;
  const numPoints = Math.min(3, keyPoints.length);
  const maxRowH = Math.min(0.78, availableH / Math.max(1, numPoints) - 0.05);
  const rowH = Math.max(0.50, maxRowH);
  const rowGap = Math.max(0.06, Math.min(0.12, (availableH - numPoints * rowH) / Math.max(1, numPoints - 1)));

  if (keyPoints.length > 0 && hlStartY < 5.8) {
    L.sub(slide, M, hlStartY, CW, '핵심 투자 포인트');

    const headFontSize = rowH < 0.56 ? 12.0 : 12.8;
    const detailFontSize = rowH < 0.56 ? 11.0 : 11.6;

    keyPoints.slice(0, 3).forEach((pt, idx) => {
      const ry = hlStartY + 0.34 + idx * (rowH + rowGap);
      if (ry + rowH <= (hasBrokerInput ? 6.38 : 6.58)) {
        slide.addShape('roundRect', {
          x: M, y: ry, w: CW, h: rowH,
          rectRadius: 0.05,
          fill: { color: C.tint },
          line: { color: C.line, width: 0.6 },
        });
        slide.addShape('rect', {
          x: M, y: ry + 0.06, w: 0.05, h: Math.max(0.16, rowH - 0.12),
          fill: { color: idx === 0 ? C.brass : C.ink },
          line: { color: idx === 0 ? C.brass : C.ink, width: 0 },
        });

        const tagH = Math.min(rowH - 0.18, 0.34);
        slide.addShape('roundRect', {
          x: M + 0.16, y: ry + (rowH - tagH) / 2, w: 0.44, h: tagH,
          rectRadius: 0.04,
          fill: { color: idx === 0 ? C.brass : C.ink },
          line: { color: idx === 0 ? C.brass : C.ink, width: 0 },
        });
        slide.addText(`0${idx + 1}`, {
          x: M + 0.16, y: ry + (rowH - tagH) / 2, w: 0.44, h: tagH,
          fontSize: 10.5, bold: true, color: 'FFFFFF', fontFace: NUM,
          align: 'center', valign: 'middle', margin: 0,
        });

        const { head, tail } = splitHighlightHierarchy(pt);
        const cleanTail = tail.replace(/^\s*·\s*/, '').trim();
        const useTwoLineStack = Boolean(cleanTail) && rowH >= 0.58;
        const ptFit = L.fitTextToBox(pt, (CW - 0.88) * 0.88, rowH - 0.06, {
          minFontSize: 10.4,
          maxFontSize: headFontSize,
          targetLines: 2,
          allowTruncate: false,
        });
        const effectiveHeadFs = useTwoLineStack ? headFontSize : Math.max(10.6, ptFit.fontSize);
        const effectiveDetailFs = useTwoLineStack
          ? detailFontSize
          : Math.max(10.2, Math.min(detailFontSize, effectiveHeadFs - 0.6));

        const textRuns = cleanTail
          ? useTwoLineStack
            ? [
                { text: `${L.bindKoreanDisplayTokens(head)}\n`, options: { fontFace: KR, fontSize: effectiveHeadFs, bold: true, color: C.ink } },
                { text: L.bindKoreanDisplayTokens(cleanTail), options: { fontFace: KR, fontSize: effectiveDetailFs, bold: false, color: C.body } },
              ]
            : [
                { text: L.bindKoreanDisplayTokens(head), options: { fontFace: KR, fontSize: effectiveHeadFs, bold: true, color: C.ink } },
                { text: `  ·  ${L.bindKoreanDisplayTokens(cleanTail)}`, options: { fontFace: KR, fontSize: effectiveDetailFs, bold: false, color: C.body } },
              ]
          : [
              { text: L.bindKoreanDisplayTokens(head), options: { fontFace: KR, fontSize: effectiveHeadFs, bold: true, color: C.ink } },
            ];

        slide.addText(textRuns, {
          x: M + 0.72, y: ry + 0.03, w: CW - 0.86, h: rowH - 0.06,
          margin: 0, valign: 'middle', shrinkText: true, lineSpacingMultiple: 1.22,
        });
      }
    });

    if (hasBrokerInput) {
      const provNote = typeof input.data.brokerProvenanceNote === 'string' && input.data.brokerProvenanceNote.trim()
        ? input.data.brokerProvenanceNote.trim()
        : '● 중개인입력 · 일부 지표(시세 비교·임차 경과연수·전환 가정)는 중개인 제공 자료를 포함합니다.';
      slide.addText(provNote, {
        x: M, y: 6.40, w: CW, h: 0.22,
        color: C.mute, fontFace: KR, fontSize: 9.0,
        margin: 0, valign: 'middle',
      });
    }
  } else {
    const callouts = input.data.callouts || [];
    const calloutY = hlStartY;
    callouts.forEach((co: any, i: number) => {
      if (i > 1) return;
      const coGap = 0.20;
      const coW = L.col(2, coGap);
      const x = L.colX(i, coW, coGap);
      if (calloutY + 1.2 <= 6.5) {
        const safeKind = (['info', 'good', 'warn', 'bad', 'brass'] as const).includes(co.kind) ? co.kind : 'info';
        L.callout(slide, x, calloutY, coW, 1.2, safeKind, co.title || '투자 하이라이트', co.body || '');
      }
    });
  }
  
  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);

  return { slide, warnings };
}
