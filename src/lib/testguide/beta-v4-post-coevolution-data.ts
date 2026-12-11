/**
 * @file src/lib/testguide/beta-v4-post-coevolution-data.ts
 * @description Post-Co-Evolution Beta Tester Guide & Interactive Workbench SSOT (/qa-beta-v4)
 *
 * Covers:
 *  - Part 1 (Track 1+2): 4-Door Stateful Write-Path & Permission Gate E2E + Live Workspace <-> Web <-> PPTX/PDF/Kakao/Email 3-Way Fidelity
 *  - Part 2-A (Track 3-A): 5 Golden-Derived Synthetic Wild-Input Stress Kits (SYN-01..05) with pre-locked mathematical & blind oracles (100% CC-05 safe)
 *  - Part 2-B (Track 3-B): Real Active Listing Field Test & Zero-Residue Cleanup Protocol (REAL-01..02)
 */

export const QA_BETA_V4_WORKBENCH_ID = 'qa-beta-v4-post-coevolution' as const;
export const QA_BETA_V4_STORAGE_KEY = 'credeal-qa-beta-v4-state-v1' as const;

export type BetaV4VerdictStatus = 'PENDING' | 'PASS' | 'NEEDS_POLISH' | 'FAIL';
export type BetaV4TrackTab = 'track12' | 'track3a' | 'track3b';

export interface BetaV4CopySnippet {
  id: string;
  label: string;
  kind: 'memo' | 'tsv';
  helper: string;
  content: string;
}

export interface BetaV4OracleRow {
  item: string;
  editorExpected: string;
  webExpected: string;
  binaryExpected: string;
}

export interface BetaV4MissionItem {
  id: string;
  track: BetaV4TrackTab;
  badge: string;
  title: string;
  targetTimeLabel: string;
  severityOnFail: 'S0' | 'S1';
  workspaceHref: string;
  workspaceButtonLabel: string;
  summary: string;
  steps: readonly string[];
  checkpoints: readonly string[];
  snippets?: readonly BetaV4CopySnippet[];
  oracleTable?: readonly BetaV4OracleRow[];
}

export interface BetaV4ItemRecord {
  status: BetaV4VerdictStatus;
  elapsedSeconds?: number;
  hesitationNote?: string;
  note?: string;
}

export interface BetaV4RealPropertyMeta {
  assetCategory: string;
  ledgerAccuracy: 'accurate' | 'minor_diff' | 'major_diff' | '';
  unrecognizedJargon: string;
  blindAnxietyNote: string;
  topBlockerForClientSend: string;
  cleanedUpConfirmed: boolean;
}

export interface BetaV4SessionState {
  sessionId: string;
  testerName: string;
  testerRole: 'broker' | 'planner' | 'tester';
  deviceEnv: string;
  cohort: string;
  records: Record<string, BetaV4ItemRecord>;
  scratchLinks: {
    dealcardUrl: string;
    approvedImUrl: string;
    newsletterUrl: string;
  };
  realMeta: BetaV4RealPropertyMeta;
  overallComment: string;
}

export const SYN_01_WILD_MEMO =
  '[전속급매] 마포구 합정동 316-44 블루타워 코너 근생 80억 / 대지 95평 연면적 285평(B1~4F) 일반상업지역 / 1층~지하1층 스타벅스 통합임차(보1.2억/월890), 2층 쇼룸 6천/480, 3층 피부과 5천/430(26.09 만기경과 연장협의중), 4층 스튜디오 4천/320 / 합계 보 2.7억 월 2,120만(관별) / 박사장 010-3344-5566';

export const SYN_01_RENTROLL_TSV = [
  '층\t호수\t용도\t임차인\t면적(㎡)\t보증금(만원)\t월임대료(만원)\t월관리비(만원)\t만기일\t임대상태',
  '4F\t401호\t디자인스튜디오\t어반스튜디오\t96.0\t4000\t320\t25\t2027-06-30\t임대중',
  '3F\t301호\t피부과의원\t합정바른의원\t112.0\t5000\t430\t30\t2026-09-15\t임대중',
  '2F\t201호\t쇼룸·편집숍\t무드오브젝트\t112.0\t6000\t480\t30\t2027-11-30\t임대중',
  '1F\t101호\t스페셜티카페\t스타벅스(1F~B1 통합)\t84.3\t12000\t890\t55\t2028-03-31\t임대중',
  'B1\tB101호\t로스터리·홀\t스타벅스(1F 통합포함)\t75.0\t0\t0\t0\t2028-03-31\t임대중',
].join('\n');

export const SYN_02_WILD_MEMO =
  '영등포구 양평동4가 45-8 누리메디컬 65억(조정불가) / 대지 110평 연 340평(1~4F) / 1층 약국·베이커리, 2층 내과, 3층 통공실(명도완료 즉시입주 예상 보5천/월300), 4층 세무법인 / 현 보2.3억 월1,350만 -> 만실시 월1,650만 밸류애드 / 김실장 010-9988-7766';

export const SYN_02_WON_TRAP_TSV = [
  '층\t호수\t업종\t임차인\t면적(㎡)\t보증금(만원)\t월세(만원)\t관리비(만원)\t만기일\t상태',
  '4F\t401호\t세무회계사무소\t누리세무법인\t210.0\t50,000,000\t3,000,000\t300,000\t2027-05-31\t임대중',
  '3F\t301호\t의원·사무실\t공실(명도완료)\t210.0\t0\t0\t0\t-\t공실',
  '2F\t201호\t내과의원\t연세누리내과\t210.0\t80,000,000\t4,500,000\t350,000\t2027-10-31\t임대중',
  '1F\t101호\t약국·베이커리\t온누리약국외\t195.0\t100,000,000\t6,000,000\t400,000\t2028-02-28\t임대중',
].join('\n');

export const SYN_03_WILD_MEMO =
  '서초구 방배동 812-19 가람사옥빌딩 코너 사옥용 150억 / 대지 140평 연면적 480평(B1~5F) 자주식 주차 14대 / 3~5층 매도법인 본사 자가사용중(잔금시 즉시 명도 입주 가능), 1~2층 우량 카페·설계사무소 보 2억 월 1,200만 임대중 (이이사 010-2211-4455)';

export const SYN_03_OWNER_TSV = [
  '층\t호수\t업종\t임차인\t면적(㎡)\t보증금(만원)\t월세(만원)\t관리비(만원)\t만기일\t상태',
  '5F\t501호\t본사임원실\t매도법인자가\t240.0\t0\t0\t0\t-\t자가사용',
  '4F\t401호\t개발본부\t매도법인자가\t240.0\t0\t0\t0\t-\t자가사용',
  '3F\t301호\t운영지원실\t매도법인자가\t240.0\t0\t0\t0\t-\t자가사용',
  '2F\t201호\t건축설계사무소\t한빛아키텍츠\t240.0\t8000\t520\t60\t2027-11-30\t임대중',
  '1F\t101호\t베이커리카페\t오픈커피랩\t220.0\t12000\t680\t70\t2028-05-31\t임대중',
].join('\n');

export const SYN_04_WILD_MEMO =
  '마포구 대흥동 204-7 역세권 일반상업지역 정방형 코너 신축부지 75억 / 대지 100평(330.6㎡), 기존 노후 2층 근생 건물(1988년식 연면적 110평) 1층 단기임대 보 3천 월 350만 명도합의 완료 / 신축 개발 최적지 (정대표 010-7711-2233)';

export const SYN_04_LAND_TSV = [
  '층\t호수\t업종\t임차인\t면적(㎡)\t보증금(만원)\t월세(만원)\t관리비(만원)\t만기일\t상태',
  '2F\t201호\t창고·공실\t명도완료\t180.0\t0\t0\t0\t-\t공실',
  '1F\t101호\t소매점(단기임대)\t명도합의완료\t183.0\t3000\t350\t15\t2026-12-31\t임대중',
].join('\n');

export const SYN_05_WILD_MEMO =
  '성남시 분당구 정자동 152-4 코너 근생 통건물 58억 / 대지 105평 연면적 310평(B1~3F) / 전층 명도 완료(현재 보증금 0원 월세 0원) 즉시 리모델링·사옥·통임대 가능';

export const SYN_05_VACANT_TSV = [
  '층\t호수\t업종\t임차인\t면적(㎡)\t보증금(만원)\t월세(만원)\t관리비(만원)\t만기일\t상태',
  '3F\t301호\t근린생활시설\t공실(명도완료)\t260.0\t0\t0\t0\t-\t공실',
  '2F\t201호\t근린생활시설\t공실(명도완료)\t260.0\t0\t0\t0\t-\t공실',
  '1F\t101호\t근린생활시설\t공실(명도완료)\t245.0\t0\t0\t0\t-\t공실',
].join('\n');

export const BETA_V4_MISSION_ITEMS: readonly BetaV4MissionItem[] = [
  // ── Part 1: Track 1 + Track 2 (Stateful E2E & 3-Way Binary/Channel Fidelity) ──
  {
    id: 'M1-1',
    track: 'track12',
    badge: 'Track 1+2 · 미션 1-1',
    title: '딜카드 생성 · 빈 면적 포카요케 · 카톡 말풍선(OG) & 새로고침 보존',
    targetTimeLabel: '목표 60초 이내',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/dealcards?new=1',
    workspaceButtonLabel: '📄 딜카드 작업실 열기 ↗',
    summary:
      '야생 메모(SYN-01)로 30초 초안을 만든 뒤 빈 면적 경고 연동, 카톡 공유 말풍선 블라인드 마스킹, F5 새로고침 후 저장 보존을 검증합니다.',
    steps: [
      '아래 [SYN-01 야생 메모 복사]를 눌러 📄 딜카드 작업실 메모칸에 붙여넣고 [메모로 딜카드 초안 만들기]를 클릭합니다.',
      '면적(연면적) 칸을 한 번 비워 노란 경고와 우측 카드의 "—" 표시가 즉시 일치하는지 본 뒤, 다시 "약 280평대"를 입력합니다.',
      '우하단 [카톡으로 보낼 카드 확인하기]를 눌러 발송 전 검수 시트를 확인한 뒤, 본인 카톡(나와의 채팅) 공유 및 [링크 복사]를 실행합니다.',
      '작업실을 F5(새로고침)하여 방금 수정한 제목과 장점 3줄이 유실 없이 유지되는지 확인합니다.',
    ],
    checkpoints: [
      '카톡 말풍선(OG)과 공개 카드에 상세 지번(316-44)·건물명(블루타워)·상호(스타벅스)·전화번호(010-3344-5566)·"급매"가 0건인가?',
      'F5 새로고침 직후에도 작성한 제목·제원·장점 3줄이 그대로 보존되는가?',
    ],
    snippets: [
      {
        id: 'm1-syn01-memo',
        label: 'SYN-01 야생 메모 복사',
        kind: 'memo',
        helper: '지번·상호·소유주 번호·급매 함정 포함 (80억 수익형 근생)',
        content: SYN_01_WILD_MEMO,
      },
    ],
  },
  {
    id: 'M1-2',
    track: 'track12',
    badge: 'Track 1 · 미션 1-2',
    title: '매수인 비로그인 수신(/dc) → 소통함 선택 승인(갑) · 미승인 차단(을) · 권한 회수(403)',
    targetTimeLabel: '목표 3분 이내',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/inbox?filter=todo',
    workspaceButtonLabel: '💬 고객 소통함 열기 ↗',
    summary:
      '시크릿 창(매수인 갑/을)에서 상세 제안서(IM)를 요청하고, 중개사 소통함에서 선택 승인·미승인 차단·권한 회수 즉시 잠금을 검증합니다.',
    steps: [
      '시크릿 창(매수인 갑)에서 방금 복사한 /dc/[id] 링크를 열고 로그인 벽 없이 첫 화면에 [전화하기]와 [상세 제안서(IM) 요청]이 보이는지 확인합니다.',
      '[상세 제안서(IM) 요청]을 눌러 "테스트매수인_갑 / 010-0000-9101"로 제출합니다 (가능하면 두 번째 시크릿 창에서 "테스트매수인_을 / 010-0000-9102"도 제출).',
      '중개사 창에서 🏠 홈의 상세자료 요청 건수와 💬 고객 소통 미처리 배지 숫자가 일치하는지 확인한 뒤, "테스트매수인_갑" 1명만 [승인]합니다.',
      '승인된 토큰 링크는 정상 열람되고, 토큰 없는 /im-lite/[buildingId] 직접 접속은 차단되는지 확인한 뒤, 소통함에서 [권한 회수(링크 잠금)] 클릭 직후 갑의 링크를 새로고침해 즉시 차단(403/만료)되는지 확인합니다.',
    ],
    checkpoints: [
      '매수인 수신 화면(/dc/[id])에서 회원가입 강제 모달 없이 법정 표시사항 5개 항목과 3줄 투자 포인트가 첫 시야에 정상 노출되는가?',
      '갑 승인 시 열람 성공 · 을 무토큰 직접 접속 차단 · 권한 회수 클릭 즉시 기존 승인 링크 열람 차단이 100% 작동하는가?',
    ],
  },
  {
    id: 'M1-3',
    track: 'track12',
    badge: 'Track 2 · 미션 1-3',
    title: '제안서(IM) 수정 동기화 & 편집기 ↔ 웹 IM ↔ 실제 PPTX·PDF 파일 3자 정합성 대조',
    targetTimeLabel: '목표 4분 이내',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/im',
    workspaceButtonLabel: '📊 제안서(IM) 작업실 열기 ↗',
    summary:
      'SYN-01 임대차 표(5개 행·통합계약 0원 포함)를 입력하고, 줄 삭제 되돌리기·공개본 반영 시점 분리·다운로드된 실제 PPTX/PDF 수치 및 레이아웃을 3자 대조합니다.',
    steps: [
      '📊 제안서(IM) 1단계에서 희망 매매가를 "80억"으로 맞추고, 2단계 임대현황 표 첫 칸에 아래 [SYN-01 임대차 표(TSV) 복사]를 붙여넣습니다.',
      '임의 행 우측 [관리 ▾] → [줄 지우기]를 누른 뒤 나타나는 [방금 지운 줄 되돌리기]로 즉시 원상 복구되는지 확인합니다.',
      '우측 미리보기를 [발표자료 9면]으로 전환하고 드롭다운에서 "6 / 9면 · 층별 임대차 현황"을 골라 슬라이드 머리말("층별 임대차 현황 6 / 9면")과 3자 수치를 확인합니다.',
      '하단 [고객 화면 다시 반영] 실행 후, [발표자료 파일 받기 (파워포인트·PDF) ▾]에서 실제 .pptx와 .pdf 파일을 내려받아 아래 정답표와 대조합니다.',
    ],
    checkpoints: [
      '편집기 ↔ 공개 웹 IM(/im-lite) ↔ 다운로드된 PPTX·PDF 파일의 매매가(80억 원)·보증금(2억 7,000만)·월세(2,120만)·연간(2억 5,440만)·수익률(3.29% / 3.02%)이 1:1 일치하는가?',
      'PPTX·PDF 전 슬라이드에 NaN/확인 필요 등 오염 문구가 없고, 한글 줄바꿈 넘침이나 지적도·사진 깨짐이 0건인가?',
    ],
    snippets: [
      {
        id: 'm3-syn01-tsv',
        label: 'SYN-01 임대차 표(TSV) 복사',
        kind: 'tsv',
        helper: '80억 기준 · 보증금 2억 7,000만 / 월세 2,120만 / 1F~B1 통합 0원 행 포함',
        content: SYN_01_RENTROLL_TSV,
      },
    ],
    oracleTable: [
      {
        item: '희망 매매가',
        editorExpected: '= 80억 원',
        webExpected: '80억 원 (가격대 축약 금지)',
        binaryExpected: '표지·요약 80억 원',
      },
      {
        item: '총 보증금 / 월 임대료',
        editorExpected: '2억 7,000만 원 / 2,120만 원',
        webExpected: '2억 7,000만 원 / 2,120만 원',
        binaryExpected: '2억 7,000만 원 / 2,120만 원',
      },
      {
        item: '연간 총 임대수익',
        editorExpected: '2억 5,440만 원',
        webExpected: '2억 5,440만 원',
        binaryExpected: '2억 5,440만 원',
      },
      {
        item: '임대수익률 / 순수익률',
        editorExpected: '실투자금 3.29% · 순수익률(운영비 5% 차감) 3.02%',
        webExpected: '3.29% / 3.02% 동일',
        binaryExpected: '수익률 분석 슬라이드 일치',
      },
      {
        item: 'B1 통합계약(0원) 행',
        editorExpected: '임대 중 유지 (공실 오분류 금지)',
        webExpected: '임대 중 / 통합 표기',
        binaryExpected: '스태킹·렌트롤 공실 오표기 0건',
      },
    ],
  },
  {
    id: 'M1-4',
    track: 'track12',
    badge: 'Track 1+2 · 미션 1-4',
    title: '공간 간 이어담기(IM → 부동산뉴스) · AI 시황 출처 · 웹/이메일 발행 검수',
    targetTimeLabel: '목표 90초 이내',
    severityOnFail: 'S1',
    workspaceHref: '/broker/w/newsletter',
    workspaceButtonLabel: '📰 부동산뉴스 작업실 열기 ↗',
    summary:
      'IM 미리보기의 [부동산뉴스 넣기 ›]로 매물을 넘겨 상단 고정 선택을 확인하고, 표지 미입력 잠금 및 발행본 (광고)·수신거부 표기를 검증합니다.',
    steps: [
      '📊 제안서(IM) 미리보기 하단 "이 매물로 이어서: 부동산뉴스 넣기 ›"를 눌러 📰 부동산뉴스 2. 내용 단계로 이동합니다.',
      '[추천 매물 고르기] 최상단에 방금 넘긴 매물이 "✓ 선택됨"으로 고정되어 있는지, 포함 코너에 "(광고)·수신거부 자동 표기" 안내가 보이는지 확인합니다.',
      '[AI로 3줄 요약 써 보기]를 실행해 수치·출처·기준일이 포함된 시황이 생성되는지 본 뒤, [다음 단계 (3단계 발행·발송)]으로 이동합니다.',
      '1단계 표지 제목이 비어 있을 때 오발송이 잠기는지 확인하고, 제목 입력 후 웹 링크 발행(또는 테스트 발송) 결과를 열어 확인합니다.',
    ],
    checkpoints: [
      '넘긴 매물이 유실 없이 추천 매물 상단에 선택되고, 6건 한도 도달 시 안내가 명확한가?',
      '발행된 뉴스레터 화면에 (광고) 표기·중개사무소 정보·수신거부 및 추천 매물 상세 연결이 정상 작동하는가?',
    ],
  },

  // ── Part 2-A: Track 3-A (Golden-Derived Synthetic Wild-Input Stress Kits) ──
  {
    id: 'SYN-01',
    track: 'track3a',
    badge: '합성 야생 01 · 수익형 근생',
    title: '통합계약 0원 행 + 만기경과 호실 + 브랜드/지번/급매 블라인드 마스킹',
    targetTimeLabel: '정답 오라클 대조',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/dealcards?new=1',
    workspaceButtonLabel: '📄 딜카드에서 테스트 ↗',
    summary:
      '1층~지하1층 통합계약으로 B1 월세가 0원으로 적힌 표와 만기 경과(2026-09-15) 호실, 프랜차이즈 상호·소유주 연락처가 섞인 야생 입력입니다.',
    steps: [
      '야생 메모를 딜카드에 붙여넣어 지번(316-44)·건물명(블루타워)·스타벅스·010-3344-5566·급매가 모두 가려지는지 확인합니다.',
      '임대차 표(TSV)를 IM 2단계에 붙여넣어 B1(0원) 행이 공실로 오분류되지 않고 보증금 2억 7,000만 / 월세 2,120만(실투자금 3.29%)이 나오는지 확인합니다.',
    ],
    checkpoints: [
      '공개 딜카드·카톡 미리보기에 금지 토큰 5종(316-44, 블루타워, 스타벅스, 010-3344-5566, 급매) 노출이 0건인가?',
      'B1(0원) 통합계약 행이 공실로 잡히지 않고 5개 임대 호실 전체 점유로 집계되는가?',
    ],
    snippets: [
      {
        id: 'syn01-memo',
        label: 'SYN-01 야생 메모 복사',
        kind: 'memo',
        helper: '80억 수익형 근생 야생 카톡 메모',
        content: SYN_01_WILD_MEMO,
      },
      {
        id: 'syn01-tsv',
        label: 'SYN-01 임대차 표(TSV) 복사',
        kind: 'tsv',
        helper: '1F~B1 통합 0원 행 + 301호 만기경과 포함',
        content: SYN_01_RENTROLL_TSV,
      },
    ],
  },
  {
    id: 'SYN-02',
    track: 'track3a',
    badge: '합성 야생 02 · 부분공실 + 원단위 함정',
    title: '엑셀 원 단위(100,000,000) 1만 배 폭주 방어 & 부분공실 수익 개선 분리',
    targetTimeLabel: '정답 오라클 대조',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/im',
    workspaceButtonLabel: '📊 IM 임대현황에서 테스트 ↗',
    summary:
      '현업 엑셀에서 가장 흔한 "만원 칸에 원 단위(100,000,000) 복사 붙여넣기" 폭주 함정과 3층 통공실 밸류애드 매물입니다.',
    steps: [
      '📊 제안서(IM) 희망 매매가에 "65억"을 넣고, 2단계 임대현황 표에 아래 [SYN-02 원 단위 함정 TSV 복사]를 붙여넣습니다.',
      '원 단위 자동 보정 배너가 뜨면서 보증금 합계가 2조 3천억이 아닌 "2억 3,000만 원", 월세가 "1,350만 원"(연간 1억 6,200만 원 · 실투자금 2.58% · 순수익률 2.37%)으로 보정되는지 확인합니다.',
      '📄 딜카드에도 야생 메모를 넣어 "밸류애드" 외래어 순화 및 현행 월세와 만실 기대 수익이 과장 없이 구분되는지 확인합니다.',
    ],
    checkpoints: [
      '50,000,000 / 80,000,000 / 100,000,000 입력이 각각 5,000만 / 8,000만 / 1억 원으로 정확히 자동 보정되는가?',
      '3층 공실 행의 예상 임대료가 현행 확정 월세(1,350만 원)에 무단 합산되지 않고 분리되는가?',
    ],
    snippets: [
      {
        id: 'syn02-memo',
        label: 'SYN-02 야생 메모 복사',
        kind: 'memo',
        helper: '65억 부분공실 수익개선형 야생 메모',
        content: SYN_02_WILD_MEMO,
      },
      {
        id: 'syn02-tsv',
        label: 'SYN-02 원 단위 함정 TSV 복사',
        kind: 'tsv',
        helper: '만원 열에 100,000,000(원 단위)이 섞인 실전 엑셀 데이터',
        content: SYN_02_WON_TRAP_TSV,
      },
    ],
  },
  {
    id: 'SYN-03',
    track: 'track3a',
    badge: '합성 야생 03 · 사옥형 혼합',
    title: '상층 매도법인 자가사용(0원) ≠ 공실 분리 & 정밀 주차대수 블라인드 구간화',
    targetTimeLabel: '정답 오라클 대조',
    severityOnFail: 'S1',
    workspaceHref: '/broker/w/im',
    workspaceButtonLabel: '📊 IM 사옥용으로 테스트 ↗',
    summary:
      '3~5층은 매도법인이 자가사용(임대료 0원) 중이고 1~2층만 임대 중인 150억 사옥형 매물입니다.',
    steps: [
      '📊 제안서(IM) 1단계에서 매물 유형을 [사옥용]으로 고르고 희망 매매가 "150억"을 입력한 뒤, 2단계에 [SYN-03 사옥형 TSV 복사]를 붙여넣습니다.',
      '웹 IM과 PPTX 슬라이드에서 3~5층이 "공실"로 오표기되지 않고 "자가사용"으로 명확히 구분되는지 확인합니다.',
      '📄 딜카드에 메모를 넣었을 때 건축물대장 역추적 위험이 있는 "자주식 주차 14대"가 구간화(예: 10대 이상)되어 노출되는지 확인합니다.',
    ],
    checkpoints: [
      '자가사용 3개 층(0원)이 공실률에 합산되거나 "무상임대/공실"로 오표기되지 않는가?',
      '딜카드 공개본에서 지번(812-19)·건물명(가람사옥빌딩)·정밀 주차대수 역추적 방어가 작동하는가?',
    ],
    snippets: [
      {
        id: 'syn03-memo',
        label: 'SYN-03 야생 메모 복사',
        kind: 'memo',
        helper: '150억 사옥용(상층 자가사용 + 저층 임대) 메모',
        content: SYN_03_WILD_MEMO,
      },
      {
        id: 'syn03-tsv',
        label: 'SYN-03 사옥형 TSV 복사',
        kind: 'tsv',
        helper: '3~5F 자가사용(0원) + 1~2F 임대중(보 2억 / 월 1,200만)',
        content: SYN_03_OWNER_TSV,
      },
    ],
  },
  {
    id: 'SYN-04',
    track: 'track3a',
    badge: '합성 야생 04 · 신축·개발부지',
    title: '노후 건물 단기임대 0.56% 수익률 왜곡 차단 & 뉴스레터 "대지 평당가" 자동 전환',
    targetTimeLabel: '정답 오라클 대조',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/im',
    workspaceButtonLabel: '📊 IM 신축·개발용 테스트 ↗',
    summary:
      '명도 합의된 노후 건물 단기임대(월 350만 · 연 0.56%)가 낀 75억 신축부지입니다. 수익률 0.6%로 잘못 홍보하면 매수인이 외면하는 핵심 케이스입니다.',
    steps: [
      '📄 딜카드에 [SYN-04 야생 메모 복사]를 넣어 기존 노후 건물 연면적(110평) 대신 토지 핵심 제원인 "토지 100평"(대지면적 우선)이 표시되는지 확인합니다.',
      '📊 제안서(IM)에서 매물 유형 [신축·개발용], 희망 매매가 "75억", 대지면적 "330.6"(㎡) 입력 후 저장하고 [부동산뉴스 넣기 ›]로 넘깁니다.',
      '📰 부동산뉴스 2단계 [추천 매물 고르기] 목록에서 이 매물이 "연 수익률 0.6%" 대신 "대지 평당 약 7,500만 원"으로 표시되는지 확인합니다.',
    ],
    checkpoints: [
      '딜카드 4칸 면적에 기존 철거 대상 건물 연면적이 아닌 대지면적이 우선 노출되는가?',
      '부동산뉴스 추천 매물 목록에서 신축·개발부지의 0%대 단기임대 수익률이 숨겨지고 대지 평당가로 전환되는가?',
    ],
    snippets: [
      {
        id: 'syn04-memo',
        label: 'SYN-04 야생 메모 복사',
        kind: 'memo',
        helper: '75억 / 대지 100평(330.6㎡) 코너 신축부지 메모',
        content: SYN_04_WILD_MEMO,
      },
      {
        id: 'syn04-tsv',
        label: 'SYN-04 단기임대 TSV 복사',
        kind: 'tsv',
        helper: '명도합의 단기임대 1건(보 3,000만 / 월 350만)',
        content: SYN_04_LAND_TSV,
      },
    ],
  },
  {
    id: 'SYN-05',
    track: 'track3a',
    badge: '합성 야생 05 · 전층 명도(0원)',
    title: '전층 공실(보증금 0 · 월세 0) Zero-Division(NaN%) 방어 & 리모델링 슬라이드 전환',
    targetTimeLabel: '정답 오라클 대조',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/im',
    workspaceButtonLabel: '📊 IM 전층공실 테스트 ↗',
    summary:
      '보증금과 월세가 모두 0원인 전층 명도 완료 건물(58억)에서 0 나누기 오류(NaN%, Infinity%)가 단 한 곳도 발생하지 않는지 검증합니다.',
    steps: [
      '📊 제안서(IM) 희망 매매가 "58억" 입력 후 2단계에 [SYN-05 전층 공실 TSV 복사]를 붙여넣습니다.',
      '우측 [모바일 IM], [발표자료 9면], 그리고 다운로드한 PPTX 파일에 NaN% / Infinity% / undefined가 0건인지 확인합니다.',
    ],
    checkpoints: [
      '편집기·웹 IM·PPTX 어디에도 NaN / Infinity / 깨진 빈 표가 노출되지 않는가?',
    ],
    snippets: [
      {
        id: 'syn05-memo',
        label: 'SYN-05 야생 메모 복사',
        kind: 'memo',
        helper: '58억 전층 명도 완료 통건물 메모',
        content: SYN_05_WILD_MEMO,
      },
      {
        id: 'syn05-tsv',
        label: 'SYN-05 전층 공실 TSV 복사',
        kind: 'tsv',
        helper: '1F~3F 전체 공실(보증금 0 / 월세 0)',
        content: SYN_05_VACANT_TSV,
      },
    ],
  },

  // ── Part 2-B: Track 3-B (Real Active Listing Field Test & Cleanup) ──
  {
    id: 'REAL-01',
    track: 'track3b',
    badge: '실매물 01 · 주력 수익형/근생',
    title: '내 실제 매물 카톡 메모·대장 자동조회·실제 사진 업로드 → 고객 발송 품격 검수',
    targetTimeLabel: '목표 5분 완주',
    severityOnFail: 'S0',
    workspaceHref: '/broker/w/dealcards?new=1',
    workspaceButtonLabel: '📄 내 실매물로 딜카드 시작 ↗',
    summary:
      '평소 수첩이나 카톡에 적어 두신 실제 매물 메모 1건을 가공 없이 그대로 투입해 현장 축약어 인식률·건축물대장 정확도·PPTX 실전 투입 가능성을 평가합니다.',
    steps: [
      '평소 쓰시는 실제 매물 메모 원문을 📄 딜카드에 붙여넣고, 비공개로 남아야 할 지번·건물명·임차 상호·소유주 번호가 고객 미리보기에서 100% 가려지는지 확인합니다.',
      '📊 제안서(IM)에서 실제 주소로 [주소로 건물 정보 자동 채우기]를 실행해 공부상 면적·용도지역·준공일과 지적도/위치도가 실제와 맞는지 대조합니다.',
      '현장 사진(4~10장)을 올리고 .pptx 파일을 내려받아 "오늘 오후 매수 고객 미팅에 수정 없이 바로 쓸 수 있는지" 판정합니다.',
    ],
    checkpoints: [
      '현업 축약어 오인식이나 블라인드 누출 불안 없이 실제 매수 고객에게 바로 카톡 전송할 수 있는 수준인가?',
      '실제 주소 자동조회(대장 면적·용도지역·지적도)와 PPTX 결과물이 수기 편집 없이 미팅 투입 가능한가?',
    ],
  },
  {
    id: 'REAL-02',
    track: 'track3b',
    badge: '실매물 02 · 까다로운 매물 & 기밀 삭제',
    title: '다필지(+필지 하나 더 넣기) · 사옥/신축부지 등 난이도 높은 실매물 & 원클릭 기밀 삭제',
    targetTimeLabel: '목표 4분 + 삭제 확인',
    severityOnFail: 'S1',
    workspaceHref: '/broker/w/im',
    workspaceButtonLabel: '📊 다필지·특수 실매물 테스트 ↗',
    summary:
      '2필지 이상 합산 매물([+ 필지 하나 더 넣기]), 집합/다가구, 사옥 또는 개발부지 실매물을 점검하고 공용 계정 사용 시 흔적 없이 삭제되는지 확인합니다.',
    steps: [
      '2필지 이상 매물이 있다면 📊 제안서(IM) 주소란 아래 [+ 필지 하나 더 넣기](또는 쉼표 입력)로 대지면적·공시지가 합산이 정확한지 확인합니다.',
      '공용 테스트 계정을 사용한 경우, 테스트 직후 상단 [복제·삭제 ▾] → [삭제]로 실매물 딜카드와 IM을 삭제해 목록과 공개 링크에서 완전히 내려가는지 확인합니다.',
    ],
    checkpoints: [
      '다필지 합산 또는 특수 유형(사옥·개발부지·부분공실) 실매물에서도 면적·평당가·용어가 현업 기준과 일치하는가?',
      '[복제·삭제 ▾] → [삭제] 실행 후 목록 및 기존 공개 링크에서 기밀 매물이 남김없이 제거되는가?',
    ],
  },
] as const;

export const BETA_V4_ALL_CHECK_ITEMS = BETA_V4_MISSION_ITEMS.map((m) => ({
  id: m.id,
  severityOnFail: m.severityOnFail,
}));

export function createInitialBetaV4State(sessionSeed?: string): BetaV4SessionState {
  const cleanSeed =
    sessionSeed && /^[a-zA-Z0-9_-]{6,80}$/.test(sessionSeed)
      ? sessionSeed
      : `betav4-${Date.now().toString(36)}`;
  const records: Record<string, BetaV4ItemRecord> = {};
  for (const item of BETA_V4_MISSION_ITEMS) {
    records[item.id] = {
      status: 'PENDING',
      hesitationNote: '',
      note: '',
    };
  }
  return {
    sessionId: cleanSeed,
    testerName: '',
    testerRole: 'broker',
    deviceEnv: '',
    cohort: 'post-coevol-v4',
    records,
    scratchLinks: {
      dealcardUrl: '',
      approvedImUrl: '',
      newsletterUrl: '',
    },
    realMeta: {
      assetCategory: '',
      ledgerAccuracy: '',
      unrecognizedJargon: '',
      blindAnxietyNote: '',
      topBlockerForClientSend: '',
      cleanedUpConfirmed: false,
    },
    overallComment: '',
  };
}

export function summarizeBetaV4State(state: BetaV4SessionState): {
  total: number;
  completed: number;
  pass: number;
  polish: number;
  fail: number;
  s0Fail: number;
} {
  let pass = 0;
  let polish = 0;
  let fail = 0;
  let s0Fail = 0;
  for (const item of BETA_V4_MISSION_ITEMS) {
    const rec = state.records[item.id];
    if (!rec || rec.status === 'PENDING') continue;
    if (rec.status === 'PASS') pass += 1;
    else if (rec.status === 'NEEDS_POLISH') polish += 1;
    else if (rec.status === 'FAIL') {
      fail += 1;
      if (item.severityOnFail === 'S0') s0Fail += 1;
    }
  }
  return {
    total: BETA_V4_MISSION_ITEMS.length,
    completed: pass + polish + fail,
    pass,
    polish,
    fail,
    s0Fail,
  };
}

const ROLE_KO: Record<BetaV4SessionState['testerRole'], string> = {
  broker: '현업 공인중개사',
  planner: '기획·프로덕트 리드',
  tester: '데이터·QA 검수자',
};

const LEDGER_ACCURACY_KO: Record<BetaV4RealPropertyMeta['ledgerAccuracy'], string> = {
  '': '미입력',
  accurate: '실제 공부와 정확히 일치',
  minor_diff: '일부 경미한 차이 있음',
  major_diff: '면적·용도 등 주요 오차 발생',
};

export function buildBetaV4FeedbackMarkdown(state: BetaV4SessionState): string {
  const sum = summarizeBetaV4State(state);
  const lines: string[] = [
    '# [CRE DealCard 베타 실전 검수 결과서 · v4 (Post-Co-Evolution)]',
    `- 세션 ID: \`${state.sessionId}\` · 코호트: \`${state.cohort}\``,
    `- 검수자: **${state.testerName.trim() || '미기입'}** (${ROLE_KO[state.testerRole]})`,
    `- 테스트 기기·브라우저: ${state.deviceEnv.trim() || '미기입'}`,
    `- 집계 요약: 완료 **${sum.completed}/${sum.total}** · PASS **${sum.pass}** · 다듬기 필요 **${sum.polish}** · FAIL **${sum.fail}** (S0 치명 **${sum.s0Fail}**)`,
    '',
    '## 1. 항목별 판정 및 체감 기록 (Track 1+2 & Track 3-A/B)',
  ];

  for (const item of BETA_V4_MISSION_ITEMS) {
    const rec = state.records[item.id] ?? { status: 'PENDING' as const };
    const secStr =
      typeof rec.elapsedSeconds === 'number' && rec.elapsedSeconds > 0
        ? ` · 소요 ${rec.elapsedSeconds}초`
        : '';
    lines.push(`- **[${item.id}] ${item.title}** → \`${rec.status}\`${secStr}`);
    if (rec.hesitationNote?.trim()) {
      lines.push(`  - 5초+ 멈칫 지점: ${rec.hesitationNote.trim()}`);
    }
    if (rec.note?.trim()) {
      lines.push(`  - 관찰 메모: ${rec.note.trim()}`);
    }
  }

  lines.push('');
  lines.push('## 2. 검수 중 생성한 산출물 링크 (선택)');
  lines.push(`- 공개 딜카드(/dc): ${state.scratchLinks.dealcardUrl.trim() || '-'}`);
  lines.push(`- 승인된 제안서(/im-lite): ${state.scratchLinks.approvedImUrl.trim() || '-'}`);
  lines.push(`- 발행된 부동산뉴스(/magazine): ${state.scratchLinks.newsletterUrl.trim() || '-'}`);

  lines.push('');
  lines.push('## 3. 내 실매물 실전 투입 피드백 (Track 3-B · 비식별)');
  lines.push(`- 투입 실매물 유형: ${state.realMeta.assetCategory.trim() || '-'}`);
  lines.push(`- 주소 자동조회(대장·토지·지적도) 정확도: ${LEDGER_ACCURACY_KO[state.realMeta.ledgerAccuracy]}`);
  lines.push(`- 오인식된 현장 용어·축약어: ${state.realMeta.unrecognizedJargon.trim() || '-'}`);
  lines.push(`- 블라인드 노출 불안 요소: ${state.realMeta.blindAnxietyNote.trim() || '-'}`);
  lines.push(
    `- 실제 고객 발송 전 가장 걸리는 1가지: ${state.realMeta.topBlockerForClientSend.trim() || '-'}`,
  );
  lines.push(
    `- 공용 계정 실매물 삭제 클린업 확인: ${state.realMeta.cleanedUpConfirmed ? '완료 ✓' : '해당 없음 / 미체크'}`,
  );

  if (state.overallComment.trim()) {
    lines.push('');
    lines.push('## 4. 종합 코멘트');
    lines.push(state.overallComment.trim());
  }

  return lines.join('\n');
}
