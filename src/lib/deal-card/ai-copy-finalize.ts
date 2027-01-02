/**
 * @file src/lib/deal-card/ai-copy-finalize.ts
 * @description 딜카드 한 줄 제목 / 핵심 투자 포인트 결정적 최종 정제 SSOT.
 *   `/api/broker/deal-card/ai-copy` 라우트와 QA v2 Cold Holdout 파이프라인이 동일한 정제 규칙을 실행한다.
 */

import {
  isDisqualifiedDealCardStrength,
  rewriteDealCardBlindPlaceholders,
} from '@/ai/prompts/broker-deal-card';
import { humanizeSeniorBrokerTone } from '@/domain/building/mobile-im/broker-sales-tone-lexicon';
import { compressBrokerSalesLine } from '@/domain/deal-card/style-linter';
import {
  cleanBlindPoints,
  stripSubjectiveNumericSpin,
  validateBlindPoints,
} from '@/lib/deal-card/blind-guard';
import {
  DEAL_CARD_HEADLINE_MAX,
  DEAL_CARD_LINE_MAX,
  fixKoreanPostpositions,
  isCompleteDealCardLine,
  repairDealCardLine,
  stripChipRepetition,
  stripUngroundedNumbers,
} from '@/lib/deal-card/copy-limits';
import {
  bandPublicSpecClauseForBlindCard,
  sumMemoDepositAndJeonseManwon,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import {
  hasExplicitNegativeEvictionInMemo,
  hasSellerResponsibleHandoverInMemo,
} from '@/lib/deal-card/llm-memo-facts-reconciler';
import type { DealCardPointAxis } from '@/lib/deal-card/ai-copy-schema';

export interface FinalizeDealCardCopyLineOptions {
  isHeadline: boolean;
  region?: string;
  use?: string;
  factContext: string;
  posture?: 'income' | 'owner_occupied' | 'value_add';
  isDevSite?: boolean;
  isCaGatedPrimeAsset?: boolean;
}

export interface FinalizeDealCardCopyLineResult {
  line: string;
  strippedNumbers: string[];
  wasRepaired: boolean;
}

const DISALLOWED_GENERIC_FILLER_RE =
  /^(?:역세권\s*접근성?|역세권,?\s*역세권(?:\s*접근성?)?|빌딩\s*매입\s*기회|근생\s*꼬마빌딩|근린생활시설|근생빌딩|꼬마빌딩|사옥형\s*빌딩|소형\s*빌딩|매물\s*매입\s*협의|매입\s*조건\s*협의(?:\s*기회)?|근린생활시설\s*활용\s*가능|(?:근린생활시설|업무시설|근생빌딩|꼬마빌딩)\s*용도\s*활용\s*가능|(?:총\s*)?(?:대지|토지|필지)\s*구성|(?:[가-힣0-9]{1,8}(?:시|도|구|군|동(?:\d+가)?|읍|면|리|\d+가)\s*)+(?:인근|일대|소재|위치))$/;

/**
 * 결정적 후처리: 근거 숫자 검증 → 블라인드 → 연도/임차인/과장 정제 → 칩 중복 제거 → 글자수 교정 → 실격 필터.
 */
export function finalizeDealCardCopyLine(
  rawLine: string | undefined,
  opts: FinalizeDealCardCopyLineOptions,
): FinalizeDealCardCopyLineResult {
  const text = String(rawLine ?? '').trim();
  if (!text) {
    return { line: '', strippedNumbers: [], wasRepaired: false };
  }

  const effectiveRegion = String(opts.region ?? '').trim();
  const effectiveUse = String(opts.use ?? '').trim();

  // 원문 연도(1996년, 2023년)·주차(14대, 34대)·월세(3,450만)에서 파생된 합법 구간화 숫자를 factContext에 보강해 stripUngroundedNumbers 오삭제를 차단
  const derivedBandedTokens: string[] = [];
  for (const ym of opts.factContext.matchAll(/(?<![0-9])(19\d{2}|20\d{2})\s*년/g)) {
    const yr = parseInt(ym[1], 10);
    if (Number.isFinite(yr)) derivedBandedTokens.push(`${Math.floor(yr / 10) * 10}년대`);
  }
  for (const pm of opts.factContext.matchAll(/주차[^\d]{0,8}(\d{1,3})\s*대/g)) {
    const pk = parseInt(pm[1], 10);
    if (Number.isFinite(pk) && pk >= 5) {
      const step = pk >= 20 ? Math.floor(pk / 10) * 10 : pk >= 10 ? 10 : 5;
      derivedBandedTokens.push(`${step}대 이상`);
    }
  }
  const rentSumCtx = sumMemoMonthlyRentManwon(opts.factContext);
  if (rentSumCtx.totalMonthlyRentManwon > 0) {
    const totalMan = rentSumCtx.totalMonthlyRentManwon;
    derivedBandedTokens.push(`${totalMan.toLocaleString('ko-KR')}만`);
    if (totalMan >= 10000) {
      derivedBandedTokens.push(`${Math.floor(totalMan / 10000)}억원대`);
    } else {
      if (totalMan >= 2000) {
        derivedBandedTokens.push(`${Math.floor(totalMan / 1000)}천만원대`);
      }
      const b = Math.max(100, Math.floor(totalMan / 100) * 100);
      derivedBandedTokens.push(`${b.toLocaleString('ko-KR')}만원대`);
    }
  }
  const depSumCtx = sumMemoDepositAndJeonseManwon(opts.factContext);
  if (depSumCtx >= 10000) {
    const depEok = Math.floor(depSumCtx / 10000);
    derivedBandedTokens.push(`${depEok}억대`);
  }
  const augmentedFactContext =
    derivedBandedTokens.length > 0
      ? `${opts.factContext} ${derivedBandedTokens.join(' ')}`
      : opts.factContext;

  const { cleaned, stripped } = stripUngroundedNumbers(text, augmentedFactContext);
  if (!cleaned) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  let line = compressBrokerSalesLine(
    humanizeSeniorBrokerTone(
      rewriteDealCardBlindPlaceholders(cleanBlindPoints([cleaned])[0] || ''),
    ),
  ).text;
  // Claude T1-07 / T1-11 (R8) & Claude T1-02 / T1-04 / T1-05 / T1-09 (R9):
  // Reject orphan unit fragments, banned '앵커', awkward template '대지 단독 사옥 규모',
  // ungrounded '매도인 명도 조건', and ungrounded '더블역세권'/'트리플역세권'.
  if (
    /(?:^|[\s·,(])(?:원대|만원대|천만원대|억대|억원대|평대)(?=[\s·,)]|$)/.test(line) ||
    /앵커/.test(line) ||
    /^대지\s*단독\s*사옥\s*규모$/.test(line.trim())
  ) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  if (
    /매도[인자]\s*(?:책임\s*)?명도/.test(line) &&
    !hasSellerResponsibleHandoverInMemo(opts.factContext)
  ) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  if (/더블\s*역세권|트리플\s*역세권/.test(line)) {
    const distinctStations = new Set(
      Array.from(opts.factContext.matchAll(/([가-힣0-9]{2,8}역)(?![세권])/g))
        .map((m) => m[1])
        .filter((st) => !/^(?:지역|권역|구역|역)$/.test(st)),
    );
    const hasExplicitMultiTransit =
      /더블\s*역세권|트리플\s*역세권|환승역|2개\s*역|3개\s*역|\d+\s*[·,/]\s*\d+\s*호선|신분당선[^\n,.]{0,12}\d+호선|\d+호선[^\n,.]{0,12}신분당선/.test(
        opts.factContext,
      );
    if (distinctStations.size < 2 && !hasExplicitMultiTransit) {
      if (opts.isHeadline) {
        line = line.replace(/(?:포함\s*)?(?:더블|트리플)\s*역세권/g, '인근').replace(/\s{2,}/g, ' ').trim();
      } else {
        return { line: '', strippedNumbers: stripped, wasRepaired: true };
      }
    }
  }
  if (opts.isHeadline) {
    // Claude T1-09 (R9): Preserve "도보" in station time headlines ("성수역 6분" -> "성수역 도보 6분")
    line = line.replace(/([가-힣0-9]{2,8}역)\s+(\d{1,2}\s*분)/g, '$1 도보 $2');
  }
  const isGuOrZoneLevel =
    /^(?:도심권|강남권|여의도권|(?:중|서|동|남|북)구|[가-힣]{2,5}구)$/.test(
      effectiveRegion,
    );
  const isLargeTrophyOffice =
    Boolean(opts.isCaGatedPrimeAsset) ||
    /^(?:도심권|강남권|여의도권)$/.test(effectiveRegion);
  const isDevSite =
    Boolean(opts.isDevSite) ||
    (opts.posture === 'value_add' && /신축부지|개발부지/.test(opts.factContext)) ||
    (/신축부지|신축 적지/.test(opts.factContext) && /용적률/.test(opts.factContext));
  line = bandPublicSpecClauseForBlindCard(line, {
    isLargeTrophyOffice,
    isCaGatedPrimeAsset: Boolean(opts.isCaGatedPrimeAsset),
    isDevSite,
  });
  // 신축부지(value_add)에서는 구옥의 단기 임시 월세를 장점 3줄에 노출하지 않는다 (저수익 역산 방지)
  if (
    isDevSite &&
    !opts.isHeadline &&
    /(?:계약\s*월세|월\s*임대료|월세\s*합계|단기\s*(?:임시\s*)?임대|임시\s*임대)/.test(line)
  ) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  // Policy 1-A + 3/3 한국 CRE 합의 표준:
  // - 구/권역 단위 블라인드(isGuOrZoneLevel/isLargeTrophyOffice)이거나 원문(factContext)에 없는 역명(예: 서교동에서 LLM이 임의 추론한 망원역)은 제거
  // - 동 단위 공개 카드이면서 원문 메모에 역명(예: '당산역 도보 4분', '강남역 도보 6분')이 명시된 경우에는 역명과 도보 분을 보존
  const dongToken =
    effectiveRegion.match(/([가-힣0-9]{1,8}(?:동(?:\d+가)?|\d+가))$/)?.[1] || '';
  if (effectiveRegion) {
    line = line.replace(
      /([가-힣0-9]{2,8}역)(?:\s*(?:인근|일대|초?역세권|(도보\s*\d+분)(?:\s*거리)?))?/g,
      (full, stationToken: string, walkToken?: string) => {
        if (/(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역|이역|무역|검역|방역|면역|번역|통역)$/.test(stationToken)) {
          return full;
        }
        const isStationGroundedInMemo = opts.factContext.includes(stationToken);
        if (!isGuOrZoneLevel && !isLargeTrophyOffice && isStationGroundedInMemo) {
          return walkToken ? `${stationToken} ${walkToken}` : full;
        }
        if (opts.isHeadline) {
          if (dongToken && !line.includes(dongToken)) return dongToken;
          if (isGuOrZoneLevel && !line.includes(effectiveRegion)) return effectiveRegion;
          return walkToken && !isLargeTrophyOffice ? `역 ${walkToken}` : '역세권';
        }
        if (isLargeTrophyOffice) return '업무권역 대중교통';
        return walkToken ? `역 ${walkToken}` : '역세권';
      },
    );
    if (isGuOrZoneLevel) {
      let replacedGu = false;
      line = line.replace(
        /([가-힣]{2,5}동(?:\d+가)?)(?!구|도|로|시|리)(?:\s*(?:인근|일대))?/g,
        (full, tok: string) => {
          if (/^(?:유동|변동|연동|자동|공동|활동|운동|이동|전동|차동|기동|가동|진동|단독)$/.test(tok)) {
            return full;
          }
          if (opts.isHeadline && !line.includes(effectiveRegion) && !replacedGu) {
            replacedGu = true;
            return effectiveRegion;
          }
          return '';
        },
      );
    }
    if (dongToken) {
      line = line.replace(new RegExp(`(${dongToken})\\s+\\1`, 'g'), '$1');
    }
    line = line.replace(new RegExp(`(${effectiveRegion})\\s+\\1`, 'g'), '$1').replace(/^[,\s]+/, '').trim();
  }
  if (opts.isHeadline) {
    line = line
      .replace(/\d{1,2}(?:\.\d+)?m\s*도로(?!변)\s*/g, '')
      .replace(/\d{1,2}(?:\.\d+)?m\s*(?=대로변|도로변|코너)/g, '')
      .replace(/\s+도로(?=\s+(?:신축부지|개발부지|빌딩|사옥))/g, '');
    // Claude T1-09 (R7): Never claim "본사 통합 운영형 사옥" / "전층 단독 사옥" when lower floors are leased
    if (
      opts.posture === 'owner_occupied' &&
      /(?:임차\s*중|임대\s*중|승계|월세|전세)/.test(opts.factContext) &&
      !/전\s*층\s*(?:공실|명도\s*완료)/.test(opts.factContext)
    ) {
      line = line
        .replace(/본사\s*통합\s*운영형\s*사옥/g, '사옥용 통매각·일부 임차')
        .replace(/전\s*층\s*단독\s*사옥/g, '사옥용 빌딩·일부 임차');
    }
  }
  // ChatGPT T1-05 (R7): Never fabricate ungrounded "생활편의" category from brand name alone
  if (!/생활편의|편의점|마트|약국|세탁소/.test(opts.factContext)) {
    line = line.replace(/식음료·생활편의/g, '식음료');
  }
  // ChatGPT T1-06 (R7): Remove redundant "임대수익" right after monthly rent band so RF duration fits cleanly
  line = line.replace(/(월\s*임대료\s*[\d,천억]+(?:만원대|억원대))\s*임대수익/g, '$1');
  // ChatGPT T1-01 (R6): Never claim "전 층 계약 월 임대료" when memo has vacancy or jeonse floors
  if (
    /(?:공실|전세)/.test(opts.factContext) &&
    !/전\s*층\s*(?:만실|월세)|공실\s*없/.test(opts.factContext)
  ) {
    line = line.replace(/전\s*층\s*(?=(?:계약\s*)?월(?:세|\s*임대료))/g, '');
  }
  // Claude T1-05 (R6): Disqualify "단일 (개발) 필지" when memo specifies multi-parcel ("외 1필지", "2필지", "합필")
  if (
    /(?:외\s*\d+\s*필지|[2-9]\s*필지|두\s*필지|세\s*필지|다필지|합필)/.test(opts.factContext) &&
    /단일\s*(?:개발\s*)?필지/.test(line)
  ) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  // 명도 시제 엄수: 원문이 '잔금 시 명도/인도'이고 '명도 완료'가 아닌데 LLM이 '명도 완료'로 앞당긴 경우 즉시 복원
  if (/잔금\s*시[^\n,/]*(?:명도|인도)/.test(opts.factContext) && !/명도\s*완료/.test(opts.factContext)) {
    line = line
      .replace(/전\s*층\s*명도\s*완료/g, '잔금 시 전층 명도')
      .replace(/명도\s*완료/g, '잔금 시 명도');
  }
  // ChatGPT T1-01: Do not assert "신축 가능" when memo explicitly flags build/permit feasibility as unconfirmed.
  if (
    /(?:신축|건축|인허가|증축)\s*(?:가능\s*)?여부\s*(?:미확인|미정|불확실)|신축\s*(?:미확인|불확실|불가)|인허가(?:가|는|도)?\s*(?:아직\s*)?(?:미확정|미정|미확인)/.test(
      opts.factContext,
    )
  ) {
    line = line
      .replace(/신축\s*가능한/g, '신축 검토')
      .replace(/신축\s*가능/g, '신축 검토');
  }
  // Wave 14C (Pillar 4 live catch): Never allow polarity-inverted "명도 합의" (without "전"/"미") when memo says eviction is unagreed!
  if (
    hasExplicitNegativeEvictionInMemo(opts.factContext) &&
    /(?:전\s*층\s*)?명도\s*합의(?!\s*(?:전|불가|미|안|없|실패))/.test(line)
  ) {
    line = line
      .replace(/[,·]\s*(?:전\s*층\s*)?명도\s*합의(?=\s*$)/g, '')
      .replace(/(?:전\s*층\s*)?명도\s*합의(?!\s*(?:전|불가|미|안|없|실패))/g, '명도 합의 전')
      .trim();
  }
  if (
    hasExplicitNegativeEvictionInMemo(opts.factContext) &&
    !/(?:즉시\s*입주|즉시\s*사용|직접\s*사용)\s*가능/.test(opts.factContext)
  ) {
    line = line.replace(/(?:직접|즉시)\s*사용\s*가능/g, '직접 사용 협의');
  }
  // Wave 14C: Strip orphan leading particle fragments left after exact-area removal ("규모의 제3종일반주거지역" -> "제3종일반주거지역")
  line = line
    .replace(/^(?:(?:대지|연면적|전용|토지)?\s*(?:규모|면적|평|㎡|대|층|원|만|억)?의|의|및|와|과|로|으로)\s+/u, '')
    .trim();
  // 근거 없는 평가어('입점 안정성', '사옥 활용 우수') 정화
  line = line
    .replace(/입점\s*안정성(?:\s*확보|\s*우수)?/g, '층별 업종 분산 운영')
    .replace(/사옥\s*활용\s*우수/g, '단독 사옥 사용 적합');
  const hasCreditEvidence = /신용등급|연체\s*없|지급보증|신용\s*우수/.test(
    opts.factContext,
  );
  if (!hasCreditEvidence) {
    line = line.replace(/우량\s+/g, '');
  }
  if (!/차량/.test(opts.factContext)) {
    line = line.replace(/,?\s*차량\s*접근\s*(?:편리|우수|용이)/g, '');
  }
  if (!/방문/.test(opts.factContext)) {
    line = line.replace(/[,·]?\s*방문(?:객)?\s*주차\s*(?:여유|편리|가능)/g, '');
  }
  const hasMainRoadInCtx = /대로변|대로|(?<![0-9])(?:2[0-9]|[3-9]\d)\s*m/.test(opts.factContext);
  const hasSignboardInCtx = /간판/.test(opts.factContext);
  const hasGeunsaengInCtx = /근생|근린생활/.test(opts.factContext);
  const hasAffiliateOnlyInCtx =
    /대기업\s*계열사/.test(opts.factContext) && !/대기업\s*본사/.test(opts.factContext);

  if (!hasMainRoadInCtx) {
    line = line
      .replace(/신축\s*대로변\s*가시성(?:\s*우수)?/g, '양면 코너 입지')
      .replace(/대로변\s*가시성(?:\s*우수)?/g, '양면 도로 코너 입지')
      .replace(/대로변/g, '도로변');
  }
  line = line.replace(/([가-힣0-9]{2,6}\s+[가-힣0-9]{2,6})\s+\1/g, '$1');
  if (!hasSignboardInCtx) {
    line = line
      .replace(/,?\s*간판\s*(?:노출|효과|가시성)(?:이|가)?\s*(?:유리|우수)?/g, '')
      .replace(/^사옥형\s*빌딩,?\s*$/g, '');
  }
  if (!hasGeunsaengInCtx) {
    line = line
      .replace(/임대(?:수익)?형\s*(?:올)?근생(?:\s*빌딩)?/g, '임대수익형 빌딩')
      .replace(/(?:올)?근생\s*빌딩/g, '임대수익형 빌딩')
      .replace(/(?:올)?근생형(?:\s*빌딩)?/g, '임대수익형 빌딩')
      .replace(/(?:올)?근생(?![가-힣])/g, opts.isHeadline ? '수익형 빌딩' : '임대수익형')
      .replace(/임대(?:수익)?형\s+임대(?:수익)?형/g, '임대수익형')
      .replace(/빌딩\s+빌딩/g, '빌딩');
  }
  // 3-LLM 3/3 합의: 로봇 합성 조어('업종분산 임대형', '다업종 분산 빌딩') 교정 및 중심 명사('빌딩/사옥') 복원, 원문 '도보 N분' 보존
  line = line
    .replace(/업종\s*분산\s*임대(?:수익)?형(?:\s*빌딩)?/g, '다층 임대수익형 빌딩')
    .replace(/다업종\s*분산\s*(빌딩|근생빌딩|근생)/g, '다층 수익형 $1');
  if (!opts.isHeadline && /렌트프리|무상\s*임대|임대료\s*면제/.test(opts.factContext)) {
    line = line
      .replace(/^잔금일(?:부터|과\s*동시에)\s*/g, '')
      .replace(/\s*수령$/g, '');
    if (/계약\s*월세|월\s*임대료|월세/.test(line) && !/무상\s*임대|렌트프리/.test(line)) {
      const withRf = `${line}, 일부 렌트프리`;
      if (Array.from(withRf).length <= DEAL_CARD_LINE_MAX) {
        line = withRf;
      }
    }
  }
  // ChatGPT T1-05 (R10): Strip abstract classification prefix '임대수익 구성, ' before concrete lease/rent-free facts
  if (!opts.isHeadline) {
    line = line.replace(/^임대수익\s*구성\s*[,·]\s*/, '').trim();
  }
  if (opts.isHeadline) {
    line = line.replace(
      /([가-힣0-9]{2,6}역)\s+(\d{1,2}분)(?=\s|$)/g,
      (full, st: string, minTok: string) => {
        if (opts.factContext.includes(`${st} 도보 ${minTok}`)) {
          const candidate = line.replace(full, `${st} 도보 ${minTok}`);
          if (Array.from(candidate).length <= DEAL_CARD_HEADLINE_MAX) {
            return `${st} 도보 ${minTok}`;
          }
        }
        return full;
      },
    );
    if (/(?:임대형|수익형|임대수익형)$/.test(line.trim())) {
      const withHeadNoun = `${line.trim()} 빌딩`;
      if (Array.from(withHeadNoun).length <= DEAL_CARD_HEADLINE_MAX) {
        line = withHeadNoun;
      }
    } else if (/사옥형$/.test(line.trim())) {
      const withHeadNoun = `${line.trim().replace(/사옥형$/, '단독 사옥')}`;
      if (Array.from(withHeadNoun).length <= DEAL_CARD_HEADLINE_MAX) {
        line = withHeadNoun;
      }
    }
  }
  if (hasAffiliateOnlyInCtx) {
    line = line
      .replace(/금융·(?:대)?기업(?:\s*(?:임차|입주|입점))?/g, '금융사·대기업 계열사 입주')
      .replace(/대기업(?!\s*계열사)/g, '대기업 계열사');
  } else {
    line = line.replace(/금융·(?:대)?기업/g, '금융사·대기업');
  }
  line = line
    .replace(/기업\s*입점/g, '기업 입주')
    .replace(/역세권\s*,\s*역세권/g, '역세권');
  const zoningInCtx = opts.factContext.match(
    /(준공업지역|일반상업지역|중심상업지역|근린상업지역|준주거지역|제[123]종일반주거지역)/,
  )?.[1];
  if (zoningInCtx && /역세권\s*용적률/.test(line)) {
    line = line.replace(/역세권\s*용적률/g, `${zoningInCtx} 용적률`);
  }
  const hasLegalTaxTenant = /법무법인|세무법인/.test(opts.factContext);
  line = line
    .replace(/월\s*임대료\s*([\d,]+만원대|[\d억\s,]+대)\s*현금흐름/g, '현재 월 임대료 $1')
    .replace(/(법무법인|세무법인|회계법인|법무·세무법인|전문직\s*법인)(이|가)?\s*입점/g, '$1$2 입주')
    .replace(/대형\s*프랜차이즈/g, '대형 브랜드 매장')
    .replace(/신축\s*구상/g, '신축 적지')
    .replace(/잔금\s*즉시\s*입주/g, '잔금 후 즉시 입주')
    .replace(/준주거지(?![가-힣])/g, opts.isHeadline ? '준주거' : '준주거지역')
    .replace(/지상\s*임대층/g, '지상층')
    .replace(/법인\s*임대\s*빌딩/g, hasLegalTaxTenant ? '전문직 법인 입주 빌딩' : '법인 임차 빌딩')
    .replace(/상층\s*(?:직접\s*)?(?:입주|사용)\s*사옥/g, '상층 실사용 사옥')
    .replace(/정방형\s*대지\s*신축부지/g, '정방형 신축부지')
    .replace(/임차\s*시\s*수익\s*개선/g, '신규 임대 시 수익 개선')
    .replace(/도로변\s+단독\s+사옥\s+간판\s+효과/g, '도로변 단독 사옥')
    .replace(
      /(?:2\s*~\s*[5-9]층)\s*(?:법무법인|세무법인)(?:,\s*|·)(?:세무법인|법무법인)\s*입주/g,
      '상층부 법무·세무법인 입주',
    )
    .replace(/도로\s*접면과\s*승강기\s*확보/g, '도로변, 승강기 보유')
    .replace(/도로\s*접면/g, '도로변')
    .replace(/,?\s*검토\s*기준/g, '')
    .replace(
      /(?:사옥형\s*)?(?:빌딩|건물)\s*노출(?:\s*(?:유리|우수))?(?=$|,)/g,
      opts.posture === 'owner_occupied'
        ? '전 층 단독 사용 사옥'
        : hasMainRoadInCtx
          ? '대로변 코너 입지'
          : '양면 도로 코너 입지',
    )
    .replace(/([가-힣A-Za-z0-9]{2,})\s+\1(?=\s|$|[,·.])/g, '$1');
  if (/공실/.test(opts.factContext)) {
    line = line.replace(
      /([1-9]\d?층)\s*추가\s*임대\s*시\s*임대료\s*증대\s*여력/g,
      '$1 공실, 신규 임대 시 수익 개선',
    );
  }
  if (isLargeTrophyOffice) {
    line = line.replace(/(?:현재\s*)?월세\s*([\d,]+억(?:원)?대)/g, '월 임대료 $1');
  }
  if (!opts.isHeadline) {
    line = line.replace(/^현재\s+(월\s*임대료\s+[\d,]+만원대)$/g, '$1');
  }
  const hasVerifiedRemodelingDone =
    /리모델링\s*완료|올리모델링|올수리\s*완료|(?:19|20)\d{2}\s*년\s*[^\n.]{0,12}리모델링/.test(
      opts.factContext,
    );
  line = stripSubjectiveNumericSpin(line)
    .replace(/시세\s*대비\s*급매/g, '')
    .replace(/급매로\s*나온\s*/g, '')
    .replace(/급매\s*(?=근생|빌딩|사옥|오피스|상가|매물|꼬마)/g, '')
    .replace(/\s+급매$/g, '')
    .replace(/(?<![가-힣])매\s+협의/g, '매입가 협의')
    .replace(
      /외관\s*리모델링\s*수익\s*개선/g,
      opts.isHeadline
        ? '공실 임대 시 수익 개선 여력'
        : hasVerifiedRemodelingDone
          ? '외관 리모델링 완료'
          : '외관 리모델링·수익 개선 여력',
    )
    .replace(/리모델링\s*완료/g, hasVerifiedRemodelingDone ? '리모델링 완료' : '리모델링 검토 가능')
    .replace(/승강기\s*완비/g, '승강기 보유')
    .replace(
      /전\s*층\s*승강기\s*운행/g,
      /전\s*층\s*승강기/.test(opts.factContext) ? '전 층 승강기 운행' : '승강기 보유',
    )
    .replace(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*신축급/g, (_m, yrStr: string) => {
      const yr = parseInt(yrStr, 10);
      return Number.isFinite(yr) ? `${Math.floor(yr / 10) * 10}년대 신축급` : _m;
    })
    .replace(/\s*등기부(?:상)?\s*(?:근저당|권리관계|열람)?\s*확인\s*(?:완료|요망|필요)?/g, '')
    .replace(/\s+,/g, ',')
    .replace(/(?<![0-9]),(?=[가-힣A-Za-z])/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  line = fixKoreanPostpositions(line);
  // 준공연도+리모델링연도가 원문(factContext)에 모두 있으나 리모델링만 노출되어 준공 연식이 숨겨진 경우 무손실 병기
  if (!opts.isHeadline) {
    const ctxCompMatch = opts.factContext.match(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*준공/);
    if (ctxCompMatch && /(?:외관|로비|전면)?\s*(?:리모델링|개선)/.test(line) && !/준공/.test(line)) {
      const compYr = parseInt(ctxCompMatch[1], 10);
      if (Number.isFinite(compYr)) {
        const compDecade = `${Math.floor(compYr / 10) * 10}년대`;
        const withComp = `${compDecade} 준공·${line}`.replace(/,\s*승강기\s*보유$/, '');
        if (Array.from(withComp).length <= DEAL_CARD_LINE_MAX) {
          line = withComp;
        }
      }
    }
    const droppedRemodelDecadeMatch = line.match(
      /^((?:19|20)\d0년대)\s*준공\s*(?:[·,/]\s*|\s+)(외관|로비|전면)?\s*(?:올)?(?:리모델링|개선|대수선)(?:\s*완료)?$/,
    );
    if (droppedRemodelDecadeMatch) {
      const compDecade = droppedRemodelDecadeMatch[1];
      const scope = droppedRemodelDecadeMatch[2] ?? '';
      const ctxRemodelMatch = opts.factContext.match(
        /(?<![0-9])(19\d{2}|20\d{2})\s*년(?:대)?\s*(?:외관\s*|로비\s*|전면\s*|부분\s*|올)?(?:리모델링|개선|대수선)/,
      );
      if (ctxRemodelMatch) {
        const remYear = parseInt(ctxRemodelMatch[1], 10);
        if (Number.isFinite(remYear)) {
          const remDecade = `${Math.floor(remYear / 10) * 10}년대`;
          line = `${compDecade} 준공, ${remDecade} ${scope ? `${scope} ` : ''}개선`;
        }
      }
    }
  }
  if (
    isDevSite &&
    !opts.isHeadline &&
    /(?:평당|단기\s*임시|임시\s*임대|임시\s*월세|월\s*임대료|월세\s*[\d,]+)/.test(line)
  ) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  if (opts.isHeadline) {
    line = stripChipRepetition(
      line
        .replace(/매입\s*조건\s*협의(?:\s*가능)?/g, '')
        .replace(/(?:매입|계약|협의)?\s*조건\s+(?=근생|빌딩|상가|사옥|오피스|매물)/g, '')
        .replace(/(?<![가-힣])매\s+협의(?:\s*가능)?/g, '')
        .replace(/\s+,/g, ',')
        .replace(/^[,·\s]+/, '')
        .replace(/\s+/g, ' ')
        .trim(),
      { region: effectiveRegion, use: effectiveUse },
    );
  }

  const lineBudget = opts.isHeadline ? DEAL_CARD_HEADLINE_MAX : DEAL_CARD_LINE_MAX;
  let repaired = fixKoreanPostpositions(repairDealCardLine(line, { max: lineBudget }));
  // Wave 14D (Pillar 4 live catch): Post-truncation polarity, overclaim & deadline-month integrity guard
  if (hasExplicitNegativeEvictionInMemo(opts.factContext)) {
    if (/(?:전\s*층\s*)?명도\s*합의(?!\s*(?:전|불가|미|안|없|실패))/.test(repaired)) {
      const strippedClause = repaired
        .replace(/[,·]\s*(?:전\s*층\s*)?명도\s*합의(?:\s*$)/, '')
        .trim();
      repaired =
        strippedClause && strippedClause !== repaired
          ? strippedClause
          : repaired.replace(/(?:전\s*층\s*)?명도\s*합의(?!\s*(?:전|불가|미|안|없|실패))/, '명도 합의 전');
    }
    if (/사옥\s*선사용\s*공간/.test(repaired)) {
      repaired = repaired.replace(/사옥\s*선사용\s*공간/g, '활용 협의 가능');
    }
  }
  if (!opts.isHeadline && /\s+20\d{2}년$/.test(repaired)) {
    const rawYm = `${line} ${opts.factContext}`.match(/(?:20)?(\d{2})년\s*(\d{1,2})월\s*까지/);
    if (rawYm) {
      const compactEnd = `${rawYm[1]}년 ${rawYm[2]}월까지`;
      const compactBase = repaired
        .replace(/^계약\s+월세\s+/, '월세 ')
        .replace(/·\d+층\s*렌트프리\s+20\d{2}년$/, `·렌트프리(${compactEnd})`)
        .replace(/\s+20\d{2}년$/, ` ${compactEnd}`);
      if (Array.from(compactBase).length <= lineBudget) {
        repaired = compactBase;
      }
    }
  }
  const wasRepaired = repaired !== line.trim();

  const blind = validateBlindPoints([repaired]);
  const safe = fixKoreanPostpositions(
    rewriteDealCardBlindPlaceholders(
      blind.isValid
        ? repaired
        : repairDealCardLine(blind.cleanedPoints[0] || '', { max: lineBudget }),
    ),
  );

  if (!isCompleteDealCardLine(safe, lineBudget)) {
    return { line: '', strippedNumbers: stripped, wasRepaired };
  }

  // 조건부/기대 수익률만 원문에 있을 때 무수식어 "연 X%" 확정 주장 차단 (도메인 헌법 §2)
  const hasConditionalYieldOnly =
    /(?:만실\s*시[^\n]{0,12}수익률|기대\s*수익률|예상\s*수익률)/.test(opts.factContext) &&
    !/(?<!기대\s*)(?<!예상\s*)(?<!만실\s*시\s*)(?:실투자\s*수익률|현행\s*수익률|확정\s*수익률)/.test(
      opts.factContext,
    );
  if (
    hasConditionalYieldOnly &&
    /(?:연\s*)?\d+(?:\.\d+)?\s*%/.test(safe) &&
    !/(?:만실\s*시|기대|예상)/.test(safe)
  ) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }

  // Claude T1-08: Reject dangling numberless "용적률 이하" / "건폐율 이하" fragments left after stripping ungrounded numbers
  if (/(?:용적률|건폐율)\s*(?:이하|이상|미만|초과)(?!\s*\d)/.test(safe)) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  // Claude T1-06: Reject empty currency band artifacts (e.g. "렌트프리 종료 후 월 임대료 원대")
  if (/(?:월\s*임대료|월세|보증금|매매가)\s*(?:원대|만원대|억원대|억대)(?!\d)/.test(safe)) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }
  // Claude T1-10 & ChatGPT T1-03: Reject abstract filler "임차 구성"/"임차 기반" in non-headline points
  if (!opts.isHeadline && /임차\s*(?:구성|기반)/.test(safe)) {
    return { line: '', strippedNumbers: stripped, wasRepaired: true };
  }

  if (
    !opts.isHeadline &&
    (isDisqualifiedDealCardStrength(safe, opts.factContext) ||
      DISALLOWED_GENERIC_FILLER_RE.test(safe))
  ) {
    return { line: '', strippedNumbers: stripped, wasRepaired };
  }

  return { line: safe, strippedNumbers: stripped, wasRepaired };
}

/**
 * 확정된 제목(headline)과 장점 후보 간 불필요한 역명·동일 훅 반복 여부를 판별한다.
 * - 단, 장점 후보가 새로운 구체 수치(층수·금액·평당가·주차 대수·용적률)나 용도지역을 추가하면 중복으로 보지 않는다.
 */
export function isPointRedundantWithHeadline(headline: string, pointText: string): boolean {
  const h = String(headline ?? '').trim();
  const p = String(pointText ?? '').trim();
  if (!h || !p) return false;

  const hStation = h.match(/([가-힣0-9]{2,8}역)/)?.[1];
  const pStation = p.match(/([가-힣0-9]{2,8}역)/)?.[1];
  const addsHighValueSpec =
    /(?:\d+\s*~\s*\d+층|\d[\d,]*\s*(?:억|천만|만)\s*원?대|용적률\s*\d+%|주차\s*\d+대|\d+m\s*(?:대로|도로|코너)|양면\s*도로|준주거|준공업|상업지역|\d{4}년대\s*준공)/.test(
      p,
    );

  const hCompact = h.replace(/\s+/g, '');
  const pCompact = p.replace(/\s+/g, '');
  // 제목과 장점이 동일한 월세 밴드(예: '800만원대')를 중복 노출하고 다른 핵심 정보가 없으면 후순위화
  const hRentBand = h.match(/([\d,]+(?:만원대|억원대))/)?.[1]?.replace(/,/g, '');
  const pRentBand = p.match(/([\d,]+(?:만원대|억원대))/)?.[1]?.replace(/,/g, '');
  const addsNonRentSubstance =
    /(?:공실|메디컬|은행|명도|입주|코너|역세권|도보|주차|리모델링)/.test(p);
  if (hRentBand && pRentBand && hRentBand === pRentBand && !addsNonRentSubstance) {
    return true;
  }
  // 제목에 이미 '전층 명도'나 '<역명> 도보 <N>분'이 있을 때 동일 구절로 시작하는 중복 포인트 차단
  if (hCompact.includes('전층명도') && pCompact.includes('전층명도')) {
    return true;
  }
  if (hStation && pStation && hStation === pStation && new RegExp(`^${pStation}\\s*도보`).test(p)) {
    return true;
  }

  // 제목에 이미 역명이 들어갔는데 장점이 같은 역명+도보/접근성만 말하는 경우 후순위화
  if (hStation && pStation && hStation === pStation && !addsHighValueSpec) {
    return true;
  }

  const REPEATED_HOOK_PHRASES = [
    '명도 협의 완료',
    '전층 명도 완료',
    '전층 명도',
    '잔금 즉시 입주',
    '즉시 입주',
    '명도 협의',
    '수익 개선 기대',
    '임대 여력',
    '지상층 만실',
    '지상 임대층 만실',
    '지상 임대층',
    '법인 임차',
  ];
  for (const phrase of REPEATED_HOOK_PHRASES) {
    if (h.includes(phrase) && p.includes(phrase) && !addsHighValueSpec) {
      return true;
    }
  }
  return false;
}

/**
 * 제목과의 중복을 피하고 서로 다른 소구축(axis)을 우선해 상위 3개 장점을 선별한다.
 */
export function selectNonRedundantDealCardPoints<
  T extends { text: string; axis: DealCardPointAxis; preferredRec: boolean },
>(
  candidatePool: readonly T[],
  headline: string,
): { recommendedList: T[]; reserveList: T[] } {
  const pickedIndices: number[] = [];
  const pickedAxes = new Set<DealCardPointAxis>();
  const pickedAnchors = new Set<string>();
  const pickedRentBands = new Set<string>();
  const pickedClauses = new Set<string>();
  let pickedConvenientCount = 0;
  const getOpeningAnchor = (s: string) =>
    s.match(/^(역세권|역\s*도보|대로변)/)?.[1]?.replace(/\s+/g, '') ?? '';
  const getRentBandKey = (s: string) =>
    s.match(/([\d,]+(?:만원대|억원대))/)?.[1]?.replace(/,/g, '') ?? '';
  const getDistinctClauses = (s: string): string[] => {
    const out: string[] = [];
    if (/일반상업지역\s*대로변/.test(s)) out.push('일반상업지역대로변');
    if (/2층\s*(?:공실|신규\s*임대)/.test(s)) out.push('2층공실임대');
    if (/더블\s*역세권|지하철\s*[2-9]개/.test(s)) out.push('더블역세권클러스터');
    if (/(?:도시\s*개발|플랫폼시티|신도시급?|GTX)[^\n]*수혜|수혜\s*(?:지역|권역)/.test(s)) out.push('개발호재수혜클러스터');
    return out;
  };
  const endsWithConvenient = (s: string) => /편리\.?$/.test(s.trim());
  const hasClauseOverlap = (s: string) => getDistinctClauses(s).some((cl) => pickedClauses.has(cl));
  const recordPicked = (idx: number, c: T) => {
    const anchor = getOpeningAnchor(c.text);
    const rentKey = getRentBandKey(c.text);
    pickedIndices.push(idx);
    pickedAxes.add(c.axis);
    if (anchor) pickedAnchors.add(anchor);
    if (rentKey) pickedRentBands.add(rentKey);
    for (const cl of getDistinctClauses(c.text)) pickedClauses.add(cl);
    if (endsWithConvenient(c.text)) pickedConvenientCount += 1;
  };
  const scorePointSignal = (s: string): number => {
    let score = 0;
    if (/(?:월\s*[\d,]+(?:만원대|억원대)|임대료\s*[\d,]+(?:만원대|억원대)|용적률\s*\d+%)/.test(s)) {
      score += 4;
    }
    if (/(?:플랫폼시티|GTX|도시개발|재개발|재건축|수혜|합리적\s*매입|가격\s*경쟁력|저평가)/.test(s)) {
      score += 4;
    }
    if (/(?:주거지\s*인접|배후\s*수요|항아리\s*상권|근생\s*수요|기대수익률|전층\s*단독|더블역세권|지하철\s*[2-9]개역)/.test(s)) {
      score += 4;
    }
    if (/(?:정방형|준공업|상업지역|준주거|공실|자주식\s*주차)/.test(s)) {
      score += 3;
    }
    if (/(?:리모델링|외관\s*개선|로비\s*개선|주차\s*\d+대|기계식|메디컬|시중은행|은행|명도|코너|단독\s*사옥|수익\s*개선|임대\s*여력|역\s*도보\s*\d+분|관리\s*상태\s*양호|컨디션)/.test(s)) {
      score += 2;
    }
    if (/(?:대중교통|지하철|업무권|출퇴근|방문객)\s*접근\s*편리/.test(s)) {
      score -= 5;
    }
    if (/^사옥형\s*빌딩/.test(s)) {
      score -= 3;
    }
    return score;
  };
  // Pass 1은 LLM이 지정한 preferredRec 순서를 그대로 존중하고, Pass 2(예비/폴백)만 균형 점수로 정렬한다.
  const preferredIndices = candidatePool
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => c.preferredRec)
    .map(({ idx }) => idx);
  const orderedIndices = candidatePool
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => scorePointSignal(b.c.text) - scorePointSignal(a.c.text))
    .map((x) => x.idx);

  // Pass 1: recommended(LLM 원본 순서 유지) + 축 비중복 + 제목 비중복 + 앞머리 입지 앵커·동일 월세 밴드·동일 구절·이중 '~편리' 비중복
  for (const idx of preferredIndices) {
    if (pickedIndices.length >= 3) break;
    const c = candidatePool[idx];
    const anchor = getOpeningAnchor(c.text);
    const rentKey = getRentBandKey(c.text);
    if (
      !pickedAxes.has(c.axis) &&
      (!anchor || !pickedAnchors.has(anchor)) &&
      (!rentKey || !pickedRentBands.has(rentKey)) &&
      !hasClauseOverlap(c.text) &&
      !(endsWithConvenient(c.text) && pickedConvenientCount >= 1) &&
      !isPointRedundantWithHeadline(headline, c.text)
    ) {
      recordPicked(idx, c);
    }
  }
  // Pass 2: 일반 후보 + 축 비중복 + 제목 비중복 + 구절·편리 비중복
  for (const idx of orderedIndices) {
    if (pickedIndices.length >= 3) break;
    const c = candidatePool[idx];
    const anchor = getOpeningAnchor(c.text);
    const rentKey = getRentBandKey(c.text);
    if (
      !pickedIndices.includes(idx) &&
      !pickedAxes.has(c.axis) &&
      (!anchor || !pickedAnchors.has(anchor)) &&
      (!rentKey || !pickedRentBands.has(rentKey)) &&
      !hasClauseOverlap(c.text) &&
      !(endsWithConvenient(c.text) && pickedConvenientCount >= 1) &&
      !isPointRedundantWithHeadline(headline, c.text)
    ) {
      recordPicked(idx, c);
    }
  }
  // Pass 3: 축 비중복 + 제목 비중복 보충
  candidatePool.forEach((c, idx) => {
    if (pickedIndices.length >= 3) return;
    if (
      !pickedIndices.includes(idx) &&
      !pickedAxes.has(c.axis) &&
      !isPointRedundantWithHeadline(headline, c.text)
    ) {
      recordPicked(idx, c);
    }
  });
  // Pass 4: 최후 보충 (후보가 3개 미만일 때만 제목 중복 허용)
  candidatePool.forEach((c, idx) => {
    if (pickedIndices.length >= 3) return;
    if (!pickedIndices.includes(idx) && !pickedAxes.has(c.axis)) {
      pickedIndices.push(idx);
      pickedAxes.add(c.axis);
    }
  });
  // Pass 4: 남은 후보 순서대로 3개 채움
  candidatePool.forEach((_c, idx) => {
    if (pickedIndices.length >= 3) return;
    if (!pickedIndices.includes(idx)) {
      pickedIndices.push(idx);
    }
  });

  const pickedSet = new Set(pickedIndices);
  return {
    recommendedList: pickedIndices.map((idx) => candidatePool[idx]),
    reserveList: candidatePool.filter((_c, idx) => !pickedSet.has(idx)),
  };
}
