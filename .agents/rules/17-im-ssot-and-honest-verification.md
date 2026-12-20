<!-- BEGIN:cre-im-ssot-and-honest-verification-rules -->
# IM 단일 정규화기 SSOT · 형제 경로 동시 수정 · 실계정 실물 게이트 · 정직 검증 보고 (2026-12-20 교훈)

### 101. IM 5대 핵심 필드 단일 정규화기 SSOT (`canonical-im-fields.ts`)
- IM의 5대 경계 필드(`lat/lng` 좌표, `pnu/pnus/parcels`, `photos/coverPhoto`, `rentRoll` 6대 계약 상태, 캡션 정제)는 `workspace_items.draft_payload`, `document_objects.body`, `building_ssot_lite`, `quick-generate`, 웹 IM(`/im-lite`), PPTX 렌더러, 작업실 미리보기(`ImPreviewPane`/`ImSlideVisualCard`) 각 파일에서 임의로 재구현하지 않는다.
- 반드시 `src/lib/im-lite/canonical-im-fields.ts`(`resolveCanonicalCoords`, `resolveCanonicalPnuAndParcels`, `resolveCanonicalPhotos`, `pickCanonicalCoverPhoto`, `resolveCanonicalRentRoll`, `extractCanonicalImFields`)와 `src/lib/im-lite/photo-caption-sanitize.ts`를 단일 진실 원천으로 호출한다.
- 렌트롤 변환 시 6대 상태(`occupied | merged_contract | vacant | owner | free | unconfirmed`)와 `parentContractId`, `rentFreeMonths`, `depositInputState`, `monthlyRentInputState`를 절대 소실하거나 `0`원으로 위조하지 않는다.

### 102. 형제 경로 전수 대조 의무 (Sibling Path Parity Check)
- 한 경로를 수정할 때는 반드시 동일 도메인의 형제(짝) 경로를 grep으로 전수 대조해 함께 수정한다.
  - **사진 업로드**: `/api/broker/im/upload-photo` ↔ `/api/broker/buildings/[id]/photos/upload` (HEIC `heic-convert` 폴백, `.jfif` 허용 동시 유지)
  - **IM 미리보기·표지·지도·지적도**: `ImPreviewPane` ↔ `ImSlideVisualCard` ↔ 웹 IM `fetch-im-data.ts` ↔ PPTX `pptx-renderer.ts` / `a14-gallery.ts`
  - **작업실 목록 병합**: `mergeWorkspaceIm` ↔ `mergeQuickRecordIntoLists` ↔ `mapDocumentRowToImSummary` ↔ `quick-generate` 응답·영속화
  - **블라인드 마스킹**: `export-leak-scanner.ts`에서 지역+일반 용도 조합(`마포구 동교동 근생빌딩` 등)을 고유 건물명으로 오인해 표지를 `"상업용 빌딩"`으로 붕괴시키지 않으며, 실제 고유 건물명(`웰빙프라자`, `더레드빌딩` 등)은 엄격 마스킹을 유지한다.

### 103. 실계정 DB 실물 5대 요소 파리티 게이트 선행 (`qa:im:live-parity`)
- IM·PPTX·사진·블라인드·작업실 요약 파이프라인을 수정한 뒤 테스터에게 배포·안내하기 전에는 합성 픽스처 외에 `npm run qa:im:live-parity`(`scripts/release/im-live-parity-gate.ts`, Read-Only)를 실행한다.
- 실제 테스터 계정 DB 레코드로 ① 작업실 요약 좌표/PNU, ② 실서버 지도·지적도 PNG, ③ 웹 IM(`/im-lite`), ④ 실물 PPTX의 **표지·지도·지적도·렌트롤·사진 5대 요소**와 비붕괴 표지 제목·비파일명 사진 캡션이 모두 `PASS`일 때만 산출물 준비 완료로 판정한다.

### 104. 관측 경계 정직 보고 원칙 (Strict Observed vs Unobserved Reporting)
- `jsdom`/단위 테스트 통과 결과와 실브라우저·실모바일 스크롤·실계정 DB 실물 PPTX 검증 결과를 엄격히 분리해 보고한다.
- 직접 관측·실행하지 않은 영역(예: 실기기 iOS 제스처, 실물 PPTX 미생성 상태, 타 계정 실DB 미조회 상태)을 "완료", "무오류 보장", "완주 개런티"로 과장 표현하는 것을 절대 금지한다.
- 관측하지 못한 항목이 있으면 "미검증 범위"를 명시적으로 분리해 보고한다.
<!-- END:cre-im-ssot-and-honest-verification-rules -->
