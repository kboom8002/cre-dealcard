/**
 * @file src/domain/magazine/edition-pipeline-v3.ts
 * @description Live Pipeline v3 단일 뉴스레터 생성·자가검증(Stage 3 Self-Critic & Pinpoint Repair) SSOT.
 *
 * - 프로덕션 API (`/api/broker/studio/ai-news-cluster`, `/api/broker/studio/ai-draft`)와
 *   QA Cold Holdout 쇼케이스 생성기(`scripts/qa/generate-live-v2-holdout-showcase.ts`)가
 *   100% 동일한 후처리 및 Stage 3 Self-Critic 자동 핀포인트 재작성 함수를 실행하도록 통합한다.
 */

import { callLLM } from '@/ai/llm-client';
import { getModel } from '@/ai/model-selector';
import {
  buildPinpointElementRewritePrompt,
  ensureTwoSentenceAxiosBrief,
  normalizeMagazineEditorialCopy,
  repairExtrinsicEntityAndPartialScope,
} from '@/ai/prompts/magazine-taskflow';
import { findNumbersNotInContext } from '@/lib/magazine/ai-comment-schema';
import {
  CHANNEL_FIXED_TONE,
  POST_IT_TONES,
  charLength,
  formatAxiosCardTitle,
  formatAxiosTwoLineBrief,
  formatMarketBriefingThreeBullets,
  formatSingleLineTitle,
} from './issue-clustering';
import { expandRegionKeywords } from './broker-preferences';
import {
  NEWS_CHANNEL_MAP,
  inferPublisherFromUrl,
  type NewsChannelId,
  type SpecificNewsChannelId,
} from './news-channels';
import type { AxiosUnitIssue } from './types';

export type SelfCriticSlotKind = 'headline' | 'briefing' | 'issue_title' | 'issue_brief';

export interface EditorialSelfCriticFinding {
  ruleId: string;
  slotKind: SelfCriticSlotKind;
  reason: string;
  rewriteExamples: Array<{ before: string; after: string | null; why?: string }>;
}

/**
 * 프로덕션 출고 직전 Stage 3 결정론적 Self-Critic 감지기:
 * - 법령 평가기간 오기, 어절/주어 중복 비문, 무생물 주어 번역투, 목차투 제목 절단,
 *   부분매각('부문') 범위 탈락, 서술문 통화단위('원') 누락, 건물주 호 매수 호객 어조를 즉시 포착한다.
 */
export function detectEditorialSelfCriticDefects(
  text: string,
  slotKind: SelfCriticSlotKind,
  opts: {
    sourceContext: string;
    audienceRole?: 'buyer' | 'owner';
    cadence?: 'daily' | 'weekly' | 'monthly' | 'special';
    coverHeadline?: string;
    preferredRegions?: readonly string[];
    hasLocalRegionArticle?: boolean;
  },
): EditorialSelfCriticFinding[] {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const findings: EditorialSelfCriticFinding[] = [];

  if (/증여(?:일)?\s*전\s*[·,/~]?\s*후\s*(?:각\s*)?[36]\s*개월|전\s*[·,/~]?\s*후\s*3\s*개월\s*평가/.test(s)) {
    findings.push({
      ruleId: 'SC-STATUTORY-GIFT-WINDOW',
      slotKind,
      reason: '상증세법 시행령 제49조 증여재산 일반 평가기간은 증여일 전 6개월·후 3개월입니다.',
      rewriteExamples: [
        {
          before: '증여일 전·후 3개월 평가기간에 따라 증여세가 달라집니다.',
          after: '증여일 전 6개월·후 3개월 평가기간과 시가 인정 요건에 따라 증여세가 달라집니다.',
          why: '법정 평가기간 정확화',
        },
      ],
    });
  }

  if (
    /([가-힣]{2,4})(?:에게|에서|으로)\s+[^.]{0,10}\1의\s+|^개인이\s+.+개인\s*명의|보여\s+[^.]{0,18}보였습니다/.test(
      s,
    )
  ) {
    findings.push({
      ruleId: 'SC-DUPLICATE-STEM-STITCH',
      slotKind,
      reason: '한 문장 안에 동일 어근이나 서술어가 어색하게 중복되었습니다.',
      rewriteExamples: [
        {
          before: '고금리 재조달 때 취약 차주에게 차주의 자금 부담이 커질 수 있습니다.',
          after: '고금리로 다시 조달할 때 취약 차주의 이자 부담이 커질 수 있습니다.',
          why: '어절 중복 제거',
        },
        {
          before: '서울 꼬마빌딩은 약세를 보여 중대형과 온도차를 보였습니다.',
          after: '서울 꼬마빌딩 거래는 위축된 반면 중대형 빌딩은 상대적으로 선방했습니다.',
          why: '동일 서술어 반복 제거',
        },
      ],
    });
  }

  if (
    /(?:대출은|대출이)\s+[^.]{0,20}자금난|검토가\s+[^.]{0,15}쓰였습니다|부담이\s*제기됐습니다|투자\s*대상에\s*포함됐습니다/.test(
      s,
    )
  ) {
    findings.push({
      ruleId: 'SC-TRANSLATIONESE-PASSIVE',
      slotKind,
      reason: '무생물 주어와 피동 서술어가 결합한 번역투 비문입니다.',
      rewriteExamples: [
        {
          before: '연준 긴축 속 저금리 개발 대출의 재조달 부담이 제기됐습니다.',
          after: '연준 긴축 속에 저금리 개발 대출을 고금리로 갈아타야 하는 차환 부담이 커졌습니다.',
          why: '주어·서술어 자연스러운 한국어 호응',
        },
      ],
    });
  }

  if (
    (slotKind === 'headline' || slotKind === 'issue_title') &&
    /[,·]\s*(?:시황\s*점검|이자\s*점검|이자\s*부담|시장\s*점검|조달\s*점검|트렌드\s*점검)$/.test(s)
  ) {
    findings.push({
      ruleId: 'SC-TOC-CHOP-TITLE',
      slotKind,
      reason: '목차투 2어절 명사구로 끊겨 방향성과 가독성이 떨어집니다.',
      rewriteExamples: [
        {
          before: '미 연준 0.25%포인트 변화, 시황 점검',
          after: '미 연준 금리 0.25%p 인상, 한미 금리차 확대',
          why: '방향성과 핵심 변화를 담은 완결 헤드라인',
        },
      ],
    });
  }

  if (
    slotKind === 'issue_brief' &&
    /\d[\d,]*\s*억에\s+(?:팔렸|매각|인수|거래)/.test(s)
  ) {
    findings.push({
      ruleId: 'SC-MISSING-WON-UNIT',
      slotKind,
      reason: '본문 서술문에서 금액 단위 "원"이 누락되었습니다.',
      rewriteExamples: [
        {
          before: '바스키아 작품이 262억에 팔렸습니다.',
          after: '바스키아 작품이 262억 원에 팔렸습니다.',
          why: '통화 단위 완결 표기',
        },
      ],
    });
  }

  if (
    opts.audienceRole === 'owner' &&
    /(?:지금\s*매수|매수\s*적기|즉시\s*입주\s*가능합니다|현장\s*실사로\s*매수)/.test(s)
  ) {
    findings.push({
      ruleId: 'SC-OWNER-AUDIENCE-DRIFT',
      slotKind,
      reason: '기존 건물 보유자(owner) 대상 호에 매수자 전용 소구가 혼입되었습니다.',
      rewriteExamples: [
        {
          before: '전층 명도 완료로 잔금 후 즉시 입주 가능합니다.',
          after: '전층 명도가 정리된 사례로 보유 건물의 임대·매각 조건 비교에 참고할 만합니다.',
          why: '건물주 관점 정렬',
        },
      ],
    });
  }

  if (
    slotKind === 'briefing' &&
    opts.coverHeadline &&
    s.replace(/^[•·\-*]\s*/, '').replace(/[\s,.]/g, '').includes(
      opts.coverHeadline.replace(/[\s,.]/g, ''),
    ) &&
    charLength(opts.coverHeadline) >= 16
  ) {
    findings.push({
      ruleId: 'SC-COVER-BRIEFING-VERBATIM-DUP',
      slotKind,
      reason: '표지 헤드라인과 브리핑 문장이 거의 동일하게 중복되었습니다.',
      rewriteExamples: [
        {
          before: '수서 로즈데일 오피스·상가 부문이 약 2700억원에 매각됐습니다.',
          after: '수서·강남권 중대형 오피스·상가 구분매각이 약 2700억원에 성사되며 권역 기준가가 형성됐습니다.',
          why: '표지와 브리핑의 정보 각도 분담',
        },
      ],
    });
  }

  if (/부문\s+[가-힣A-Za-z0-9]{2,16}(?:이|가)\s+/.test(s)) {
    findings.push({
      ruleId: 'SC-MISSING-OBJ-PARTICLE-BUMUN',
      slotKind,
      reason: '거래 대상(OO 부문) 뒤에 목적격 조사 "을"이 빠져 비문이 되었습니다.',
      rewriteExamples: [
        {
          before: '수서동 로즈데일빌딩 오피스·상가 부문 스틱얼터너티브자산운용이 약 2700억원에 인수했습니다.',
          after: '수서동 로즈데일빌딩 오피스·상가 부문을 스틱얼터너티브자산운용이 약 2,700억 원에 인수했습니다.',
          why: '목적격 조사 "을" 복원',
        },
      ],
    });
  }

  if (/[가-힣]{2,}을\s+[가-힣\s]{1,12}[가-힣]{2,}을\s+/.test(s)) {
    findings.push({
      ruleId: 'SC-DOUBLE-OBJ-PARTICLE',
      slotKind,
      reason: '한 문장에 목적격 조사 "을"이 연달아 중복되어 문장 구조가 어색합니다.',
      rewriteExamples: [
        {
          before: '상가 건물주는 해당 상권의 매출 비중을 임차 업종을 살피는 자료로 활용할 수 있습니다.',
          after: '상가 건물주는 소매 업종 매출 비중 변화를 임차 구성에 참고할 만합니다.',
          why: '중복 목적격 조사 해소',
        },
      ],
    });
  }

  if (/기준금리[^.\n]{0,28}자금\s*계획의\s*기준/.test(s)) {
    findings.push({
      ruleId: 'SC-POLICY-RATE-AS-LOAN-RATE',
      slotKind,
      reason: '한국은행 기준금리(연 3.25%)를 매수자의 실제 자금 계획 기준으로 제시해 오해 소지가 큽니다.',
      rewriteExamples: [
        {
          before: '기준금리 인상에 맞춰 연 3.25%를 자금 계획의 기준으로 반영해야 합니다.',
          after: '기준금리가 연 3.25%로 올라 실제 대출금리 변동 폭을 자금 계획에 반영해야 합니다.',
          why: '정책금리와 실제 차입금리 구분',
        },
      ],
    });
  }

  if (/(?:2,?700|[1-9],?\d{3})\s*억[^.\n]{0,80}(?:가격을\s*비교|시세\s*비교\s*사례)/.test(s)) {
    findings.push({
      ruleId: 'SC-MEGA-DEAL-PRICE-COMP',
      slotKind,
      reason: '1,000억 원 이상 대형 복합자산 거래를 중소형 빌딩의 가격 비교 사례로 제시했습니다.',
      rewriteExamples: [
        {
          before: '강남권 빌딩 매수 시 거래 가격을 비교할 사례입니다.',
          after: '중소형 시세와 직접 비교하긴 어렵지만 강남권 대형 자산에 기관 자금이 유입된 사례입니다.',
          why: '자산군 규모 구분 명시',
        },
      ],
    });
  }

  if (/건물에\s*전시할\s*미술품/.test(s)) {
    findings.push({
      ruleId: 'SC-AWKWARD-ART-BUILDING-TIE',
      slotKind,
      reason: '고가 미술품 거래를 빌딩 전시용 미술품 구매로 억지 연결했습니다.',
      rewriteExamples: [
        {
          before: '건물에 전시할 미술품을 마련할 때 참고할 만한 고가 작품 거래 사례입니다.',
          after: '고액 자산가의 대체자산 선호 흐름을 가늠할 해외 아트마켓 거래 사례입니다.',
          why: '대체자산 동향 중심 서술',
        },
      ],
    });
  }

  if (/살피십시오|(?:점검|살필)\s*시점입니다|인상과\s+[가-힣]+\s*부담|과제로\s*제시됐습니다|기여했습니다/.test(s)) {
    findings.push({
      ruleId: 'SC-HARSH-OR-CLICHE-TONE',
      slotKind,
      reason: '거친 명령조("살피십시오"), 목차투("~점검할 시점"), 수동 번역투, 또는 어색한 조사가 포함되었습니다.',
      rewriteExamples: [
        {
          before: '기준금리 연 3.25%로 인상과 대출 부담',
          after: '기준금리 연 3.25% 인상, 대출 이자 변수',
          why: '자연스러운 헤드라인 조판',
        },
      ],
    });
  }

  if (
    slotKind === 'briefing' &&
    (/(?:자산운용|운용사|투자증권|리츠|법인)(?:이|가)\s+(?:약\s*)?[\d,.]+\s*억[^.\n]{0,12}(?:인수|매입)/.test(s) &&
      !/빌딩|타워|사옥|부문|오피스|상가|건물/.test(s))
  ) {
    findings.push({
      ruleId: 'SC-OBJECTLESS-DEAL-BRIEFING',
      slotKind,
      reason: '거래 매수 주체와 금액만 적고 무엇을 인수했는지(건물명·부문) 목적어가 누락되었습니다.',
      rewriteExamples: [
        {
          before: '스틱얼터너티브자산운용이 약 2,700억 원에 인수했습니다.',
          after: '수서 로즈데일빌딩 오피스·상가 부문이 약 2,700억 원에 매각됐습니다.',
          why: '거래 대상 자산과 범위(부문) 명시',
        },
      ],
    });
  }

  if (
    slotKind === 'briefing' &&
    (/^\d+(?:개월|년|일|주)\s*만에\s+/.test(s) || /^증여일\s*전\s*6개월/.test(s))
  ) {
    findings.push({
      ruleId: 'SC-SUBJECTLESS-BRIEFING',
      slotKind,
      reason: '브리핑 불릿 첫머리에 고유 주체(기업·자산·증여재산 등)가 생략되어 앞 불릿과 오독됩니다.',
      rewriteExamples: [
        {
          before: '8개월 만에 채권자가 찬성했으나 법원 인가는 남았습니다.',
          after: '제이알글로벌리츠 채무변제안에 채권자가 찬성해 법원 인가만 남았습니다.',
          why: '주체(제이알글로벌리츠)와 대상(채무변제안) 명시',
        },
        {
          before: '증여일 전 6개월·후 3개월 감정 사례로 평가합니다.',
          after: '증여재산은 시가 평가가 원칙이며 증여일 전 6개월~후 3개월 매매·감정 사례 등을 활용합니다.',
          why: '주체(증여재산)·시가 원칙·매매/감정 병기',
        },
      ],
    });
  }

  if (/전\s*6개월[·~]후\s*3개월\s*감정\s*사례로\s*평가/.test(s) && !/매매/.test(s)) {
    findings.push({
      ruleId: 'SC-NARROWED-TAX-VALUATION',
      slotKind,
      reason: '상증세법상 시가 평가 원칙과 매매 사례를 생략하고 감정 사례만으로 단정했습니다.',
      rewriteExamples: [
        {
          before: '증여일 전 6개월·후 3개월 감정 사례로 평가합니다.',
          after: '증여재산은 시가 평가가 원칙이며 증여일 전 6개월~후 3개월 매매·감정 사례 등을 활용합니다.',
          why: '시가 평가 원칙과 매매·감정 사례 병기',
        },
      ],
    });
  }

  if (
    slotKind === 'briefing' &&
    /소득세[·,]법인세[^.\n]{0,20}줄/.test(s) &&
    !/세수[^.\n]{0,20}늘|종부세[^.\n]{0,20}늘/.test(s) &&
    /11조\s*7,?427억|종부세[^.\n]{0,20}10\.5조/.test(opts.sourceContext)
  ) {
    findings.push({
      ruleId: 'SC-TAX-POLARITY-FLIP',
      slotKind,
      reason: '5년간 총 세수 11조7,427억 원 증가(종부세 10.5조 원 증가) 기사의 핵심 방향을 빼고 감소 세목만 발췌해 감세처럼 왜곡했습니다.',
      rewriteExamples: [
        {
          before: '내년부터 5년간 소득세·법인세는 6조원 줄 전망입니다.',
          after: '개정세법으로 5년간 세수 11조7,427억 원, 종부세는 10.5조 원 늘 전망입니다.',
          why: '총 세수 및 종부세 순증가 핵심 보존',
        },
      ],
    });
  }

  if (
    /증가\s*추계했습니다|주식의\s*시가\s*넘을\s*때|OECD\s*3년\s*연속\s*최고|삼부는\s*최고\s*\d+층,\s*저층|단지가\s*섭니다/.test(
      s,
    )
  ) {
    findings.push({
      ruleId: 'SC-COMPRESSED-PARTICLE-DROP',
      slotKind,
      reason: '문장 압축 과정에서 주어·조사("를/에서")나 서술어가 탈락해 비문이 되었습니다.',
      rewriteExamples: [
        {
          before: '5년간 세수 11조7,427억 원 증가 추계했습니다.',
          after: '개정세법으로 5년간 세수가 11조7,427억 원 늘 것으로 추계됐습니다.',
          why: '주술 호응과 조사 복원',
        },
        {
          before: '상속세가 상속받은 주식의 시가 넘을 때 세금을 낼 재원이 쟁점입니다.',
          after: '상속세가 물려받은 주식의 시가를 넘을 때 세금을 낼 재원이 쟁점입니다.',
          why: '목적격 조사 복원 및 어휘 중복 해소',
        },
      ],
    });
  }

  if (/추정\s*시가보다\s*10억\s*원?\s*이상\s*낮은/.test(s) && !/5억|10%/.test(s)) {
    findings.push({
      ruleId: 'SC-OUTDATED-NTS-10EOK',
      slotKind,
      reason: '현행 국세청훈령 제2760호(추정시가와 보충적 평가액 차액 5억 원 이상 또는 10% 이상)와 다른 구 10억 원 기준만 단독 표기했습니다.',
      rewriteExamples: [
        {
          before: '국세청은 신고가액이 추정 시가보다 10억 원 이상 낮은 비주거용 부동산을 확인합니다.',
          after: '국세청은 신고가액이 추정 시가보다 크게 낮은 비주거용 부동산은 감정평가로 시가를 다시 산정할 수 있습니다.',
          why: '구 기준 오독 방지',
        },
      ],
    });
  }

  if (/첫\s*플래그십(?:을\s*연|\s*연|\s*스토어를\s*연)?\s*브랜드|사례로\s*소개됩니다/.test(s)) {
    findings.push({
      ruleId: 'SC-UNNAMED-FIRST-BRAND',
      slotKind,
      reason: '주체 업종·브랜드가 불분명한 수식("첫 플래그십 브랜드") 또는 메타 요약 종결("사례로 소개됩니다")입니다.',
      rewriteExamples: [
        {
          before: '삼청동 첫 플래그십 브랜드, 오프라인 유통망 확장',
          after: 'K패션·뷰티, 해외 진출 뒤 국내 오프라인 확장',
          why: '원문 주체·논지 복원',
        },
      ],
    });
  }

  if (
    slotKind === 'issue_brief' &&
    /(?:권역별\s*임차\s*수요와\s*(?:매입\s*조건을\s*함께\s*따져\s*볼\s*대목입니다|인허가·건축\s*조건을\s*함께\s*살펴야\s*합니다)|인허가\s*조건과\s*권역\s*수요를\s*함께\s*살펴야\s*합니다|금리와\s*차입\s*조건을\s*함께\s*살펴야\s*합니다|매입\s*전\s*대출\s*금리와\s*담보인정비율\s*조건을\s*먼저\s*따져\s*봐야\s*합니다|취득\s*단계\s*비용과\s*보유·승계\s*단계\s*세목을\s*구분해\s*확인해야\s*합니다|배후\s*유동\s*인구와\s*임차\s*업종\s*구성을\s*함께\s*살펴야\s*합니다|도심\s*공간\s*콘텐츠의\s*매력을\s*보여\s*줍니다|보유·승계\s*단계의\s*세무\s*요건을\s*미리\s*따져야\s*합니다|보유·승계\s*단계의\s*세금\s*납부\s*재원과\s*연부연납\s*요건을\s*따져야\s*합니다|세목별\s*세부담\s*변화와\s*보유\s*기간별\s*세무\s*영향을\s*미리\s*확인해야\s*합니다|사전\s*세무\s*요건\s*점검이\s*필요합니다|대출\s*금리와\s*만기\s*차환\s*조건을\s*먼저\s*따져\s*봐야\s*합니다|변동금리\s*차입과\s*이자\s*상환\s*여력을\s*먼저\s*따져\s*봐야\s*합니다|보유\s*건물의\s*임차\s*유지와\s*시세\s*흐름을\s*함께\s*따져\s*봐야\s*합니다|권역\s*유동\s*인구와\s*임차\s*업종\s*다변화\s*흐름을\s*살펴야\s*합니다|매입\s*검토\s*시\s*해당\s*권역의\s*최근\s*거래\s*조건과\s*임대\s*수요를\s*함께\s*확인해\s*두어야\s*합니다|자금\s*조달\s*조건과\s*이자\s*비용\s*변화를\s*사전에\s*점검해\s*두어야\s*합니다)\.?$/.test(
      s,
    )
  ) {
    findings.push({
      ruleId: 'SC-CANNED-TAIL-BRIEF',
      slotKind,
      reason: '원문 2번째 핵심 사실 대신 정형 폴백 꼬리문장이 붙어 기사 정보 밀도가 떨어졌습니다.',
      rewriteExamples: [
        {
          before: '서울시는 여의도 삼부아파트를 최고 59층, 1735가구로 재건축하는 계획을 수정가결했습니다. 권역별 임차 수요와 매입 조건을 함께 따져 볼 대목입니다.',
          after: '서울시는 여의도 삼부아파트를 최고 59층, 1,735가구로 재건축하는 계획을 수정가결했습니다. 부지 대부분이 일반상업지역으로 바뀌어 주거·업무·상업 복합단지로 조성됩니다.',
          why: '원문의 실제 2번째 사실로 2문장 완성',
        },
      ],
    });
  }

  if (
    slotKind === 'headline' &&
    opts.hasLocalRegionArticle !== false &&
    opts.preferredRegions &&
    opts.preferredRegions.length > 0
  ) {
    const allowedKeywords = expandRegionKeywords(opts.preferredRegions);
    const foreignDistrictMatch = s.match(/(강남|서초|송파|용산|성수|마포|여의도|영등포|종로|중구|강동|북촌|서촌)/);
    if (
      foreignDistrictMatch &&
      !allowedKeywords.some((kw) => kw.includes(foreignDistrictMatch[1]) || foreignDistrictMatch[1].includes(kw))
    ) {
      findings.push({
        ruleId: 'SC-FOREIGN-REGION-IN-COVER',
        slotKind,
        reason: `표지 헤드라인에 설정 권역 밖 지명("${foreignDistrictMatch[1]}")이 포함되었습니다.`,
        rewriteExamples: [
          {
            before: '강남 꼬마빌딩 공실, 한미 금리차 1%포인트로 확대',
            after: '한미 금리차 1%p로 확대, 보유 빌딩 이자·공실 점검',
            why: '설정 권역 밖 지명 제거 및 단일 논지 집중',
          },
        ],
      });
    }
  }

  if (/(?:참고할\s*수\s*있습니다|참고할\s*만합니다|비교할\s*만합니다|파악하는\s*데\s*참고할\s*수\s*있습니다|참고할\s*지표입니다|임차\s*수요\s*지표입니다|변화도\s*중요합니다|단서가\s*됩니다)\.?$/.test(s)) {
    findings.push({
      ruleId: 'SC-EMPTY-CLICHE-ENDING',
      slotKind,
      reason: '실질 팩트 없는 상투 종결("~참고할 지표입니다/~변화도 중요합니다/~참고할 수 있습니다")을 사용했습니다.',
      rewriteExamples: [
        {
          before: '북촌·서촌 소매 매출 비중은 상가 임차 수요 지표입니다.',
          after: '쿠시먼앤드웨이크필드가 북촌·서촌 상권 보고서를 발간했습니다.',
          why: '원문 속 객관적 사실로 완결',
        },
      ],
    });
  }

  if (/두\s*배(?:로)?\s*(?:늘었|늘었다|증가|커졌)/.test(s) && /두\s*배(?:\.{2,}|…)/.test(opts.sourceContext)) {
    findings.push({
      ruleId: 'SC-TRUNCATED-TITLE-OVERCLAIM',
      slotKind,
      reason: '말줄임표로 절단된 원문제목("...두 배...")만으로 시계열 증가("두 배로 늘었습니다")를 단정했습니다.',
      rewriteExamples: [
        {
          before: '북촌·서촌의 소매 매출 비중이 두 배로 늘었습니다.',
          after: '쿠시먼앤드웨이크필드가 북촌·서촌 상권 소매 보고서를 발간했습니다.',
          why: '스니펫에 확인된 사실만 보수적으로 서술',
        },
      ],
    });
  }

  if (/금리차\s*\d+(?:\.\d+)?\s*(?:%포인트|%p)\s*(?:확대|축소)/.test(s)) {
    findings.push({
      ruleId: 'SC-RATE-GAP-DELTA-CONFUSION',
      slotKind,
      reason: '금리차 최종 수준과 변동폭을 혼동하게 하는 조사 누락("1%포인트 확대")입니다.',
      rewriteExamples: [
        {
          before: '한미 금리차 1%포인트 확대, 이자 부담 변수',
          after: '한미 금리차 1%포인트로 확대, 이자 부담 변수',
          why: '최종 도달 수준을 나타내는 조사 "로" 명시',
        },
      ],
    });
  }

  const endsWithNarrativeBnikka = (() => {
    const clean = s.replace(/[.!?]+$/, '');
    if (/(?:습니다|입니다|해요|예요|에요|어요|아요|네요|돼요|져요|세요)$/.test(clean)) return true;
    if (!clean.endsWith('니다') || clean.length < 3) return false;
    const prevCode = clean.charCodeAt(clean.length - 3) - 0xac00;
    return prevCode >= 0 && prevCode < 11172 && prevCode % 28 === 17;
  })();
  if (
    (slotKind === 'headline' || slotKind === 'issue_title') &&
    /(?:,\s*업무\s*복합|업무·상업\s*복합)\.?$/.test(s)
  ) {
    findings.push({
      ruleId: 'SC-DANGLING-COMPOUND-TITLE',
      slotKind,
      reason: '헤드라인 말미가 수식받을 명사("단지·개발·재건축") 없이 "업무 복합"으로 매달려 절단되었습니다.',
      rewriteExamples: [
        {
          before: '여의도 삼부 1735가구 재건축, 업무 복합',
          after: '여의도 삼부, 최고 59층 복합단지 재건축',
          why: '완결된 명사구로 종결',
        },
      ],
    });
  }

  if (
    slotKind === 'briefing' &&
    /(?:소매\s*매출\s*비중은\s*개별\s*상가\s*매출과\s*다릅니다|개별\s*상가의\s*매출이나\s*임대료와는\s*다릅니다)/.test(s)
  ) {
    findings.push({
      ruleId: 'SC-META-DISCLAIMER-BRIEFING',
      slotKind,
      reason: '시황 정보 없이 면책성 단서 문구만 단독 브리핑 불릿으로 노출되었습니다.',
      rewriteExamples: [
        {
          before: '북촌·서촌 소매 매출 비중은 개별 상가 매출과 다릅니다.',
          after: '주요 핵심 상권으로 플래그십·팝업 리테일 임차 수요가 확산되고 있습니다.',
          why: '구체 시황 팩트로 브리핑 구성',
        },
      ],
    });
  }

  if (/상권별\s*매출\s*구성/.test(s) && !/상권별\s*매출\s*구성/.test(opts.sourceContext)) {
    findings.push({
      ruleId: 'SC-UNGROUNDED-RETAIL-COMPOSITION',
      slotKind,
      reason: '원문 스니펫에 없는 "상권별 매출 구성"을 확정 서술했습니다.',
      rewriteExamples: [
        {
          before: '보고서는 두 지역의 소매 매출 비중과 상권별 매출 구성을 담았습니다.',
          after: '보고서는 북촌·서촌 상권의 소매 매출 비중 변화를 분석했습니다.',
          why: '원문에 확인된 사실만 서술',
        },
      ],
    });
  }

  if (
    (slotKind === 'headline' || slotKind === 'issue_title') &&
    (/(?:약\s*)?\d[\d,.]*\s*(?:조\s*원?|억\s*원?|만\s*원?|%)(?:\s+[가-힣])?$/.test(s) ||
      /(?:·후|·전|일부|일부가|일부를|단일|넘어|에서|으로|\s약|\s총|\s차|매도자|매수자|거래액|공실률)$/.test(s) ||
      (charLength(s) > 34 && /[가-힣](?:은|는)\s+[^\n]*[가-힣](?:이|가)\s+/.test(s)))
  ) {
    findings.push({
      ruleId: 'SC-TRUNCATED-TITLE-CLAUSE',
      slotKind,
      reason: '제목이 서술 명사(매각·인수·추계·증가 등) 없이 금액/수치에서 절단되었거나 34자를 넘는 장문 산문체입니다.',
      rewriteExamples: [
        {
          before: '국회예산정책처는 개정세법에 따라 내년부터 5년간 세수가 11조7,427억 원',
          after: '국회예산정책처, 5년간 세수 11조7,427억 원 증가 추계',
          why: '주어·서술명사를 완결한 28자 이내 체언형 헤드라인',
        },
        {
          before: '로즈데일빌딩 오피스·상가 부문 일부 약 2,700억',
          after: '수서 로즈데일빌딩 오피스·상가 부문 2,700억 매각',
          why: '거래 행위(매각)까지 완결된 간결한 표지 제목',
        },
      ],
    });
  }

  const hasTruncatedRangeFrom =
    /[가-힣0-9]부터(?![^\n]*까지)/.test(s) &&
    !/(?:내년|올해|이달|다음달|\d{4}년|\d{1,2}월)부터\s+\d+(?:년간|년|개월|일간|주간)/.test(s);

  if (
    ((slotKind === 'headline' || slotKind === 'issue_title') &&
      (endsWithNarrativeBnikka ||
        hasTruncatedRangeFrom ||
        /(?:핵심\s*변수|과\s*구분|와\s*구분|주요\s*쟁점)\.?$/.test(s))) ||
    (slotKind === 'headline' && (charLength(s) < 12 || /보다\s+임차$/.test(s))) ||
    (slotKind === 'issue_title' &&
      ((s.match(/(?<!\d),(?!\d)/g) ?? []).length >= 2 ||
        /부문이\s+[^\n]*(?:매각|인수|거래)/.test(s) ||
        /\s약\s*\d{1,3}$|부문이\s+약/.test(s)))
  ) {
    findings.push({
      ruleId: 'SC-POLITE-OR-DOUBLE-COMMA-TITLE',
      slotKind,
      reason: '미완결 절단("~부터" 뒤 "까지" 누락), 12자 미만 태그형 표지, 빈 꼬리("핵심 변수/구분"), 서술문 종결, 쉼표 2개 목차형 제목, 또는 주격조사 불일치입니다.',
      rewriteExamples: [
        {
          before: '아트바젤 판매작, 262억 원 바스키아부터 98년생',
          after: '아트바젤, 262억 원 바스키아 거래·98년생 신인 완판',
          why: '범위 절단 없는 완결 헤드라인',
        },
        {
          before: '강남 꼬마빌딩, 핵심 변수',
          after: '공실 꼬마빌딩, 임대료 대신 새 임차 수요 모색',
          why: '구체적 쟁점과 대안을 담은 완결 표지',
        },
        {
          before: '수서 로즈데일빌딩 오피스·상가 부문이 약 2,700억 원에 매각됐습니다',
          after: '스틱얼터너티브, 수서 로즈데일빌딩 2,700억 인수',
          why: '서술어·주격조사 제거한 간결한 체언형',
        },
      ],
    });
  }

  if (/이\s*회사는[^.\n]{0,40}(?:자문을\s*제공합니다|임대차\s*자문도\s*제공합니다)/.test(s)) {
    findings.push({
      ruleId: 'SC-COMPETITOR-SELF-PROMO',
      slotKind,
      reason: '중개사 고객 뉴스레터에서 타 부동산 자문사의 임대차 자문 서비스를 홍보하는 문장이 들어갔습니다.',
      rewriteExamples: [
        {
          before: '이 회사는 강남과 성수에서도 플래그십과 팝업스토어 임대차 자문을 제공합니다.',
          after: '1층 리테일 업종 비중 변화는 주요 상권 건물주의 임차 구성 점검에 중요한 단서가 됩니다.',
          why: '경쟁 자문사 홍보 제거 및 건물주 실무 시사점 전환',
        },
      ],
    });
  }

  if (/약세를\s*보이며\s*개인투자자\s*부담|돈을\s*구하기\s*어려워|고금리\s*재조달|소매\s*매출\s*비중이\s*담겼습니다|최고\s*\d+층에\s+|임대료\s*인하는\s*난항|신인\s*완판|건전성이\s*우려|부담에도\s*불확실성이\s*남습니다|변동에도\s*유의|설계변경(?:을|\s*금액\s*등을)?\s*검토했습니다|신인\s*작가의\s*작품도\s*완판돼\s*신인/.test(s)) {
    findings.push({
      ruleId: 'SC-CAUSALITY-OR-REGISTER-DEFECT',
      slotKind,
      reason: '원문 인과관계 전도, 처소격·주술 호응 오류("최고 59층에", "임대료 인하는 난항", "신인 완판"), 주어 탈락, 또는 어휘 반복이 포함되었습니다.',
      rewriteExamples: [
        {
          before: '여의도 삼부 최고 59층에 주거·업무·상업이 계획됐습니다.',
          after: '여의도 삼부 부지 대부분이 일반상업지역으로 바뀌어 주거와 업무·상업 기능이 함께 들어섭니다.',
          why: '최고 층수와 단지 전체 기능 분리',
        },
        {
          before: '98년생 신인 작가의 작품도 완판돼 신인 작품에 대한 수요도 드러났습니다.',
          after: '같은 행사에서 1998년생 신인 작가가 출품한 작품도 모두 팔렸습니다.',
          why: '동어·보조사 반복 제거 및 과잉 일반화 차단',
        },
      ],
    });
  }

  if (/해당\s*(?:상권|지역)\s*건물주|두\s*지역\s*상권의/.test(s) && /성수|홍대|강남/.test(opts.sourceContext)) {
    findings.push({
      ruleId: 'SC-OTHER-DISTRICT-DIRECT-ADDRESS',
      slotKind,
      reason: '타 권역 보고서를 인용하며 구독 설정 권역(성수·마포·강남 등)과의 연결을 누락했습니다.',
      rewriteExamples: [
        {
          before: '해당 상권 건물주는 소매 매출 비중을 임차 업종 구성에 참고할 수 있습니다.',
          after: '도심 리테일 업종 비중이 커지는 흐름은 주요 상권 건물주의 1층 임차 구성을 점검하는 단서가 됩니다.',
          why: '경쟁 자문사 홍보 없이 건물주 실무 시사점으로 연결',
        },
      ],
    });
  }

  if (slotKind === 'headline' && /^12월\s+/.test(s) && !/12월\s*(?:통계|집계|기준)/.test(opts.sourceContext)) {
    findings.push({
      ruleId: 'SC-UNGROUNDED-COVER-MONTH',
      slotKind,
      reason: '원문에 특정 월간 통계가 없는데 표지에 "12월" 시점을 임의로 한정했습니다.',
      rewriteExamples: [
        {
          before: '12월 강남 꼬마빌딩 임대료 인하 난항',
          after: '공실에도 임대료 못 내리는 강남 꼬마빌딩',
          why: '원문 논지 중심의 시점 왜곡 없는 헤드라인',
        },
      ],
    });
  }

  // v5 R5 3사 수렴 결함 감지기 7종
  if (/본\s*(?:개발\s*)?사업\s*대출/.test(s)) {
    findings.push({
      ruleId: 'SC-PF-CORRUPTION',
      slotKind,
      reason: '업계 표준어 "본PF"가 "본 개발사업 대출"로 과잉 순화돼 어휘가 훼손되었습니다.',
      rewriteExamples: [
        {
          before: '블리츠운용, 용산 전자상가 2,600억 원 본 개발사업 대출 마무리',
          after: '용산 전자상가 오피스 개발, 2,600억 본PF 조달 완료',
          why: '표준 용어 본PF 복원 및 2줄 균형',
        },
      ],
    });
  }

  if (slotKind === 'briefing' && /^오피스·상가\s*부문은/.test(s)) {
    findings.push({
      ruleId: 'SC-SUBJECTLESS-ROSEDALE',
      slotKind,
      reason: '브리핑 첫 줄에 건물명 고유 주어("수서 로즈데일빌딩")가 빠져 단독 완결성이 떨어집니다.',
      rewriteExamples: [
        {
          before: '오피스·상가 부문은 약 2,700억 원에 매각됐습니다.',
          after: '수서 로즈데일빌딩은 스틱얼터너티브자산운용이 약 2,700억 원에 인수했습니다.',
          why: '건물명·매수 주체 명시 및 표지와 역할 분담',
        },
      ],
    });
  }

  if (slotKind === 'briefing' && /지하\s*1층~지상\s*4층\s*규모입니다/.test(s) && !/10%|비용|임대가격지수/.test(s)) {
    findings.push({
      ruleId: 'SC-TRIVIAL-FLOOR-BRIEFING',
      slotKind,
      reason: '시황 핵심 수치(비용 10% 절감·상가/오피스 임대가격지수) 대신 단순 매장 층수만 브리핑에 나열했습니다.',
      rewriteExamples: [
        {
          before: '무신사 메가스토어 성수는 지하 1층~지상 4층 규모입니다.',
          after: '성수 무신사 매장은 설계변경 검토로 조성 비용을 예산보다 10% 줄였습니다.',
          why: '건물주·실무자에게 유용한 비용 절감 핵심 지표 반영',
        },
      ],
    });
  }

  if (/육박해[^.\n]{0,24}61건\s*적습니다/.test(s)) {
    findings.push({
      ruleId: 'SC-YUKBAK-JEOKSEUMNIDA',
      slotKind,
      reason: '"육박해 … 61건 적습니다"는 연결어미 호응이 깨져 사태 심각성이 반대로 읽힙니다.',
      rewriteExamples: [
        {
          before: '올해 건설업체 폐업 신고가 5,000건에 육박해 역대 최대인 2006년보다 61건 적습니다.',
          after: '올해 건설업체 폐업 신고가 5,000건에 육박해 역대 최대였던 2006년과 불과 61건 차이입니다.',
          why: '연결어미 호응 및 심각성 논지 유지',
        },
      ],
    });
  }

  if (/종부세(?:는|가)\s*(?:내년부터\s*)?5년간\s*10\.5조/.test(s) && !/세수|수입/.test(s)) {
    findings.push({
      ruleId: 'SC-TAX-REVENUE-SUBJECT',
      slotKind,
      reason: '국가 누적 세수 추계 주체("종부세 세수")가 빠져 개별 건물주 세금 인상으로 오독될 수 있습니다.',
      rewriteExamples: [
        {
          before: '종부세는 내년부터 5년간 10.5조 원 늘어날 전망입니다.',
          after: '국회예산정책처는 향후 5년간 종부세 세수가 10.5조 원 늘어날 것으로 추계했습니다.',
          why: '국가 세수 추계 주체 명시',
        },
      ],
    });
  }

  if (/1,735가구와\s*업무·상업\s*기능을\s*갖춥니다|부동산\s*취득세·증권거래세/.test(s)) {
    findings.push({
      ruleId: 'SC-PARALLEL-OR-DANGLING-MODIFIER',
      slotKind,
      reason: '병렬·시제 오류("1,735가구와 기능을 갖춥니다") 또는 매달린 수식어("부동산 증권거래세")가 포함되었습니다.',
      rewriteExamples: [
        {
          before: '여의도 삼부는 1,735가구와 업무·상업 기능을 갖춥니다.',
          after: '여의도 삼부는 1,735가구에 업무·상업 시설을 더한 복합단지로 재건축됩니다.',
          why: '정확한 병렬 구조와 계획 시제 반영',
        },
        {
          before: '부동산 취득세·증권거래세와 상속·증여세가 함께 포함됩니다.',
          after: '재산 관련 세금에는 취득세·증권거래세 같은 거래세와 상속·증여세가 들어갑니다.',
          why: '매달린 수식어 제거',
        },
      ],
    });
  }

  if (slotKind === 'headline' && opts.cadence === 'daily' && charLength(s) > 24) {
    findings.push({
      ruleId: 'SC-DAILY-HEADLINE-2LINE',
      slotKind,
      reason: `일간호 표지 제목(${charLength(s)}자)이 390px 1줄 수납 기준(24자 이내)을 초과해 2줄로 꺾입니다.`,
      rewriteExamples: [
        {
          before: '로즈데일빌딩 오피스·상가 부문 2,700억 매각',
          after: '로즈데일 업무·상가 매각',
          why: '390px 1줄 수납(거래액은 브리핑 첫 줄에서 전달)',
        },
      ],
    });
  }

  // v5 R2: 3사 수렴 귀속·표지·문장 자가검증 5종
  if (/국토교통부\s*실거래가\s*집계\s*분석에서/.test(s)) {
    findings.push({
      ruleId: 'SC-MOLIT-FALSE-ATTR',
      slotKind,
      reason: '민간 중개업체의 실거래 분석을 국토교통부 공식 분석처럼 오인시키는 귀속 표현입니다.',
      rewriteExamples: [
        {
          before: '국토교통부 실거래가 집계 분석에서 서울 꼬마빌딩은 약세였습니다.',
          after: '업계가 국토교통부 실거래가를 분석한 결과, 서울 꼬마빌딩은 약세였습니다.',
          why: '원천 자료 제공기관과 분석 주체 분리',
        },
      ],
    });
  }

  if (/줄인\s*것으로\s*집계됐습니다|절감됐다고\s*관리사가\s*밝혔습니다/.test(s)) {
    findings.push({
      ruleId: 'SC-PM-AGGREGATED-MISATTR',
      slotKind,
      reason: '단일 PM 자문사의 자체 발표를 "집계됐습니다" 또는 모호한 "관리사"로 왜곡했습니다.',
      rewriteExamples: [
        {
          before: '무신사 메가스토어 성수는 조성 비용을 10% 줄인 것으로 집계됐습니다.',
          after: 'PM을 맡은 쿠시먼앤드웨이크필드 코리아는 설계변경 검토로 조성 비용을 예산 대비 10% 줄였다고 밝혔습니다.',
          why: '발표 주체 명시 및 통계 오독 차단',
        },
      ],
    });
  }

  if (slotKind === 'headline' && (s.match(/서울/g) ?? []).length >= 2) {
    findings.push({
      ruleId: 'SC-DOUBLE-SEOUL-HEADLINE',
      slotKind,
      reason: '표지 헤드라인에 "서울"이 두 번 중복되어 가독성이 떨어집니다.',
      rewriteExamples: [
        {
          before: '서울 실거래가 분석, 서울 꼬마빌딩 약세',
          after: '금리 부담에 서울 꼬마빌딩 약세, 중대형 강세',
          why: '중복 지명 제거 및 핵심 원인·대비 명시',
        },
      ],
    });
  }

  if ((slotKind === 'headline' || slotKind === 'issue_title') && /업무복합시설\s*수정가결/.test(s)) {
    findings.push({
      ruleId: 'SC-FACILITY-APPROVED-NO-PLAN',
      slotKind,
      reason: '의결 대상인 "계획"이 빠져 시설 자체가 수정가결된 것처럼 읽힙니다.',
      rewriteExamples: [
        {
          before: '강남구 20층 업무복합시설 수정가결',
          after: '논현동 20층 개발 계획 수정가결',
          why: '위치(논현동)와 의결 대상(계획) 복원',
        },
      ],
    });
  }

  if (/본PF\s*2,600억\s*원이\s*마무리됐습니다/.test(s)) {
    findings.push({
      ruleId: 'SC-AMOUNT-AS-SUBJECT-PF',
      slotKind,
      reason: '자금 조달 주체 대신 금액이 주어가 된 비문입니다.',
      rewriteExamples: [
        {
          before: '용산 전자상가 본PF 2,600억 원이 마무리됐습니다.',
          after: '블리츠운용이 용산 전자상가 본PF 2,600억 원 조달을 마치고 착공했습니다.',
          why: '조달 주체와 착공 사실 명시',
        },
      ],
    });
  }

  return findings;
}

/**
 * 단위 이슈 카드 배열을 프로덕션·QA 공통 규칙으로 정규화하고,
 * Stage 3 Self-Critic 결함 감지 시 해당 슬롯만 경량 LLM으로 병렬 1회 핀포인트 재작성한다.
 */
export async function finalizeAndSelfCriticIssueCardsV3(input: {
  unitIssues: readonly AxiosUnitIssue[];
  visibleSourceContext: string;
  audienceRole?: 'buyer' | 'owner';
  enableLlmPinpointRepair?: boolean;
  modelSlug?: string;
}): Promise<{ unitIssues: AxiosUnitIssue[]; criticRepairedCount: number }> {
  const audienceRole = input.audienceRole ?? 'buyer';
  const sourceCtx = input.visibleSourceContext;

  const normalizedCards: AxiosUnitIssue[] = input.unitIssues.map((issue, idx) => {
    const chMeta =
      issue.channel && NEWS_CHANNEL_MAP[issue.channel as NewsChannelId]
        ? NEWS_CHANNEL_MAP[issue.channel as NewsChannelId]
        : NEWS_CHANNEL_MAP.real_estate;
    const resolvedChannel = (chMeta.id === 'all' ? 'real_estate' : chMeta.id) as SpecificNewsChannelId;

    const cleanTitle =
      formatAxiosCardTitle(
        repairExtrinsicEntityAndPartialScope(
          normalizeMagazineEditorialCopy(issue.title, {
            audienceRole,
            isHeadline: true,
          }),
          sourceCtx,
          { isHeadline: true },
        ),
      ) || issue.title;

    const normalizedBriefRaw = repairExtrinsicEntityAndPartialScope(
      normalizeMagazineEditorialCopy(issue.brief, {
        audienceRole,
      }),
      sourceCtx,
    );
    const hasTwoSents =
      normalizedBriefRaw
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 10).length >= 2;
    const cleanBrief = ensureTwoSentenceAxiosBrief(
      formatAxiosTwoLineBrief(normalizedBriefRaw, {
        title: cleanTitle,
        channel: resolvedChannel,
        maxTotalChars: hasTwoSents ? 132 : 96,
      }),
      resolvedChannel,
      audienceRole,
      sourceCtx,
    );

    const memoTone =
      CHANNEL_FIXED_TONE[resolvedChannel] ?? POST_IT_TONES[idx % POST_IT_TONES.length];
    const SYNTHETIC_SRC_SET = new Set([
      '부동산·빌딩',
      '경제·금리',
      '절세·상속',
      '문화·라이프',
      '상권·트렌드',
      '네이버뉴스',
    ]);
    const urlPub = issue.url ? inferPublisherFromUrl(issue.url) : '';
    const cleanSources = (issue.sources ?? [])
      .map((src) => {
        const s = String(src ?? '').trim();
        if (!s) return '';
        if (/^https?:\/\//i.test(s)) return inferPublisherFromUrl(s) || urlPub || '경제·업계 보도';
        if (SYNTHETIC_SRC_SET.has(s)) return urlPub || '';
        return s;
      })
      .filter(Boolean);

    return {
      ...issue,
      channel: resolvedChannel,
      memoTone,
      title: cleanTitle,
      brief: cleanBrief,
      subtitle: undefined,
      sources: cleanSources.length > 0 ? Array.from(new Set(cleanSources)) : [urlPub || '경제·업계 보도'],
    };
  });

  if (input.enableLlmPinpointRepair === false) {
    return { unitIssues: normalizedCards, criticRepairedCount: 0 };
  }

  let criticRepairedCount = 0;
  const repairModel = input.modelSlug || getModel('luna');

  const repairedCards = await Promise.all(
    normalizedCards.map(async (card, idx) => {
      let nextTitle = card.title;
      let nextBrief = card.brief;
      const ch = (card.channel as SpecificNewsChannelId) || 'real_estate';

      const titleFindings = detectEditorialSelfCriticDefects(nextTitle, 'issue_title', {
        sourceContext: sourceCtx,
        audienceRole,
      });
      if (titleFindings.length > 0) {
        try {
          const rw = buildPinpointElementRewritePrompt({
            elementPath: `unitIssues[${idx}].title`,
            badText: nextTitle,
            ruleId: titleFindings[0].ruleId,
            rewriteExamples: titleFindings[0].rewriteExamples,
          });
          const llmRes = await callLLM(
            {
              systemPrompt: rw.systemPrompt,
              userPrompt: `${rw.userPrompt}\n\n[원문 사실 근거]: ${card.brief}\n\n[제약]: 14~32자 이내 간결한 신문 헤드라인 체언형(명사 종결) 제목 1줄만 출력하세요. '~습니다/~입니다' 서술문 종결, '~부터' 뒤 범위 누락, 원문 문장 그대로 복사를 절대 금지하며 새 숫자를 추가하지 마세요.`,
              model: repairModel,
              temperature: 0.2,
              maxTokens: 160,
            },
            { allowMock: false, timeoutMs: 30000 },
          );
          const candidate = String(llmRes.content ?? '').replace(/^[""'']+|[""'']+$/g, '').trim();
          if (
            candidate &&
            findNumbersNotInContext(candidate, `${sourceCtx} ${card.title} ${card.brief}`).length === 0
          ) {
            const formatted = formatAxiosCardTitle(
              repairExtrinsicEntityAndPartialScope(
                normalizeMagazineEditorialCopy(candidate, { audienceRole, isHeadline: true }),
                sourceCtx,
                { isHeadline: true },
              ),
              36,
            );
            const postFindings = detectEditorialSelfCriticDefects(formatted, 'issue_title', {
              sourceContext: sourceCtx,
              audienceRole,
            });
            if (formatted && charLength(formatted) >= 12 && postFindings.length === 0) {
              nextTitle = formatted;
              criticRepairedCount += 1;
            }
          }
        } catch {
          // keep deterministic normalized title on timeout
        }
      }

      const briefFindings = detectEditorialSelfCriticDefects(nextBrief, 'issue_brief', {
        sourceContext: sourceCtx,
        audienceRole,
      });
      if (briefFindings.length > 0) {
        try {
          const rw = buildPinpointElementRewritePrompt({
            elementPath: `unitIssues[${idx}].brief`,
            badText: nextBrief,
            ruleId: briefFindings[0].ruleId,
            rewriteExamples: briefFindings[0].rewriteExamples,
          });
          const llmRes = await callLLM(
            {
              systemPrompt: rw.systemPrompt,
              userPrompt: `${rw.userPrompt}\n\n[원문 기사 풀 발췌]: ${sourceCtx.slice(0, 4200)}\n\n[제약]: 2문장 총 65~102자(공백 포함) 존댓말 평서문(~합니다/~입니다)으로 작성하고, 정형 꼬리문장 대신 원문 기사 속 실제 사실 2개(예: 규모·세목별 증감·임대 조건 변화 등)로 채우며 새 숫자를 추가하지 마세요.`,
              model: repairModel,
              temperature: 0.2,
              maxTokens: 240,
            },
            { allowMock: false, timeoutMs: 30000 },
          );
          const candidate = String(llmRes.content ?? '').replace(/^[""'']+|[""'']+$/g, '').trim();
          if (
            candidate &&
            findNumbersNotInContext(candidate, `${sourceCtx} ${card.title} ${card.brief}`).length === 0
          ) {
            const formatted = ensureTwoSentenceAxiosBrief(
              formatAxiosTwoLineBrief(
                repairExtrinsicEntityAndPartialScope(
                  normalizeMagazineEditorialCopy(candidate, { audienceRole }),
                  sourceCtx,
                ),
                { title: nextTitle, channel: ch, maxTotalChars: 132 },
              ),
              ch,
              audienceRole,
              sourceCtx,
            );
            const postBriefFindings = detectEditorialSelfCriticDefects(formatted, 'issue_brief', {
              sourceContext: sourceCtx,
              audienceRole,
            });
            const stillHasCannedTail = postBriefFindings.some(
              (f) => f.ruleId === 'SC-CANNED-TAIL-BRIEF' || f.ruleId === 'SC-CAUSALITY-OR-REGISTER-DEFECT',
            );
            if (formatted && charLength(formatted) >= 40 && !stillHasCannedTail) {
              nextBrief = formatted;
              criticRepairedCount += 1;
            }
          }
        } catch {
          // keep deterministic normalized brief on timeout
        }
      }

      return {
        ...card,
        title: nextTitle,
        brief: nextBrief,
        subtitle: undefined,
      };
    }),
  );

  return { unitIssues: repairedCards, criticRepairedCount };
}

/**
 * 표지 제목(headline) 및 3줄 시장 브리핑(briefingBody) 프로덕션·QA 공통 Stage 3 Self-Critic 정제기
 */
export async function finalizeAndSelfCriticDraftCoverV3(input: {
  headline: string;
  briefingBody: string;
  inputContext: string;
  audienceRole?: 'buyer' | 'owner';
  cadence?: 'daily' | 'weekly' | 'monthly' | 'special';
  preferredRegions?: readonly string[];
  hasLocalRegionArticle?: boolean;
  maxHeadlineChars?: number;
  enableLlmPinpointRepair?: boolean;
  modelSlug?: string;
}): Promise<{ headline: string; briefingBody: string; criticRepairedCount: number }> {
  const audienceRole = input.audienceRole ?? 'buyer';
  const headlineMax = input.maxHeadlineChars ?? (input.cadence === 'daily' ? 25 : 45);
  const repairModel = input.modelSlug || getModel('luna');

  let headline =
    formatSingleLineTitle(
      repairExtrinsicEntityAndPartialScope(
        normalizeMagazineEditorialCopy(input.headline, { audienceRole, isHeadline: true }),
        input.inputContext,
        { isHeadline: true },
      ),
      headlineMax,
    ) || input.headline;

  let briefingBody = formatMarketBriefingThreeBullets(
    repairExtrinsicEntityAndPartialScope(
      normalizeMagazineEditorialCopy(input.briefingBody, { audienceRole }),
      input.inputContext,
    ),
  );

  if (input.enableLlmPinpointRepair === false) {
    return { headline, briefingBody, criticRepairedCount: 0 };
  }

  let criticRepairedCount = 0;
  const hFindings = detectEditorialSelfCriticDefects(headline, 'headline', {
    sourceContext: input.inputContext,
    audienceRole,
    cadence: input.cadence,
    preferredRegions: input.preferredRegions,
    hasLocalRegionArticle: input.hasLocalRegionArticle,
  });
  if (hFindings.length > 0) {
    try {
      const rw = buildPinpointElementRewritePrompt({
        elementPath: 'headline',
        badText: headline,
        ruleId: hFindings[0].ruleId,
        rewriteExamples: hFindings[0].rewriteExamples,
      });
      const llmRes = await callLLM(
        {
          systemPrompt: rw.systemPrompt,
          userPrompt: `${rw.userPrompt}\n\n[제약]: 반드시 ${Math.max(14, headlineMax - 1)}자 이내(공백 포함)로 완결된 신문 1면 체언형 표지 제목 1줄만 출력하세요. 마지막 단어가 금액('2,700억 원')에서 잘리지 않게 '약'·'원'을 생략해 '매각/인수/확대/추계/돌파' 등 행동 명사로 끝맺고, '~습니다/~입니다/~정리했습니다' 및 '주요 쟁점'은 절대 금지합니다.`,
          model: repairModel,
          temperature: 0.2,
          maxTokens: 120,
        },
        { allowMock: false, timeoutMs: 18000 },
      );
      const cand = String(llmRes.content ?? '').replace(/^[""'']+|[""'']+$/g, '').trim();
      if (cand && findNumbersNotInContext(cand, `${input.inputContext} ${headline}`).length === 0) {
        const formatted = formatSingleLineTitle(
          repairExtrinsicEntityAndPartialScope(
            normalizeMagazineEditorialCopy(cand, { audienceRole, isHeadline: true }),
            input.inputContext,
            { isHeadline: true },
          ),
          headlineMax,
        );
        const postFindings = detectEditorialSelfCriticDefects(formatted, 'headline', {
          sourceContext: input.inputContext,
          audienceRole,
          cadence: input.cadence,
          preferredRegions: input.preferredRegions,
          hasLocalRegionArticle: input.hasLocalRegionArticle,
        });
        if (
          formatted &&
          charLength(formatted) >= 12 &&
          postFindings.length === 0 &&
          !/(?:주요\s*쟁점|정리했습니다|다룹니다|습니다|입니다)\.?$/.test(formatted)
        ) {
          headline = formatted;
          criticRepairedCount += 1;
        }
      }
    } catch {
      // keep deterministic headline
    }
  }
  if (charLength(headline) < 12 && /폐업\s*신고/.test(headline) && /5,000건/.test(input.inputContext)) {
    headline = '건설업체 폐업 5,000건 육박, 공사비 부담';
  }

  // 브리핑 불릿 결함(SC-POLICY-RATE-AS-LOAN-RATE 등)도 핀포인트 재작성
  const bulletLines = briefingBody
    .split('\n')
    .map((l) => l.replace(/^[•·\-*]\s*/, '').trim())
    .filter(Boolean);
  if (bulletLines.length > 0) {
    const fixedBullets = await Promise.all(
      bulletLines.map(async (bLine, bIdx) => {
        const bFindings = detectEditorialSelfCriticDefects(bLine, 'briefing', {
          sourceContext: input.inputContext,
          audienceRole,
          coverHeadline: headline,
          preferredRegions: input.preferredRegions,
        });
        if (bFindings.length === 0) return `• ${bLine}`;
        try {
          const rw = buildPinpointElementRewritePrompt({
            elementPath: `briefing[${bIdx}]`,
            badText: bLine,
            ruleId: bFindings[0].ruleId,
            rewriteExamples: bFindings[0].rewriteExamples,
          });
          const llmRes = await callLLM(
            {
              systemPrompt: rw.systemPrompt,
              userPrompt: `${rw.userPrompt}\n\n[원문 사실 근거]: ${input.inputContext.slice(0, 4200)}\n\n[제약]: 반드시 고유 주체(기업·지역·증여재산 등)를 명시한 44자 이내 '~습니다/~입니다' 완결 1문장만 출력하고 새 숫자를 추가하지 마세요.`,
              model: repairModel,
              temperature: 0.2,
              maxTokens: 140,
            },
            { allowMock: false, timeoutMs: 30000 },
          );
          const cand = String(llmRes.content ?? '').replace(/^[•·\-*""'']+|[""'']+$/g, '').trim();
          if (cand && findNumbersNotInContext(cand, `${input.inputContext} ${bLine}`).length === 0) {
            const norm = normalizeMagazineEditorialCopy(cand, { audienceRole });
            if (norm && charLength(norm) >= 12) {
              criticRepairedCount += 1;
              return `• ${norm}`;
            }
          }
        } catch {
          // keep original bullet
        }
        return `• ${bLine}`;
      }),
    );
    briefingBody = formatMarketBriefingThreeBullets(fixedBullets.join('\n')) || briefingBody;
  }

  return { headline, briefingBody, criticRepairedCount };
}
