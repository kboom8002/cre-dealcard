# CRE DealCard R4 릴리즈 승인 · 보류 게이트 (`approvals.md`)

- **후보 ID**: `R4-20261218-010347-f2ee5e64` (base HEAD `f2ee5e64` + Wave 1–3 + R4 Tracks A–E + Phase 3 보완 + Phase 4 Polish + **Phase 5 Pre-UAT Round 3**)
- **판정 요약**: **운영 즉시 배포 보류 (자동화·ESLint·WinRT OCR 게이트 29/36 PASS, 실기기·현장·사람 검수 7/36 BLOCKED)**

---

## 1. 자동화 검증 완료 항목 (PASS — 29건)
- **P0 상태·네비게이션·작업영역 (`T03, T04, T06, T07, T08`)**: IM 2→4단계 `scrollTop=0`, 작업영역 `85.5%`/`81.5%`, `+ 사진 추가` 9점 타점 `9/9`, 팬텀 `PATCH` 0건, 계정/문서 범위 자동저장 분리, `RentRollGrid` / `MobileRentRollCards` Hydration Mismatch 0건 통과.
- **P0 임대현황·금액·산출물 정합 (`T09, T10, T11, T12, T23`)**: 원 단위 정규화(580만), 붙여넣기·빈 줄·실행취소(950→940), Enter 과잉 행 방지 통과. 비보호 `yield-summary-binder`·`yield-slide`·`a23-yield-formula`·`rentroll-slide`·`a24-rentroll-stacking` 정비를 통해 **PPTX XML과 Vector HTML/PDF 모두** `협의(미정)`·`매매가 확인 후 산출`·`7,800만 원 (미입력 1건 제외)`·`3개 호실 (2/3 확인)`(`missingNullPriceShowsZeroWon: false`)으로 **T10 PASS** 달성.
- **P0 공개·누출·산출물 차단 (`T13, T14, T15, T16, T17`)**: 13개 API fail-closed(503/422/CAS), `QA-*` 카나리아·`management_name` 차단, PPTX/HTML/PDF 스캔 0 hits, 오프라인 WinRT `Windows.Media.Ocr` 픽셀 OCR(`r4-ocr-negative-control.png` 2/2 탐지 + 9개 슬라이드 PNG **0 hits**, `r4-ocr-leak-report.json`), 0/1/7/15장 배치 및 표지 `P02` 일치 통과.
- **P1/P2 홈·뉴스·딜카드·소통함 (`T01, T02, T20, T21, T22, T24, T26, T27, T28, T29, T30, T31, T32, T34`)**: 홈 360px `438px`(`66.4%`), 4공간×3뷰포트×compact/xlarge 물리 0-clipping/0-overflow, 구독자 0명 웹 공개(비활성 CTA 고대비 `#334155`/`#E2E8F0`), 익명 열람 15회 분리·폴드 위 노출, 유사 매물 3행 식별 통과.

---

## 2. 운영 배포 전 필수 보류 · 사람/실기기 승인 필요 항목 (`BLOCKED — 7건`)

| ID | 우선순위 | 보류 사유 | 해제 조건 (승인 기준) |
|---|---|---|---|
| **T05, T19, T25** | **P0** | 실기기 iOS Safari / Android Chrome 회전·노치 안전영역·물리 소프트키보드·OS 카메라 권한 거부/취소 미실측 (헤드리스 Chromium으로 대체 불가) | 실기기 2대 이상에서 `T05`, `T19`, `T25` 체크리스트 무결점 통과 기록 |
| **T18** | **P0** | 실제 모바일 카카오톡 인앱 웹뷰에서 격리 발행 → 고객 IM 요청 → 승인 → 회수 → 홈 왕복 미실측 | 실기기 카카오톡 인앱 실동선 1회 완주 및 회수 후 재접근 403/차단 확인 |
| **T33** | **P2** | 사람 디자이너/QA의 회색조·키보드 탭 순서·스크린리더 최종 검토 미수행 (대상 11개 파일 ESLint 및 `jsx-a11y` 69→0오류 해소; AI 합성 전문가 Round 3: `88.8` / `80.0`, 평균 `84.4` 잠정) | 담당 디자이너·QA 서명 및 딜카드 21px 말줄임·레거시 경고 허용 여부 확정 |
| **T35, T36** | **P1/P2** | 실제 60~69세 중개사 2회차(각 5명) 현장 시험 미실시 (합성 페르소나 Round 3 `84`점은 대리 추정이며 합격 근거 아님) | `evaluation/field-kit/`(`field.csv`, `golden-prompts.md`)로 2회차 실측 후 회차별 U1~U7 ≥93점·중대 오류 0건 달성 |

---

## 3. 의사결정자 검토 사항 (`human_tier1_2_decision`)
- `R4-10`, `R4-15` (`IM_R4_STEP_PRIMARY` 플래그 적용 범위): 현재 모바일(`<1024px`) IM 편집기에만 52px 단일 행 헤더·하단 슬림 액션바를 적용하고 데스크톱(`1440px`) 3열 워크벤치는 보존했습니다. 실기기 시험(`T05`, `T19`) 결과에 따라 필요 시 `src/app/(broker)/broker/w/im/_lib/r4-flags.ts` 1줄 변경으로 즉시 원복할 수 있습니다.
