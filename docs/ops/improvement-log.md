# CREDEAL 상용화 개선 원장 (Improvement Log)

> **목적**: 단순 증상 땜질이 아닌 **근본 메타 패턴 분류 → 외과적 소배치 수정 → 영구 면역 게이트 잠금**을 강제하는 불변 원장.  
> **연계 문서**: [commercialization-scoreboard.md](./commercialization-scoreboard.md) · [track-audit-rubrics.md](./track-audit-rubrics.md) · [cycle-plans-c1-c3.md](./cycle-plans-c1-c3.md)

---

## 1. 5대 근본원인 메타 패턴 코드북

| 코드 | 명칭 | 정의 | 대표 예 |
|:---|:---|:---|:---|
| `MP-1` | `any-schema-drift` | `any` 타입 구멍 × 스키마/데이터 구조 진화로 런타임 null/undefined 크래시 및 계약 누락 | 미확인 층 `null.toLocaleString()`, `safeRentRoll: any[]` |
| `MP-2` | `common-mode-failure` | 생성기(마스커)와 검증기(스캐너)가 동일한 휴리스틱/정규식 결함을 공유하여 누출을 통과시킴 | 한국어 조사 부착 임차인 브랜드 마스킹 실패 |
| `MP-3` | `surface-omission` | 다면체 표면(5면 × 2공개모드 × 3포스처 × 2뷰포트) 중 일부 렌더러에만 수정이 누락됨 | 편집기 미리보기 vs `/dc`·`/im-lite`·PPTX·PDF 불일치, `truncate` 잔존 |
| `MP-4` | `string-heuristic` | URL·도메인·타임스탬프·고유명 등 구조화 데이터를 단순 문자열 슬라이스/부분일치로 처리 | UTC `created_at.slice(0,10)` 전일 표기, 언론사 도메인 오탐 |
| `MP-5` | `external-supply-tension` | 외부 뉴스·공공데이터의 공급 변동(기사 가뭄·표본 부족)과 고정 편성 제약의 충돌 | 비활성 자치구 일간 기사 가뭄 시 타권역 억지 봉합 / 빈 카드 반환 |

---

## 2. 기입 및 종결 규칙 (5필드 필수)

모든 결함/개선 항목은 아래 5필드를 빠짐없이 기록해야 한다.

1. **`Track & Trigger`**: 대상 트랙(`T1`~`T6`) 및 발견 출처(LLM 감사 ID · 파일럿 중개인 피드백 · 플라이휠 원장 · 예측 감사 `PRED`).
2. **`Symptom & Repro`**: 관측된 증상 및 최소 재현 경로/조건(URL·뷰포트·포스처·모드).
3. **`Meta-Pattern`**: `MP-1` ~ `MP-5` 중 1개 이상 명시.
4. **`Surgical Commit SHA`**: 수정 커밋 해시(소배치 3~8파일 원칙; 미착수 시 `PENDING`).
5. **`Permanent Immunity Gate`**: 재발을 영구 차단하는 기계적 잠금(엄격 타입 · Vitest 회귀 테스트 파일 · `essentialism-audit-gate.mts` 룰 번호 · 실물 게이트). **이 필드가 비어 있으면 `CLOSED` 불가.**

---

## 3. 개선 원장 (Seeded Entries — Baseline `fdfb0739`)

| ID | 상태 | Track & Trigger | Symptom & Repro | Meta-Pattern | Surgical Commit SHA | Permanent Immunity Gate |
|:---|:---:|:---|:---|:---:|:---:|:---|
| **IMP-001** | `CLOSED` | `T1/T2` · ReAudit `R-01` / `PRED2-01` | 한국어 조사(`에/의/과/는` 등)가 붙은 임차인 브랜드명이 블라인드 마스킹·누출 검사에서 함께 누락됨 | `MP-2` | `c2839274` | `hasSafeTenantMatchBoundary` / `replaceTenantBrandInKoreanProse` 공용 SSOT + `src/tests/qa/chatgpt-reaudit-r01-r30-closure.test.tsx` |
| **IMP-002** | `CLOSED` | `T2/T6` · ReAudit `R-02` / `PRED2-02` / `PRED3-02` | 미확인 층(`null` 금액/면적)에서 `.toLocaleString()` 호출 시 PPTX/문서 생성 크래시 발생 | `MP-1` | `c2839274`, `fdfb0739` | `MappedFloorLeaseRow` 엄격 타입(`document-payload-and-persistence.ts`, `floor-area-synthesizer.ts`) + `archetype-builders.ts:397` null 가드 + `chatgpt-reaudit-r01-r30-closure.test.tsx` |
| **IMP-003** | `CLOSED` | `T1/T2` · ReAudit `R-03~R-22` | 층별 렌트프리 범위 오적용, 딜카드 보증금 구간 오류, 미확인 층/0층 오표기, 5면 블라인드/연식/임차인 불일치, 사옥형 빈사진 체크리스트 미분기 | `MP-3` | `c2839274` | `src/tests/qa/chatgpt-reaudit-r01-r30-closure.test.tsx` + `npm run qa:im:live-parity` (DB·HTTP) |
| **IMP-004** | `CLOSED` | `T3` · ReAudit `R-15/R-18/R-24/R-29` | 언론사 호스트 판정 오류(`metroseoul.co.kr`, `investchosun.com`), 분당 타권역 기사 혼입, `seoul_all` `+0.00%p` 오표기, `hasHomeRegionCandidate===false` 시 빈 `cards: []` 반환 | `MP-4`, `MP-5` | `c2839274` | `hostMatchesDomain` 언론사 SSOT + `whole-edition-prompt-v115.ts` 전국보완 분기 + `npm run qa:newsletter:live-audit` (48/48 PASS) |
| **IMP-005** | `CLOSED` | `T5` · ReAudit `R-26` / `PRED3-04` | 공개 독자 화면(`/s/`, `/m/`, `/im/`, `/magazine/`) 하단바 오노출, `floating-action-bar.tsx` · `broker-profile/[slug]/page.tsx` 등 전역 `truncate` 텍스트 절단 | `MP-3` | `c2839274`, `fdfb0739` | `scripts/qa/essentialism-audit-gate.mts` 정적 룰 `s11` · `s12` (12/12 PASS) |
| **IMP-006** | `CLOSED` | `T2/T3` · 예측 감사 `PRED3-01` | Supabase UTC `created_at` 문자열 `.slice(0,10)` 처리로 `00:00~08:59 KST` 구간에서 산출물 발행일/표지 날짜가 전일로 표시됨 | `MP-4` | `fdfb0739` | `formatDateYmdKst()` (`basic-im-vector-html.ts`, `cover-slide.ts`, `premium-binders.ts`) + `chatgpt-reaudit-r01-r30-closure.test.tsx` (14/14 PASS) |
| **IMP-007** | `OPEN · QUEUED C3` | `T3` · 예측 감사 `PRED3-03` | 비활성 자치구 평일 기사 가뭄 시 타권역 억지 봉합 또는 빈 카드/1카드 편성 드리프트 우려 | `MP-5` | `PENDING (C3)` | 목표: `"서울·수도권 공통 리드 1~2건 + 권역 MarketDataStrip"` 명시 폴백 + `newsletter-live-audit.mts` 단언 추가 |
| **IMP-008** | `CLOSED` | `T6` · 정적 스캔 `PRED3-02` 잔여 포켓 | 핵심 파이프라인 잔여 `any[]` 포켓 10파일(`floor-area-synthesizer.ts`, `document-payload-and-persistence.ts`, `existing-building-resolver.ts`, `land-rentroll-binder.ts`, `rent-roll-table-builder.ts`, `premium-binders.ts`, `yield-summary-binder.ts`, `broker-extras.ts`, `im-section-generator.ts`, `rentroll-slide.ts`) 및 `photo-storage-offload.ts` + 산출물 UTC `.slice(0,10)` 잔여 경로 | `MP-1`, `MP-4` | `93c900ec`, `259f5d86`, `250917d2`, `5abf4a15` | `QuickGenerateRentRollRow`/`QuickGeneratePhotoRecord` 엄격 타입 SSOT 전환(`any[]` 0건) + `formatDateYmdKst()` 정합 + `scripts/qa/essentialism-audit-gate.mts` **`s13_no_untyped_floor_lease_any` · `s14_no_raw_utc_slice_in_deliverables` (`14/14 PASS`)** + `src/tests/qa/cycle2-t6-static-immunity.test.ts` (3/3 PASS) |
| **IMP-009** | `CLOSED` | `T2` · 핀포인트 스모크 `G02` | 무사진 사옥형 PPTX·PDF 8쪽 제목이 `'현장 실사 안내'`로 고정 출력되어 `'사옥 입주 실사 확인 항목'` 0건 | `MP-3` | `2df60e56` | `buildGalleryFallbackViewModel({ posture })` (`gallery-vm.ts` · `a14-gallery.ts` · `closing-and-extras-slides.ts` · `closing-gallery-binder.ts`) + `chatgpt-reaudit-r01-r30-closure.test.tsx` (`G02`) |
| **IMP-010** | `CLOSED` | `T2` · 핀포인트 스모크 `G03` | 1행 월세 합계(`전층 합계`) 경고 주석 `'일부 층 렌트프리 조건 있음(층별 입력 시 반영)'`에서 `/렌트프리/`가 기본 1개월 차감으로 오작동(`2.67%`) | `MP-4` | `2df60e56` | `src/lib/rent-roll/rent-free-guard.ts` 공용 SSOT(`extractApplicableNoteRentFreeMonths`) 5개 호출처 연동 + `chatgpt-reaudit-r01-r30-closure.test.tsx` (`G03`) |
| **IMP-011** | `CLOSED` | `T3` · 핀포인트 스모크 `G05` | `normalizeKoreanPublisherDisplay`가 비어 있지 않은 오표기 한글 `rawSource`(`"서울신문"`)를 URL 호스트(`metroseoul.co.kr`)보다 우선 반환 + 구버전 DB 행 잔존 | `MP-4` | `2df60e56` | `resolveCanonicalPublisherDisplay` URL 우선 SSOT(저장·조회·3종 렌더 방어) + `newsletter-live-audit.mts` `PUBLISHER_URL_MISMATCH` 게이트 + 운영 DB(`external_news` 1건·`newsletter_master_ensembles` 6건) 정정 + Vitest (`G05`) |
| **IMP-012** | `CLOSED` | `T5` · 서교석 테스터 요청(편집 화면 시각 위계·그룹핑·시인성) + C2 시각 계측 | 4대 편집기에서 활성 선택 버튼이 흰색 배경으로 묻혀 초심자가 현재 선택·단계·AI 초안 진입점을 즉시 파악하기 어려움 + `InboxEditorColumn.tsx:1197`·`DealCardEditorColumn.tsx:373` `<summary>` 터치 높이 `<44px` | `MP-3` | `db3a275f`, `2e9ddd11` | `WORKBENCH_V4` Figure-Ground/Gestalt/Von Restorff 토큰 + `EditorSectionCard` `stepNumber` + `✓` 활성 표시 + `>=44px` `<summary>` 수정 + `qa:essentialism:audit` `14/14 PASS` + 라이브 `qa:essentialism:pack` 24셀(`overflowHits=0`, `blindLeaks=0`, `forbiddenHits=0`, `sheet-A`/`sheet-C` 실검수) + UX Vitest 18/18 PASS |
| **IMP-013** | `CLOSED` | `T6` · C2 수요 기반 구조 추출 & 빌드/타입체크 최적화 | 거대 4파일(`im/page.tsx`, `dealcards/page.tsx`, `RentRollGrid.tsx`, `inbox/page.tsx`) 내 결함 다발 순수 핸들러 혼재 + `tsconfig.json`에 테스트·설정 215파일 혼입 + `next.config.ts`에 `.data/`(348MB·1,818파일) 미제외 | `MP-1` | `42b145db`, `42e6e6fa`, `17799f61`, `b11b971b`, `2935e66f`, `dbc8de23` | 4개 순수 모듈 추출 + 신규 단위 테스트 4종(15/15 PASS) + Cold `tsc` `83.59s→57.95s`(`-30.7%`, pre-opt `109.76s` 대비 `-47.2%`) / `release:gate` `tsc+build` `344.7s→255.2s`(`-26.0%` vs `fdfb0739`) + 3티어 게이트 11/11 PASS |
| **IMP-014** | `CLOSED` | `T1` · 3-LLM 50~500억 딜카드 카피 고도화 | 딜카드 카피 어휘·중복·비장점 노출·역명/조사 파싱 오탐 및 일반어 건물명 마스킹 과다 | `MP-2`, `MP-4` | `5a7c08c5` | 3-LLM 골든 레퍼런스 DB + 동적 Few-shot(`golden-reference-selector.ts`) + 의미 클러스터 중복 제거 + `blind-guard`/`copy-limits` 보정 + `src/tests/qa/dealcard-ref-council-kit-and-ingest.test.ts` (`CORE_VITEST_FILES` 편입) + `e2e/golden-snapshots/prompt-hash-manifest.json` |
| **IMP-015** | `CLOSED` | `T2` · 3-LLM 48건 IM 카피 고도화 | IM 슬라이드 해설 과장·내부토큰·전세 임의환산·DC→IM 구간어 잔존 및 `highlight-number-parity` 계층 결합 | `MP-3`, `MP-4` | `cc29cf1f` | 48건 IM 골든 레퍼런스 DB + `highlight-number-parity.ts` 순수 도메인 분리 + `from-dealcard` 구간어 정밀 치환 + 슬라이드 해설 하드게이트 확장 + `src/tests/qa/im-copy-ref-council-kit-and-ingest.test.ts` (`CORE_VITEST_FILES` 편입) + `src/tests/unit/studio-ai-l0-guard.test.ts` |
| **IMP-016** | `CLOSED` | `T2` · C1 Stage 2 5면 교차 오라클 선행 발견 | 상세 `PPTX/PDF Slide 3`(`1억 8,553만`) vs `Web IM 06/Slide 7`(`1억 8,554만`) 1만 원/평 반올림 불일치, Blind Web IM `03`(`약 950곳` vs `약 940곳`), Blind PDF `p6` `(렌트롤)` 괄호 표기, Blind Web IM `05` 잔여 `공원기준` 각주(`text-xs`), 상세 Web IM PNU 미조회 시 `mobile-im-cadastral-fallback` 미노출 | `MP-3` | `166e9ac8` | `subjectLandPricePerPyeongManwon` 2자리 평수 SSOT 정합 + `card4-and-markdown-builder.ts`/`rentroll-slide.ts` `(렌트롤)` 제거 + `mobile-im-viewer.tsx` `Math.floor`/비공개 각주 가드(`text-sm`)/상세 지적도 폴백 + `src/tests/qa/cycle1-t2-parity-closure.test.tsx` (`CORE_VITEST_FILES` 편입) + `qa:uat:exact-replay` + `qa:im:live-parity` |
| **IMP-017** | `CLOSED (R2 SPA 검수 대기)` | `T5` · 대표 사전 평가 R1(8/8화면 · `3.0 / 5.0` · 가중 `3.52 / 5.0` · 수정필수 2·소폭보완 6) | Box-in-Box 테두리로 그룹 경계 모호, 옅은 활성 상태·보조 버튼 미시인성, IM 1번 번호 누락·`"고쳐서 되팔기"` 비현업 용어·매물 유형 3+2 분리, 뉴스레터 메타 바/제목·초안 버튼 산만함, 소통 목록 3탭 2줄 줄바꿈·승인 카드/고객 카드/상담 메모 배치 산만함 | `MP-3` | `73976619`, `56bc0611`, `e84a55c8`, `718edb3d`, `c7c4d3e4` | Ink-Active(`#0F172A`/`#1E293B`)·Clean-Surface(`rounded-[16px]`, borderless `FieldGroupWell`)·Tier-2 Dark-Ink 버튼 SSOT + IM `1 주소 · 공개 범위`·`리모델링·매각`·PC 5열 1줄 + RentRoll 3열 KPI/Ink 탭 + DealCard 메모 금고 분리 + 뉴스/소통 레이아웃 재정돈 + `release:gate` 5/5·`essentialism:audit` 14/14·`release:verify:prod` 2/2·`qa:essentialism:pack` 24/24(`overflow=0`, `blueCTA≤1`, `leaks=0`, `forbidden=0`) + R2 2× Retina SPA(`t5-editor-ux-eval-spa.html`, `v2`, 8/8 육안검수 완료) |

---

## 4. 신규 결함/개선 기입 템플릿 (복사·붙여넣기용)

```markdown
| **IMP-XXX** | `OPEN` | `T?` · [출처: LLM 감사ID / 중개인 피드백 / 플라이휠] | [증상 요약 · URL/뷰포트/포스처/모드 최소 재현] | `MP-?` | `PENDING` | [추가 예정 영구 잠금: 타입/Vitest/정적룰] |
```
