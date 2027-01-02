/**
 * Blind-Guard & k-Anonymity Validation SSOT (WP-P1-02)
 *
 * Rules:
 * 1. Reject forbidden identifiers:
 *    - Exact parcel/street numbers (e.g. "11-47", "117-3번지", "산 12-3")
 *    - Building names (e.g. "호산당빌딩", "삼원타워", "대성스퀘어")
 *    - Owner names / PII (e.g. "소유주", "대표자", "홍길동")
 *    - Specific identifying tenant brands (e.g. "스타벅스", "맥도날드", "올리브영")
 * 2. Negative whitelist preservation:
 *    - DO NOT falsely flag numbers like "역 도보 3분", "수익률 3.1%", "대지 120평",
 *      "지하 1층 ~ 지상 5층", "보증금 3억 / 월세 1,500만", "2018년 준공", "올근생", "꼬마빌딩".
 * 3. Auto dong -> gu fallback notice when k-anonymity < 5 or for rare asset types
 *    (hotel, hospital, logistics, knowledge industry center).
 */

import { formatPriceRange, parseKoreanPriceKrw } from './price-band';

export interface BlindViolation {
  pointIndex: number;
  pointText: string;
  reason: string;
  keyword?: string;
  severity: 'error' | 'warning';
}

export interface BlindGuardOptions {
  region?: string;
  assetType?: string;
  buildingCountInRegion?: number;
  floorCount?: number;
  areaPyung?: number;
  areaBand?: string;
  extraBlockedTenants?: readonly string[];
}

export interface BlindValidationResult {
  isValid: boolean;
  cleanedPoints: string[];
  violations: BlindViolation[];
  requiresDongToGuFallback: boolean;
  fallbackRegionNotice?: string;
  suggestedRegion?: string;
}

// Rare asset types that have high single-building identification risk at the Dong level
export const RARE_ASSET_TYPES = new Set([
  '호텔',
  '모텔',
  '숙박시설',
  '의료시설',
  '병원',
  '의원',
  '메디컬빌딩',
  '종교시설',
  '주유소',
  '자동차관련시설',
  '물류센터',
  '창고',
  '지식산업센터',
  '공장',
  'hotel',
  'hospital',
  'clinic',
  'medical',
  'religious',
  'gas_station',
  'auto_facility',
  'logistics',
  'knowledge_industry',
]);

const RARE_ASSET_SUBSTRINGS = [
  '의료시설',
  '병원',
  '의원',
  '메디컬빌딩',
  '종교시설',
  '주유소',
  '자동차관련시설',
  '호텔',
  '모텔',
  '숙박시설',
  '물류센터',
  '창고',
  '지식산업센터',
  '공장',
];

const STANDALONE_DONG_TO_GU: Readonly<Record<string, string>> = {
  신사동: '강남구',
  역삼동: '강남구',
  논현동: '강남구',
  청담동: '강남구',
  삼성동: '강남구',
  대치동: '강남구',
  도곡동: '강남구',
  서초동: '서초구',
  반포동: '서초구',
  잠원동: '서초구',
  방배동: '서초구',
  양재동: '서초구',
  성수동: '성동구',
  성수동1가: '성동구',
  성수동2가: '성동구',
  왕십리동: '성동구',
  자양동: '광진구',
  화양동: '광진구',
  당산동: '영등포구',
  당산동1가: '영등포구',
  당산동2가: '영등포구',
  당산동3가: '영등포구',
  당산동4가: '영등포구',
  당산동5가: '영등포구',
  당산동6가: '영등포구',
  양평동: '영등포구',
  양평동1가: '영등포구',
  양평동2가: '영등포구',
  양평동3가: '영등포구',
  양평동4가: '영등포구',
  양평동5가: '영등포구',
  양평동6가: '영등포구',
  여의도동: '영등포구',
  문래동: '영등포구',
  서교동: '마포구',
  동교동: '마포구',
  합정동: '마포구',
  연남동: '마포구',
  공덕동: '마포구',
  한남동: '용산구',
  이태원동: '용산구',
  갈월동: '용산구',
  을지로동: '중구',
  명동: '중구',
  순화동: '중구',
  소공동: '중구',
  회현동: '중구',
  무교동: '중구',
  다동: '중구',
  서소문동: '중구',
  태평로1가: '중구',
  태평로2가: '중구',
  충무로1가: '중구',
  신당동: '중구',
  종로1가: '종로구',
};

export function isRareAssetType(assetType?: string | null): boolean {
  if (!assetType || typeof assetType !== 'string') return false;
  const normalized = assetType.toLowerCase().trim();
  if (!normalized) return false;
  if (RARE_ASSET_TYPES.has(normalized)) return true;
  return RARE_ASSET_SUBSTRINGS.some((kw) => normalized.includes(kw));
}

// Generic terms that are SAFE even if they end in 빌딩/타워/빌라/오피스텔/파크/몰/회관/사옥
const GENERIC_BUILDING_TERMS = new Set([
  '올근생',
  '근생',
  '꼬마',
  '신축',
  '수익형',
  '임대수익',
  '임대수익형',
  '다업종',
  '업종분산',
  '분산',
  '다층',
  '다층임대',
  '다업종분산',
  '안정수익',
  '월세수익',
  '고수익',
  '수익률',
  '현금흐름',
  '근린상가',
  '근린생활',
  '근린생활시설',
  '업무시설',
  '생활시설',
  '매각',
  '급매',
  '전속',
  '투자용',
  '투자형',
  '개발형',
  '밸류애드',
  '장기임차',
  '안정',
  '기반',
  '유망',
  '여력',
  '협의',
  '구축',
  '리모델링',
  '상업용',
  '업무용',
  '주거용',
  '복층',
  '원룸',
  '투룸',
  '소형',
  '대형',
  '고급',
  '다세대',
  '연립',
  '통',
  '통임대',
  '역세권',
  '초역세권',
  '코너',
  '대로변',
  '상가',
  '사옥',
  '사옥형',
  '사옥용',
  '코너사옥',
  '단독사옥',
  '인도사옥',
  '명도사옥',
  '입주사옥',
  '즉시입주사옥',
  '임대사옥',
  '직영사옥',
  '통임대사옥',
  '자가사옥',
  '전층사옥',
  '본사사옥',
  '브랜드',
  '브랜드사옥',
  '스포츠',
  '스포츠센터',
  '피트니스',
  '피트니스센터',
  '메디컬센터',
  '오피스',
  '메디컬',
  '주차',
  '임대',
  '임차',
  '안정임차',
  '전속임차',
  '운영',
  '보유',
  '자산',
  '만실',
  '단독',
  '중소형',
  '물류',
  '지식산업',
  '데이터',
  '비즈니스',
  '테크노',
  '산업',
  '복합',
  '유통',
  '쇼핑',
  '아울렛',
  '스트리트',
  '상업',
  '업무',
  '주민',
  '구민',
  '시민',
  '복지',
  '노인',
  '청소년',
  '예술',
  '여성',
  '근로자',
  '체육',
  '문화',
  '고객',
  '관계자',
  '본사',
  '법인',
  '기업',
  '자가',
  '준공',
  '규모',
  '소재',
  '위치',
  '인접',
  '우수한',
  '우량',
  '추천',
  '매매',
  '분양',
  '전세',
  '실수요',
  '도심',
  '프라임',
  '프리미엄',
  '코어',
  '메인',
  '핵심',
  '모던',
  '클린',
  '오픈',
  '전층',
  '중대형',
  '준신축',
  '신축급',
  '준신축급',
  '리모델링급',
  '수익',
  '우수',
  '적합',
  '적합한',
  '최적',
  '최적의',
  '유리한',
  '뛰어난',
  '편리한',
  '쾌적한',
  '깔끔한',
  '안정적인',
  '효율적인',
  '합리적인',
  '확보된',
  '완료된',
  '정비된',
  '입점한',
  '임차한',
  '갖춘',
  '높은',
  '넓은',
  '좋은',
  '있는',
  '없는',
  '가능',
  '가능한',
  '편한',
  '탄탄한',
  '우량임차',
  '명도완료',
  '즉시입주',
  '입주',
  '완료',
  '확보',
  '여유',
  '올수리',
  '풀옵션',
  '초소형',
  'A급',
  'B급',
  'OO',
  '○○',
  'XX',
  '해당',
  // 지역명·권역 약칭 및 일반 업종·상태 수식어 ("역삼 사옥" → "OO사옥" 오탐 방지)
  '강남',
  '서초',
  '역삼',
  '논현',
  '신사',
  '청담',
  '압구정',
  '삼성',
  '대치',
  '도곡',
  '양재',
  '방배',
  '반포',
  '잠원',
  '성수',
  '뚝섬',
  '왕십리',
  '한남',
  '이태원',
  '용산',
  '마포',
  '연남',
  '합정',
  '망원',
  '상수',
  '홍대',
  '신촌',
  '여의도',
  '영등포',
  '당산',
  '문래',
  '종로',
  '광화문',
  '을지로',
  '명동',
  '충무로',
  '성북',
  '혜화',
  '송파',
  '잠실',
  '석촌',
  '방이',
  '문정',
  '가락',
  '강동',
  '천호',
  '판교',
  '분당',
  '수원',
  '해운대',
  '사옥빌딩',
  '단독건물',
  '전속건물',
  '수익건물',
  '근생건물',
  '코너빌딩',
  '대로변빌딩',
  '역세권빌딩',
  '자가사옥',
  '전층사옥',
  '공실',
  '일부공실',
  '전층공실',
  '부분공실',
  '무공실',
  '만실',
  '임대형',
  '개발형',
  '투자형',
  '수익',
  '명도',
  '신축급',
  '리모델링급',
  '역도보권',
  '해당',
  '본건',
  '법인',
  // 일반 업무·연구·권역 수식어 ("마곡 R&D단지 빌딩", "마곡 연구용 사옥" 오탐 방지)
  '마곡',
  '마곡동',
  '가산',
  '구로',
  '상암',
  'R&D',
  'R&D단지',
  '연구',
  '연구용',
  '연구시설',
  '단지',
  '산단',
  '산업단지',
  '예정',
  '신규',
  '자주식',
  '기계식',
  '자주식주차',
  '기계식주차',
  '옥외주차',
  '옥내주차',
  '연구사옥',
  '연구빌딩',
  '본사',
  '기업',
  '자체',
  '전용',
  '명도협의',
  '즉시입주',
  '자가사용',
  '브랜드',
  '브랜드사옥',
  '스포츠',
  '스포츠센터',
  '피트니스',
  '피트니스센터',
  '메디컬센터',
  'IT',
  'F&B',
  '디자인',
  '미디어',
  '엔터',
  '스튜디오',
  '클리닉',
  '병원',
  '의원',
  '학원',
  '연구소',
]);

// Generic road terms and Korean instrumental nouns ending in 로/으로 that must not be flagged as road-name addresses
const GENERIC_ROAD_TERMS = new Set([
  '도로',
  '차로',
  '통로',
  '경로',
  '진로',
  '선로',
  '수로',
  '교차로',
  '고속도로',
  '보행로',
  '진입로',
  '출입로',
  '건물로',
  '매물로',
  '사옥으로',
  '입지로',
  '규모로',
  '기준으로',
  '영향으로',
  '목적으로',
  '용도로',
  '조건으로',
  '단독으로',
  '위치로',
  '이유로',
  '결과로',
  '구조로',
  '형태로',
  '방향으로',
  '방식으로',
  '비율로',
  '금액으로',
  '가격으로',
  '월세로',
  '임대료로',
  '수익률로',
  '단위로',
  '중심으로',
  '기반으로',
  '배경으로',
  '일환으로',
  '대상으로',
  '수준으로',
  '코너로',
  '대로로',
  '신축으로',
  '임대로',
  '매각으로',
  '매매로',
]);

// Sensitive tenant brand names that can uniquely pinpoint a commercial property
const SENSITIVE_BRANDS = [
  '스타벅스',
  '맥도날드',
  '버거킹',
  '올리브영',
  '다이소',
  '투썸플레이스',
  '이디야',
  '블루보틀',
  '서브웨이',
  '할리스',
  '파리바게뜨',
  '뚜레쥬르',
  '기아자동차',
  '기아오토큐',
  '현대자동차',
  '제네시스',
  '메르세데스벤츠',
  '벤츠',
  'BMW',
  '아우디',
  '포르쉐',
  '테슬라',
  '볼보',
  '렉서스',
  '애플스토어',
  '무신사',
  '유니클로',
  '자라',
  '노브랜드',
  'KB국민은행',
  '국민은행',
  '신한은행',
  '하나은행',
  '우리은행',
  '농협은행',
  '기업은행',
];

function buildSensitiveBrandRegex(brand: string): RegExp {
  const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (brand === '자라') {
    // '매수자라면', '투자자라면', '보유자라면', '자라나는' 등 한국어 일반 어절 내 오탐 차단
    return /(?<![가-힣A-Za-z0-9])자라(?!(?:면|서|는|고|다|지|니|나|라|야|요|기|길|던|온|난|진|줄))/g;
  }
  if (/^[A-Za-z0-9]+$/.test(brand)) {
    return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'g');
  }
  return new RegExp(`(?<![가-힣])${escaped}`, 'g');
}

const AUTO_BRAND_MASK_SET = new Set([
  '기아자동차',
  '현대자동차',
  '제네시스',
  '메르세데스벤츠',
  '벤츠',
  'BMW',
  '아우디',
  '포르쉐',
  '테슬라',
  '볼보',
  '렉서스',
]);

const BANK_BRAND_MASK_SET = new Set([
  'KB국민은행',
  '국민은행',
  '신한은행',
  '하나은행',
  '우리은행',
  '농협은행',
  '기업은행',
]);

const GENERIC_CLINIC_PHARMACY_PREFIXES = new Set([
  '대형',
  '유명',
  '프랜차이즈',
  '메디컬',
  '종합',
  '전문',
  '신경',
  '정형',
  '성형',
  '흉부',
  '일반',
  '가정의학',
  '소아',
  '소아청소년',
  '이비인후',
  '산부인',
  '비뇨기',
  '비뇨의학',
  '재활의학',
  '마취통증의학',
  '정신건강의학',
  '가정',
  '어린이',
  '여성',
  '연합',
  '인근',
  '문전',
  '병원',
  '상가',
  '단지',
  '1층',
  '2층',
  '지하',
]);

const NAMED_CLINIC_PHARMACY_RE =
  /([가-힣A-Za-z0-9]{2,10}?)(약국|한의원|이비인후과|정형외과|성형외과|산부인과|소아과|피부과|치과|안과|내과|외과)(?=(?:에서|으로|부터|까지|[은는이가을를의에로과와도만·,/])|[^\w가-힣]|$)/g;

const PHONE_PII_RE =
  /(?:\+?82[-\s.]?0?|0)(?:1[016789]|2|[3-6]\d|70)[-\s.]?\d{3,4}[-\s.]?\d{4}\b/g;

const EMAIL_PII_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const EXECUTIVE_TITLE_PII_RE =
  /(?<![가-힣])([김이박최정강조윤장임한오서신권황안송류전홍고문양손배조백허유남심노하곽성차주우구신민](?:[가-힣]{1,3})?\s*(?:대표님?|사장님?|전무님?|상무님?|원장님?|이사님?|회장님?|부장님?)|[김이박최정강조윤장임한오서신권황안송류전홍고문양손배조백허유남심노하곽성차주우구신민][가-힣]{1,3}\s*(?:건물주(?:님)?|임대인(?:님)?))(?![가-힣])/g;

const ROLE_FOLLOWED_BY_NAME_PII_RE =
  /(?<![가-힣])(소유주|소유자|건물주|임대인|매도인|관계자|대표자|명의자)\s+([김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구신민][가-힣]{1,3})(?![가-힣])/g;

const NON_PERSON_AFTER_ROLE_WORDS = new Set([
  '직접',
  '협의',
  '동의',
  '확인',
  '요청',
  '사정',
  '변경',
  '부담',
  '제공',
  '정보',
  '비공개',
  '관리',
  '운영',
  '거주',
  '사용',
  '매각',
  '진행',
  '보유',
  '개인',
  '법인',
  '단독',
  '공동',
  '문의',
  '연락',
  '대표',
  '관계자',
  '성함',
  '측',
  '입장',
  '직영',
  '전속',
  '이전',
  '신규',
  '현재',
  '실제',
  '전체',
  '유선',
  '서면',
  '장기',
  '안정',
  '인근',
  '권역',
  '임대',
  '임차',
  '계약',
  '조건',
  '희망',
  '협상',
  '사옥',
  '건물',
  '매물',
  '상가',
  '오피스',
  '조율',
  '위임',
  '승인',
  '명도',
  '지분',
  '신탁',
  '유지',
  '지원',
  '대리',
  '자금',
  '현황',
  '일정',
  '노출',
  '제한',
  '상호',
  '연락처',
]);

function isRoleFollowedByPersonName(nameCandidate: string): boolean {
  const token = nameCandidate.trim();
  if (token.length < 2 || token.length > 4) return false;
  if (NON_PERSON_AFTER_ROLE_WORDS.has(token)) return false;
  if (/^(?:김포|이대|이태|이천|한강|한남|강남|강북|강동|강서|서초|서교|서대|신사|신촌|신당|신림|성수|성북|성남|남양|남대|남산|노원|하남|안양|안산|송파|송도|오산|오목|구로|구리|양평|양재|양천|장안|장충|고양|고척|백석|우장|주안|조치|차량|최상|최신|최고|최소|최대|권역|임대|임차|정문|정상|정확|정비|장기|단기|신축|구축|전층|전체|전용|전속|전면|부분|부근|박람)/.test(token)) {
    return false;
  }
  return true;
}

const NON_PERSON_NAME_PREFIXES = new Set([
  '신축',
  '신규',
  '기존',
  '이전',
  '현재',
  '실제',
  '전체',
  '전속',
  '공동',
  '법인',
  '개인',
  '우량',
  '안정',
  '강남',
  '서초',
  '성수',
  '한남',
  '유명',
  '한식',
  '양식',
  '일식',
  '중식',
  '고급',
  '주변',
  '인근',
  '오피스',
  '임차',
  '임대',
  '구축',
  '정비',
  '장기',
  '임시',
  '최고',
  '최신',
  '최초',
  '고수익',
  '장기임차',
]);

function isExecutiveTitlePiiMatch(matchText: string): boolean {
  const namePart = matchText
    .replace(/\s*(?:대표님?|사장님?|전무님?|상무님?|원장님?|이사님?|회장님?|부장님?|건물주(?:님)?|임대인(?:님)?)$/u, '')
    .trim();
  if (!namePart || NON_PERSON_NAME_PREFIXES.has(namePart)) return false;
  return true;
}

const ROAD_ADDRESS_RE =
  /([가-힣]{2,10}(?:(?:대로|로|길)(?:\s*\d{1,4}(?:번)?길)?|\s*\d{1,4}(?:번)?길))\s*(\d{1,5}(?:-\d{1,5})?)(?![0-9.-·~×x*]|\s*(?:가|층(?=(?:에서|으로|부터|까지|[은는이가을를의에로과와도만])|[^가-힣]|$)|(?:(?:번)?길|F|호선|분|초|평대?|천평대?|㎡|km|cm|mm|m|억(?:원)?대?|만(?:원)?대?|원|%|대|년(?:대)?|개월|월|일|차선|차로|인|개|호|실)(?![가-힣])))/g;

// Numbered sub-street alleys (e.g. "테헤란로25길", "와우산로37길", "연무장7길") narrow location to ~50m even without a building number.
const SUB_ROAD_GIL_RE =
  /[가-힣]{2,10}(?:대로|로|길)\s*\d{1,4}(?:번)?길(?![가-힣0-9])/g;

// Claude T1-10 (R7): Require (?<![가-힣]) boundary before dong/ri match and exclude trailing "월"
// so "렌트프리 27년 3월까지" / "렌트프리 3월까지" never matches "트프리 3" -> "트프리 인근"!
const DONG_PARCEL_RE =
  /(?<![가-힣])(?!(?:대지|연|건축|전용|공용|임대|계약|바닥|전|측|이|후|양|정|배|단|평|방|표|지|도|화)면(?![가-힣A-Za-z0-9]))(?!(?:렌트프|프|관|수|권|금|복|유|불|정|처|분|심|원|합|세|감|영|대|격|괴|성)리(?![가-힣A-Za-z0-9]))([가-힣]{1,10}(?:동|읍|면|리)(?:\s*\d+가)?|[가-힣]{1,10}\s*\d+가)\s*(?:산\s*)?(\d{1,5}(?:-\d{1,5})?(?:\s*번지)?(?:\s*[,/·]\s*(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*번지)?)*)(?:\s*외\s*\d*\s*필지(?:\s*\((?:\s*(?:산\s*)?\d{1,5}(?:-\d{1,5})?\s*[,/·]?\s*)+\))?)?(?![0-9.-·~×x*]|\s*(?:종(?:일반|전용|근생|근린)|가|층(?=(?:에서|으로|부터|까지|[은는이가을를의에로과와도만])|[^가-힣]|$)|(?:F|호선|종|분|초|평대?|천평대?|㎡|km|cm|mm|m|억(?:원)?대?|만(?:원)?대?|원|%|대|년(?:대)?|개월|월|일|호|실|번\s*출구|출구|차선|차로|인|개|곳|건)(?![가-힣])))/g;

const BUILDING_NAME_RE =
  /(?:([가-힣A-Za-z0-9]{1,8})\s+)?([A-Za-z]|[가-힣A-Za-z0-9]{2,15})(\s*)(빌딩|타워|스퀘어|펠리스|팰리스|프라자|플라자|센터|캐슬|하우스|맨션|빌라|오피스텔|파크|몰|회관|사옥|여관|모텔|호텔|리조트|펜션|게스트하우스|고시원|고시텔|목욕탕|사우나)(?=(?:에서|으로|부터|까지|[은는이가을를의에로과와도만·,/])|[^\w가-힣]|$)/g;

const ENGLISH_BUILDING_NAME_RE =
  /(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9.&'-]{1,24}(?:\s+[A-Za-z0-9.&'-]{1,16}){0,2})\s+(Building|Tower|Plaza|Center|Centre|Square|House|B\/D|BD)(?![A-Za-z0-9])/gi;

const SAFE_ENGLISH_BUILDING_PREFIX_RE =
  /^(?:office|commercial|retail|medical|smart|modern|new|old|main|small|large|business|corner|prime|core|grade\s*[ab]|a|b|c)$/i;

const INTERNAL_MEMO_META_LINE_RE =
  /^\[?(?:검증용|테스트|시험용|임시|관계자|소유주|내부|비공개)\s*(?:임시\s*)?(?:비공개\s*)?(?:메모|노트|표식|참고|안내)[^\n]*$/gm;

const INTERNAL_MEMO_BRACKET_RE =
  /\[[^\]]*(?:검증용|임시\s*메모|비공개\s*메모|관계자\s*비공개|UAT|TEST-PRIVATE|QA-(?:PRIVATE|SECRET|HIDDEN|EXIF))[^\]]*\]/gi;

const INTERNAL_UAT_TOKEN_RE = /\b(?:UAT|TEST-PRIVATE|QA-PRIVATE)-[A-Za-z0-9가-힣-]+/gi;

function isSafeEnglishBuildingPrefix(prefix: string): boolean {
  const norm = prefix.replace(/\s+/g, ' ').trim();
  if (!norm) return true;
  if (SAFE_ENGLISH_BUILDING_PREFIX_RE.test(norm)) return true;
  return false;
}

const COMPOUND_FIRST_TOKEN_RE = /^(?:더|뉴|라|르|그)$/;

function isSafeBuildingPrefix(token2: string, hasSpace: boolean): boolean {
  if (GENERIC_BUILDING_TERMS.has(token2)) return true;
  if (/^\d+(?:층|F|평대?|천평대?|㎡|m|억(?:원)?대?|만(?:원)?대?|원|년|개월|개|호|실|분|초|%|대|종|차선|동)?$/i.test(token2)) {
    return true;
  }
  if (
    hasSpace &&
    /(?:역|권|구|동|읍|면|리|대로|번길|층|평|억|만|년|형|용|공실|만실|명도|인도|입주|자가|전층|직영|통임대|본사|사옥|임대|전세|월세|수익|신축|구축|코너|단독|복합|해|돼|되어|비어|있어|없어|높아|낮아|많아|적어|좋아|위해|통해|대해|따라|없이|않고|않아|않는|못해|바로|직접|함께|모두|즉시|새로|먼저|향후|추후|계속|으로|에서|부터|까지|갖춰|갖추어|세워|키워|채워|비워|살려|늘려|올려|내려|빌려|갖춘|품은|살린|높인|지은|세운|나온|들어선|마련한|확보한|완비한|리모델링한|신축한|준공한|운영중인|임대중인|공실인|만실인|자리한|위치한|인접한|접한|적합한|유리한|가능한|용이한|우수한|쾌적한|편리한|수월한|돋보이는|어울리는|이어지는|연결되는|전환되는|고려되는|유지되는|기대되는|주목받는|선호하는|원하는|찾는|쓰는|운영하는|사용하는|검토하는|마련된|확보된|완비된|준공된|신축된|개선된|임차한|보유한|입주할|활용할|사용할|검토할|살펴볼|눈여겨볼|주목할|추천할)$/.test(token2)
  ) {
    return true;
  }
  return false;
}

// PII and ownership keywords
const PII_KEYWORDS = [
  '소유주',
  '소유자',
  '대표자',
  '명의자',
  '실소유',
  '법인소유',
  '개인소유',
  '임대인성함',
  '건물주성함',
];

/**
 * Checks if a hyphenated number like "11-47" or "117-3" is a parcel number vs safe floor/metric.
 */
function isForbiddenParcelNumber(matchStr: string, fullText: string): boolean {
  // Safe floor/metric ranges like B1-5F, 지하1층-지상5층, 1-2층, 3-5분, 4-5%, 80-90억, 100-200평
  // Note: Korean cadastral jimok '대' (e.g. "315-4 대 250평", "개별필지: 315-4 대") is a lot number, NOT vehicle unit '대'.
  const escaped = matchStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isCadastralJimokDae =
    new RegExp(`${escaped}\\s+대\\s*\\d[\\d,.]*\\s*(?:평|㎡|m2)`, 'i').test(fullText) ||
    new RegExp(`(?:개별필지|필지|지번|번지|소재지)[^\\n]{0,24}${escaped}\\s*대(?![가-힣])`, 'i').test(fullText);
  if (
    !isCadastralJimokDae &&
    (new RegExp(`(?:지하|지상|B|F|층|도보|수익률|연)\\s*${escaped}`, 'i').test(fullText) ||
      new RegExp(
        `${escaped}\\s*(?:층|F|분|%|년|억(?:대)?|만(?:원)?|평(?:대)?|개월|호)(?![가-힣])`,
        'i',
      ).test(fullText) ||
      new RegExp(`(?:주차|승강기|엘리베이터)\\s*[^\\n,;]{0,10}${escaped}\\s*대(?![가-힣])`, 'i').test(
        fullText,
      ))
  ) {
    return false;
  }
  // Safe date ranges like 2024-2025
  if (/20\d{2}-20\d{2}/.test(matchStr)) {
    return false;
  }
  // Explicit parcel pattern like "11-47번지" or standalone "11-47"
  if (/\b\d{1,5}-\d{1,5}(?:번지)?\b/.test(matchStr)) {
    return true;
  }
  return false;
}

/**
 * Detects sensitive parcel numbers, building names, PII, or unique brands in text.
 */
export function checkSensitivePoint(text: string, pointIndex: number): BlindViolation[] {
  const violations: BlindViolation[] = [];
  if (!text || typeof text !== 'string') return violations;

  // 0. Phone numbers, emails, and internal UAT/private memo markers BEFORE hyphenated parcel checks
  INTERNAL_MEMO_BRACKET_RE.lastIndex = 0;
  let internalBrMatch: RegExpExecArray | null;
  while ((internalBrMatch = INTERNAL_MEMO_BRACKET_RE.exec(text)) !== null) {
    violations.push({
      pointIndex,
      pointText: text,
      reason: '내부 메모·검증 표식은 고객 화면에 노출할 수 없어요.',
      keyword: internalBrMatch[0],
      severity: 'error',
    });
  }
  INTERNAL_UAT_TOKEN_RE.lastIndex = 0;
  let uatTokMatch: RegExpExecArray | null;
  while ((uatTokMatch = INTERNAL_UAT_TOKEN_RE.exec(text)) !== null) {
    if (!violations.some((v) => v.keyword && v.keyword.includes(uatTokMatch![0]))) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: '내부 검증 식별자는 고객 화면에 노출할 수 없어요.',
        keyword: uatTokMatch[0],
        severity: 'error',
      });
    }
  }
  if (/(?:검증용|임시)\s*메모|관계자\s*비공개\s*메모/.test(text)) {
    const metaHit = text.match(/(?:검증용|임시)\s*메모|관계자\s*비공개\s*메모/)![0];
    if (!violations.some((v) => v.keyword && v.keyword.includes(metaHit))) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: '내부 메모 문구는 고객 화면에 노출할 수 없어요.',
        keyword: metaHit,
        severity: 'error',
      });
    }
  }

  const phoneSpans: Array<[number, number]> = [];
  PHONE_PII_RE.lastIndex = 0;
  let phoneMatch: RegExpExecArray | null;
  while ((phoneMatch = PHONE_PII_RE.exec(text)) !== null) {
    phoneSpans.push([phoneMatch.index, phoneMatch.index + phoneMatch[0].length]);
    violations.push({
      pointIndex,
      pointText: text,
      reason: '연락처(전화번호)는 개인정보 보호를 위해 적을 수 없어요.',
      keyword: phoneMatch[0],
      severity: 'error',
    });
  }

  EMAIL_PII_RE.lastIndex = 0;
  let emailMatch: RegExpExecArray | null;
  while ((emailMatch = EMAIL_PII_RE.exec(text)) !== null) {
    violations.push({
      pointIndex,
      pointText: text,
      reason: '이메일 주소는 개인정보 보호를 위해 적을 수 없어요.',
      keyword: emailMatch[0],
      severity: 'error',
    });
  }

  // 1. Explicit parcel numbers: e.g. "117-3번지", "산 12-3", "45번지", "117-3번지의"
  const jibunMatch = text.match(
    /(?:산\s*)?(?:\b|^)\d{1,5}(?:-\d{1,5})?\s*번지(?=(?:에서|으로|부터|까지|[은는이가을를의에로과와도만])|[^\w가-힣]|$)/,
  );
  if (jibunMatch) {
    violations.push({
      pointIndex,
      pointText: text,
      reason: '상세 지번(번지)은 건물 위치 보호를 위해 적을 수 없어요.',
      keyword: jibunMatch[0],
      severity: 'error',
    });
  }

  // 2. Standalone hyphenated parcel: e.g. "11-47 (호산당빌딩)", "지하 1-2층, 역삼동 147-8"
  const hyphenRe = /\b\d{1,5}-\d{1,5}\b/g;
  let hMatch: RegExpExecArray | null;
  while ((hMatch = hyphenRe.exec(text)) !== null) {
    const num = hMatch[0];
    const start = hMatch.index;
    const end = start + num.length;
    const insidePhone = phoneSpans.some(([ps, pe]) => start >= ps && end <= pe);
    if (insidePhone) continue;
    const alreadyInJibun = jibunMatch ? jibunMatch[0].includes(num) : false;
    if (isForbiddenParcelNumber(num, text) && !alreadyInJibun) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: '지번 형식의 숫자는 건물 위치가 드러날 수 있어 적을 수 없어요.',
        keyword: num,
        severity: 'error',
      });
    }
  }

  // 2b. Road-name addresses with specific building numbers: e.g. "테헤란로 152", "테헤란로87길36", "연무장7길 11"
  // Exclude currency-particle phrases like "880만으로 2028".
  const ROAD_CURRENCY_TAIL_RE = /(?:억|천|만|원|평|㎡|년|개월|일|대|층|호)으?로$/;
  ROAD_ADDRESS_RE.lastIndex = 0;
  let rMatch: RegExpExecArray | null;
  while ((rMatch = ROAD_ADDRESS_RE.exec(text)) !== null) {
    const roadPart = rMatch[1].trim();
    const baseRoad = roadPart.replace(/\s*\d{1,4}(?:번)?길$/, '').trim();
    const prevSlice = text.slice(Math.max(0, rMatch.index - 6), rMatch.index);
    if (/\d\s*$/.test(prevSlice) && ROAD_CURRENCY_TAIL_RE.test(roadPart)) continue;
    if (!GENERIC_ROAD_TERMS.has(baseRoad) && !GENERIC_ROAD_TERMS.has(roadPart)) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: `도로명 상세 건물번호(${rMatch[0]})는 건물 위치가 드러날 수 있어 적을 수 없어요. (address_number)`,
        keyword: rMatch[0],
        severity: 'error',
      });
    }
  }

  // 2b-2. Numbered sub-street alleys without building number: e.g. "테헤란로25길 인근"
  SUB_ROAD_GIL_RE.lastIndex = 0;
  let subMatch: RegExpExecArray | null;
  while ((subMatch = SUB_ROAD_GIL_RE.exec(text)) !== null) {
    const alleyTok = subMatch[0].trim();
    const alreadyCaught = violations.some(
      (v) => v.keyword && v.keyword.includes(alleyTok),
    );
    if (!alreadyCaught) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: `세부 골목 도로명(${alleyTok})은 건물 위치가 드러날 수 있어 적을 수 없어요. (address_number)`,
        keyword: alleyTok,
        severity: 'error',
      });
    }
  }

  // 2c. Dong + single or multi-parcel numbers: e.g. "역삼동823", "성수동 1가 656", "양평동4가 117, 134 외 1필지"
  DONG_PARCEL_RE.lastIndex = 0;
  let dMatch: RegExpExecArray | null;
  while ((dMatch = DONG_PARCEL_RE.exec(text)) !== null) {
    const parcelNum = dMatch[2];
    const hasSecondaryLots = /[,/·]|\s외\s*\d*\s*필지/.test(dMatch[0]);
    const alreadyCaught =
      !hasSecondaryLots &&
      violations.some(
        (v) => v.keyword && (v.keyword.includes(parcelNum) || dMatch![0].includes(v.keyword)),
      );
    if (!alreadyCaught) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: `동·지번 상세 주소(${dMatch[0]})는 건물 위치 보호를 위해 적을 수 없어요. (address_number)`,
        keyword: dMatch[0],
        severity: 'error',
      });
    }
  }

  // 3. Building names: e.g. "호산당빌딩", "더 레드 빌딩", "W타워", "삼원 타워", "대성스퀘어", "THE.PARK Building"
  BUILDING_NAME_RE.lastIndex = 0;
  let bMatch: RegExpExecArray | null;
  while ((bMatch = BUILDING_NAME_RE.exec(text)) !== null) {
    const token1 = bMatch[1] || '';
    const token2 = bMatch[2];
    const hasSpace = Boolean(bMatch[3]);
    const suffix = bMatch[4];
    if (!isSafeBuildingPrefix(token2, hasSpace)) {
      // "R&D단지 빌딩" splits at '&' into token2='D단지'; keep generic R&D complex allowed
      const matchPrefix = text.slice(Math.max(0, bMatch.index - 4), bMatch.index + bMatch[0].length);
      if (/R&D\s*단지\s*(?:빌딩|사옥|센터|타워)/i.test(matchPrefix)) {
        continue;
      }
      const fullWord =
        token1 && COMPOUND_FIRST_TOKEN_RE.test(token1)
          ? `${token1} ${token2}${bMatch[3]}${suffix}`
          : `${token2}${bMatch[3]}${suffix}`;
      violations.push({
        pointIndex,
        pointText: text,
        reason: `건물 고유 명칭(${fullWord})은 위치가 드러나므로 적을 수 없어요.`,
        keyword: fullWord,
        severity: 'error',
      });
    }
  }
  ENGLISH_BUILDING_NAME_RE.lastIndex = 0;
  let ebMatch: RegExpExecArray | null;
  while ((ebMatch = ENGLISH_BUILDING_NAME_RE.exec(text)) !== null) {
    const prefix = ebMatch[1] || '';
    if (!isSafeEnglishBuildingPrefix(prefix)) {
      const fullWord = ebMatch[0].trim();
      if (!violations.some((v) => v.keyword && (v.keyword === fullWord || fullWord.includes(v.keyword)))) {
        violations.push({
          pointIndex,
          pointText: text,
          reason: `영문 건물 고유 명칭(${fullWord})은 위치가 드러나므로 적을 수 없어요.`,
          keyword: fullWord,
          severity: 'error',
        });
      }
    }
  }

  // 4. Sensitive tenant brand names
  for (const brand of SENSITIVE_BRANDS) {
    const brandRe = buildSensitiveBrandRegex(brand);
    if (brandRe.test(text)) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: `특정 브랜드 이름(${brand})은 위치가 드러날 수 있어 일반 업종(예: 유명 카페)으로 적어 주세요.`,
        keyword: brand,
        severity: 'error',
      });
    }
  }

  // 4b. Named clinic / pharmacy brands (e.g. "고은약국", "로뎀나무내과")
  NAMED_CLINIC_PHARMACY_RE.lastIndex = 0;
  let ncMatch: RegExpExecArray | null;
  while ((ncMatch = NAMED_CLINIC_PHARMACY_RE.exec(text)) !== null) {
    const prefix = ncMatch[1].trim();
    if (!GENERIC_CLINIC_PHARMACY_PREFIXES.has(prefix)) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: `특정 병원·약국 상호(${ncMatch[0]})는 위치가 드러날 수 있어 일반 진료과목(${ncMatch[2]})으로 적어 주세요.`,
        keyword: ncMatch[0],
        severity: 'error',
      });
    }
  }

  // 4c. Unconfirmed lease negotiations / disguised brand hints (e.g. "1층 대형 프랜차이즈 카페 입점 협의 중")
  const unconfirmedLeaseMatch = text.match(
    /(?:대형|유명)?\s*(?:프랜차이즈|브랜드)(?:\s*(?:카페|매장|점포|임차인))?\s*(?:입점|임차|계약)\s*(?:협의\s*중|논의\s*중|추진\s*중)/,
  );
  if (unconfirmedLeaseMatch) {
    violations.push({
      pointIndex,
      pointText: text,
      reason: `미확정 임차 협의 문구(${unconfirmedLeaseMatch[0].trim()})는 과장 광고 및 협상 노출 우려가 있어 입지·가시성 장점으로 적어 주세요.`,
      keyword: unconfirmedLeaseMatch[0].trim(),
      severity: 'error',
    });
  }

  // 5. PII and owner names
  ROLE_FOLLOWED_BY_NAME_PII_RE.lastIndex = 0;
  let roleNameMatch: RegExpExecArray | null;
  while ((roleNameMatch = ROLE_FOLLOWED_BY_NAME_PII_RE.exec(text)) !== null) {
    if (!isRoleFollowedByPersonName(roleNameMatch[2])) continue;
    violations.push({
      pointIndex,
      pointText: text,
      reason: `담당자·소유주 성명(${roleNameMatch[0]})은 적을 수 없어요.`,
      keyword: roleNameMatch[0],
      severity: 'error',
    });
  }
  for (const pii of PII_KEYWORDS) {
    if (text.includes(pii)) {
      violations.push({
        pointIndex,
        pointText: text,
        reason: `소유권 관련 식별 정보(${pii})는 적을 수 없어요.`,
        keyword: pii,
        severity: 'error',
      });
    }
  }
  EXECUTIVE_TITLE_PII_RE.lastIndex = 0;
  let exMatch: RegExpExecArray | null;
  while ((exMatch = EXECUTIVE_TITLE_PII_RE.exec(text)) !== null) {
    if (!isExecutiveTitlePiiMatch(exMatch[1])) continue;
    violations.push({
      pointIndex,
      pointText: text,
      reason: `담당자·소유주 직함 및 성명(${exMatch[1]})은 적을 수 없어요.`,
      keyword: exMatch[1],
      severity: 'error',
    });
  }

  // 6. Exact asking-price leakage in points/headline (preserving lease/deposit/rent/per-pyeong/range metrics)
  const askingPriceMatches = findExactAskingPriceLeakages(text);
  for (const matchedPrice of askingPriceMatches) {
    violations.push({
      pointIndex,
      pointText: text,
      reason: `정확한 매매 호가(${matchedPrice})는 구간 형태로 적어야 합니다. 블라인드 가격 구간으로 맞춰 주세요.`,
      keyword: matchedPrice,
      severity: 'error',
    });
  }

  return violations;
}

const LEASE_OR_NON_ASKING_PREFIX_RE =
  /(?:보증금|(?<![가-힣])보|월세|(?<![가-힣])월|임대료|임대\s*수익|관리비|전세(?:금)?|융자|대출|평당|연\s*수익|수익률?|매출|감정(?:가)?|공시(?:지가)?|시세|약정|계약금|중도금|잔금)(?:은|는|이|가)?\s*[:：]?\s*(?:(?:약|총|합계|각|최소|최대)\s*)*$/;

const LABELED_EXACT_ASKING_RE =
  /(?:매매\s*희망가|매각\s*희망가|총\s*매매가|매매가|매각가|매가|희망가|호가)\s*[:：]?\s*(?:약\s*)?\d+(?:,\d{3})*(?:\.\d+)?\s*(?:조(?:\s*\d+(?:,\d{3})*(?:\.\d+)?\s*억)?|억(?:\s*\d+(?:,\d{3})*\s*천|\s*\d+(?:,\d{3})*\s*만)?|천\s*만)(?:\s*원)?(?![~-]|(?:\s*(?:[~-]|대|이상|미만|부터|까지)))/g;

const UNLABELED_EXACT_ASKING_RE =
  /(?<![가-힣0-9.~-])(\d+(?:,\d{3})*(?:\.\d+)?\s*(?:조(?:\s*\d+(?:,\d{3})*\s*억)?|억(?:\s*\d+(?:,\d{3})*\s*(?:천|만))?)(?:\s*원)?)(?=\s*(?:매매|매각|급매|매물|건물|빌딩|사옥|협의|선|수준)?(?:\s|$|[,·/()]))/g;

export function findExactAskingPriceLeakages(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const hits: string[] = [];
  const seenSpans: Array<[number, number]> = [];

  const pushHit = (matchText: string, start: number, end: number) => {
    const clean = matchText.trim();
    if (!clean) return;
    if (seenSpans.some(([s, e]) => start < e && end > s)) return;
    seenSpans.push([start, end]);
    hits.push(clean);
  };

  LABELED_EXACT_ASKING_RE.lastIndex = 0;
  let lm: RegExpExecArray | null;
  while ((lm = LABELED_EXACT_ASKING_RE.exec(text)) !== null) {
    const tail = text.slice(lm.index + lm[0].length);
    if (/^\s*(?:[~-]|원\s*대|원?\s*이상|원?\s*미만)/.test(tail)) continue;
    pushHit(lm[0], lm.index, lm.index + lm[0].length);
  }

  UNLABELED_EXACT_ASKING_RE.lastIndex = 0;
  let um: RegExpExecArray | null;
  while ((um = UNLABELED_EXACT_ASKING_RE.exec(text)) !== null) {
    const start = um.index;
    const end = start + um[0].length;
    const before = text.slice(Math.max(0, start - 16), start);
    const tail = text.slice(end);
    if (/[~-]\s*$/.test(before)) continue;
    if (LEASE_OR_NON_ASKING_PREFIX_RE.test(before)) continue;
    if (/^\s*(?:[~-]|원?\s*대|원?\s*이상|원?\s*미만|부터|까지)/.test(tail)) continue;
    if (/^(?:수익|월세|임대|보증|관리|대출|융자)/.test(tail.trim())) continue;
    pushHit(um[0], start, end);
  }

  return hits;
}

/**
 * Suggests fallback region from Dong level to Gu level (e.g. "영등포구 양평동" -> "영등포구").
 */
export function suggestFallbackRegion(region?: string): string {
  if (!region || typeof region !== 'string') return '서울시';
  const trimmed = region.trim();

  // Pattern: "서울특별시 강남구 신사동", "서울 강남구 신사동", "서울시 강남구 역삼동", or "강남구 신사동"
  const match = trimmed.match(
    /^((?:(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|[가-힣]+(?:특별시|광역시|특별자치시|특별자치도|시|도))\s+)*[가-힣]+(?:구|군|시))\s+[가-힣0-9]+(?:동(?:\d+가)?|읍|면|가|리)/,
  );
  if (match) {
    return match[1];
  }

  // Standalone Dong fallback (e.g. "신사동" -> "강남구", "당산동" -> "영등포구")
  const cleanToken = trimmed.replace(/\s*인근$/, '').trim();
  if (STANDALONE_DONG_TO_GU[cleanToken]) {
    return STANDALONE_DONG_TO_GU[cleanToken];
  }
  if (/^[가-힣0-9]{2,8}(?:동(?:\d+가)?|읍|면|리)$/.test(cleanToken)) {
    return '서울시';
  }

  // If already at Gu level or cannot parse dong
  return trimmed;
}

function hasExactFloorOrNarrowAreaSpec(
  points: readonly string[],
  options?: BlindGuardOptions,
): boolean {
  if (typeof options?.floorCount === 'number' && options.floorCount > 0) return true;
  if (typeof options?.areaPyung === 'number' && options.areaPyung > 0) return true;
  if (typeof options?.areaBand === 'string' && options.areaBand.trim()) {
    const bandMatch = options.areaBand.match(/(\d+(?:\.\d+)?)\s*[~-]\s*(\d+(?:\.\d+)?)/);
    if (bandMatch) {
      const span = Math.abs(parseFloat(bandMatch[2]) - parseFloat(bandMatch[1]));
      if (span <= 50) return true;
    } else if (/\d+(?:\.\d+)?\s*(?:평|㎡)/.test(options.areaBand)) {
      return true;
    }
  }

  const joined = points.join(' ');
  const hasExactFloor = /(?:지상|지하|B\d+\s*[~-]\s*|\b)\d{1,2}\s*(?:층|F)(?![가-힣])/i.test(joined);
  if (hasExactFloor) return true;

  const bandInText = joined.match(/(\d+(?:\.\d+)?)\s*[~-]\s*(\d+(?:\.\d+)?)\s*평/);
  if (bandInText) {
    const span = Math.abs(parseFloat(bandInText[2]) - parseFloat(bandInText[1]));
    if (span <= 50) return true;
  }
  const hasExactArea = /(?:대지|연면적|전용)?\s*(?:약\s*)?\d{2,5}(?:\.\d+)?\s*(?:평|㎡)(?![가-힣~-])/.test(joined);
  return hasExactArea;
}

/**
 * Checks area k-anonymity based on region density and asset type rarity.
 */
export function checkAreaKAnonymity(
  region?: string,
  assetType?: string,
  buildingCountInRegion?: number,
  hasSpecificScale?: boolean,
): { shouldFallback: boolean; suggestedRegion: string; notice?: string } {
  const suggestedRegion = suggestFallbackRegion(region);
  const isRareAsset = isRareAssetType(assetType);
  const isLowDensity = typeof buildingCountInRegion === 'number' && buildingCountInRegion < 5;

  if (isRareAsset) {
    const scaleDetail = hasSpecificScale ? ' (층수·면적 병기 시 단일 건물 특정 우려)' : '';
    return {
      shouldFallback: true,
      suggestedRegion,
      notice: `희소 용도(${assetType || '특수용도'})${scaleDetail}는 동 단위로 적으면 건물이 특정될 수 있어 구 단위(${suggestedRegion}) 표기를 권장합니다.`,
    };
  }

  if (isLowDensity) {
    return {
      shouldFallback: true,
      suggestedRegion,
      notice: `해당 지역 내 동일 용도 매물이 5건 미만이어서, 상세 동 대신 구 단위(${suggestedRegion}) 표기를 권장합니다.`,
    };
  }

  return {
    shouldFallback: false,
    suggestedRegion: region || '권역 미정',
  };
}

function escapeBlindRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const EXACT_LEASE_AMOUNT_RE =
  /(?:현재\s*)?(?:총\s*)?(?:전세보증금|임대보증금|보증금|전세금|전세|계약\s*월세|월\s*임대료|월세|(?<![가-힣])월|(?<![가-힣])보)\s*(?:(?:총액|합계|총합|합산|합|총|약|각)\s*)*[:：]?\s*(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|\s*천\s*만?|\s*만))(?:\s*원)?/g;

/**
 * Detects exact (non-banded) lease/deposit/rent/jeonse amounts in public DealCard copy.
 * Kept separate from default `validateBlindPoints` so legacy whitelist tests and raw-memo
 * redaction chip extraction stay intact.
 */
export function findExactLeaseAmountLeakages(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const hits: string[] = [];
  const seenSpans: Array<[number, number]> = [];
  EXACT_LEASE_AMOUNT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EXACT_LEASE_AMOUNT_RE.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const before = text.slice(Math.max(0, start - 6), start);
    const tail = text.slice(end);
    if (/[~-]\s*$/.test(before)) continue;
    if (/^\s*(?:[~-]|대|이상|미만|이하|초과|내외)/.test(tail)) continue;
    if (seenSpans.some(([s, e]) => start < e && end > s)) continue;
    seenSpans.push([start, end]);
    hits.push(m[0].trim());
  }
  return hits;
}

export interface DealCardAreaLeakageContext {
  area?: string | null;
  areaMode?: 'exact' | 'band' | 'hidden';
  landAreaPyung?: number | null;
  gfaPyung?: number | null;
}

function resolveCardAreaBandSpanPy(ctx?: DealCardAreaLeakageContext): number | null {
  if (!ctx) return null;
  const area = String(ctx.area || '').trim();
  const rangeM = area.match(/(\d[\d,]*)\s*(?:~|-|평\s*이상\s*)(\d[\d,]*)\s*평(?:\s*미만)?/);
  if (rangeM) {
    const lo = parseFloat(rangeM[1].replace(/,/g, ''));
    const hi = parseFloat(rangeM[2].replace(/,/g, ''));
    if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) {
      return hi - lo;
    }
  }
  const py = ctx.landAreaPyung ?? ctx.gfaPyung ?? null;
  if (typeof py === 'number' && Number.isFinite(py) && py > 0 && ctx.areaMode === 'band') {
    if (py < 100) return 50;
    if (py < 1000) return 100;
    return 1000;
  }
  return null;
}

/**
 * Detects exact sqm/pyeong or area bands narrower than the card's public band inside
 * free-text DealCard copy (points, headline, pointBriefs). Never run on `card4.area`.
 */
export function findNarrowOrExactAreaLeakages(
  text: string,
  cardAreaContext?: DealCardAreaLeakageContext,
): string[] {
  if (!text || typeof text !== 'string') return [];
  if (cardAreaContext?.areaMode === 'exact') return [];
  const hits: string[] = [];
  const addHit = (val: string) => {
    const clean = val.trim();
    if (clean && !hits.includes(clean)) hits.push(clean);
  };

  // 1. Exact unbanded sqm (e.g. "대지 182.73㎡", "132.56㎡")
  const exactSqmRe =
    /(?:대지|토지|연면적|전용(?:면적)?|면적)?\s*(?:약\s*)?\d+(?:,\d{3})*(?:\.\d+)?\s*㎡(?![\s~-]*\d|\s*(?:미만|이상|대))/g;
  let m: RegExpExecArray | null;
  while ((m = exactSqmRe.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 10), m.index);
    if (/[~-]\s*$/.test(before)) continue;
    addHit(m[0]);
  }

  // 2. Exact unbanded pyeong (prefixed or standalone >= 10py, e.g. "대지 55.3평", "연남동 98평 개발부지")
  const exactPyRe =
    /(?:대지|토지|연면적|전용(?:면적)?)?\s*(?:약\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*평(?!\s*(?:[~-]|대|이상|미만|이하|초과|당))/g;
  while ((m = exactPyRe.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 6), m.index);
    if (/[~-]\s*$/.test(before) || /평당\s*$/.test(before)) continue;
    const pyVal = parseFloat(String(m[1] || '').replace(/,/g, ''));
    if (!Number.isFinite(pyVal) || pyVal < 10) continue;
    addHit(m[0]);
  }

  // 3. Narrow "N0평대" or narrow "A~B평" vs card public band / hidden policy
  const isHidden =
    cardAreaContext?.areaMode === 'hidden' ||
    /별도\s*문의/.test(String(cardAreaContext?.area || ''));
  const cardSpan = resolveCardAreaBandSpanPy(cardAreaContext);

  if (isHidden || (cardSpan !== null && cardSpan >= 50)) {
    const pyDaeRe = /(?:대지|토지|연면적|전용(?:면적)?)?\s*(?:약\s*)?\d+(?:,\d{3})*\s*평대/g;
    while ((m = pyDaeRe.exec(text)) !== null) {
      addHit(m[0]);
    }
    const narrowRangeRe =
      /(?:대지|토지|연면적|전용(?:면적)?)?\s*(?:약\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*[~-]\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*평/g;
    while ((m = narrowRangeRe.exec(text)) !== null) {
      const a = parseFloat(m[1].replace(/,/g, ''));
      const b = parseFloat(m[2].replace(/,/g, ''));
      if (isHidden || (cardSpan !== null && Number.isFinite(a) && Number.isFinite(b) && Math.abs(b - a) < cardSpan)) {
        addHit(m[0]);
      }
    }
  }

  return hits;
}

/**
 * Validates a list of 3 deal points against strict blind-guard rules.
 */
export function validateBlindPoints(
  points: string[],
  options?: BlindGuardOptions,
): BlindValidationResult {
  const violations: BlindViolation[] = [];
  const trimmedPoints = points.map((pt) => (pt || '').trim());

  const extraTenants = Array.from(
    new Set(
      (options?.extraBlockedTenants ?? [])
        .map((t) => String(t || '').trim())
        .filter((t) => t.length >= 2),
    ),
  );

  trimmedPoints.forEach((ptClean, idx) => {
    const pointViolations = checkSensitivePoint(ptClean, idx);
    violations.push(...pointViolations);

    for (const tenant of extraTenants) {
      const tenantRe = new RegExp(
        `(?<![가-힣A-Za-z0-9])${escapeBlindRegExp(tenant)}(?:에서는|에서|과는|와는|이랑|하고|[은는이가을를의에와과랑도만])?(?![가-힣A-Za-z0-9])`,
      );
      const tm = ptClean.match(tenantRe);
      if (tm && !violations.some((v) => v.pointIndex === idx && v.keyword === tm[0])) {
        violations.push({
          pointIndex: idx,
          pointText: ptClean,
          reason: `임차인 상호(${tenant})는 위치가 드러날 수 있어 일반 업종으로 적어 주세요.`,
          keyword: tm[0],
          severity: 'error',
        });
      }
    }
  });

  const joinedText = trimmedPoints.join(' ');
  // D2-Batch-B-01: Flag 4-way combined re-identification clues (동 + 정확 면적 + 역 도보 N분 + 코너)
  const hasDongClue = /(?:^|\s)[가-힣0-9]{1,8}(?:동(?:\d+가)?|읍|면|리)(?=\s|$|[·,])/.test(
    `${options?.region || ''} ${joinedText}`.trim(),
  );
  const hasExactNonBandedArea =
    /(?:연면적|대지)\s*\d{2,4}(?:\.\d+)?\s*평(?!\s*(?:이상|미만|대))/.test(joinedText);
  const hasStationWalkMin = /도보\s*\d{1,2}\s*분/.test(joinedText);
  const hasCornerClue = /코너/.test(joinedText);
  if (hasDongClue && hasExactNonBandedArea && hasStationWalkMin && hasCornerClue) {
    violations.push({
      pointIndex: 0,
      pointText: trimmedPoints[0] ?? joinedText,
      keyword: '조합 단서',
      reason:
        '이대로 보내면 어느 건물인지 알아낼 수 있어요. 면적을 넓은 구간으로 바꾸거나 입지 표현을 부드럽게 바꿔 주세요.',
      severity: 'error',
    });
  }
  const detectedRareInPoints = RARE_ASSET_SUBSTRINGS.find((kw) => joinedText.includes(kw));
  const hasSpecificScale = hasExactFloorOrNarrowAreaSpec(trimmedPoints, options);
  const effectiveAssetType =
    options?.assetType && isRareAssetType(options.assetType)
      ? options.assetType
      : detectedRareInPoints && hasSpecificScale
        ? detectedRareInPoints
        : options?.assetType;

  const kAnon = checkAreaKAnonymity(
    options?.region,
    effectiveAssetType,
    options?.buildingCountInRegion,
    hasSpecificScale,
  );

  let cleanedPoints = cleanBlindPoints(trimmedPoints);
  if (kAnon.shouldFallback && hasSpecificScale && isRareAssetType(effectiveAssetType)) {
    const guOnly = kAnon.suggestedRegion.replace(/^.*?\s+([가-힣]+(?:구|군|시))$/, '$1');
    cleanedPoints = cleanedPoints.map((pt) =>
      pt.replace(
        /([가-힣0-9]{2,8}(?:동(?:\d+가)?|읍|면|리))(?=\s|$|[·,])/g,
        (dongToken) => (dongToken.endsWith('구') ? dongToken : guOnly),
      ),
    );
  }

  return {
    isValid: violations.length === 0,
    cleanedPoints,
    violations,
    requiresDongToGuFallback: kAnon.shouldFallback,
    fallbackRegionNotice: kAnon.notice,
    suggestedRegion: kAnon.suggestedRegion,
  };
}

/**
 * Cleans blind points by replacing or masking detected sensitive terms.
 */
export function cleanBlindPoints(points: string[]): string[] {
  return points.map((text) => {
    let cleaned = text;

    // Strip internal UAT/private memo markers BEFORE other masking passes
    cleaned = cleaned
      .replace(INTERNAL_MEMO_META_LINE_RE, '')
      .replace(INTERNAL_MEMO_BRACKET_RE, '')
      .replace(INTERNAL_UAT_TOKEN_RE, '')
      .replace(/(?:검증용|임시)\s*메모\s*[:：]?/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[,·\s]+|[,·\s]+$/g, '');

    // Mask phone numbers and emails BEFORE hyphenated parcel checks (strip preceding '문의/연락/전화' label cleanly so '[연락처 비공개]' never leaks into customer copy)
    cleaned = cleaned
      .replace(/(?:[,·\s]*(?:문의|연락처|직통|전화)\s*[:：]?\s*)?01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, '')
      .replace(/(?:[,·\s]*(?:문의|연락처|직통|전화)\s*[:：]?\s*)?0(?:2|[3-6][1-5])[-\s.]?\d{3,4}[-\s.]?\d{4}/g, '');
    PHONE_PII_RE.lastIndex = 0;
    cleaned = cleaned.replace(PHONE_PII_RE, '');
    EMAIL_PII_RE.lastIndex = 0;
    cleaned = cleaned.replace(EMAIL_PII_RE, '');
    cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/^[,·\s]+|[,·\s]+$/g, '');

    // Mask dong + single or multi-parcel numbers FIRST so secondary comma-separated jibuns
    // (including integer-only jibuns like "양평동4가 117, 134 외 1필지" or "성수동 1가 656")
    // collapse cleanly into "${dong} 인근" without leaving dangling OO-OO or unmasked secondary lots
    const dongParcelCleanRe = new RegExp(`${DONG_PARCEL_RE.source}(\\s*인근)?`, 'g');
    cleaned = cleaned.replace(
      dongParcelCleanRe,
      (_match, dongPart: string) => `${dongPart.trim()} 인근`,
    );

    // Mask parcel numbers: e.g. "11-47번지" -> "OO번지"
    cleaned = cleaned.replace(
      /(?:산\s*)?(?:\b|^)\d{1,5}(?:-\d{1,5})?\s*번지(?:\s*외\s*\d*\s*필지)?(?=(?:에서|으로|부터|까지|[은는이가을를의에로과와도만])|[^\w가-힣]|$)/g,
      'OO번지',
    );

    // Mask road-name addresses with building numbers: e.g. "테헤란로 152" -> "테헤란로 인근",
    // while stripping numbered sub-street alleys ("테헤란로25길 37", "테헤란로25길 인근") completely.
    const roadAddressCleanRe = new RegExp(`${ROAD_ADDRESS_RE.source}(\\s*인근)?`, 'g');
    const roadCurrencyTailRe = /(?:억|천|만|원|평|㎡|년|개월|일|대|층|호)으?로$/;
    cleaned = cleaned.replace(
      roadAddressCleanRe,
      (match, roadPart: string, _num: string, _in: string, offset: number, fullStr: string) => {
        const trimmedRoad = roadPart.trim();
        const baseRoad = trimmedRoad.replace(/\s*\d{1,4}(?:번)?길$/, '').trim();
        const prevSlice = String(fullStr || '').slice(Math.max(0, offset - 6), offset);
        if (/\d\s*$/.test(prevSlice) && roadCurrencyTailRe.test(trimmedRoad)) {
          return match;
        }
        if (GENERIC_ROAD_TERMS.has(baseRoad) || GENERIC_ROAD_TERMS.has(trimmedRoad)) {
          return match;
        }
        if (/\d{1,4}(?:번)?길$/.test(trimmedRoad)) {
          return '';
        }
        return `${trimmedRoad} 인근`;
      },
    );
    const subRoadCleanRe = new RegExp(
      `${SUB_ROAD_GIL_RE.source}(?:\\s*(?:인근|변|앞|초입|이면))?`,
      'g',
    );
    cleaned = cleaned.replace(subRoadCleanRe, '');
    cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/^[,·\s]+|[,·\s]+$/g, '');

    cleaned = cleaned.replace(/\b\d{1,5}-\d{1,5}\b/g, (match) => {
      return isForbiddenParcelNumber(match, cleaned) ? 'OO-OO' : match;
    });

    // Clean parenthesized lot-number lists after "외 N필지": e.g. "외 2필지 (315-3, 315-7)" -> "다필지"
    cleaned = cleaned.replace(
      /외\s*\d+\s*필지\s*\((?:\s*(?:산\s*)?(?:OO-OO|\d{1,5}(?:-\d{1,5})?)\s*[,/·]?\s*)+\)/g,
      '다필지',
    );

    // Mask PII and executive titles BEFORE building names so "김철수 사장님 사옥" -> "관계자 사옥"
    EXECUTIVE_TITLE_PII_RE.lastIndex = 0;
    cleaned = cleaned.replace(EXECUTIVE_TITLE_PII_RE, (match) =>
      isExecutiveTitlePiiMatch(match) ? '관계자' : match,
    );
    // Mask role + person name (e.g. "소유주 김가상", "관계자 박민수") BEFORE PII_KEYWORDS replaces the role alone
    ROLE_FOLLOWED_BY_NAME_PII_RE.lastIndex = 0;
    cleaned = cleaned.replace(ROLE_FOLLOWED_BY_NAME_PII_RE, (match, _role: string, nameCandidate: string) =>
      isRoleFollowedByPersonName(nameCandidate) ? '관계자' : match,
    );
    for (const pii of PII_KEYWORDS) {
      cleaned = cleaned.replace(new RegExp(pii, 'g'), '관계자');
    }

    // Mask building names (preserving generic phrases and preceding non-compound tokens)
    BUILDING_NAME_RE.lastIndex = 0;
    cleaned = cleaned.replace(
      BUILDING_NAME_RE,
      (match, token1: string | undefined, token2: string, space: string, suffix: string, offset: number, source: string) => {
        if (isSafeBuildingPrefix(token2, Boolean(space))) return match;
        const matchCtx = source.slice(Math.max(0, offset - 4), offset + match.length);
        if (/R&D\s*단지\s*(?:빌딩|사옥|센터|타워)/i.test(matchCtx)) return match;
        if (token1 && COMPOUND_FIRST_TOKEN_RE.test(token1)) {
          return `OO${suffix}`;
        }
        return token1 ? `${token1} OO${suffix}` : `OO${suffix}`;
      },
    );
    ENGLISH_BUILDING_NAME_RE.lastIndex = 0;
    cleaned = cleaned.replace(
      ENGLISH_BUILDING_NAME_RE,
      (match, prefix: string) =>
        isSafeEnglishBuildingPrefix(prefix) ? match : '상업용 빌딩',
    );

    // Mask named clinics/pharmacies (e.g. "고은약국" -> "약국", "로뎀나무내과" -> "내과", never "의원")
    NAMED_CLINIC_PHARMACY_RE.lastIndex = 0;
    cleaned = cleaned.replace(
      NAMED_CLINIC_PHARMACY_RE,
      (match, prefix: string, suffix: string) =>
        GENERIC_CLINIC_PHARMACY_PREFIXES.has(prefix.trim()) ? match : suffix,
    );

    // Replace sensitive brands (preserve generic business category where helpful)
    for (const brand of SENSITIVE_BRANDS) {
      if (!cleaned.includes(brand)) continue;
      const brandRe = buildSensitiveBrandRegex(brand);
      if (AUTO_BRAND_MASK_SET.has(brand)) {
        cleaned = cleaned
          .replace(new RegExp(`(?<![가-힣])${brand}\\s*전시장`, 'g'), '자동차 전시장')
          .replace(brandRe, '자동차 브랜드');
      } else if (BANK_BRAND_MASK_SET.has(brand)) {
        cleaned = cleaned.replace(brandRe, '시중 은행');
      } else {
        cleaned = cleaned.replace(brandRe, '대형 프랜차이즈');
      }
    }

    // Sanitize unconfirmed franchise lease-negotiation phrases after brand masking
    cleaned = cleaned.replace(
      /(?:1층\s*)?(?:대형|유명)?\s*(?:프랜차이즈|브랜드)(?:\s*(?:카페|매장|점포|임차인))?\s*(?:입점|임차|계약)\s*(?:협의\s*중|논의\s*중|추진\s*중)/g,
      (m) => (/^1층/.test(m.trim()) ? '1층 대로변 가시성·임차 수요 우수' : '전면 상가 가시성·임차 수요 우수'),
    );

    // Mask exact asking prices in copy into blind price ranges (preserving lease/deposit metrics)
    const askingHits = findExactAskingPriceLeakages(cleaned);
    for (const hit of askingHits) {
      const krw = parseKoreanPriceKrw(hit);
      if (krw && krw > 0) {
        const banded = formatPriceRange(krw, 'standard');
        const labelPrefixMatch = hit.match(
          /^(매매\s*희망가|매각\s*희망가|총\s*매매가|매매가|매각가|매가|희망가|호가)\s*[:：]?\s*/,
        );
        const replacement = labelPrefixMatch ? `${labelPrefixMatch[1]} ${banded}` : banded;
        cleaned = cleaned.replace(hit, replacement);
      }
    }

    return cleaned;
  });
}

/**
 * Sanitizes broker phone numbers for public/preview rendering.
 * Rejects corrupted email-shaped auth placeholders (e.g. `01092423438@credeal.local`).
 */
export function sanitizeBrokerPhone(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('@')) return '';
  const cleaned = trimmed.replace(/[^0-9+\-\s()]/g, '').replace(/\s+/g, ' ').trim();
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 7) return '';
  return cleaned;
}

export interface SubjectiveNumericWarning {
  pointIndex: number;
  pointText: string;
  keyword: string;
  reason: string;
}

/**
 * Q5-1 중개인 원칙:
 * 수익률·면적 등 정량 숫자에 대한 주관적·정성적 수식어("양호한 수익률", "넓은 대지" 등) 금지.
 */
export const SUBJECTIVE_NUMERIC_PHRASE_RULES: ReadonlyArray<{
  pattern: RegExp;
  label: string;
  reason: string;
}> = [
  {
    pattern: /(?:양호한?|높은|우수한?|우량한?|뛰어난?|매력적인?|좋은|괜찮은|준수한?|탁월한?|안정적(?:인)?)\s*(?:임대\s*)?(?:수익률|연\s*수익률|배당|금리)/g,
    label: '주관적 수익률 수식어',
    reason: '수익률에 "양호한/높은" 같은 주관적 평가를 붙이지 말고, 수치 팩트나 현장 장점으로 적어 주세요.',
  },
  {
    pattern: /(?:수익률|연\s*수익률)(?:이|가)?\s*(?:양호|우수|높음|높은|탁월|매력)/g,
    label: '주관적 수익률 수식어',
    reason: '수익률 평가는 매수자마다 다르므로 주관적 판단 표현 대신 객관 팩트만 적어 주세요.',
  },
  {
    pattern: /(?:넓은|넉넉한?|알찬|풍부한?|우수한?|적정한?|쾌적한?|큰|거대한?)\s*(?:대지(?:면적)?|토지(?:면적)?|연면적|전용면적|면적|평수|규모)/g,
    label: '주관적 면적 수식어',
    reason: '면적·평수에 주관적 수식어("넓은/알찬" 등)를 붙이지 말고 현장 특장점을 적어 주세요.',
  },
];

const PURE_AREA_REPETITION_RE =
  /^(?:대지|토지|연면적|연|건축면적)\s*\d+(?:\.\d+)?\s*(?:평|㎡)(?:\s*[·,/]?\s*(?:대지|토지|연면적|연|건축면적)?\s*\d+(?:\.\d+)?\s*(?:평|㎡))+\s*$/;

export function isPureAreaRepetitionPoint(text: string): boolean {
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  return PURE_AREA_REPETITION_RE.test(trimmed);
}

/**
 * 딜카드 장점 3줄에서 수익률/면적의 주관적 수식어 또는 단순 면적 반복을 탐지한다.
 */
export function detectSubjectiveNumericPhrases(
  points: readonly string[],
): SubjectiveNumericWarning[] {
  const out: SubjectiveNumericWarning[] = [];
  points.forEach((raw, pointIndex) => {
    const pointText = String(raw || '').trim();
    if (!pointText) return;

    if (isPureAreaRepetitionPoint(pointText)) {
      out.push({
        pointIndex,
        pointText,
        keyword: pointText,
        reason: '상단 썸네일에 이미 표시된 면적 숫자만 반복되었습니다. 입지·외관·임차 장점을 적어 주세요.',
      });
      return;
    }

    for (const rule of SUBJECTIVE_NUMERIC_PHRASE_RULES) {
      const re = new RegExp(rule.pattern.source, rule.pattern.flags);
      const match = re.exec(pointText);
      if (match) {
        out.push({
          pointIndex,
          pointText,
          keyword: match[0],
          reason: rule.reason,
        });
        break;
      }
    }
  });
  return out;
}

/**
 * AI 생성/후처리 시 수익률·면적의 주관적 형용사 및 근거 없는 분양 상투어를 제거한다.
 */
export const ABSTRACT_CRE_CLICHE_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  replaceWith: string;
}> = [
  { pattern: /최적의\s*입지/g, replaceWith: '핵심 상권 입지' },
  { pattern: /최고의\s*입지/g, replaceWith: '주요 도로 접면 입지' },
  { pattern: /황금\s*입지/g, replaceWith: '핵심 동선 입지' },
  { pattern: /폭발적(?:인)?\s*미래\s*가치/g, replaceWith: '중장기 개발 여력' },
  { pattern: /시너지\s*(?:극대화|창출)/g, replaceWith: '업종 구성 효율화' },
  { pattern: /완벽한\s*컨디션/g, replaceWith: '준수한 설비 상태' },
  { pattern: /우량\s*자산/g, replaceWith: '검증 매물' },
  { pattern: /알짜배기\s*(?:매물|건물|빌딩)?/g, replaceWith: '실속 매물' },
];

export function stripAbstractCreCliches(text: string): string {
  let next = String(text || '').trim();
  if (!next) return '';
  for (const rule of ABSTRACT_CRE_CLICHE_PATTERNS) {
    next = next.replace(rule.pattern, rule.replaceWith);
  }
  return next.replace(/\s{2,}/g, ' ').trim();
}

export function stripSubjectiveNumericSpin(text: string): string {
  let next = String(text || '').trim();
  if (!next) return '';
  if (isPureAreaRepetitionPoint(next)) return '';

  next = stripAbstractCreCliches(next)
    .replace(
      /(?:양호한?|높은|우수한?|우량한?|뛰어난?|매력적인?|좋은|괜찮은|준수한?|탁월한?|안정적(?:인)?)\s*((?:임대\s*)?(?:수익률|연\s*수익률))/g,
      '$1',
    )
    .replace(
      /(?:넓은|넉넉한?|알찬|풍부한?|우수한?|적정한?|쾌적한?|큰|거대한?)\s*(대지(?:면적)?|토지(?:면적)?|연면적|전용면적|면적|평수|규모)/g,
      '$1',
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
  return next;
}
