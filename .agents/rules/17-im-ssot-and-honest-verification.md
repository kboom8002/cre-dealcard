<!-- BEGIN:cre-im-ssot-and-honest-verification-rules -->
# IM 단일 정규화기 SSOT · 형제 경로 동시 수정 · 실계정 실물 게이트 · 정직 검증 보고 (2026-12-20 교훈)

### 101. IM 5대 핵심 필드 단일 정규화기 SSOT (`canonical-im-fields.ts`)
- IM의 5대 경계 필드(`lat/lng` 좌표, `pnu/pnus/parcels`, `photos/coverPhoto`, `rentRoll` 6대 계약 상태, 캡션 정제)는 `workspace_items.draft_payload`, `document_objects.body`, `building_ssot_lite`, `quick-generate`, 웹 IM(`/im-lite`), PPTX 렌더러, 작업실 미리보기(`ImPreviewPane`/`ImSlideVisualCard`) 각 파일에서 임의로 재구현하지 않는다.
- 반드시 `src/lib/im-lite/canonical-im-fields.ts`(`resolveCanonicalCoords`, `resolveCanonicalPnuAndParcels`, `resolveCanonicalPhotos`, `pickCanonicalCoverPhoto`, `resolveCanonicalRentRoll`, `extractCanonicalImFields`)와 `src/lib/im-lite/photo-caption-sanitize.ts`를 단일 진실 원천으로 호출한다.
- 렌트롤 변환 시 7대 상태(`occupied | jeonse | merged_contract | vacant | owner | free | unconfirmed`)와 `parentContractId`, `rentFreeMonths`, `depositInputState`, `monthlyRentInputState`를 절대 소실하거나 `0`원으로 위조하지 않는다.

### 102. 형제 경로 전수 대조 의무 (Sibling Path Parity Check)
- 한 경로를 수정할 때는 반드시 동일 도메인의 형제(짝) 경로를 grep으로 전수 대조해 함께 수정한다.
  - **사진 업로드**: `/api/broker/im/upload-photo` ↔ `/api/broker/buildings/[id]/photos/upload` (HEIC `heic-convert` 폴백, `.jfif` 허용 동시 유지)
  - **IM 미리보기·표지·지도·지적도**: `ImPreviewPane` ↔ `ImSlideVisualCard` ↔ 웹 IM `fetch-im-data.ts` ↔ PPTX `pptx-renderer.ts` / `a14-gallery.ts`
  - **작업실 목록 병합**: `mergeWorkspaceIm` ↔ `mergeQuickRecordIntoLists` ↔ `mapDocumentRowToImSummary` ↔ `quick-generate` 응답·영속화
  - **블라인드 마스킹** *(부분 대체 — 헌법 §1: IM 기본값은 상세 공개이며, 아래 마스킹은 딜카드 공개 링크와 IM `동까지만 비공개` 선택 시에만 적용)*: `export-leak-scanner.ts`에서 지역+일반 용도 조합(`마포구 동교동 근생빌딩` 등)을 고유 건물명으로 오인해 표지를 `"상업용 빌딩"`으로 붕괴시키지 않으며, 실제 고유 건물명(`웰빙프라자`, `더레드빌딩` 등)은 엄격 마스킹을 유지한다.

### 103. 실계정 DB 실물 5대 요소 파리티 게이트 선행 (`qa:im:live-parity`)
- IM·PPTX·사진·블라인드·작업실 요약 파이프라인을 수정한 뒤 테스터에게 배포·안내하기 전에는 합성 픽스처 외에 `npm run qa:im:live-parity`(`scripts/release/im-live-parity-gate.ts`, Read-Only)를 실행한다.
- 실제 테스터 계정 DB 레코드로 ① 작업실 요약 좌표/PNU, ② 실서버 지도·지적도 PNG, ③ 웹 IM(`/im-lite`), ④ 실물 PPTX의 **표지·지도·지적도·렌트롤·사진 5대 요소**와 비붕괴 표지 제목·비파일명 사진 캡션이 모두 `PASS`일 때만 산출물 준비 완료로 판정한다.

### 104. 관측 경계 정직 보고 원칙 (Strict Observed vs Unobserved Reporting)
- `jsdom`/단위 테스트 통과 결과와 실브라우저·실모바일 스크롤·실계정 DB 실물 PPTX 검증 결과를 엄격히 분리해 보고한다.
- 직접 관측·실행하지 않은 영역(예: 실기기 iOS 제스처, 실물 PPTX 미생성 상태, 타 계정 실DB 미조회 상태)을 "완료", "무오류 보장", "완주 개런티"로 과장 표현하는 것을 절대 금지한다.
- 관측하지 못한 항목이 있으면 "미검증 범위"를 명시적으로 분리해 보고한다.

### 105. 차트-KPI 시계열 구간 일치 및 부호 정직성 SSOT (`land-price-metrics.ts`)
- 시계열 차트(PPTX `A23`, Web/PDF `yield-slide.ts`, HTML `slides-html-builder.ts`, 스튜디오 `SlidePreview.tsx`)에 그려지는 데이터 슬라이스와 상단 요약 KPI(연평균 변동률 CAGR 등)의 산출 기간이 어긋나는 것을 절대 금지한다. 반드시 `computeDisplayedLandPriceMetrics(landPriceHistory, { maxYears: 10 })` 단일 헬퍼에서 차트 포인트와 KPI 값을 동시에 도출하며, 7개년 이상 표시 시 전체 연평균과 `(최근 5년 ±X.X%)`를 병기한다.
- 모든 양/음수 변동률 및 차액 표기에서 `+${val}%` 형태의 부호 하드코딩(`+-1.4%` 오염 유발)을 금지하며, 반드시 `fmtSignedPct` 또는 명시적 양/음 분기(사옥형 이자 역전 시 `'이자 추가부담'`, 기득권 용적률 초과 시 `'기득권 용적률 초과분'`)를 사용한다.

### 106. 렌트롤 1급 `'jeonse'(전세)` 상태 보존 및 월세 전환 시뮬레이션
- 전세(`status: 'jeonse'`, `lease_state: '전세'`) 호실은 점유율상 임대중(공실 제외)이며, 전세보증금은 `totalDepositManwon`(실투자금 차감 분모)에 합산하고 월세는 확정 `0원`(`inactive` 잠금)으로 처리해 422 미입력 경고를 유발하지 않아야 한다.
- 산출물(PPTX `A24` 비고 열 및 Web IM 렌트롤)에서는 전세 호실을 절대 `'공실'`로 오분류하지 않고 `'전세'`를 명시하며, 예상 임대료 탭에서 기본 전환율 연 `5.5%`(보증금 10개월분 유보 기준, 중개인 조정 가능) 원클릭 월세 전환 시뮬레이션을 제공한다.

### 107. 편집 공간 항상성 · 비침습 하단 미리보기 · AI 보조 액션 시그니처
- 딜카드 편집기에서 `PairedMemoTopCard`(원문 메모)는 생성 전(`capture`)과 생성 후 편집(`paired`) 모두 항상 최상단(`order-1`)에 고정하며, 편집 진입 시 하단(`order-2`)으로 순간이동시키는 레이아웃 역전을 금지한다.
- 3대 편집 공간(딜카드·IM·부동산뉴스) 미리보기 컬럼 최상단에는 고객 화면만 즉시 노출하고, `PreviewCausalityBar` 동기화 안내·비교 도구는 미리보기 하단 슬림 바(`sticky bottom-0`) 및 접이식 `<details>`로 비침습 배치한다.
- 4대 공간의 모든 AI 보조 작성·추천·재선별 버튼(`GenerativeActionButton`, `AiCommentRecommendButton` 등)은 일반 흰색 보조 버튼(`tier3Utility`)과 즉시 구분되는 `WORKBENCH_V4.aiAction`(`bg-[#EEF2FF] border-[#6366F1] text-[#312E81]` + `Sparkles` 아이콘) 시그니처를 일관 사용한다.
<!-- END:cre-im-ssot-and-honest-verification-rules -->
