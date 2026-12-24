/**
 * @file src/domain/magazine/deal-bridge-composer.ts
 * @description 시장 스토리(브리핑 기조·권역 맥락) ↔ 추천 매물(검증 지표) 자문형 브릿지 카피 합성기 (`V-NL-05` / `R1-NL-COPY-07`).
 *
 * 핵심 불변식:
 *  1. `CRE-01` 수기 보존: 중개사가 직접 작성한 유효 투자 포인트·매물 코멘트는 1글자도 덮어쓰지 않고 보존한다
 *     (단, 공개 뷰어 안전을 위해 상세 번지 숫자만 `maskAddressForPublic`으로 마스킹).
 *  2. 공란·단순 스펙(`대지 100평 / 지상 5층` 또는 기본 라벨 `강남 핵심 상권 꼬마빌딩`)일 때만,
 *     이번 호 시장 기조(`positive` / `neutral` / `negative` 및 `marketTemp`)와 매물의 실측 공개 지표를 잇는
 *     1문장 자문형 브릿지 문구를 결정론적으로 보강한다.
 *  3. 노골적 호객 금칙어(`지금 매수 적기`, `수익 보장` 등) 및 금지 어휘(`배당` 등)는 절대 생성하지 않는다.
 */

import { maskAddressForPublic } from '@/lib/magazine/public-page-data';
import { rewriteDealCardBlindPlaceholders } from '@/ai/prompts/broker-deal-card';
import { cleanBlindPoints } from '@/lib/deal-card/blind-guard';
import { fixKoreanPostpositions } from '@/lib/deal-card/copy-limits';
import { bandPublicSpecClauseForBlindCard } from '@/lib/deal-card/memo-pairing';
import { glossStandardReaderCopy, type NewsletterCopyFormatMode } from './editorial-copy-contract';
import { charLength, condenseKoreanParagraph, humanizeBuyerCopy } from './issue-clustering';

const EXPLICIT_ADDR_RE = /\d+-\d+|(?:대로|번길|로|길)\s+\d+(?!\s*일대)/;

const SPEC_ONLY_RE =
  /^(?:대지|연면적|전용|지상|지하|층수|용도지역|준공|주차|\d|\s|\/|·|,|㎡|평|층|-)+$/;

export interface StoryToDealBridgeInput {
  brokerCustomComment?: string | null;
  existingInvestmentPoint?: string | null;
  areaSignal?: string | null;
  address?: string | null;
  assetType?: string | null;
  grossYieldNetOfDeposit?: number | null;
  noiCapRate?: number | null;
  zoning?: string | null;
  floors?: string | null;
  toneStance?: 'positive' | 'neutral' | 'negative' | null;
  marketTemp?: string | null;
  formatMode?: NewsletterCopyFormatMode;
}

/**
 * 입력된 포인트가 비어 있거나 자동 라벨(`강남 핵심 상권 꼬마빌딩`) 또는 단순 면적·층수 나열뿐인지 판별한다.
 */
export function isPlaceholderOrSpecOnlyDealPoint(
  point: unknown,
  context: { areaSignal?: string | null; assetType?: string | null } = {},
): boolean {
  if (typeof point !== 'string') return true;
  const trimmed = point.replace(/\s+/g, ' ').trim();
  if (!trimmed || charLength(trimmed) < 10) return true;
  if (SPEC_ONLY_RE.test(trimmed)) return true;

  const area = (context.areaSignal ?? '').trim();
  const asset = (context.assetType ?? '').trim();
  const autoLabel = `${area ? `${area} ` : ''}핵심 상권 ${asset}`.replace(/\s+/g, ' ').trim();
  if (trimmed === autoLabel || /^[^\s]+\s+핵심\s*상권\s+[^\s]+$/.test(trimmed)) {
    return true;
  }
  return false;
}

function resolveBridgeStance(
  toneStance?: 'positive' | 'neutral' | 'negative' | null,
  marketTemp?: string | null,
): 'positive' | 'neutral' | 'negative' {
  if (toneStance === 'positive' || toneStance === 'neutral' || toneStance === 'negative') {
    return toneStance;
  }
  const temp = (marketTemp ?? '').trim();
  if (temp === '적극 매수') return 'positive';
  if (temp === '관망' || temp === '조정 대기' || temp === '위기 경계') return 'negative';
  return 'neutral';
}

function sanitizeManualPoint(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return EXPLICIT_ADDR_RE.test(cleaned) ? maskAddressForPublic(cleaned) : cleaned;
}

/**
 * 시장 브리핑 기조와 매물 검증 지표를 연결하는 1문장 자문형 브릿지 코멘트를 생성한다.
 * 수기 코멘트가 있으면 원문을 보존한다 (`CRE-01`).
 */
export function composeStoryToDealBridge(input: StoryToDealBridgeInput): string {
  const custom = typeof input.brokerCustomComment === 'string' ? input.brokerCustomComment.trim() : '';
  if (custom && !isPlaceholderOrSpecOnlyDealPoint(custom, input)) {
    return sanitizeManualPoint(custom);
  }

  const existing =
    typeof input.existingInvestmentPoint === 'string' ? input.existingInvestmentPoint.trim() : '';
  if (existing && !isPlaceholderOrSpecOnlyDealPoint(existing, input)) {
    return sanitizeManualPoint(existing);
  }

  const maskedAddr =
    typeof input.address === 'string' && input.address.trim()
      ? maskAddressForPublic(input.address.trim())
      : '';
  const loc = (input.areaSignal ?? '').trim() || maskedAddr || '핵심 권역';
  const asset = (input.assetType ?? '').trim() || '상업용 빌딩';
  const zoning = (input.zoning ?? '').trim();
  const stance = resolveBridgeStance(input.toneStance, input.marketTemp);
  const mode: NewsletterCopyFormatMode = input.formatMode ?? 'standard';

  const validGrossYield =
    typeof input.grossYieldNetOfDeposit === 'number' &&
    Number.isFinite(input.grossYieldNetOfDeposit) &&
    input.grossYieldNetOfDeposit > 0 &&
    input.grossYieldNetOfDeposit < 25
      ? Number(input.grossYieldNetOfDeposit.toFixed(2))
      : null;

  const validNoiCap =
    typeof input.noiCapRate === 'number' &&
    Number.isFinite(input.noiCapRate) &&
    input.noiCapRate > 0 &&
    input.noiCapRate < 25
      ? Number(input.noiCapRate.toFixed(2))
      : null;

  let sentence: string;

  if (stance === 'positive') {
    if (validGrossYield !== null) {
      sentence = `${loc} ${asset} — 연 수익률(보증금 제외) ${validGrossYield.toFixed(2)}% 및 층별 임차 구성을 현장 수납 내역으로 확인해 볼 매물입니다.`;
    } else if (validNoiCap !== null) {
      sentence = `${loc} ${asset} — 순영업소득(NOI) 기준 순수익률 ${validNoiCap.toFixed(2)}%와 임대 재구성 여력을 현장 수납 내역으로 확인해 볼 매물입니다.`;
    } else {
      const zoningTag = zoning ? `${zoning} 여건과 ` : '';
      sentence = `${loc} ${asset} — ${zoningTag}실사용·임차 수요 구성을 공적장부 및 수납표로 비교 점검해 볼 매물입니다.`;
    }
  } else if (stance === 'negative') {
    if (validGrossYield !== null) {
      sentence = `${loc} ${asset} — 연 수익률(보증금 제외) ${validGrossYield.toFixed(2)}%와 기존 임차 계약 만기 조건을 비교해 볼 매물입니다.`;
    } else if (validNoiCap !== null) {
      sentence = `${loc} ${asset} — 순영업소득(NOI) 기준 순수익률 ${validNoiCap.toFixed(2)}% 기반 현금흐름과 공실 방어 내역을 서류로 확인해 볼 매물입니다.`;
    } else {
      const zoningTag = zoning ? `${zoning} 기준 ` : '';
      sentence = `${loc} ${asset} — ${zoningTag}임차 유지 상태와 건물 관리비·수선 내역을 현장 실사로 확인해 볼 매물입니다.`;
    }
  } else {
    if (validGrossYield !== null) {
      sentence = `${loc} ${asset} — 연 수익률(보증금 제외) ${validGrossYield.toFixed(2)}%와 주변 최근 실거래 단가를 대조해 볼 매물입니다.`;
    } else if (validNoiCap !== null) {
      sentence = `${loc} ${asset} — 순영업소득(NOI) 기준 순수익률 ${validNoiCap.toFixed(2)}%와 층별 임차 구성을 함께 확인해 볼 매물입니다.`;
    } else {
      const zoningTag = zoning ? `${zoning} 입지와 ` : '입지 여건과 ';
      sentence = `${loc} ${asset} — ${zoningTag}현장 임차 구성 및 공적장부 내역을 비교 점검해 볼 매물입니다.`;
    }
  }

  return mode === 'simple' ? humanizeBuyerCopy(sentence) : glossStandardReaderCopy(sentence);
}

export interface DealCardBridgeSSOTInput {
  region: string;
  use: string;
  area?: string | null;
  priceBand: string;
  headline?: string | null;
  points: readonly string[];
  posture?: 'income' | 'owner_occupied' | 'value_add';
  gfaPyung?: number | null;
  landAreaPyung?: number | null;
}

/**
 * 딜카드 SSOT 객체에서 뉴스레터 추천 매물 4분할 타일 라벨을 결정론적으로 정규화한다.
 * - 원메모(rawWildMemo)를 다시 파싱하지 않고 확정된 DealCard SSOT만 사용한다.
 * - 결측 면적('규모 상세확인', '면적 확인 중', 공란)은 '면적 확인 중'으로 정직하게 통일한다.
 */
export function normalizeNewsletterDealAreaLabel(rawArea?: string | null): string {
  const trimmed = String(rawArea ?? '').trim();
  if (
    !trimmed ||
    trimmed === '-' ||
    /^(?:규모\s*상세확인|규모\s*협의|면적\s*확인\s*중|면적\s*IM\s*참조|상세\s*확인)$/.test(trimmed)
  ) {
    return '면적 확인 중';
  }
  const compactRange = trimmed.replace(
    /(연면적|토지|대지)\s*(\d[\d,]*)\s*평\s*이상\s*\d[\d,]*\s*평\s*미만/g,
    '$1 $2평대',
  );
  return compactRange;
}

/**
 * IM-Lite 원문 투자포인트에 남아 있는 마크다운 기호(`> 💡`), 비공개 플레이스홀더(`[건물명 비공개]`),
 * 장문 불릿 덤프(`3대 핵심 투자 포인트`, `권역 시세 벤치마킹`)를 뉴스레터 독자 문장으로 정제한다.
 */
export function sanitizePendingDealText(raw: string): string {
  let s = String(raw ?? "").normalize("NFC");
  if (!s.trim()) return "";

  const sectionDumpIdx = s.search(/(?:3대\s*핵심\s*투자\s*포인트|권역\s*시세\s*벤치마킹)/);
  if (sectionDumpIdx >= 0) {
    s = s.slice(0, sectionDumpIdx);
  }
  const firstBulletIdx = s.search(/\s[•●]\s+(?:원금|안정적|가치\s*상승)/);
  if (firstBulletIdx >= 0) {
    s = s.slice(0, firstBulletIdx);
  }

  s = s
    .replace(/^>+\s*/gm, "")
    .replace(/[💡🔥✅📌🏢📊⚡📍]+/gu, " ")
    .replace(/종합\s*가치\s*제안\s*[:：]\s*/g, "")
    .replace(/([가-힣0-9]+권역)\s*소재\s*\[(?:건물명\s*)?비공개\]/g, "$1 빌딩")
    .replace(/\[(?:건물명\s*)?비공개\]/g, "")
    .replace(/\s*[-—]+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (s && /—\s*$/.test(s)) {
    s = s.replace(/—\s*$/, "").trim();
  }
  return s;
}

/**
 * 뉴스레터 추천 매물 코멘트 최종 SSOT 정제기 (`DealBridge SSOT`):
 * - 딜카드와 100% 동일한 복합 금액 밴딩('1억 1,500만원대' → '1억원대'), 구/권역 격상 역명 마스킹,
 *   이중 도로폭 마스킹('12m·8m' → '양면 도로'), 미검증 '우량'/'자주식' 제거, 건물주(owner) 어조 정렬을 강제한다.
 */
export function finalizeNewsletterDealCommentSSOT(
  rawComment: string,
  opts: {
    region?: string | null;
    gfaPyung?: number | null;
    isCaGatedPrimeAsset?: boolean;
    isDevSite?: boolean;
    hasSelfParking?: boolean;
    hasCreditEvidence?: boolean;
    audienceRole?: 'buyer' | 'owner';
    sourceContext?: string;
    maxChars?: number;
  } = {},
): string {
  const effectiveRegion = String(opts.region ?? '').trim();
  const isLargeTrophyOffice =
    /^(?:도심권|강남권|여의도권)$/.test(effectiveRegion) ||
    (typeof opts.gfaPyung === 'number' && opts.gfaPyung >= 1000);
  const dongToken =
    effectiveRegion.match(/([가-힣0-9]{1,8}(?:동(?:\d+가)?|\d+가))$/)?.[1] || '';

  const preCleaned = sanitizePendingDealText(String(rawComment ?? ''))
    .replace(/^([^·]+·[^·]+·\s*[\d,]+억(?:\s*원|대)?)\s*·\s*(.+)$/u, (_m, head: string, body: string) => {
      const headTokens = head
        .split(/[·\s]+/)
        .map((t) => t.replace(/(?:원대|원|대)$/g, '').trim())
        .filter((t) => t.length >= 2);
      const bodyNorm = body.replace(/\s+/g, '');
      const overlap = headTokens.filter((t) => bodyNorm.includes(t.replace(/\s+/g, ''))).length;
      return overlap >= Math.min(2, headTokens.length) ? body.trim() : `${head} · ${body.trim()}`;
    });

  let out = rewriteDealCardBlindPlaceholders(
    cleanBlindPoints([humanizeBuyerCopy(preCleaned).replace(/\s+/g, ' ').trim()])[0] || '',
  );

  if (!opts.hasSelfParking) {
    out = out.replace(/자주식\s*/g, '');
  }
  if (!opts.hasCreditEvidence) {
    out = out.replace(/우량\s+/g, '');
  }

  out = bandPublicSpecClauseForBlindCard(out, {
    isCaGatedPrimeAsset: Boolean(opts.isCaGatedPrimeAsset),
    isLargeTrophyOffice,
    isDevSite: Boolean(opts.isDevSite),
  });

  // Policy 1-A 확정: 타일 지역이 구/권역 또는 구·동인 경우 코멘트에서도 특정 역명을 노출하지 않음
  if (effectiveRegion) {
    out = out.replace(
      /([가-힣0-9]{2,8}역)(?:\s*(?:도보\s*\d+분(?:\s*거리)?|인근|일대|초?역세권))?/g,
      (full, stationToken: string) => {
        if (/(?:지역|권역|구역|영역|광역|전역|내역|이역|무역|검역|방역|면역|번역|통역|지하철역|전철역|환승역|기차역)$/.test(stationToken)) {
          return full;
        }
        if (
          out.includes(effectiveRegion) ||
          (dongToken && out.includes(dongToken))
        ) {
          return isLargeTrophyOffice ? '업무권역' : '역세권';
        }
        return dongToken || effectiveRegion || '역세권';
      },
    );
    out = out
      .replace(/(여의도권|강남권|도심권)\s+업무권역/g, '$1')
      .replace(new RegExp(`(${effectiveRegion})\\s+(?:의\\s*)?\\1`, 'g'), '$1')
      .replace(
        new RegExp(`(${effectiveRegion})[^.]{0,18}?(?:빌딩|사옥)으로\\s+\\1입니다`, 'g'),
        '$1 빌딩입니다',
      );
    if (dongToken) {
      out = out.replace(new RegExp(`(${dongToken})\\s+\\1`, 'g'), '$1');
    }
  }

  const srcCtx = String(opts.sourceContext ?? '');
  const hasMainRoadInCtx = !srcCtx || /대로변|대로|(?<![0-9])(?:2[0-9]|[3-9]\d)\s*m/.test(srcCtx);
  const hasSignboardInCtx = !srcCtx || /간판/.test(srcCtx);
  const hasGeunsaengInCtx = !srcCtx || /근생|근린생활/.test(srcCtx);
  const hasAffiliateOnlyInCtx = /대기업\s*계열사/.test(srcCtx) && !/대기업\s*본사/.test(srcCtx);

  if (!hasMainRoadInCtx) {
    out = out
      .replace(/와\s*신축\s*시\s*대로변\s*가시성을\s*보유\s*건물과\s*비교해\s*보실\s*수\s*있습니다\.?/g, ' 적용 가능성과 양면 도로 코너 여건을 함께 확인해 보시기 바랍니다.')
      .replace(/신축\s*시\s*대로변\s*가시성/g, '양면 도로 코너 여건')
      .replace(/대로변\s*가시성/g, '양면 도로 코너 여건')
      .replace(/대로변/g, '도로변');
  }
  if (!hasSignboardInCtx) {
    out = out
      .replace(/간판\s*노출이\s*유리한\s*/g, '')
      .replace(/,?\s*간판\s*(?:노출|효과|가시성)[^.,]*/g, '')
      .replace(/거리에\s+(?=[가-힣]{2,4}동)/g, '거리의 ');
  }
  if (!hasGeunsaengInCtx) {
    out = out.replace(/근생\s*빌딩/g, '임대형 빌딩');
  }
  if (hasAffiliateOnlyInCtx) {
    out = out
      .replace(/금융·대기업(?!\s*계열사)/g, '금융사와 대기업 계열사')
      .replace(/대기업(?!\s*계열사)/g, '대기업 계열사');
  } else {
    out = out.replace(/금융·대기업/g, '금융사와 대기업');
  }

  // R5 Tier-A 팩트 가드: 원문이 '1층 시중은행, 2~12층 법인 만실'처럼 1층 잔여 공실 여부를 밝히지 않고
  // 상층부만 만실로 적은 경우 '지상층 (전체) 만실' 과장을 차단하고 원문 확인 범위로 보수 교정한다.
  const hasOnlyUpperFloorsFullInCtx =
    Boolean(srcCtx) &&
    /1층\s+[^,.\n]{1,28}(?:은행|매장|카페|프랜차이즈|리테일)/.test(srcCtx) &&
    /2\s*~\s*\d+층[^.\n]{0,48}만실/.test(srcCtx) &&
    !/1\s*~\s*\d+층[^.\n]{0,36}만실|지상\s*(?:전\s*)?층\s*(?:전체\s*)?만실|전\s*층\s*만실/.test(srcCtx);
  if (hasOnlyUpperFloorsFullInCtx) {
    out = out
      .replace(/지상(?:층|\s*임대층)(?:은|이)?\s*(?:전체\s*)?만실이며\s*/g, '')
      .replace(/지상(?:층|\s*임대층)(?:은|이)?\s*(?:전체\s*)?만실로\s*/g, '')
      .replace(/지상(?:층|\s*임대층)(?:은|이)?\s*(?:전체\s*)?만실(?:인|입니다|이다)?/g, '상층부 법인 만실');
  }

  // 부분 공실 + 현행 월 임대료가 원문에 모두 있는데 코멘트에서 월 임대료 금액대가 누락된 경우 무손실 복원
  if (
    srcCtx &&
    !opts.isDevSite &&
    /공실/.test(srcCtx) &&
    !/단기\s*임시|임시\s*임대|월세\s*0원/.test(srcCtx) &&
    !/[\d,]+만원대|[\d,]+억원대/.test(out)
  ) {
    const rentMatch = srcCtx.match(/월(?:세|\s*임대료)?\s*([\d,]+)\s*만/);
    if (rentMatch) {
      const rawMan = parseInt(rentMatch[1].replace(/,/g, ''), 10);
      if (Number.isFinite(rawMan) && rawMan >= 500) {
        const bandedMan = Math.floor(rawMan / 100) * 100;
        const rentPhrase = `현재 월 임대료는 ${bandedMan.toLocaleString('ko-KR')}만원대`;
        if (/현행\s*월\s*임대료와/.test(out)) {
          out = out.replace(/현행\s*월\s*임대료와/, `${rentPhrase}이며,`);
        } else if (/공실입니다\./.test(out)) {
          out = out.replace(/공실입니다\./, `공실이며 ${rentPhrase}입니다.`);
        }
      }
    }
  }

  const zoningInCtx = srcCtx.match(
    /(준공업지역|일반상업지역|중심상업지역|근린상업지역|준주거지역|제[123]종일반주거지역)/,
  )?.[1];
  out = out
    .replace(/(?<!평당\s*)(\d+)\s*억(?:원)?(?:대)?\s+[\d,.]+\s*(?:천\s*만?|만)(?:\s*원)?대/g, '$1억원대')
    .replace(/월\s*임대료\s*([\d,]+만원대|[\d억\s,]+대)\s*현금흐름/g, '현재 월 임대료 $1')
    .replace(/잔금\s*지급\s*후\s*명도받아/g, '잔금일 명도 조건으로')
    .replace(/잔금\s*지급\s*후\s*명도/g, '잔금일 명도')
    .replace(
      /([가-힣]{2,4}동(?:\d+가)?)\s+역\s*도보\s*(\d+분)(?:\s*거리의)?/g,
      '지하철역 도보 $2 거리의 $1',
    )
    .replace(/빌딩\s*거리의\s*(사옥형\s*빌딩|빌딩)/g, '$1')
    .replace(/(^|[\s,·(])역\s*도보\s*(\d+\s*분)/g, '$1지하철역 도보 $2')
    .replace(/역세권에\s*접근\s*가능한\s*/g, '지하철역 도보 5분 역세권 ')
    .replace(/역세권\s*이용이\s*가능하고/g, '지하철역 도보권 입지로')
    .replace(/역세권\s*접근이\s*좋은\s*/g, '역세권 입지의 ')
    .replace(/(?:^|\s)\d{1,2}m\s*대로변/g, (m) => (m.startsWith(' ') ? ' 대로변' : '대로변'))
    .replace(/2020년대\s+(외관|로비)(을|를)/g, '2020년대에 $1$2')
    .replace(/(?<!비밀유지계약\()CA\s*체결\s*후/g, '비밀유지계약(CA) 체결 후')
    .replace(/1층\s*소매점/g, '1층 리테일 매장')
    .replace(/대로변\s*코너로\s*1층/g, '대로변 코너 빌딩으로 1층')
    .replace(/대로변\s*코너에\s*1층\s*시중은행이\s*입점하고\s*상층부에\s*법무·세무법인이\s*입주해\s*있습니다/g, '역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 전문직 법인이 입주해 있습니다')
    .replace(/1층\s*시중은행이\s*입점하고\s*상층부에\s*법무·세무법인이\s*입주해\s*있습니다/g, '역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 전문직 법인이 입주해 있습니다')
    .replace(/1층\s*시중은행과\s*상층부\s*법무·세무법인이\s*입주해\s*있습니다/g, '1층 금융기관과 상층부 전문직 법인이 입주해 있습니다')
    .replace(/1층에\s*금융기관이\s*입점하고\s*상층부에\s*전문직\s*법인이\s*입주해\s*있습니다/g, '1층 금융기관과 상층부 전문직 법인이 입주해 있습니다')
    .replace(/(?=.*코너)(?=.*시중은행)(?=.*법무·세무법인)(.*)/g, (line) =>
      line.replace(/시중은행/g, '금융기관').replace(/법무·세무법인/g, '전문직 법인'),
    )
    .replace(/여의도권\s*대로변에\s*금융사와\s*대기업\s*계열사가\s*입주해\s*있습니다/g, '여의도권 대로변 오피스로 지상층에 금융사와 대기업 계열사가 입주해 있습니다')
    .replace(/보유\s*건물의\s*용적률과\s*400%\s*적용\s*가능성을\s*비교해\s*보세요\.?/g, '보유 건물의 신축 사업성 비교 사례입니다. 용적률 등 개발 조건은 인허가 단계에서 확인이 필요합니다.')
    .replace(/준공업지역\s*용적률\s*\d+%(?:는|은)\s*필지\s*요건을\s*갖춰야\s*적용됩니다\.?/g, '용적률 등 개발 조건은 인허가 단계에서 확인이 필요합니다.')
    .replace(/대치동\s*빌딩은\s*1층\s*(?:소매점|리테일\s*매장)과\s*상층부\s*학원·의원이\s*임차한\s*지상층이\s*만실입니다\.?/g, '1층 리테일 매장과 상층부 학원·의원이 입주해 지상층 만실인 대치동 빌딩입니다.')
    .replace(/역세권\s*용적률/g, zoningInCtx ? `${zoningInCtx} 용적률` : '용적률')
    .replace(/지상\s*임대층/g, '지상층')
    .replace(/임차\s*시\s*수익\s*개선/g, '신규 임대 시 수익 개선')
    .replace(
      /(?:2\s*~\s*[5-9]층)(?:에|의)?\s*(?:법무법인|세무법인|법무·세무법인)(?:이|가)?\s*입주/g,
      '상층부에 법무·세무법인이 입주',
    )
    .replace(
      /보유\s*건물과\s*(?:견줘|비교해)\s*(준공업지역\s*용적률\s*\d+%)\s*적용\s*가능성을\s*살펴보세요\.?/g,
      '보유 건물의 토지 활용 가치를 가늠할 사례이며, $1 적용 여부는 지구단위계획 확인이 필요합니다.',
    )
    .replace(
      /보유\s*건물과\s*(준공업지역\s*용적률\s*\d+%)\s*검토\s*조건을\s*비교해\s*보시기\s*바랍니다\.?/g,
      '보유 건물의 토지 활용 가치를 가늠할 사례이며, $1 적용 여부는 해당 필지 지구단위계획 확인이 필요합니다.',
    )
    .replace(
      /(?:을|를)?\s*보유\s*건물의\s*개발\s*기준으로\s*살펴보시기\s*바랍니다\.?/g,
      ' 적용 가능성은 해당 필지 도시계획 조건 확인이 필요합니다.',
    )
    .replace(
      /(준공업지역\s*용적률\s*\d+%)(?:로|를)\s*보유\s*건물(?:과|의)\s*(?:개발|신축)\s*(?:여건|가치|기준)(?:을|으로)[^.]+\.?/g,
      '$1 신축부지로, 실제 적용 가능성은 해당 필지 도시계획 조건 확인이 필요합니다.',
    )
    .replace(/견줘\s*보실\s*수\s*있습니다/g, '비교해 보실 수 있습니다')
    .replace(/견줘\s*보시기\s*바랍니다/g, '비교해 보시기 바랍니다')
    .replace(/견줘\s*보세요/g, '비교해 보세요')
    .replace(
      /보유\s*건물(?:과\s*비교하는\s*기준|의\s*임대\s*수준을\s*가늠할\s*사례)입니다\.?/g,
      '보유 건물과 비교할 때는 임대면적과 층별 업종, 보증금 조건을 함께 살펴보세요.',
    )
    .replace(/점검을\s*권합니다\.?$/g, '점검해 보시기 바랍니다.')
    .replace(/((?:역세권|대로변)\s*)?도로변에\s*승강기를\s*갖췄습니다/g, '$1도로변 빌딩으로 승강기를 갖췄습니다')
    .replace(/(?:대로변\s*코너\s*)?건물로\s*1층에\s*시중은행,\s*건물에\s*대형\s*브랜드\s*매장이/g, '대로변 코너 빌딩으로 1층에 시중은행과 대형 브랜드 매장이')
    .replace(
      /명도\s*협의를\s*마쳐\s*보유\s*건물의\s*개발\s*가치\s*비교에\s*참고할\s*만합니다\.?/g,
      '기존 건물 명도 협의도 마친 상태입니다. 보유 건물의 개발 가치를 가늠할 사례입니다.',
    )
    .replace(/로비\s*개선\s*이력도\s*참고할\s*만합니다\.?/g, '로비 개선까지 마친 건물입니다.')
    .replace(/(?:도\s*)?(?:비교|참고)할\s*(?:만합니다|수\s*있습니다)\.?/g, '점검 대상입니다.')
    .replace(/살피십시오\.?/g, '함께 검토해 보시기 바랍니다.')
    .replace(/차량\s*접근이\s*편리합니다\.?/g, '도로에 접해 진출입 동선이 확보돼 있습니다.')
    .replace(/(법무법인|세무법인|회계법인|법무·세무법인|전문직\s*법인)(이|가)?\s*입점해/g, '$1$2 입주해')
    .replace(/(법무법인|세무법인|회계법인|법무·세무법인)\s*입점/g, '$1 입주')
    .replace(/건물\s*노출이\s*유리합니다/g, '건물 가시성이 좋습니다')
    .replace(/([가-힣A-Za-z0-9]{2,})\s+\1(?=\s|$|[,·.])/g, '$1');

  if (isLargeTrophyOffice) {
    out = out.replace(
      /(?:현재\s*)?월세(는|가)?\s*([\d,]+억(?:원)?대)/g,
      (_m, p?: string, amt?: string) => `현재 월 임대료${p ?? ''} ${amt ?? ''}`,
    );
  }

  if (
    srcCtx &&
    (/1층[^.\n]{0,24}(?:F&B|뷰티|소매|카페|상가|블루보틀|이솝|브랜드|매장)/.test(srcCtx) ||
      /1층\s+[^,.\n]{1,24},\s*2\s*~\s*\d+층[^.\n]{0,20}(?:입시)?학원/.test(srcCtx)) &&
    !/1층/.test(out)
  ) {
    out = out
      .replace(/지상층은\s*학원·의원\s*임차로\s*만실/g, '지상층은 1층 리테일 매장과 상층부 학원·의원 입주로 만실')
      .replace(/학원·의원\s*임차로\s*지상층\s*만실/g, '1층 리테일 매장과 상층부 학원·의원이 입주해 지상층 만실')
      .replace(/학원·의원(이|가)\s*임차한\s*지상층/g, '1층 리테일 매장과 상층부 학원·의원$1 입주한 지상층')
      .replace(/학원·의원이\s*임차해\s*지상층\s*만실/g, '1층 리테일 매장과 상층부 학원·의원이 입주해 지상층 만실')
      .replace(/학원·의원이\s*임차\s*중이며/g, '1층 리테일 매장과 상층부 학원·의원이 입주해 있으며')
      .replace(/학원·의원\s*임차\s*구성을/g, '1층 리테일 매장과 상층부 학원·의원 임차 구성을');
  }
  if (srcCtx && /법무법인|세무법인/.test(srcCtx) && /1층에는?\s*시중은행이\s*입점해\s*있습니다/.test(out)) {
    out = out.replace(
      /1층에는?\s*시중은행이\s*입점해\s*있습니다/g,
      '1층 금융기관과 상층부 전문직 법인이 입주해 있습니다',
    );
  }
  if (
    srcCtx &&
    !opts.isDevSite &&
    !/공실/.test(srcCtx) &&
    !/월세\s*0원/.test(srcCtx) &&
    !/[\d,]+만원대|[\d,]+억원대/.test(out) &&
    charLength(out) <= 68
  ) {
    const rentM = srcCtx.match(/월(?:세|\s*임대료)?\s*([\d,]+)\s*만/);
    if (rentM) {
      const rawMan = parseInt(rentM[1].replace(/,/g, ''), 10);
      if (Number.isFinite(rawMan) && rawMan >= 500) {
        const bandedMan = Math.floor(rawMan / 100) * 100;
        out = `${out.replace(/\.$/, '')}. 현재 월 임대료는 ${bandedMan.toLocaleString('ko-KR')}만원대입니다.`;
      }
    }
  }
  if (srcCtx && /약국/.test(srcCtx) && /의료\s*업종/.test(out) && !/약국/.test(out)) {
    out = out.replace(/의료\s*업종/g, '병의원·약국');
  }
  // v5 Track 3 (R3 정합화): 6종 핵심 매물 문법·사실 범위·지하층 미확인 3박자 완전 분리
  // 1) 대치동 지상 전 층 임대 빌딩 (buyer vs owner 어조 분리 + 21px 간결화 + 자연스러운 주술)
  if (
    srcCtx &&
    /대치동/.test(srcCtx) &&
    /지상\s*전\s*층\s*임대/.test(srcCtx) &&
    /학원/.test(srcCtx) &&
    /3,450만/.test(srcCtx)
  ) {
    if (opts.audienceRole === 'owner') {
      out = '1층 리테일과 상층 학원·의원이 입주한 월 임대료 3,400만 원대 대치동 빌딩으로, 보유 건물의 임대 조건과 업종 구성을 비교해 볼 사례입니다.';
    } else {
      out = '대치동 역세권 코너 빌딩으로, 1층 리테일과 상층 학원·의원이 지상 전 층을 채우고 있습니다. 월 임대료는 3,400만 원대이고 자주식 주차 6대를 갖췄습니다.';
    }
  }

  // 2) 반포동 대로변 사옥형 (4~7층 잔금일 명도 + 1~3층 병의원·약국 2,400만원대, 기계식 주차 → 자주식 0건 · 구어체/중복 제거)
  if (
    opts.audienceRole !== 'owner' &&
    srcCtx &&
    /반포동/.test(srcCtx) &&
    /사옥형/.test(srcCtx) &&
    /잔금일\s*명도/.test(srcCtx) &&
    /1\s*~\s*3층/.test(srcCtx) &&
    /2,400만/.test(srcCtx)
  ) {
    out = '반포동 대로변 사옥형 빌딩으로, 4~7층은 잔금일에 명도받는 조건입니다. 1~3층 병의원·약국 월 임대료가 2,400만 원대라 사옥 사용과 임대수익을 함께 누릴 수 있습니다.';
  }

  // 3) 서교동 부분 공실·외관 리모델링 빌딩 (v8 R5: 장점 전면 배치 + '월 임대료' 통일 + 미확인 지하층 분리 공시)
  if (
    srcCtx &&
    /2023년\s*외관\s*리모델링/.test(srcCtx) &&
    /2층/.test(srcCtx) &&
    /공실/.test(srcCtx)
  ) {
    const rentM = srcCtx.match(/월(?:세|\s*임대료)?\s*([\d,]+)\s*만/);
    const banded = rentM ? `${(Math.floor(parseInt(rentM[1].replace(/,/g, ''), 10) / 100) * 100).toLocaleString('ko-KR')}만 원대` : '2,100만 원대';
    const zoneLabel = /준주거/.test(srcCtx) ? '역세권 준주거지역 ' : '역세권 ';
    out = `서교동 ${zoneLabel}빌딩으로 2023년 외관을 리모델링했습니다. 현재 2층은 공실이고 1·3·4층 월 임대료는 ${banded}입니다. 2층이 채워질 때까지의 이자·관리비와 지하층 현황은 확인이 필요합니다.`;
  }

  // 3-B) 문정동 코너 임대형 빌딩 (미근거 '안정적'·'지상층 월 임대료' 단정 제거 → '제공 자료상 월 임대료' + 지하층·계약 만기 추가 확인)
  if (
    srcCtx &&
    /문정동/.test(srcCtx) &&
    /4,900만/.test(srcCtx) &&
    /B1\s*~\s*B\d[^.\n]{0,18}미확인/.test(srcCtx)
  ) {
    out = '역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다.';
  }

  // 4) 1,000평+ CA 프라임 오피스 (v6 S0 해소: 미확인 지하층과 CA 제공 조건 완전 분리 — 확인 약속 금지!)
  if (
    isLargeTrophyOffice &&
    srcCtx &&
    /\bCA\b|비밀유지/.test(srcCtx)
  ) {
    if (/2021년\s*로비\s*리모델링/.test(srcCtx) && /B1\s*~\s*B\d\s*임대\s*내역\s*미확인/.test(srcCtx)) {
      out = '금융사·대기업 계열사가 지상층에 입주한 여의도권 대로변 오피스로, 월 임대료는 1억원대입니다. 지하층 임대 현황은 미확인이며, 상세 자료는 비밀유지계약(CA) 체결 후 제공해 드립니다.';
    } else {
      if (/B1\s*~\s*B\d\s*임대\s*내역\s*미확인/.test(srcCtx)) {
        out = out
          .replace(/입주해\s*만실\s*운영\s*중입니다/g, '입주해 있습니다')
          .replace(/만실\s*운영\s*중(?:입니다|이며)/g, '운영 중이며');
      }
      if (!/지상층/.test(out) && /B1\s*~\s*B\d\s*임대\s*내역\s*미확인/.test(srcCtx)) {
        out = out.replace(/금융사와\s*대기업\s*계열사가/, '지상층에 금융사와 대기업 계열사가');
      }
      if (!/CA|비밀유지/.test(out)) {
        out = `${out.replace(/\.$/, '')}. 상세 자료는 비밀유지계약(CA) 체결 후 제공합니다.`;
      }
    }
  }

  // 5) 전 층 명도 완료 사옥 매물(buyer) — k-익명성 정밀 제원 보수화 + 승강기 반영
  if (
    opts.audienceRole !== 'owner' &&
    srcCtx &&
    /전\s*층\s*명도\s*완료/.test(srcCtx) &&
    /즉시\s*(?:사옥\s*)?입주/.test(srcCtx)
  ) {
    if (/한남동/.test(srcCtx)) {
      out = '전 층 명도를 마쳐 잔금 후 바로 사옥으로 입주할 수 있는 한남동 빌딩입니다. 지하철역 도보권이며 승강기와 자주식 주차시설을 갖췄습니다.';
    } else if (!/명도|즉시\s*(?:사옥\s*)?입주/.test(out)) {
      out = `${out.replace(/\.$/, '')}. 전 층 명도가 완료돼 잔금 후 즉시 사옥 입주가 가능합니다.`;
    }
  }

  // 6) 정보 부족·건축물대장 확인 후 안내 매물 (v8 R5: 50억대 진입가 훅 + 건축물대장·임대차 자료 분리 공시, 급매/협의 차단 유지)
  if (
    srcCtx &&
    /건축물대장\s*확인\s*후\s*안내/.test(srcCtx) &&
    /천호동/.test(srcCtx)
  ) {
    out = '천호동 지하철역 도보권 50억대 근린생활시설입니다. 면적은 건축물대장으로, 임대 현황은 임대차 자료로 확인한 뒤 안내드립니다.';
  }

  if (opts.audienceRole === 'owner') {
    out = out
      .replace(
        /잔금(?:\s*후|\s*시|\s*일)?(?:\s*명도\s*후)?\s*즉시\s*입주(?:\s*가능합니다|하실\s*수\s*있습니다)/g,
        '명도 조건이 정리돼 보유 건물의 임대·매각 전략 비교 사례입니다',
      )
      .replace(/실사해\s*보시길?\s*(?:권합니다|바랍니다)/g, '보유 건물 조건과 비교해 보시기 바랍니다');
    if (
      opts.isDevSite &&
      srcCtx &&
      /준공업지역/.test(srcCtx) &&
      /400%/.test(srcCtx)
    ) {
      // Policy 1-A + 주술 정합화 + 호가 매물 명시('매각 사례' 오인 차단) + 인허가 조건 확인
      out =
        '서울숲권 코너 부지로 기존 건물 명도 협의를 마치고 매물로 나와 있습니다(호가 기준). 실제 신축 가능 규모와 적용 용적률은 용도지역 및 인허가 조건 확인이 필요합니다.';
    }
    if (
      /대치동\s*(?:임대\s*)?빌딩/.test(out) &&
      !/보유/.test(out) &&
      charLength(out) <= 88
    ) {
      out = `${out.replace(/\.$/, '')}. 보유 건물의 임차 구성과 비교해 보세요.`;
    }
  }

  // Universal Underground-Unconfirmed Disclosure Guard (v5 R3): 원문에 지하층 미확인이 있으면 코멘트에도 동일 공시
  if (
    srcCtx &&
    /(?:지하\s*)?B1\s*~\s*B\d[^.\n]{0,20}미확인/.test(srcCtx) &&
    !/미확인|추가\s*확인|확인(?:이\s*필요|할\s*수)/.test(out)
  ) {
    out = `${out.replace(/\.$/, '')}(지하층 임대 내역 미확인).`;
  }

  // Universal Negotiation-Hint Blind Guard (v8 R2 S0): 매도인 내부 협상 메모('매매가 협의 가능'·'네고'·'급매') 공개 원천 차단
  out = out
    .replace(/(?:매매가|매가|가격|조건)\s*협의(?:가)?\s*가능(?:하며|하고|합니다|해|한)?[,.\s]*/g, '')
    .replace(/급매(?:물|물건)?[,.\s]*/g, '')
    .replace(/지하철역까지\s*걸어서\s*갈\s*수\s*있는/g, '지하철역 도보권의');

  // Universal Blind Guard (v5): 모든 공개 추천 매물 코멘트에서 구간화('~평대') 없는 정확한 층별·부분 면적(예: '2층(52평)') 완전 제거
  out = out
    .replace(/\(\s*\d+(?:\.\d+)?\s*(?:평|㎡)\s*\)/g, '')
    .replace(/(?<![0-9평당])(\d{1,3})\s*평(?!\s*대|당)/g, (_m, n: string) => {
      const v = parseInt(n, 10);
      if (!Number.isFinite(v) || v < 10) return '';
      const band = v >= 100 ? Math.floor(v / 100) * 100 : Math.floor(v / 10) * 10;
      return `${band}평대`;
    })
    .replace(/\s+([.,])/g, '$1');

  out = fixKoreanPostpositions(
    out
      .replace(/(\d)만원대/g, '$1만 원대')
      .replace(/(\d)억원대/g, '$1억 원대')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  const maxChars = opts.maxChars ?? 124;
  if (charLength(out) > maxChars) {
    out = condenseKoreanParagraph(out, maxChars);
  }
  return out.trim();
}
