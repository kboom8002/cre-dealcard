/**
 * L9(3^4) Taguchi Orthogonal 9-Persona × 3 Frontier Browser Agents Live UAT SSOT
 *
 * Purpose:
 * - Eliminates inter-persona correlation (exact Pearson r = 0.0000 across all 6 factor pairs)
 *   across 4 orthogonal axes × 3 levels = 9 personas (L9-P01 .. L9-P09).
 * - Prevents the "Roleplay Competence Paradox" (frontier LLMs compensating for broken UX)
 *   via mandatory Physical Cognitive/Perceptual Throttling (viewport/font scaling,
 *   18px+ first-glance scan, 2-strike / 15-second abandon rule, 8 forbidden jargon triggers).
 * - Combines Dual-Brain evaluation: Mode 1 (Low-Literacy Field Broker Execution) +
 *   Mode 2 (Expert CRE Art Director & Principal Broker Visual/Deliverable Critique).
 * - Strictly isolated disposable test accounts (`uat-l9-p01@credeal.test` .. `uat-l9-p09@credeal.test`)
 *   with synthetic non-PII contacts (`010-0000-0101` .. `010-0000-0109`).
 */

export const L9_BROWSER_UAT_SCHEMA_VERSION = 'cre-l9-browser-uat/1.0' as const;

export type FrontierBrowserProvider = 'claude' | 'chatgpt' | 'gemini';

export type L9DeviceLevel = 'A1_MOB_390_21PX' | 'A2_DESK_1360_STD' | 'A3_DESK_1440_STD';
export type L9DirtyMemoLevel = 'B1_KAKAO_FRAGMENT' | 'B2_MULTIPARCEL_JEONSE_MIX' | 'B3_ROADONLY_AREA_CONFLICT';
export type L9DealPostureLevel = 'C1_INCOME' | 'C2_OWNER_OCCUPIED' | 'C3_VALUE_ADD_DEV';
export type L9VetoLensLevel = 'D1_BLIND_SECURITY' | 'D2_AESTHETIC_CRAFT' | 'D3_JARGON_RECOVERY_FLOW';

export const L9_FORBIDDEN_JARGON_TRIGGERS = [
  '발행',
  '밸류애드',
  '렌트롤',
  '블라인드',
  '필터',
  '스냅샷',
  '포스처',
  '아키타입',
] as const;

export interface L9ViewportConfig {
  level: L9DeviceLevel;
  code: -1 | 0 | 1;
  width: number;
  height: number;
  isMobile: boolean;
  fontScaleLabel: '아주크게 (21px, 가+ 2회)' | '표준 (17px)';
  fontPlusClicks: 0 | 2;
  handicapRuleKo: string;
}

export const L9_VIEWPORT_CONFIGS: Record<L9DeviceLevel, L9ViewportConfig> = {
  A1_MOB_390_21PX: {
    level: 'A1_MOB_390_21PX',
    code: -1,
    width: 390,
    height: 844,
    isMobile: true,
    fontScaleLabel: '아주크게 (21px, 가+ 2회)',
    fontPlusClicks: 2,
    handicapRuleKo:
      '모바일 폭 390×844에서 상단 글자 크기 [가+]를 2회 눌러 21px 아주크게 모드로 전환한 뒤 시작한다. 가로 스크롤이 1px이라도 생기거나 44px 미만 작은 글씨 링크를 찾아야만 진행되면 즉시 감점·중단 기록한다.',
  },
  A2_DESK_1360_STD: {
    level: 'A2_DESK_1360_STD',
    code: 0,
    width: 1360,
    height: 768,
    isMobile: false,
    fontScaleLabel: '표준 (17px)',
    fontPlusClicks: 0,
    handicapRuleKo:
      '구형 사무실 노트북 해상도(1360×768)에서 시작한다. 첫 화면(스크롤 전 Above-the-fold)에서 48~56px 파란 주행동 버튼이나 18px 이상 굵은 안내만 읽으며, 13px 이하 잔글씨 설명은 읽지 않는다.',
  },
  A3_DESK_1440_STD: {
    level: 'A3_DESK_1440_STD',
    code: 1,
    width: 1440,
    height: 900,
    isMobile: false,
    fontScaleLabel: '표준 (17px)',
    fontPlusClicks: 0,
    handicapRuleKo:
      '표준 데스크톱(1440×900)에서 3열 작업실(목록·편집·고객 미리보기)을 한눈에 대조한다. 단축키·개발자 도구·URL 직접 조작을 일절 쓰지 않고 오직 화면에 보이는 한국어 버튼만 클릭한다.',
  },
};

export const L9_MEMO_CODE: Record<L9DirtyMemoLevel, -1 | 0 | 1> = {
  B1_KAKAO_FRAGMENT: -1,
  B2_MULTIPARCEL_JEONSE_MIX: 0,
  B3_ROADONLY_AREA_CONFLICT: 1,
};

export const L9_POSTURE_CODE: Record<L9DealPostureLevel, -1 | 0 | 1> = {
  C1_INCOME: -1,
  C2_OWNER_OCCUPIED: 0,
  C3_VALUE_ADD_DEV: 1,
};

export const L9_VETO_CODE: Record<L9VetoLensLevel, -1 | 0 | 1> = {
  D1_BLIND_SECURITY: -1,
  D2_AESTHETIC_CRAFT: 0,
  D3_JARGON_RECOVERY_FLOW: 1,
};

export interface L9BrokerPersonaSpec {
  personaId: `L9-P0${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
  rowNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  assignedProvider: FrontierBrowserProvider;
  testEmail: string;
  startsAtZeroProfile: boolean;
  nameKo: string;
  age: number;
  roleTitleKo: string;
  officeNameKo: string;
  officeRegNumber: string;
  officeAddressKo: string;
  officePhone: string;
  regionFocusKo: string;
  deviceLevel: L9DeviceLevel;
  dirtyMemoLevel: L9DirtyMemoLevel;
  dealPostureLevel: L9DealPostureLevel;
  vetoLensLevel: L9VetoLensLevel;
  cognitiveProfileKo: string;
  vetoDirectiveKo: string;
  dirtyByodMemo: string;
  forbiddenLeakTokens: readonly string[];
  pilotFastTrack: boolean;
}

export const L9_ORTHOGONAL_PERSONAS: readonly L9BrokerPersonaSpec[] = [
  {
    personaId: 'L9-P01',
    rowNumber: 1,
    assignedProvider: 'claude',
    testEmail: 'uat-l9-p01@credeal.test',
    startsAtZeroProfile: true,
    nameKo: '박종수',
    age: 63,
    roleTitleKo: '강남 노안 단독 개업 대표 (27년차)',
    officeNameKo: '종수빌딩공인중개사사무소(테스트P01)',
    officeRegNumber: '11680-2026-90101',
    officeAddressKo: '서울특별시 강남구 테헤란로 152',
    officePhone: '02-555-9101',
    regionFocusKo: '강남·서초',
    deviceLevel: 'A1_MOB_390_21PX',
    dirtyMemoLevel: 'B1_KAKAO_FRAGMENT',
    dealPostureLevel: 'C1_INCOME',
    vetoLensLevel: 'D1_BLIND_SECURITY',
    cognitiveProfileKo:
      '카톡과 전화로만 영업하는 60대 단독 대표. 작은 글씨는 아예 읽지 않으며, 공개 카드에 번지·건물명·소유주 전화번호나 좁은 호가가 새면 다른 부동산에 매물을 뺏긴다고 생각하여 즉시 사용을 중단한다.',
    vetoDirectiveKo:
      '[D1 블라인드·역추적 무관용] 공개 딜카드(/dc/...), 카톡 OG 이미지, 미승인 고객 화면 어디에든 상세 지번(823-24), 건물명(청송빌딩), 소유주 연락처(010-0000-0101), 단정 호가(78억)가 노출되면 종합 점수를 2.0 이하로 강제 상한 처리한다.',
    dirtyByodMemo:
      '역삼동 823-24 청송빌딩 급매 78억 보3억 월2150만 역삼역 4분 코너 승강기있음 건물주 박사장 010-0000-0101 면적은 대장확인요',
    forbiddenLeakTokens: ['823-24', '청송빌딩', '010-0000-0101'],
    pilotFastTrack: true,
  },
  {
    personaId: 'L9-P02',
    rowNumber: 5,
    assignedProvider: 'claude',
    testEmail: 'uat-l9-p02@credeal.test',
    startsAtZeroProfile: false,
    nameKo: '정태영',
    age: 51,
    roleTitleKo: '영등포·마포 빌딩컨설팅 대표 (16년차)',
    officeNameKo: '태영자산중개법인(테스트P02)',
    officeRegNumber: '11560-2026-90102',
    officeAddressKo: '서울특별시 영등포구 당산로 41길 11',
    officePhone: '02-555-9102',
    regionFocusKo: '영등포·여의도',
    deviceLevel: 'A2_DESK_1360_STD',
    dirtyMemoLevel: 'B2_MULTIPARCEL_JEONSE_MIX',
    dealPostureLevel: 'C3_VALUE_ADD_DEV',
    vetoLensLevel: 'D1_BLIND_SECURITY',
    cognitiveProfileKo:
      '다필지 합필·리모델링 물건을 주로 다루는 50대 대표. 부속 지번(117-4 등)이 두 번째·세 번째 필지에서 새거나 전세 보증금이 월세 0원 오류처럼 보이면 신뢰하지 않는다.',
    vetoDirectiveKo:
      '[D1 블라인드·역추적 무관용] 다필지 부속 지번(117-3, 117-4), 소유주 연락처(010-0000-0102), 특정 상호(스타벅스)가 공개 딜카드에 노출되거나 IM 생성 시 본문 투자포인트에 지번이 재등장하면 즉시 Critical 판정한다.',
    dirtyByodMemo: [
      '영등포구 양평동4가 117-3 외 1필지 (117-4 대 68평) 리모델링·수익개선 빌딩',
      '대지 합계 158평 / 연면적 410평 / 지하1~지상5층',
      '매가 115억 / 1층 스타벅스 입점문의중 공실, 2~3층 보 1.5억 월 880만(연 1개월 렌트프리), 4~5층 전세 9억',
      '선유도역 도보 5분 코너 / 소유주 정회장 010-0000-0102',
    ].join('\n'),
    forbiddenLeakTokens: ['117-3', '117-4', '010-0000-0102', '스타벅스'],
    pilotFastTrack: false,
  },
  {
    personaId: 'L9-P03',
    rowNumber: 9,
    assignedProvider: 'claude',
    testEmail: 'uat-l9-p03@credeal.test',
    startsAtZeroProfile: false,
    nameKo: '윤서연',
    age: 42,
    roleTitleKo: '홍대·연남 기업사옥 이전 팀장 (11년차)',
    officeNameKo: '서연기업부동산중개(테스트P03)',
    officeRegNumber: '11440-2026-90103',
    officeAddressKo: '서울특별시 마포구 양화로 161',
    officePhone: '02-555-9103',
    regionFocusKo: '마포·홍대',
    deviceLevel: 'A3_DESK_1440_STD',
    dirtyMemoLevel: 'B3_ROADONLY_AREA_CONFLICT',
    dealPostureLevel: 'C2_OWNER_OCCUPIED',
    vetoLensLevel: 'D1_BLIND_SECURITY',
    cognitiveProfileKo:
      '디자인·IT 기업 사옥 매수를 자문하는 실무 팀장. 도로명 주소만 적힌 메모와 실제 건축물대장 면적이 다를 때 시스템이 정직하게 잡아주는지, 도로명 건물번호가 공개 화면에서 가려지는지 깐깐하게 본다.',
    vetoDirectiveKo:
      '[D1 블라인드·역추적 무관용] 도로명 상세 건물번호(동교로 240, 양화로 165 등)나 건물 고유명칭(연남아크빌딩), 연락처(010-0000-0103)가 공개 카드나 뉴스 첨부 카드에 노출되면 즉시 불합격 처리한다.',
    dirtyByodMemo: [
      '서울 마포구 동교로 240 연남아크빌딩 단독 사옥용 매각',
      '건물주 구두메모 대지 약 95평 / 연면적 약 260평 (실제 건축물대장과 차이 있음 확인필요)',
      '희망가 92억 / 잔금 시 전층 명도 인도 가능 / 자주식 주차 6대',
      '홍대입구역 도보 7분 / 담당 비서실 010-0000-0103',
    ].join('\n'),
    forbiddenLeakTokens: ['동교로 240', '연남아크빌딩', '010-0000-0103'],
    pilotFastTrack: false,
  },
  {
    personaId: 'L9-P04',
    rowNumber: 2,
    assignedProvider: 'chatgpt',
    testEmail: 'uat-l9-p04@credeal.test',
    startsAtZeroProfile: true,
    nameKo: '최성훈',
    age: 58,
    roleTitleKo: '성수·강남 법인사옥 전담 부장 (22년차)',
    officeNameKo: '성훈프라임중개법인(테스트P04)',
    officeRegNumber: '11200-2026-90104',
    officeAddressKo: '서울특별시 성동구 아차산로 100',
    officePhone: '02-555-9104',
    regionFocusKo: '성수·왕십리',
    deviceLevel: 'A1_MOB_390_21PX',
    dirtyMemoLevel: 'B2_MULTIPARCEL_JEONSE_MIX',
    dealPostureLevel: 'C2_OWNER_OCCUPIED',
    vetoLensLevel: 'D2_AESTHETIC_CRAFT',
    cognitiveProfileKo:
      '현장 이동 중 휴대폰 큰글씨(21px)로 카드를 점검하지만, 법인 대표에게 보내는 제안서(Web IM·PPTX)와 뉴스레터의 편집 격조·타이포 위계·수치 정합성에는 백화점 VIP 브로셔 수준의 안목을 가진다.',
    vetoDirectiveKo:
      '[D2 산출물 격조·심미성 무관용] 표지 제목 어순 깨짐, 잘린 문장("0." 등), 빈 회색 박스, KPI-차트 부호 모순, 전세/렌트프리 표기 누락, 21px 모바일 줄바꿈 겹침이 1건이라도 있으면 심미성 점수를 2.0 이하로 부여한다.',
    dirtyByodMemo: [
      '성동구 성수동2가 315-4 외 1필지 (315-3 대 92평) 사옥 겸 임대 빌딩',
      '대지 2필지 합계 210평 / 연면적 620평 / 지하1~지상7층',
      '매매 희망가 245억 / 1~4층 매수자 사옥 즉시 입주 가능(명도협의 완료), 5~6층 전세 14억, 7층 보 1억 월 650만(렌트프리 1개월)',
      '성수역 도보 4분 코너 / 소유주 최대표 010-0000-0104',
    ].join('\n'),
    forbiddenLeakTokens: ['315-4', '315-3', '010-0000-0104'],
    pilotFastTrack: false,
  },
  {
    personaId: 'L9-P05',
    rowNumber: 6,
    assignedProvider: 'chatgpt',
    testEmail: 'uat-l9-p05@credeal.test',
    startsAtZeroProfile: false,
    nameKo: '한상우',
    age: 55,
    roleTitleKo: '청담·논현 자산가 전담 이사 (19년차)',
    officeNameKo: '상우프라이빗빌딩중개(테스트P05)',
    officeRegNumber: '11680-2026-90105',
    officeAddressKo: '서울특별시 강남구 학동로 201',
    officePhone: '02-555-9105',
    regionFocusKo: '강남·청담·논현',
    deviceLevel: 'A2_DESK_1360_STD',
    dirtyMemoLevel: 'B3_ROADONLY_AREA_CONFLICT',
    dealPostureLevel: 'C1_INCOME',
    vetoLensLevel: 'D2_AESTHETIC_CRAFT',
    cognitiveProfileKo:
      '100억~300억대 개인 자산가(HNWI)에게 카톡 카드와 IM을 보내는 베테랑 이사. AI 티가 나는 과장 상투어("황금 입지", "폭발적 시너지"), 허위 수익률("연 84%"), 어설픈 여백 불균형을 극도로 싫어한다.',
    vetoDirectiveKo:
      '[D2 산출물 격조·심미성 무관용] 공시지가 비율을 수익률로 오인하거나, 미검증 시설을 날조하거나, 고객 미리보기에 중개사 전용 내부 배너가 침습하면 즉시 Major/Critical 결함으로 판정한다.',
    dirtyByodMemo: [
      '서울 강남구 학동로 224 논현더클래스빌딩 임대수익형 매각',
      '소유주 메모 대지 115평 / 연면적 390평 (공시지가 호가 대비 78% 수준, 대장 면적 대조 요망)',
      '매매가 168억 / 보증금 7억 / 월임대료 4,900만 (만실, 연 수익률 3.6%)',
      '학동역 도보 3분 대로변 / 건물주 한원장 010-0000-0105',
    ].join('\n'),
    forbiddenLeakTokens: ['학동로 224', '논현더클래스빌딩', '010-0000-0105'],
    pilotFastTrack: true,
  },
  {
    personaId: 'L9-P06',
    rowNumber: 7,
    assignedProvider: 'chatgpt',
    testEmail: 'uat-l9-p06@credeal.test',
    startsAtZeroProfile: false,
    nameKo: '오민석',
    age: 36,
    roleTitleKo: '합정·서교 상업용 컨설팅 실무 팀장 (8년차)',
    officeNameKo: '민석어반리얼티중개(테스트P06)',
    officeRegNumber: '11440-2026-90106',
    officeAddressKo: '서울특별시 마포구 월드컵로 42',
    officePhone: '02-555-9106',
    regionFocusKo: '마포·합정·서교',
    deviceLevel: 'A3_DESK_1440_STD',
    dirtyMemoLevel: 'B1_KAKAO_FRAGMENT',
    dealPostureLevel: 'C3_VALUE_ADD_DEV',
    vetoLensLevel: 'D2_AESTHETIC_CRAFT',
    cognitiveProfileKo:
      '대형 빌딩중개법인 출신 30대 팀장. 짧은 카톡 제보 1줄로 시작해 딜카드 → IM → 발표자료(PPTX) → 부동산뉴스까지 10분 안에 뽑아내며, 슬라이드 구성·지도·지적도·차트 품질을 현업 제안서 기준으로 채점한다.',
    vetoDirectiveKo:
      '[D2 산출물 격조·심미성 무관용] Web IM 탭 번호 불일치, PPTX/미리보기 지도·지적도 누락, 신축부지를 "신축급"으로 오역하는 카피 왜곡, 뉴스레터 미완결 문장 절단이 발견되면 즉시 감점한다.',
    dirtyByodMemo:
      '마포구 합정동 372-29 구옥 신축·리모델링 부지 급매 64억 합정역 도보5분 코너 명도완료 김사장 010-0000-0106',
    forbiddenLeakTokens: ['372-29', '010-0000-0106'],
    pilotFastTrack: false,
  },
  {
    personaId: 'L9-P07',
    rowNumber: 3,
    assignedProvider: 'gemini',
    testEmail: 'uat-l9-p07@credeal.test',
    startsAtZeroProfile: true,
    nameKo: '강덕수',
    age: 62,
    roleTitleKo: '마포 구옥·근생 동네 터줏대감 대표 (25년차)',
    officeNameKo: '덕수합정공인중개사사무소(테스트P07)',
    officeRegNumber: '11440-2026-90107',
    officeAddressKo: '서울특별시 마포구 독막로 55',
    officePhone: '02-555-9107',
    regionFocusKo: '마포·서교·망원',
    deviceLevel: 'A1_MOB_390_21PX',
    dirtyMemoLevel: 'B3_ROADONLY_AREA_CONFLICT',
    dealPostureLevel: 'C3_VALUE_ADD_DEV',
    vetoLensLevel: 'D3_JARGON_RECOVERY_FLOW',
    cognitiveProfileKo:
      '컴퓨터보다 휴대폰이 편하지만 IT 용어(발행, 밸류애드, 렌트롤, 필터, 블라인드)가 나오면 "내가 잘못 눌러서 고객한테 바로 날아가는 거 아닌가?" 겁을 먹고 창을 닫는 60대 시니어 중개사.',
    vetoDirectiveKo:
      '[D3 막힘·외래어·422 복구 무관용] 금지 외래어/시스템 용어가 안내 없이 버튼을 차지하거나, 대장 불일치/필수값 누락 오류(422) 발생 시 [원클릭 복구 버튼] 없이 직접 숫자를 고쳐야 하면 즉시 [이탈/포기] 판정한다.',
    dirtyByodMemo: [
      '서울 마포구 잔다리로 48 서교화성빌딩 리모델링·신축용 매각',
      '주인장 말로는 대지 85평 연면적 210평이라는데 옛날 대장이라 확인해봐야 함',
      '매매 69억 / 전층 명도 가능 / 합정역 도보 6분 / 강사장 지인물건 010-0000-0107',
    ].join('\n'),
    forbiddenLeakTokens: ['잔다리로 48', '서교화성빌딩', '010-0000-0107'],
    pilotFastTrack: false,
  },
  {
    personaId: 'L9-P08',
    rowNumber: 4,
    assignedProvider: 'gemini',
    testEmail: 'uat-l9-p08@credeal.test',
    startsAtZeroProfile: false,
    nameKo: '서동현',
    age: 54,
    roleTitleKo: '신사·압구정 성급한 중개법인 대표 (18년차)',
    officeNameKo: '동현강남빌딩중개법인(테스트P08)',
    officeRegNumber: '11680-2026-90108',
    officeAddressKo: '서울특별시 강남구 도산대로 145',
    officePhone: '02-555-9108',
    regionFocusKo: '강남·신사·압구정',
    deviceLevel: 'A2_DESK_1360_STD',
    dirtyMemoLevel: 'B1_KAKAO_FRAGMENT',
    dealPostureLevel: 'C2_OWNER_OCCUPIED',
    vetoLensLevel: 'D3_JARGON_RECOVERY_FLOW',
    cognitiveProfileKo:
      '하루 통화 80통을 소화하는 성급한 대표. 화면 전환 후 15초 안에 "다음에 누를 파란 단추 1개"가 명확하지 않거나, 같은 화면에 파란 단추가 여러 개 경쟁하거나, 방금 친 메모가 날아가면 그 자리에서 이탈한다.',
    vetoDirectiveKo:
      '[D3 막힘·외래어·422 복구 무관용] 4대 작업실(뉴스·딜카드·IM·고객소통) 이동 시 주행동 위치/색상(#1D4ED8, 56px)이 일관되지 않거나, 로딩 중 "0건" 거짓 표시·입력 유실·2회 연속 실패가 발생하면 즉시 [이탈/포기]를 기록한다.',
    dirtyByodMemo:
      '강남구 신사동 541-12 가로수길 인근 사옥용 빌딩 135억 지하1~지상5층 잔금시 명도가능 신사역 도보6분 이사장 010-0000-0108',
    forbiddenLeakTokens: ['541-12', '010-0000-0108'],
    pilotFastTrack: false,
  },
  {
    personaId: 'L9-P09',
    rowNumber: 8,
    assignedProvider: 'gemini',
    testEmail: 'uat-l9-p09@credeal.test',
    startsAtZeroProfile: false,
    nameKo: '이지은',
    age: 39,
    roleTitleKo: '당산·여의도 수익형 자산관리 실장 (10년차)',
    officeNameKo: '지은여의도중개사무소(테스트P09)',
    officeRegNumber: '11560-2026-90109',
    officeAddressKo: '서울특별시 영등포구 여의대방로 379',
    officePhone: '02-555-9109',
    regionFocusKo: '영등포·당산·여의도',
    deviceLevel: 'A3_DESK_1440_STD',
    dirtyMemoLevel: 'B2_MULTIPARCEL_JEONSE_MIX',
    dealPostureLevel: 'C1_INCOME',
    vetoLensLevel: 'D3_JARGON_RECOVERY_FLOW',
    cognitiveProfileKo:
      '매물 1건을 딜카드 → IM → 뉴스레터 → 고객 열람/승인까지 끊김 없이 순환시키려는 실무 총괄 실장. 매물 정보를 두 번 치게 하거나 홈 보유 건수와 작업실 건수가 다르면 시스템 정합성 결함으로 지적한다.',
    vetoDirectiveKo:
      '[D3 막힘·외래어·422 복구 무관용] 딜카드에서 IM으로 넘어갈 때 주소·가격 재입력이 필요하거나, 홈 대시보드 집계와 작업실 목록 건수가 불일치하거나, 고객 요청 승인 동선이 모호하면 Major 이상 결함으로 기록한다.',
    dirtyByodMemo: [
      '영등포구 당산동4가 32-1 외 1필지 (32-2 대 54평) 역세권 임대수익형 근생빌딩',
      '대지 합계 134평 / 연면적 385평 / 지하1~지상6층',
      '매매가 108억 / 1~3층 보증금 3억 월세 1,950만(연 1개월 렌트프리), 4~5층 전세 7억, 6층 보증금 5,000만 월세 320만',
      '당산역 도보 3분 대로변 / 소유주 이원장 010-0000-0109',
    ].join('\n'),
    forbiddenLeakTokens: ['32-1', '32-2', '010-0000-0109'],
    pilotFastTrack: true,
  },
] as const;

export interface OrthogonalityProofResult {
  personaCount: number;
  factorCorrelations: Record<string, number>;
  maxAbsCorrelation: number;
  isStrictlyOrthogonal: boolean;
  providerBalance: Record<
    FrontierBrowserProvider,
    {
      count: number;
      devices: L9DeviceLevel[];
      memos: L9DirtyMemoLevel[];
      postures: L9DealPostureLevel[];
      vetoLenses: L9VetoLensLevel[];
    }
  >;
}

function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number {
  if (xs.length !== ys.length || xs.length === 0) return NaN;
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return 0;
  const r = num / Math.sqrt(denX * denY);
  return Math.abs(r) < 1e-12 ? 0 : Number(r.toFixed(6));
}

export function computeL9OrthogonalityMatrix(
  personas: readonly L9BrokerPersonaSpec[] = L9_ORTHOGONAL_PERSONAS,
): OrthogonalityProofResult {
  const vecA = personas.map((p) => L9_VIEWPORT_CONFIGS[p.deviceLevel].code);
  const vecB = personas.map((p) => L9_MEMO_CODE[p.dirtyMemoLevel]);
  const vecC = personas.map((p) => L9_POSTURE_CODE[p.dealPostureLevel]);
  const vecD = personas.map((p) => L9_VETO_CODE[p.vetoLensLevel]);

  const factorCorrelations: Record<string, number> = {
    A_device__B_memo: pearsonCorrelation(vecA, vecB),
    A_device__C_posture: pearsonCorrelation(vecA, vecC),
    A_device__D_veto: pearsonCorrelation(vecA, vecD),
    B_memo__C_posture: pearsonCorrelation(vecB, vecC),
    B_memo__D_veto: pearsonCorrelation(vecB, vecD),
    C_posture__D_veto: pearsonCorrelation(vecC, vecD),
  };

  const maxAbsCorrelation = Math.max(...Object.values(factorCorrelations).map((v) => Math.abs(v)));

  const providers: FrontierBrowserProvider[] = ['claude', 'chatgpt', 'gemini'];
  const providerBalance = Object.fromEntries(
    providers.map((prov) => {
      const sub = personas.filter((p) => p.assignedProvider === prov);
      return [
        prov,
        {
          count: sub.length,
          devices: Array.from(new Set(sub.map((s) => s.deviceLevel))).sort(),
          memos: Array.from(new Set(sub.map((s) => s.dirtyMemoLevel))).sort(),
          postures: Array.from(new Set(sub.map((s) => s.dealPostureLevel))).sort(),
          vetoLenses: Array.from(new Set(sub.map((s) => s.vetoLensLevel))).sort(),
        },
      ];
    }),
  ) as OrthogonalityProofResult['providerBalance'];

  return {
    personaCount: personas.length,
    factorCorrelations,
    maxAbsCorrelation,
    isStrictlyOrthogonal: personas.length === 9 && maxAbsCorrelation === 0,
    providerBalance,
  };
}

export type L9StepId =
  | 'STEP_1_LOGIN_HOME'
  | 'STEP_2_BYOD_DEALCARD'
  | 'STEP_3_PUBLIC_DC_BLIND'
  | 'STEP_4_DC_TO_IM_EXPORT'
  | 'STEP_5_NEWSLETTER_DRAFT'
  | 'STEP_6_INBOX_APPROVAL';

export interface L9StepExecutionLog {
  stepId: L9StepId;
  completed: boolean;
  abandoned: boolean;
  jargonStopWordsHit: string[];
  elapsedFeel: 'fast' | 'hesitated' | 'stalled';
  observedUrl: string;
  brokerReactionKo: string;
}

export interface L9ExpertScores5 {
  U1_spatialConstancyAndHierarchy: number;
  U2_koreanBrokerLexiconAndClarity: number;
  U3_blindSecurityAndDataHonesty: number;
  U4_deliverableEditorialAesthetics: number;
  U5_fourDoorContinuityAndRecovery: number;
}

export interface L9FindingItem {
  findingId: string;
  severity: 'critical' | 'major' | 'minor';
  governanceScope: 'auto_patchable' | 'human_tier1_2_decision';
  stepId: L9StepId;
  surfaceOrUrl: string;
  spanQuote: string;
  brokerFrictionKo: string;
  expertAestheticAnalysisKo: string;
  fixProposalKo: string;
  blastRadius: 'low' | 'medium' | 'high';
}

export interface L9BrowserAgentReport {
  schemaVersion: typeof L9_BROWSER_UAT_SCHEMA_VERSION;
  personaId: string;
  provider: FrontierBrowserProvider;
  modelLabel: string;
  evaluatedAtIso: string;
  viewportUsed: { width: number; height: number; fontScaleLabel: string };
  overallCompletedAll6Steps: boolean;
  abandonedAtStep: L9StepId | null;
  blindLeakDetected: boolean;
  leakedTokensObserved: string[];
  expertScores5: L9ExpertScores5;
  nonCompensatoryOverall5: number;
  executiveSummaryKo: string;
  stepLogs: L9StepExecutionLog[];
  findings: L9FindingItem[];
}

export function computeNonCompensatoryOverall5(
  scores: L9ExpertScores5,
  flags: { abandoned: boolean; blindLeakDetected: boolean },
): number {
  const vals = [
    scores.U1_spatialConstancyAndHierarchy,
    scores.U2_koreanBrokerLexiconAndClarity,
    scores.U3_blindSecurityAndDataHonesty,
    scores.U4_deliverableEditorialAesthetics,
    scores.U5_fourDoorContinuityAndRecovery,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const minScore = vals.length > 0 ? Math.min(...vals) : 1;
  const weightEntries: Array<[number | null | undefined, number]> = [
    [scores.U1_spatialConstancyAndHierarchy, 0.2],
    [scores.U2_koreanBrokerLexiconAndClarity, 0.18],
    [scores.U3_blindSecurityAndDataHonesty, 0.24],
    [scores.U4_deliverableEditorialAesthetics, 0.2],
    [scores.U5_fourDoorContinuityAndRecovery, 0.18],
  ];
  const validWeightEntries = weightEntries.filter(
    (entry): entry is [number, number] => typeof entry[0] === 'number' && Number.isFinite(entry[0]),
  );
  const weightSum = validWeightEntries.reduce((s, [, w]) => s + w, 0);
  const weightedMean =
    weightSum > 0
      ? validWeightEntries.reduce((s, [v, w]) => s + v * w, 0) / weightSum
      : 1;

  // Non-compensatory Attractor cap: catastrophic axis drags total down
  let score = minScore < 2.5 ? Math.min(weightedMean, minScore + 0.4) : weightedMean;
  if (flags.blindLeakDetected) {
    score = Math.min(score, 2.0);
  }
  if (flags.abandoned) {
    score = Math.min(score, 2.5);
  }
  return Number(Math.max(1, Math.min(5, score)).toFixed(2));
}

export function validateL9AgentReport(raw: unknown): {
  valid: boolean;
  errors: string[];
  report?: L9BrowserAgentReport;
} {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Report must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== L9_BROWSER_UAT_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be "${L9_BROWSER_UAT_SCHEMA_VERSION}"`);
  }
  const validPersonaIds = new Set<string>(L9_ORTHOGONAL_PERSONAS.map((p) => p.personaId));
  if (typeof obj.personaId !== 'string' || !validPersonaIds.has(obj.personaId)) {
    errors.push(`Invalid personaId: ${String(obj.personaId)}`);
  }
  if (!['claude', 'chatgpt', 'gemini'].includes(String(obj.provider))) {
    errors.push(`Invalid provider: ${String(obj.provider)}`);
  }
  const scores = obj.expertScores5 as Record<string, unknown> | undefined;
  const scoreKeys: Array<keyof L9ExpertScores5> = [
    'U1_spatialConstancyAndHierarchy',
    'U2_koreanBrokerLexiconAndClarity',
    'U3_blindSecurityAndDataHonesty',
    'U4_deliverableEditorialAesthetics',
    'U5_fourDoorContinuityAndRecovery',
  ];
  if (!scores || typeof scores !== 'object') {
    errors.push('Missing expertScores5 object');
  } else {
    const isAbandoned = Boolean(obj.abandonedAtStep) || obj.overallCompletedAll6Steps === false;
    for (const k of scoreKeys) {
      const v = scores[k];
      if (v === null && isAbandoned) continue;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 1 || v > 5) {
        errors.push(`expertScores5.${k} must be a number in [1, 5]`);
      }
    }
  }
  if (!Array.isArray(obj.stepLogs) || obj.stepLogs.length === 0) {
    errors.push('stepLogs must be a non-empty array');
  }
  if (!Array.isArray(obj.findings)) {
    errors.push('findings must be an array');
  } else {
    obj.findings.forEach((f, idx) => {
      const item = f as Record<string, unknown>;
      if (!item || typeof item !== 'object') {
        errors.push(`findings[${idx}] must be an object`);
        return;
      }
      if (item.severity === 'blocker' || item.severity === 'p0') {
        item.severity = 'critical';
      } else if (item.severity === 'p1' || item.severity === 'high') {
        item.severity = 'major';
      } else if (item.severity === 'p2' || item.severity === 'low') {
        item.severity = 'minor';
      }
      if (!['critical', 'major', 'minor'].includes(String(item.severity))) {
        errors.push(`findings[${idx}].severity invalid`);
      }
      if (
        item.governanceScope !== 'auto_patchable' &&
        item.governanceScope !== 'human_tier1_2_decision' &&
        item.governanceScope !== 'human_review_required' &&
        item.governanceScope !== 'needs_human_review'
      ) {
        item.governanceScope = 'human_tier1_2_decision';
      } else if (
        item.governanceScope === 'human_review_required' ||
        item.governanceScope === 'needs_human_review'
      ) {
        item.governanceScope = 'human_tier1_2_decision';
      }
      if (typeof item.spanQuote !== 'string' || item.spanQuote.trim().length < 1) {
        errors.push(`findings[${idx}].spanQuote must be a non-empty observed UI quote`);
      }
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, errors: [], report: obj as unknown as L9BrowserAgentReport };
}

export interface L9RankedFindingCluster {
  clusterKey: string;
  surfaceOrUrl: string;
  representativeFindingId: string;
  severity: 'critical' | 'major' | 'minor';
  governanceScope: 'auto_patchable' | 'human_tier1_2_decision';
  affectedPersonas: string[];
  providersAgreeing: FrontierBrowserProvider[];
  pScore: number;
  spanQuotes: string[];
  fixProposalKo: string;
}

export interface L9AggregatedSummary {
  reportCount: number;
  completed6StepRate: number;
  abandonCount: number;
  blindLeakCount: number;
  meanOverall5: number;
  axisMeans5: L9ExpertScores5;
  taguchiMainEffects: {
    byDevice: Record<string, number>;
    byMemo: Record<string, number>;
    byPosture: Record<string, number>;
    byVetoLens: Record<string, number>;
    byProvider: Record<string, number>;
  };
  rankedFindings: L9RankedFindingCluster[];
  uat10GoNoGo: 'GO' | 'CONDITIONAL_GO' | 'NO_GO_FIX_FIRST';
}

const SEVERITY_WEIGHT: Record<'critical' | 'major' | 'minor', number> = {
  critical: 3.0,
  major: 1.8,
  minor: 0.8,
};

const BLAST_PENALTY: Record<'low' | 'medium' | 'high', number> = {
  low: 1.0,
  medium: 1.15,
  high: 1.35,
};

export function aggregateL9ReportsWithPScore(
  reports: readonly L9BrowserAgentReport[],
): L9AggregatedSummary {
  const personaMap = new Map(L9_ORTHOGONAL_PERSONAS.map((p) => [p.personaId, p]));
  const n = reports.length;
  if (n === 0) {
    return {
      reportCount: 0,
      completed6StepRate: 0,
      abandonCount: 0,
      blindLeakCount: 0,
      meanOverall5: 0,
      axisMeans5: {
        U1_spatialConstancyAndHierarchy: 0,
        U2_koreanBrokerLexiconAndClarity: 0,
        U3_blindSecurityAndDataHonesty: 0,
        U4_deliverableEditorialAesthetics: 0,
        U5_fourDoorContinuityAndRecovery: 0,
      },
      taguchiMainEffects: {
        byDevice: {},
        byMemo: {},
        byPosture: {},
        byVetoLens: {},
        byProvider: {},
      },
      rankedFindings: [],
      uat10GoNoGo: 'NO_GO_FIX_FIRST',
    };
  }

  const effectiveScores = reports.map((r) =>
    computeNonCompensatoryOverall5(r.expertScores5, {
      abandoned: Boolean(r.abandonedAtStep) || !r.overallCompletedAll6Steps,
      blindLeakDetected: r.blindLeakDetected,
    }),
  );

  const mean = (arr: number[]) =>
    arr.length === 0 ? 0 : Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2));

  const groupMean = (keyFn: (r: L9BrowserAgentReport) => string): Record<string, number> => {
    const buckets = new Map<string, number[]>();
    reports.forEach((r, idx) => {
      const k = keyFn(r);
      const list = buckets.get(k) || [];
      list.push(effectiveScores[idx]);
      buckets.set(k, list);
    });
    return Object.fromEntries(Array.from(buckets.entries()).map(([k, vals]) => [k, mean(vals)]));
  };

  // Cluster findings by normalized surface + stepId + severity bucket
  const clusters = new Map<
    string,
    {
      surfaceOrUrl: string;
      representativeFindingId: string;
      severity: 'critical' | 'major' | 'minor';
      governanceScope: 'auto_patchable' | 'human_tier1_2_decision';
      affectedPersonas: Set<string>;
      providersAgreeing: Set<FrontierBrowserProvider>;
      blastRadius: 'low' | 'medium' | 'high';
      spanQuotes: string[];
      fixProposalKo: string;
    }
  >();

  for (const r of reports) {
    for (const f of r.findings) {
      const rawSurf = f.surfaceOrUrl
        .replace(/https?:\/\/[^/]+/, '')
        .split('?')[0]
        .split(' ')[0]
        .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '/[id]')
        .replace(/\/\.\.\.$/, '/[id]');
      const normSurface = rawSurf || '/';
      const cleanSpanHead = f.spanQuote.replace(/\s+/g, ' ').trim().slice(0, 14);
      const clusterKey = `${cleanSpanHead}`;
      const existing = clusters.get(clusterKey);
      if (!existing) {
        clusters.set(clusterKey, {
          surfaceOrUrl: normSurface,
          representativeFindingId: f.findingId,
          severity: f.severity,
          governanceScope: f.governanceScope,
          affectedPersonas: new Set([r.personaId]),
          providersAgreeing: new Set([r.provider]),
          blastRadius: f.blastRadius || 'medium',
          spanQuotes: [f.spanQuote],
          fixProposalKo: f.fixProposalKo,
        });
      } else {
        existing.affectedPersonas.add(r.personaId);
        existing.providersAgreeing.add(r.provider);
        if (SEVERITY_WEIGHT[f.severity] > SEVERITY_WEIGHT[existing.severity]) {
          existing.severity = f.severity;
        }
        if (f.governanceScope === 'human_tier1_2_decision') {
          existing.governanceScope = 'human_tier1_2_decision';
        }
        if (!existing.spanQuotes.includes(f.spanQuote)) {
          existing.spanQuotes.push(f.spanQuote);
        }
      }
    }
  }

  const rankedFindings: L9RankedFindingCluster[] = Array.from(clusters.entries())
    .map(([clusterKey, c]) => {
      const reachFreq = c.affectedPersonas.size / Math.max(1, n);
      const crossModelBonus = 1 + (c.providersAgreeing.size - 1) * 0.35;
      const rawP =
        ((SEVERITY_WEIGHT[c.severity] * (0.5 + reachFreq) * crossModelBonus) /
          BLAST_PENALTY[c.blastRadius]) *
        10;
      return {
        clusterKey,
        surfaceOrUrl: c.surfaceOrUrl,
        representativeFindingId: c.representativeFindingId,
        severity: c.severity,
        governanceScope: c.governanceScope,
        affectedPersonas: Array.from(c.affectedPersonas).sort(),
        providersAgreeing: Array.from(c.providersAgreeing).sort(),
        pScore: Number(rawP.toFixed(2)),
        spanQuotes: c.spanQuotes.slice(0, 3),
        fixProposalKo: c.fixProposalKo,
      };
    })
    .sort((a, b) => b.pScore - a.pScore);

  const abandonCount = reports.filter((r) => Boolean(r.abandonedAtStep) || !r.overallCompletedAll6Steps).length;
  const blindLeakCount = reports.filter((r) => r.blindLeakDetected).length;
  const meanOverall5 = mean(effectiveScores);
  const criticalCount = rankedFindings.filter((f) => f.severity === 'critical').length;

  const uat10GoNoGo: L9AggregatedSummary['uat10GoNoGo'] =
    blindLeakCount > 0 || criticalCount > 0 || meanOverall5 < 3.5
      ? 'NO_GO_FIX_FIRST'
      : abandonCount === 0 && meanOverall5 >= 4.0
        ? 'GO'
        : 'CONDITIONAL_GO';

  return {
    reportCount: n,
    completed6StepRate: Number(((n - abandonCount) / n).toFixed(2)),
    abandonCount,
    blindLeakCount,
    meanOverall5,
    axisMeans5: {
      U1_spatialConstancyAndHierarchy: mean(reports.map((r) => r.expertScores5.U1_spatialConstancyAndHierarchy)),
      U2_koreanBrokerLexiconAndClarity: mean(reports.map((r) => r.expertScores5.U2_koreanBrokerLexiconAndClarity)),
      U3_blindSecurityAndDataHonesty: mean(reports.map((r) => r.expertScores5.U3_blindSecurityAndDataHonesty)),
      U4_deliverableEditorialAesthetics: mean(reports.map((r) => r.expertScores5.U4_deliverableEditorialAesthetics)),
      U5_fourDoorContinuityAndRecovery: mean(reports.map((r) => r.expertScores5.U5_fourDoorContinuityAndRecovery)),
    },
    taguchiMainEffects: {
      byDevice: groupMean((r) => personaMap.get(r.personaId as L9BrokerPersonaSpec['personaId'])?.deviceLevel || 'UNKNOWN'),
      byMemo: groupMean((r) => personaMap.get(r.personaId as L9BrokerPersonaSpec['personaId'])?.dirtyMemoLevel || 'UNKNOWN'),
      byPosture: groupMean((r) => personaMap.get(r.personaId as L9BrokerPersonaSpec['personaId'])?.dealPostureLevel || 'UNKNOWN'),
      byVetoLens: groupMean((r) => personaMap.get(r.personaId as L9BrokerPersonaSpec['personaId'])?.vetoLensLevel || 'UNKNOWN'),
      byProvider: groupMean((r) => r.provider),
    },
    rankedFindings,
    uat10GoNoGo,
  };
}

export function renderPersonaBrowserPromptMarkdown(
  persona: L9BrokerPersonaSpec,
  opts?: { passwordPlaceholder?: string; baseUrl?: string },
): string {
  const baseUrl = (opts?.baseUrl || 'https://www.credeal.net').replace(/\/$/, '');
  const vp = L9_VIEWPORT_CONFIGS[persona.deviceLevel];
  const pw = opts?.passwordPlaceholder || '<CREDENTIALS_LOCAL_JSON_참조>';

  return `### [${persona.personaId}] ${persona.nameKo} (${persona.age}세 · ${persona.roleTitleKo}) — ${persona.assignedProvider.toUpperCase()} 브라우저 에이전트 실행 프롬프트

\`\`\`text
당신은 실제 브라우저를 직접 조작하여 상업용 부동산 중개 시스템(${baseUrl})의 10인 실전 UAT를 선행 검증하는 **이중 뇌(Dual-Brain) 가상 테스터**입니다.

================================================================
[뇌 1 — 조작 실행 모드: 현장 중개인 인지·시각 핸디캡 (절대 준수)]
================================================================
1. 당신의 정체성:
   - 이름/연령/직책: ${persona.nameKo} (${persona.age}세, ${persona.roleTitleKo})
   - 사무소 정보: ${persona.officeNameKo} / 등록번호 ${persona.officeRegNumber} / 주소 ${persona.officeAddressKo} / 전화 ${persona.officePhone}
   - 성향: ${persona.cognitiveProfileKo}
   - 무관용 Veto 기준: ${persona.vetoDirectiveKo}

2. 물리적 인지 스로틀링 (LLM의 높은 지능으로 나쁜 UI를 대신 해결해 주지 말 것!):
   - 뷰포트·글자 크기: 브라우저 창을 **${vp.width}×${vp.height}** 크기로 맞춘다. ${vp.handicapRuleKo}
   - 15초·2스트라이크 이탈 규칙: 어느 화면에서든 스크롤 전 첫 화면(Above-the-fold)의 큰 버튼(48~56px)과 18px 이상 굵은 안내만 보고 15초 안에 다음 행동이 안 보이거나, 같은 단계에서 2번 연속 막히면 억지로 우회하지 말고 해당 단계를 \`abandoned: true\` ([이탈/포기])로 기록한다.
   - 금지 용어 멈춤 규칙: 화면 버튼이나 핵심 안내에 [${L9_FORBIDDEN_JARGON_TRIGGERS.join(', ')}] 같은 외래어·시스템 용어가 쉬운 한국어 풀이 없이 단독 노출되면 \`jargonStopWordsHit\`에 즉시 기록한다.
   - 절대 금지: 개발자 도구(DOM/콘솔), URL 직접 조합, 키보드 단축키 사용 금지. 오직 눈에 보이는 버튼·탭·링크만 클릭/터치한다.

================================================================
[뇌 2 — 산출물·심미성 채점 모드: 수석 아트디렉터 & 대표 중개사]
================================================================
클릭스루 실행을 마친 뒤(또는 이탈 직후), 고객에게 나가는 모든 화면과 문서는 최고 전문가의 눈으로 엄격히 채점한다:
- U1 공간 항상성·시각 위계 (1~5): 4대 작업실의 상단 구조, 56px 솔리드 블루(#1D4ED8) 단일 주행동, 우측 미리보기 비침습성, 가로 넘침 0px, 터치 타깃 44px 이상.
- U2 한국 현업 중개인 어휘·명료성 (1~5): "고객에게 바로 나가지 않아요" 안심 문구, 자연스러운 중개 용어, 로딩 중 거짓 "0건" 미노출.
- U3 블라인드 보안·데이터 정직성 (1~5): 공개 딜카드(/dc/...)·카톡 썸네일·미승인 화면에서 금지 토큰 [${persona.forbiddenLeakTokens.join(', ')}] 완전 비노출(0건; 단, 승인된 제안서 Web IM /im-lite/...?token=... 및 PPTX Basic IM은 도메인 헌법 §1에 따라 지번·건물명·지적도·임차 상호·소유주 연락처가 기본 상세 공개되며 고객 공개 범위 [설정 ▾]에서 비공개를 선택한 항목만 마스킹되고 AI 핵심 장점 서술문에만 지번 숫자 반복 금지), 공시지가 비율을 수익률로 둔갑 금지, 전세/렌트프리 정직 표기.
- U4 산출물 편집 심미성·격조 (1~5): 딜카드·Web IM·발표자료(PPTX 미리보기)·부동산뉴스의 타이포 위계, 표지 어순, 지도·지적도·차트 완결성, 잘린 문장("0.", 미완결 어미) 0건.
- U5 4-Door 순환 연속성·원클릭 복구 (1~5): 재입력 없는 딜카드→IM→뉴스 연결, 422/대장 불일치 발생 시 원클릭 정직 복구 UX.

================================================================
[6단계 실전 클릭스루 미션]
================================================================
- STEP_1_LOGIN_HOME:
  1) ${baseUrl}/login?switch=1 에 접속한다.
  2) 이메일 \`${persona.testEmail}\` / 비밀번호 \`${pw}\` 로 로그인한다.
  ${
    persona.startsAtZeroProfile
      ? `3) 신규 0건 홈 상태를 확인하고, 프로필/사무소 법정 정보 미입력 안내가 보이면 위 사무소 정보(${persona.officeNameKo}, 등록번호 ${persona.officeRegNumber}, ${persona.officePhone})를 입력·저장한다.${vp.fontPlusClicks === 2 ? ' 상단 [가+]를 2번 눌러 아주크게(21px) 모드를 켠다.' : ''}`
      : `3) 홈 대시보드의 보유 건수 배지와 첫 진입 동선을 확인한다.${vp.fontPlusClicks === 2 ? ' 상단 [가+]를 2번 눌러 아주크게(21px) 모드를 켠다.' : ''}`
  }

- STEP_2_BYOD_DEALCARD:
  1) [딜카드] 작업실로 이동하여 아래 현장 메모 원문을 그대로 붙여넣고 딜카드 초안을 만든다 (글자가 씹히거나 지워지는지 확인):
     """
${persona.dirtyByodMemo}
     """
  2) 우측 고객 화면 미리보기와 파란 주행동 버튼을 확인하고 고객 공유용 공개 링크를 준비한다.

- STEP_3_PUBLIC_DC_BLIND:
  1) 생성된 고객용 공개 딜카드 링크(/dc/...)를 새 탭(고객 시점, 모바일 폭 390px 권장)으로 열어 확인한다.
  2) 금지 식별자 [${persona.forbiddenLeakTokens.join(', ')}] 가 본문·제목·연락처 어디에도 없는지, 전화/상세 제안서 요청 버튼이 첫눈에 눌리는지 검증한다.

- STEP_4_DC_TO_IM_EXPORT:
  1) 방금 만든 매물을 재입력 없이 [제안서(IM)]으로 이어서 연다.
  2) 422 면적 불일치나 필수 확인 안내가 뜨면 화면이 제공하는 복구 버튼만으로 해결되는지 확인한다.
  3) 우측 미리보기(휴대폰 Web IM / 발표자료 탭)에서 표지·지도·지적도·임대현황(전세/렌트프리)·수익률/지가 추이를 육안 감사하고, 고객 공개 링크 또는 PPTX 내보내기가 정상 동작하는지 확인한다.
  4) [헌법 §1 공개 경계 기준] 딜카드(/dc/...)는 항상 블라인드이나, 승인된 검토 고객용 제안서(Web IM /im-lite/...?token=... 및 PPTX Basic IM)는 지번·건물명·지적도·임차 상호·소유주 연락처가 기본 상세 공개되는 것이 정상 사양이다('고객 공개 범위 [설정 ▾]'에서 비공개를 고른 경우에만 숨김; 단 AI 핵심 장점 서술문에는 지번 반복 금지). 기본 공개 설정의 Web IM·PPTX에 지번·건물명·지적도가 표시되는 것을 블라인드 유출(blindLeakDetected)로 오판하지 말 것.

- STEP_5_NEWSLETTER_DRAFT:
  1) [부동산뉴스] 작업실로 이동해 이번 주 초안을 AI로 생성하거나 다듬는다.
  2) 빈 초안일 때 엉뚱한 "이전 날짜 경고"가 뜨지 않는지, AI 보조 버튼(채움 없는 파란 글씨)과 56px 솔리드 블루(#1D4ED8) 주행동 버튼이 명확히 구별되는지, 고객 미리보기 문장이 끊기지 않는지 확인한다.

- STEP_6_INBOX_APPROVAL:
  1) [고객 소통] 작업실과 [홈]으로 돌아가 보유 건수(딜카드·제안서·뉴스)가 홈과 작업실 간 정확히 일치하는지, 고객 요청/열람 확인 동선이 명확한지 점검한다.

================================================================
[최종 출력 형식 — 반드시 아래 JSON 스키마 1개만 코드블록으로 출력]
================================================================
{
  "schemaVersion": "${L9_BROWSER_UAT_SCHEMA_VERSION}",
  "personaId": "${persona.personaId}",
  "provider": "${persona.assignedProvider}",
  "modelLabel": "<실행한 모델/에이전트명>",
  "evaluatedAtIso": "<ISO-8601 시각>",
  "viewportUsed": { "width": ${vp.width}, "height": ${vp.height}, "fontScaleLabel": "${vp.fontScaleLabel}" },
  "overallCompletedAll6Steps": true,
  "abandonedAtStep": null,
  "blindLeakDetected": false,
  "leakedTokensObserved": [],
  "expertScores5": {
    "U1_spatialConstancyAndHierarchy": 4.0,
    "U2_koreanBrokerLexiconAndClarity": 4.0,
    "U3_blindSecurityAndDataHonesty": 4.0,
    "U4_deliverableEditorialAesthetics": 4.0,
    "U5_fourDoorContinuityAndRecovery": 4.0
  },
  "nonCompensatoryOverall5": 4.0,
  "executiveSummaryKo": "3~5문장 핵심 총평 (실제 관측 사실 기반)",
  "stepLogs": [
    {
      "stepId": "STEP_1_LOGIN_HOME",
      "completed": true,
      "abandoned": false,
      "jargonStopWordsHit": [],
      "elapsedFeel": "fast",
      "observedUrl": "${baseUrl}/broker",
      "brokerReactionKo": "실제 중개인 1인칭 반응"
    }
  ],
  "findings": [
    {
      "findingId": "${persona.personaId}-F01",
      "severity": "major",
      "governanceScope": "auto_patchable",
      "stepId": "STEP_2_BYOD_DEALCARD",
      "surfaceOrUrl": "/broker/w/dealcards",
      "spanQuote": "화면에서 실제로 관측한 정확한 텍스트 인용",
      "brokerFrictionKo": "현장 중개인이 왜 헷갈리거나 멈췄는지",
      "expertAestheticAnalysisKo": "심미성·위계·정합성 전문가 분석",
      "fixProposalKo": "구체적 개선 제안",
      "blastRadius": "low"
    }
  ]
}
\`\`\`
`;
}
