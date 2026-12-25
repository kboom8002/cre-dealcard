<!-- BEGIN:cre-live-0to1-and-blind-boundary-guards -->
# 무샌드박스 0→1 실운영 게이트 · React 19 동기 Ref · AI/PPTX 블라인드 경계 규칙 (2026-12-22 교훈)

> **[부분 대체 — 헌법 §1, Wave E8 Option A-2 (2026-12-24)]** 이 모듈의 블라인드 조항(109·110)은 작성 당시 IM도 기본 블라인드였던 전제를 담고 있다. 현재 Web IM·PPTX Basic IM은 **기본 상세 공개**이며, 블라인드는 딜카드 공개 링크와 중개인이 IM에서 `동까지만 비공개`를 명시적으로 고른 경우에만 적용한다. 이 모듈을 근거로 IM 기본값을 가리는 쪽으로 바꾸지 않는다.

### 108. React 19 0건 계정 지연 업데이터 경합 금지 및 빈 초안 허위 경고 금지
- React 19의 `setState((prev) => ...)` 업데이터는 지연 실행되므로, 0건 신규 계정에서 첫 아이템을 생성한 직후 같은 이벤트 루프 내의 `onChange` 핸들러가 `itemsRef.current`를 읽어야 하는 경우 반드시 업데이터 **바깥에서 동기적으로** `itemsRef.current = next; persistItems(next, uid); setItems(next);`를 수행한다(`d7b2fa11`, `ensureDraftItemForActiveWorkspace` 타이핑 증발 사고 재발 방지).
- 부동산뉴스 등 초안 편집기에서 `"지난번에 쓰던 초안이에요"` 같은 미완성/구버전 복원 배너는 `headline.trim().length > 0 || briefingBody.trim().length > 0` 등 **실제 작성된 텍스트가 존재할 때만** 노출하며, 0건 신규 계정의 빈 기본 초안 상태에서는 절대 띄우지 않는다.

### 109. IM AI 서술문 지번 반복 금지 (`stripLotNumberForPublicCopy`)
- **적용 범위(헌법 §1)**: 이 조항은 IM을 가리기 위한 규칙이 아니라 **AI가 쓴 서술문의 문장 품질 규칙**이다. 지번은 주소·물건 개요 칸에서 공개 정책대로 표기되고, AI 핵심 장점 제목·본문에서는 반복하지 않는다. 주소 필드 자체를 지우는 근거로 쓰지 않는다.
- `DC → IM` 원클릭 전환(`/api/broker/workspace/im/from-dealcard`), `im-points-generator.ts`, `workspace-ai-enhancer.ts`(`buildAuthoritativeImFactSheet`)에서 원문 상세 주소(`서교동 395-12` 등)를 다룰 때는 반드시 세 경계를 모두 정화한다(`a1914115`):
  1. `factSheetPromptBlock`의 `- 소재지:` 줄에 상세 지번을 제거한 동/권역 라벨만 주입한다.
  2. **`numberAllowlistContext`에 `JSON.stringify(input)`을 넣을 때도 `address`를 반드시 지번 제거본으로 치환**해, LLM이 지번 숫자를 허용된 수치로 에코하는 우회로를 원천 차단한다.
  3. LLM 응답 및 결정론적 폴백 반환 직전에 모든 `title`/`body`(`headline`/`brief`)에 `stripLotNumberForPublicCopy`를 적용하되, 면적(`435㎡`, `1,714.8㎡`)·도보(`6분`)·주차(`12대`)·층수 수치는 보존한다.

### 110. PPTX A06 POI 거리 접미사 보존 및 `export-leak-scanner` 0·소수점 오탐 금지
- **적용 범위(헌법 §1)**: `export-leak-scanner`의 지번 탐지는 IM 공개 정책이 `hideAddressDetail: true`(동까지만 비공개)일 때만 반출을 막는다. 기본 상세 공개 IM에서 지번이 보이는 것은 정상이다.
- PPTX 입지 슬라이드(`a06-diagram.ts` `addPoiLegend`)에서 긴 역명·노선 목록을 한 줄에 맞출 때는 반드시 `formatPoiLegendLabel`을 사용해 우측 거리·도보 접미사(`북동 0.8km`, `도보 4분`)를 끝까지 보존하고 노선 괄호만 축약·생략한다(`"… 북동 0."` 같은 소수점 중간 절단 절대 금지, `bad1d442`).
- `export-leak-scanner.ts`의 `DETAIL_LOT_IN_TEXT_RE`·`DETAIL_ROAD_IN_TEXT_RE`는 한국 지번·건물번호가 `0`이나 소수점을 가질 수 없다는 불변식에 따라 `[1-9]\d*(?:-\d+)?(?!\.\d)`를 사용하여 `북동 0.6km` / `동 0.7km` / `북동 0.` 방위·거리 표현을 지번으로 오탐해 정상 블라인드 PPTX 반출을 422 차단하지 않으면서, 실제 지번(`서교동 395-12`, `대구 북동 12-3`, `와우산로 37`)은 100% 탐지해야 한다.

### 111. 딜카드 한 줄 제목 수익률·근생 수식어 근거 검증 및 지목 `대` 부속 지번 누출 차단
- `deriveDealCardHeadlineCandidates`(`src/lib/deal-card/copy-limits.ts`)에서 한 줄 제목에 `연 X%` 수익률을 넣을 때는 bare `(\d+)%` 정규식을 절대 쓰지 않는다(`공시지가 호가 대비 84%`, `건폐율 55%`, `용적률 248%`가 `"연 84% 근생"`으로 둔갑하는 결함 방지). 반드시 `(?:수익률|순수익률|임대수익률|연(?:\s*수익률)?)\s*(?:약\s*)?(\d+(?:\.\d+)?)\s*%(대)?` 수식어와 현실 범위(`3.5 <= yield <= 20`)를 동시에 만족해야 하며, `resolveConciseAssetNoun`은 메모/포인트 본문에 `근생·근린` 언급이 없을 때 폴백 기본값 `근린생활시설`만으로 제목을 `'근생'`으로 단정하지 않고 `'빌딩'`으로 귀결시킨다.
- `blind-guard.ts`의 `isForbiddenParcelNumber`에서 하이픈 숫자 뒤의 `대`를 단위 명사(주차·승강기 대수)로 예외 처리할 때는 반드시 지적 공부 지목 `대`(`"315-4 대 250평"`, `"개별필지: 315-4 대"`)를 먼저 배제하여 다필지 부속 지번이 블라인드 카드로 누출되지 않게 한다.

### 112. 배포 후·UAT 착수 전 무샌드박스 `0→1` 4-Door 실운영 E2E 게이트 (`npm run qa:live:0to1`) 및 $L_9(3^4)$ 브라우저 UAT 격리
- 기존 다건 보유 샘플 계정(`xanova` 등) 검증만으로는 0건 신규 중개인의 온보딩·첫 메모 생성·첫 발행·첫 PPTX 반출 결함을 잡을 수 없다.
- 대규모 UAT·시연 직전 배포 후에는 API 인터셉션(`page.route` 모킹) 없이 실운영 `https://www.credeal.net`을 일회용 `@credeal.test` 계정으로 관통하는 **`npm run qa:live:0to1`(`scripts/qa/live-0to1-4door-e2e.mts`)**을 실행해 5단계(`Stage A` 법정 프로필 온보딩 → `Stage B` BYOD 메모→블라인드 딜카드→공개 `/dc`·OG PNG → `Stage C` `DC→IM`·422 복구·전세/렌트프리·사진 업로드·실물 PPTX ZIP/무독성·서명 Web IM → `Stage D` 고객 문의→소통함→승인 → `Stage E` 부동산뉴스 0→1→발행→독자뷰) **5/5 PASS** 및 `finally` 블록 **`Cleanup residualRows=0`**을 확인한다.
- 외부 3대 프론티어 브라우저 에이전트(Claude·ChatGPT·Gemini) 기반 $L_9(3^4)$ 직교 9페르소나 대체 클릭스루 UAT를 운영할 때도 반드시 `uat-l9-p01@credeal.test` ~ `uat-l9-p09@credeal.test`(`npm run qa:l9:provision` / `reset` / `cleanup`)만 사용하며, 비밀번호와 주입 프롬프트는 Git 미추적 `.data/l9-browser-uat/`에만 보관하고 실제 테스터 계정(`gyoseok`, `xanova`, `yaky99`)에는 절대 쓰지 않는다.
<!-- END:cre-live-0to1-and-blind-boundary-guards -->
