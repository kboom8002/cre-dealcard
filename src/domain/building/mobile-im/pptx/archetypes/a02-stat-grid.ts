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

export function buildA02StatGrid(input: ArchetypeInput): ArchetypeOutput {
  const slide = L.light(input.pres);
  const warnings: string[] = [];
  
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

    const leadFit = L.fitTextToBox(leadSentence, CW * 0.85, 0.54, { minFontSize: 12, maxFontSize: 15, targetLines: 2 });
    const leadH = Math.max(0.28, (leadFit.lines.length * leadFit.fontSize * 1.30) / 72);
    slide.addText(leadFit.displayText, {
      x: M, y: 1.28, w: CW, h: leadH,
      color: C.ink, fontFace: KR, fontSize: leadFit.fontSize, bold: true,
      shrinkText: true,
      margin: 0,
    });
    // Brass 강조선
    const lineY = 1.28 + leadH + 0.08;
    slide.addShape('line', {
      x: M, y: lineY, w: CW, h: 0,
      line: { color: C.brass, width: 1.5 },
    });
    startY = lineY + 0.15;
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
      if (isFinitePos(hero.capRateBase)) metrics.push({ label: '연 수익률(Cap Rate, 기준: NOI)', value: fmtFixed(parseFloat(String(hero.capRateBase).replace(/[^0-9.-]/g, '')), 2, '%'), sub: summaryCapRateSub(hero) });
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
      const capNum = parseFloat(String(hero.capRateBase ?? '').replace(/[^0-9.-]/g, ''));
      const isPosCap = Number.isFinite(capNum) && capNum > 0;
      const cap = isPosCap ? fmtFixed(capNum, 2, '%') : (hero.grossYieldDisplay && !String(hero.grossYieldDisplay).includes('Infinity') ? hero.grossYieldDisplay : '-');
      // capRateBase = NOI(base) ÷ 매매가 (FinancialCalculator). grossYieldDisplay는 기준 불명 → 일반 라벨
      metrics.push(isPosCap
        ? { label: YIELD_LABELS.noiCapRate, value: cap, sub: summaryCapRateSub(hero) }
        : { label: '연 수익률', value: cap });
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
        : (Number.isFinite(gfaM2) && gfaM2 > 0 ? `${Number(gfaM2.toFixed(1)).toLocaleString()}㎡` : '-');
      metrics.push({ label: '연면적', value: gfa });
    }
    if (!metrics.some((m: any) => m.label && m.label.includes('대지면적'))) {
      const ssotSummary = input.data.ssot_summary ?? {};
      const regLand = Number(ssotSummary.land_area_sqm ?? ssotSummary.plat_area_sqm ?? input.data.enrichment?.buildingRegister?.platArea ?? 0);
      const landM2 = parseFloat(String(hero.landAreaM2 || '').replace(/,/g, '')) || regLand;
      const site = hero.landAreaPyeong
        ? `${hero.landAreaPyeong}평`
        : (Number.isFinite(landM2) && landM2 > 0 ? `${Number(landM2.toFixed(1)).toLocaleString()}㎡` : '-');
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
        const label = String(row[0] || '').replace(/\*\*/g, '');
        const value = String(row[1] || '').replace(/\*\*/g, '');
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

  // D41: 메트릭 수에 따라 카드 높이 조정 — 5개 이상이면 컴팩트 모드
  const isCompact = metrics.length > 4;
  const cardH = isCompact ? 1.06 : 1.36;
  const gap = 0.16;
  const cols = metrics.length === 6 ? 3 : Math.max(2, Math.min(4, metrics.length || 4));

  if (metrics.length > 0) {
    // Stat cards: 6개 지표 시 3열 x 2행 최적 배분
    const cardW = L.col(cols, gap);
    
    for (let i = 0; i < Math.min(8, metrics.length); i++) {
      const m = metrics[i];
      if (!m) continue;
      const row = Math.floor(i / cols);
      const colIdx = i % cols;
      const x = L.colX(colIdx, cardW, gap);
      const y = startY + row * (cardH + gap);
      
      // Wave 9.3 (b안): 요약 카드 라벨에 산출 기준을 짧게 병기
      //   "연 순수익률(Cap Rate, 기준: 순영업소득 ÷ 매매가격)" → "Cap Rate (NOI÷매매가)"
      //   "실투자금" → "실투자금 (취득비용 포함)" (equityRequiredBil = 총취득원가 − 보증금 − 대출)
      const cleanLabel = normalizeSummaryLabel(String(m.label || ''));

      L.stat(slide, x, y, cardW,
        cleanLabel,
        String(m.value || '').replace(/\s*\([^()]*미기재[^()]*\)/g, '').trim(),
        String(m.unit || ''),
        String(m.sub || '').replace(/\s*\([^()]*미기재[^()]*\)/g, '').replace(/^[^()]*미기재[^()]*$/, '').trim(),
        { h: cardH }
      );
    }
  } else {
    // metrics도 없으면 content를 L.rows()로 렌더링
    if (input.data.content) {
      const lines = String(input.data.content).split('\n')
        .map((l: string) => l.trim())
        .filter((l: string) => l.length > 5 && !l.startsWith('#') && !l.startsWith('|')
          && !(/"[^"]+"\s*:/.test(l) && /^\{/.test(l))); // D-JSON-LEAK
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
    // Placeholder stat cards when no data available
    const placeholders = [
      { label: '매각 희망가', value: '—', unit: '' },
      { label: '총 수익률', value: '—', unit: '' },
      { label: '연면적', value: '—', unit: '' },
      { label: '공실률', value: '—', unit: '' },
    ];
    const gap = 0.20;
    const cardW = L.col(4, gap);
    for (let i = 0; i < 4; i++) {
      const x = L.colX(i, cardW, gap);
      L.stat(slide, x, startY, cardW, placeholders[i].label, placeholders[i].value, '', '', { h: 1.4, vs: 20 });
    }
    warnings.push('Summary 메트릭 데이터 없음 — 플레이스홀더 표시');
  }

  // 투자 핵심 포인트 (KPI 카드 아래 풍부한 3대 투자 포인트 렌더링)
  let keyPoints: string[] = input.data.keyPoints || input.data.heroCard?.keyPoints || [];
  keyPoints = keyPoints.flatMap(pt => String(pt).split(/\n+(?=[0-9]+[\.)]|[-•·])/)).map(s => s.trim().replace(/^([0-9]+[\.)]|[-•·])\s*/, '')).filter(Boolean);
  // D-JSON-LEAK: keyPoints에서 JSON 리터럴 제거
  keyPoints = keyPoints.filter(pt => !/^\{["\s]/.test(pt.trim()) || !/"[^"]+"\s*:/.test(pt));
  if (keyPoints.length === 0 && input.data.content) {
    const bullets = String(input.data.content).split('\n')
      .map((l: string) => l.trim())
      .filter((l: string) => (l.startsWith('•') || l.startsWith('-') || l.startsWith('·')) && l.length > 8)
      .map((l: string) => l.replace(/^[•\-·]\s*/, ''))
      .slice(0, 3);
    keyPoints.push(...bullets);
  }

  // D33 M-D G43: highlights ↔ 제원 중복 방지 — 제원 텍스트 필터링
  const SPEC_TERMS = /^(대지면적|연면적|건축규모|용적률|건폐율|지상|지하|총\s*층수|주차|승강기|엘리베이터)\s*[:：]/;
  // D42 SOTA: 내적 독백 및 단순 행정 체크리스트 문구 필터링 (Rule 1 & Rule 2 준수)
  const INTERNAL_MONOLOGUE = /(내적|사료됨|판단됨|실사\s*점검|정밀\s*진단|공부\s*확인|권리관계\s*정밀|검토(\s*필요)?$|안정적\s*수요\s*검토|의견으로는|자료입니다|수준의\s*가격대)/;
  // 검증 가능한 구체적 앵커(숫자, 역, 도로, 지표 등)가 있는 문장만 인정 ('월세', '만', '임대수익', '권역', '업종' 등 보강)
  const VERIFIABLE_ANCHOR = /(역|도보|호선|도로|접면|대로|%|Cap|억|만\s*원?|월세|임대수익|실투자금|평당|평|㎡|공실|만실|사옥|임대료|임차|업종|분산|우량|호실|수익률|지분|공시지가|용적률|준공|준공업|상업지역|주거지역|권역|리모델링|코너|랜드마크|실전검증|수동편집)/i;
  const hasExplicitBrokerAxiosPoints = Boolean((input.data as any).hasExplicitBrokerAxiosPoints);
  // 2026-10-05: 템플릿 상투 문구(premium-template-engine 폴백) 및 리드 문장과 같은 포인트 제거 (Rule 4)
  // 2026-12-03 V3-02: 중개인 직접 입력 또는 AI 확정 axios_highlights는 VERIFIABLE_ANCHOR / leadSentence 유사도로 임의 삭제·밀림 처리하지 않음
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
  keyPoints.push(...filteredKP);

  // 기본 폴백 3대 투자 포인트 — SOTA 중개인 투자 하이라이트 (검증 가능 수치 중심)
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
      ? `수익률 — 현행 임대수익률 ${grossYieldFb.toFixed(2)}% (보증금 차감 기준)`
      : isPosCap
        ? `수익률 — 연 순수익률(Cap Rate) ${capNumFb}%`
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

    // G5 앵커: 역명 및 도보분 동적 결합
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

  // D41: KPI 카드 높이에 따라 하이라이트 시작 위치 동적 계산
  const kpiRows = Math.ceil(Math.min(8, metrics.length || 4) / cols);
  const kpiEndY = startY + kpiRows * (cardH + gap);
  const hlStartY = Math.max(kpiEndY + 0.10, 3.50);

  // D41: 남은 공간에 따라 하이라이트 행 크기 자동 조절
  const hasBrokerInput = input.data.hasBrokerInput === true || Boolean(input.data.brokerProvenanceNote);
  const hlMaxBottom = hasBrokerInput ? 6.32 : 6.48;
  const availableH = hlMaxBottom - hlStartY - 0.34; // 헤더(0.34) 제외
  const numPoints = Math.min(3, keyPoints.length);
  // 행 높이를 남은 공간에 맞춰 동적 계산 (최소 0.44, 최대 0.64)
  const maxRowH = Math.min(0.66, availableH / Math.max(1, numPoints) - 0.06);
  const rowH = Math.max(0.44, maxRowH);
  const rowGap = Math.max(0.05, Math.min(0.12, (availableH - numPoints * rowH) / Math.max(1, numPoints - 1)));

  if (keyPoints.length > 0 && hlStartY < 5.8) {
    // 3대 핵심 투자 포인트 헤더
    slide.addText('3대 핵심 투자 포인트 (Investment Highlights)', {
      x: M, y: hlStartY, w: CW, h: 0.28,
      color: C.brassD, fontFace: KR, fontSize: 12.0, bold: true, margin: 0,
    });

    const hlFontSize = rowH < 0.50 ? 10 : 11.0;

    keyPoints.slice(0, 3).forEach((pt, idx) => {
      const ry = hlStartY + 0.34 + idx * (rowH + rowGap);
      // D41: y 경계를 6.50까지 유지하여 푸터와 충분한 여백 확보
      if (ry + rowH <= (hasBrokerInput ? 6.36 : 6.56)) {
        // 배경 박스
        slide.addShape('roundRect', {
          x: M, y: ry, w: CW, h: rowH,
          rectRadius: 0.05,
          fill: { color: 'F8F9FA' },
          line: { color: 'E2E8F0', width: 0.6 },
        });

        // 좌측 번호 태그
        const tagH = Math.min(rowH - 0.16, 0.38);
        slide.addShape('roundRect', {
          x: M + 0.12, y: ry + (rowH - tagH) / 2, w: 0.45, h: tagH,
          rectRadius: 0.04,
          fill: { color: C.brassT },
          line: { color: C.brassL, width: 0.5 },
        });
        slide.addText(`0${idx + 1}`, {
          x: M + 0.12, y: ry + (rowH - tagH) / 2, w: 0.45, h: tagH,
          fontSize: 10, bold: true, color: C.brassD, fontFace: NUM,
          align: 'center', valign: 'middle', margin: 0,
        });

        // 우측 내용 텍스트: 말줄임('...') 금지 — 폰트 자동 맞춤(최대 2줄)으로 전체 문장 표시
        const ptFit = L.fitTextToBox(pt, (CW - 0.85) * 0.84, rowH - 0.06, {
          minFontSize: 9.0, maxFontSize: hlFontSize, targetLines: 2, allowTruncate: false,
        });
        slide.addText(pt, {
          x: M + 0.70, y: ry + 0.03, w: CW - 0.85, h: rowH - 0.06,
          color: C.ink, fontFace: KR, fontSize: ptFit.fontSize,
          margin: 0, valign: 'middle', shrinkText: true,
        });
      }
    });

    if (hasBrokerInput) {
      const provNote = typeof input.data.brokerProvenanceNote === 'string' && input.data.brokerProvenanceNote.trim()
        ? input.data.brokerProvenanceNote.trim()
        : '● 중개인입력 · 일부 지표(시세 비교·임차 경과연수·전환 가정)는 중개인 제공 자료를 포함합니다.';
      slide.addText(provNote, {
        x: M, y: 6.40, w: CW, h: 0.22,
        color: C.mute, fontFace: KR, fontSize: 8.5,
        margin: 0, valign: 'middle',
      });
    }
  } else {
    // Callouts 폴백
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
