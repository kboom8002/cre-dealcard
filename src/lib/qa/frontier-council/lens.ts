/**
 * @file src/lib/qa/frontier-council/lens.ts
 * @description Adversarial Provider Lenses (`CRE_PROVIDER_LENS_META v2.0`).
 *   70% CRE 60-Day Retrospective Defect Taxonomy + 30% Open-Ended Discovery (max 2 findings).
 *   Sample findings strictly anchor to `DEFAULT_COUNCIL_GROUNDING_CATALOG` and tuning personas only.
 */

import type { CouncilFindingInput } from './types';
import type { FrontierProvider } from './vocab';

export interface CreProviderLensSpec {
  provider: FrontierProvider;
  displayName: string;
  icon: string;
  lensTitleKo: string;
  focusSummaryKo: string;
  huntTargetsKo: readonly [string, string, string, string, string];
  sampleFinding: CouncilFindingInput;
}

export const CRE_PROVIDER_LENS_META: Record<FrontierProvider, CreProviderLensSpec> = {
  claude: {
    provider: 'claude',
    displayName: 'Claude (Anthropic)',
    icon: '🟣',
    lensTitleKo: '사실 단일성 · 교차 표면 계약 · 도메인 헌법 감사 (v2.0 · 60일 회고)',
    focusSummaryKo:
      '동일 자산 수치 불일치(Rule 75·76) · 작업실↔수신화면 Split-Brain · [라벨↔href] 의미 어긋남 · 5대 포스처 오염 · 법정한도/블라인드 경계 검증',
    huntTargetsKo: [
      '단일 해석기·점유 분모 위반(Rule 75·76): 동일 매물의 대지/연면적·월 임대료 합계·수익률이 딜카드 작업실, 고객 공개 화면(/dc, /im-lite), IM 요약 슬라이드(A02), 렌트롤(A24), 뉴스레터 추천 매물 간에 서로 다르게 표기되거나 비임대 호실(기계실·주차장)이 임대율 분모에 섞인 지점을 대조하세요.',
      '작업실 미리보기 ↔ 실제 산출물 인과 단절(Split-Brain): 중개사 홈 요약 건수↔작업실 목록, 뉴스레터 스튜디오 제목 미리보기↔실제 이메일 제목, IM 편집기 저장 배지↔실제 슬라이드 반영 상태 사이의 피드백 고리가 끊긴 지점을 색출하세요.',
      '라벨 ↔ 목적지(href/동작) 어긋남: 증거 번들의 [인터랙티브 링크 맵]에서 단추·탭·CTA 문구가 약속하는 결과(PPTX/벡터 PDF 저장, 공유 링크 복사, 소통함 회신, 목록 복귀)와 실제 이동 경로·모달 동작이 어긋나는 곳을 찾으세요.',
      '포스처 격리 위반(Rule 26~30): 수익형(income)·사옥형(owner_occupied)·개발형(development)·운영형(operating)·매매형(trading) 슬라이드에 타 포스처 전용 지표나 무관한 고정 상투어가 침투한 곳을 찾으세요.',
      '도메인 헌법·법정 경계 위반(Rule 77): 공식 조회 출처 없이 용도지역 추정치를 "법정 건폐율/용적률"로 단정 표기하거나, 참고 금리 벤치마크를 공공통계로 오인케 하는 표기, 블라인드 매물 경계 위반을 점검하세요.',
    ],
    sampleFinding: {
      surfaceKind: 'web',
      routePath: '/im-lite/f1111111-1111-1111-1111-111111111111',
      targetAxisId: 'C1_provenance_honesty',
      rootCause: 'CONTRACT_CHOICE',
      severity: 'major',
      selectorOrAnchor: 'im-lite-deck-viewer',
      spanQuote: '연면적 1,240.5㎡ 임대중 호실 기준 월 임대료 합계',
      numericClaim: {
        claimedValue: '3,200만 원',
        factId: 'IM-WEB-RENT',
      },
      affectedPersonas: ['BRK-UX-03', 'BRK-UX-09'],
      huntOrigin: 'taxonomy',
      titleKo: '공개 IM 뷰어 월 임대료 합계에 보증금·관리비 포함 여부 기준 병기 보강',
      summaryKo:
        '월 임대료 합계 옆에 보증금 총액 및 부가세·관리비 별도 기준을 한 줄로 함께 명시하면 수신 매수자의 추가 확인 질문을 줄일 수 있습니다.',
      suggestedFixKo:
        'im-lite 요약 제원 줄에 "(보증금 별도 · 임대중 호실 기준)" 보조 라벨을 병기합니다.',
    },
  },
  chatgpt: {
    provider: 'chatgpt',
    displayName: 'ChatGPT (OpenAI)',
    icon: '🟢',
    lensTitleKo: '상업용 부동산 어휘 · 단위/분모 정밀도 · 카피 품격 감사 (v2.0 · 60일 회고)',
    focusSummaryKo:
      '슬라이드/섹션 복붙 중복 문장(Rule 4) · 단위/분모 혼선(㎡/평, Gross vs NOI) · 금지 어휘/회피 문구(Rule 01) · 무맥락 기호/(0)건 빈 칩 · 중개사 눈높이 카피 점검',
    huntTargetsKo: [
      '슬라이드·섹션 간 문장 복붙 중복(Rule 4 · PPTX-H1): IM 핵심 투자 포인트와 입지·요약 슬라이드, 또는 뉴스레터 헤드라인·브리핑·추천 매물 브릿지에 동일 문장이 토씨까지 중복 삽입된 곳을 최우선 색출하세요.',
      '단위·분모·세무 기준 혼선: ㎡와 평 병기 누락/혼재, 억 원과 만 원 자릿수 어색함, 월 임대료 합계의 보증금·관리비 포함 여부 및 연 환산 수익률(Gross vs 보증금 운용수익 반영 NOI Cap Rate) 분모 정의 누락을 정밀 점검하세요.',
      '도메인 금지 어휘·회피 문구·내부 코드 잔재(Rule 01): "추후 확인 요망", "데이터 부족", 내부 통계 시리즈 코드, 과장 홍보 은유 등 중개사·건물주 신뢰를 깎는 표현이나 구용어 화석을 찾으세요.',
      '무맥락 기호 · (0)건 빈 칩 · 독성 토큰: 범례 없는 약어·기호, 결과가 0건인 빈 필터 칩 노출, NaN·undefined·미치환 플레이스홀더 잔재를 찾으세요.',
      '중개사·건물주 눈높이 카피 품질: 뉴스레터 3줄 브리핑·카카오 인사말·딜카드 한 줄 후킹에서 어색한 조사 결합, 알맹이 없는 시황 상투어, 한글 풀이 없는 영문 금융 약어 나열을 지적하세요.',
    ],
    sampleFinding: {
      surfaceKind: 'newsletter',
      artifactRef: { edition: 'monthly', section: 'briefing' },
      targetAxisId: 'C1_provenance_honesty',
      rootCause: 'CONTRACT_CHOICE',
      severity: 'minor',
      selectorOrAnchor: 'nl-three-line-summary',
      spanQuote: '한국은행 기준금리 동결 기조 속 역세권 중소형 근생',
      affectedPersonas: ['BRK-UX-07'],
      huntOrigin: 'taxonomy',
      titleKo: '월간 뉴스레터 3줄 브리핑 내 지표 기준월 숫자 명시 강화',
      summaryKo:
        '한국은행·한국부동산원 출처가 언급되어 있으나 독자가 최신성을 즉시 체감할 수 있도록 기준월 표기를 첫 줄에 고정하면 설득력이 높아집니다.',
      suggestedFixKo:
        '브리핑 첫 줄 말미에 "(기준월 명시)" 포매터 슬롯을 기본 노출합니다.',
    },
  },
  gemini: {
    provider: 'gemini',
    displayName: 'Gemini (Google)',
    icon: '🔵',
    lensTitleKo: '멀티모달 시각 물리 · 슬라이드 조판 · 모바일 인체공학 감사 (v2.0 · 60일 회고)',
    focusSummaryKo:
      '슬라이드 제목 32자 초과/박스 넘침 · 390px 넘침/펼침 후 0px 충돌 · 스태킹/렌트롤 밀도 · 명도비/<16px/<44px · 키보드 가림 및 375x660 카톡 인앱 점검',
    huntTargetsKo: [
      'IM 슬라이드 제목 예산(32자) 초과 및 조판 물리 결함: 16:9 슬라이드 내 긴 헤드라인·건물명·렌트롤 행으로 인한 2줄 깨짐, 박스 밖 텍스트 넘침, 말줄임 절단, 한글(CJK) 폰트 대체·깨짐을 밀착 인화지에서 찾으세요.',
      '모바일(375~390px) 가로 넘침 및 펼침 후 간격 붕괴: 초기 화면뿐 아니라 아코디언(<details>)·바텀시트 펼침 후(Post-Expand) 가로 스크롤 발생이나 인접 요소 간 0px 충돌을 찾으세요.',
      '지적도·외관 사진 크롭 및 표·다이어그램 밀도: 다필지 지적도·외관 비율 왜곡, 지도 오버레이 라벨 겹침, 스태킹 플랜(A22)·렌트롤 표(A24)·뉴스레터 지표 표의 글자 과밀과 합계 행 구분선 약화를 점검하세요.',
      '명도 대비 · 터치 영역 · iOS 자동 확대 위험: 라이트 종이 위 흐린 회색 보조 텍스트(WCAG AA 미달), 44px 미만 좁은 단추/칩, 16px 미만 입력창으로 인한 모바일 화면 강제 확대를 색출하세요.',
      '가상 키보드 고정 바 가림 및 카톡 인앱 뷰포트: 모바일 편집 시 하단 고정 액션바가 입력칸을 가리거나 375x660 카톡 인앱 첫 화면에서 핵심 행동 단추·제목 첫 28자가 밀려 잘린 곳을 점검하세요.',
    ],
    sampleFinding: {
      surfaceKind: 'im_slide',
      artifactRef: { posture: 'income', archetype: 'A24', slideIndex: 6 },
      targetAxisId: 'U2_visual_ergonomics',
      rootCause: 'IMPL_DEFECT',
      severity: 'major',
      selectorOrAnchor: 'A24',
      spanQuote: 'RENT ROLL 층별 임대 현황 1F 임차인 A',
      affectedPersonas: ['BRK-UX-04', 'BRK-UX-08'],
      huntOrigin: 'taxonomy',
      titleKo: '렌트롤(A24) 비임대 행과 임대중 합계 행 사이 시각적 구분선 강화',
      summaryKo:
        '기계실·주차장 비임대 행 바로 아래에 임대중 합계 행이 이어질 때 모바일 축소 열람 시 합계 모집단 경계가 한눈에 구분되도록 구분선 두께 대비를 높일 필요가 있습니다.',
      suggestedFixKo:
        'A24 렌트롤 표에서 임대중 합계 행 상단 보더 두께와 배경 톤 대비를 한 단계 강화합니다.',
    },
  },
};
