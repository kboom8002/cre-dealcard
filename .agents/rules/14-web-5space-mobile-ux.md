<!-- BEGIN:cre-web-5space-mobile-ux-rules -->
# 웹 5대 작업공간 · iOS 시니어 모바일 UX · 실DB 보호 규칙 (2026-12-20 교훈)

### 85. 1건 수정 = 5대 공간 횡단 스캔 의무 (Cross-Workspace Sweep Mandate)
- 홈(`/broker`), 부동산뉴스(`/broker/w/newsletter`), 딜카드(`/broker/w/dealcards`), 제안서(`/broker/w/im`), 고객 소통(`/broker/w/inbox`), 시장동향(`/broker/w/trends`) 중 한 곳에서 UI·상태·데이터 키 결함을 수정할 때는 반드시 `Select-String`으로 나머지 공간 전체를 동시 스캔하여 한 커밋에 일괄 패치한다.
- 대표 점검 대상: 헤더 팝오버 정렬, `mobileStartOnList`, 일반 제목 폴백(`"매물"`, `"매물 IM"`), 내부 접두어 제거(`[GT-UAT-*]`), `snake_case`/`camelCase` 호환, 빈 목록(Empty/Loading/Error) 안내.

### 86. 상용 화면 무균실 원칙 (Zero-Dev-Leak in Commercial UI)
- 중개인·고객 대면 상용 라우트(`/broker`, `/broker/w/*`, `/d/*`, `/dc/*`, `/im-lite/*`, `/magazine/*`)에 개발·내부 검수용 UI나 표기(`v11.5`, `[GT-UAT-*]`, `(?token=)`, `(테스트 시뮬레이션)`, `#bld-`, `UAT 피드백`, `내 돈 환산` 디버그 박스, `Tier_`)를 절대 노출하지 않는다.
- 검수·피드백 수집 도구는 반드시 `?qa=1` 쿼리 가드 내부 또는 독립된 `/uat/*.html` 점검서로만 격리한다.

### 87. iOS 실기기 · 5060 시니어 모바일 기하 불변식 (`390×844` × `표준/아주 크게`)
- 상단 고정 헤더는 `pt-[env(safe-area-inset-top,0px)]`, 하단 고정 바는 `pb-[env(safe-area-inset-bottom,0px)]`를 필수 적용한다.
- 스크롤 중 본문 비침·겹침을 막기 위해 상·하단 크롬은 반투명 블러(`backdrop-blur` + 저불투명도) 대신 불투명 배경(`#E8EEF5` + `#CBD5E1` 보더)을 사용한다.
- 모바일(`lg` 미만)에서는 단일 문서 스크롤만 허용하며, 패널 내부 `max-h-[...] overflow-y-auto` 중첩 스크롤 함정을 두지 않는다.
- 우측 끝 액션 드롭다운(`복제·삭제 ▾` 등)은 모바일 좌측 뷰포트 이탈을 막기 위해 `left-0 sm:left-auto sm:right-0 whitespace-nowrap`으로 정렬한다.
- 보유 항목이 존재하는 작업공간은 모바일 진입 시 편집기 직행이 아닌 목록 우선 진입(`mobileStartOnList`, `1→2→3` 흐름)을 기본값으로 유지한다.
- `topbarCollapseTier === 2`(`390px` + `아주 크게`)에서도 글자 크기 토글 접근성과 좌측 작업공간 명칭 무절단(이모지 생략 허용)을 보장하며 가로 오버플로우는 `0px`이어야 한다.

### 88. 실사용자 DB 삭제 전 페이로드 실측 의무 (Payload Inspection Before Deletion)
- 테스터·중개인 계정의 항목 제목이 `"매물"`, `"매물 IM"`, `"새 딜카드"` 같은 기본값이어도, `draft_payload` 및 `published_snapshot` 내부(주소·매매가·사진·렌트롤)를 직접 확인하기 전에는 절대 삭제(soft/hard)하지 않는다.
- 실제 데이터가 들어 있는 기본값 제목 항목은 DB 삭제가 아니라 표시 해석기(`entity-display.ts` / `resolveHomeImDisplayTitle`)에서 주소·권역명으로 대체 노출한다.

### 89. UAT 점검서 HTML ↔ 라이브 UI 동기화 의무 (Guide-UI Parity)
- 버튼 라벨, 탭 명칭, 진입 URL(`?tab=list` 등), 422 게이트 안내 조건을 변경할 때는 같은 커밋에서 `public/uat/*.html`과 `docs/*-uat-*.html` 미러 파일을 100% 동일하게 갱신한다.

### 90. Windows TLS 및 환경변수 실행 표준
- 로컬 PowerShell 5.1에서 `tsx`/Vitest/DB 점검 스크립트를 실행할 때는 `$env:NODE_OPTIONS="--use-system-ca"`를 선행 설정하고, 환경 검증(`src/lib/env.ts`)이 필요한 스크립트는 `npx tsx --env-file=.env.local -` 파이프라인으로 실행한다.
<!-- END:cre-web-5space-mobile-ux-rules -->
