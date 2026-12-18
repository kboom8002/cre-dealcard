# CRE DealCard R4 — Before vs After 시각 · DOM 물리 비교

- **실행 기준선**: `docs/chatgpt-ux-results/R4-20261218-010347-f2ee5e64`
- **측정기 차이 및 스냅샷 참고(중요)**:
  - `before` 수치(`45.8%`, `40.3%`, `23.7%`, `scrollTop=784px`, `top=-111px`, `lastDoorBottom=610px`)는 Round 1 착수 전 원본 기준선 실측값이며, 구 측정기(`im-step-tab-bar` 누락)로 산출된 상한(upper bound)이었다.
  - `before/` PNG 폴더 및 `dom/before-metrics.json` 파일은 Round 3 검증 중 `R4_PHASE` 환경변수 누락 실행(`02:38Z`)으로 Round 3 상태 캡처로 덮어씌워졌으므로, 이 표의 Before 수치만이 Round 1 착수 전 원본 비교 기준선임을 명시한다.
  - `after` 측정(`dom/after-metrics.json`)은 뷰포트 폭 50% 이상을 차지하는 모든 `position: fixed | sticky` 차단 요소를 자동 집계하는 **강화된 일반화 감지기**(`e2e/r4/fixtures-and-guards.ts:sampleImViewportWorkRatio`)로 산출했다.

## 1. DOM 물리 실측 비교표

| 지표 | Before | After | 기준 / 목표 | 판정 |
|---|---:|---:|---:|---|
| IM 2단계 작업영역 비율 (390×844 @ 21px) | `45.8%` (`386.25px`) | **`85.5%` (`722px`)** | `>= 60%` | PASS (+39.7%p) |
| IM 4단계 작업영역 비율 (390×844 @ 21px) | `40.3%` (`340.25px`) | **`85.5%` (`722px`)** | `>= 60%` | PASS (+45.2%p) |
| IM 4단계 작업영역 비율 (360×660 @ 21px) | `23.7%` (`156.25px`) | **`81.5%` (`538px`)** | `>= 60%` | PASS (+57.8%p) |
| 2→4단계 전환 직후 `scrollTop` | `784px` | **`0px`** | `<= 4px` | PASS |
| 2→4단계 전환 직후 `+ 사진 추가` 상단 위치 (`top`) | `-111px` (뷰포트 밖 가림) | **`161px`** | 뷰포트 상단 노출 | PASS |
| `+ 사진 추가` 9점 히트테스트 (`sampleOK`) | `false` (`0/9` hits, `clipped=true`) | **`true` (`9/9` hits, `clipped=false`)** | `true` (`9/9`) | PASS |
| 단계 왕복(`2↔4`) 팬텀 `PATCH` 횟수 | `0` | **`0`** | `0` | PASS |
| 홈 `/broker` 360×660 @ 21px 마지막 문 하단 (`lastDoorBottom`) | `610px` (`92.4%` 폴드) | **`438px` (`66.4%` 폴드)** | `<= 495px` (`<= 75%`) | PASS (-172px) |
| 홈 360px / 뉴스 보내기 390px 가로 넘침 (`overflowPx`) | `0px` / `0px` | **`0px` / `0px`** | `0px` | PASS |
| 홈 뉴스 배지 `href` | `/broker/w/newsletter` | **`/broker/w/newsletter?tab=list`** | `?tab=list` 목록 직행 | PASS |
| 홈 `h1` 실측 대비 | `15.46 : 1` | **`15.46 : 1`** | `>= 5.5 : 1` | PASS |

## 2. 화면별 전후 육안 감사 결과

### A. IM 모바일 편집기 (`390×844` / `360×660`, `21px`)
- **2단계 임대현황 ([before](../before/im-step2-bottom-390-21.png) → [after](../after/im-step2-bottom-390-21.png))**:
  - 상단 글로벌 네비·서브헤더·다중 행 단계 탭바가 접히고 **52px 단일 행 컴팩트 헤더**(`목록`, `임대현황 2/4 ▾`, `자동저장`, `더보기`)로 정리됨(360px 21px에서도 `4/4` 분리 토큰이 잘리지 않음).
  - Round 3 정비 이후 `< 이전 호실`·`다음 호실 >` 버튼이 21px 390px에서도 줄바꿈 없이(`whitespace-nowrap`) 단일 행에 정렬되고, 비활성 상태 대비(`#475569` on `#F1F5F9`, `#CBD5E1` 테두리)와 하단 단일 주 CTA `핵심 장점 작성하기`(`#1E40AF`) 위계가 명확히 유지됨.
- **4단계 사진·발행 ([before](../before/im-step4-390-21.png) → [after](../after/im-step4-390-21.png), [after 360](../after/im-step4-360-21.png))**:
  - Before에서는 2단계 스크롤(`784px`)이 그대로 남아 빈 영역·하단 고정바 뒤로 버튼이 숨었음(`top=-111px`).
  - After에서는 `2→4` 전환 시 `scrollTop=0`으로 리셋되고, `건물 사진 첨부 · 발행` 카드 내 `#1E40AF` `+ 사진 추가`(`top=161px`, `60×303px`)와 `사진 찍기` 버튼이 뷰포트 상단 첫 화면에 완전히 노출됨. (`scrubDomAndShot`에서 개발 전용 `nextjs-portal` 오버레이 비표시 처리 완료).

### B. IM 데스크톱 임대현황 580만 원 표 · 미리보기 ([before](../before/im-rentroll-580-1440-17.png) → [after](../after/im-rentroll-580-1440-17.png))
- `101호` `5,000,000원` → `500`, `200,000원` → `20` 정규화로 `보증금 8,500만 원 · 월세 580만 원 · 연 0.91% (실투자금 기준)`이 좌측 그리드·하단 요약바(`선택 행 (1F 101호): 보증금 500만 원 월세 20만 원 관리비 20만 원`)·우측 라이브 미리보기(`77억 원 지금 수익률 연 0.91%`)에 동일 수치로 반영됨.

### C. 홈 `/broker` 360×660 @ 21px ([before](../before/home-360-660-21.png) → [after](../after/home-360-660-21.png))
- Before에서는 4개 문(`부동산뉴스`, `딜카드`, `제안서(IM)`, `고객 소통`)의 마지막 카드 하단이 `610px`(`92.4%`)까지 내려가고 `시장동향` 카드가 폴드 아래로 밀렸음.
- After에서는 자료 요청 배너·비공개 메모 행·2×2 문 카드가 밀도 있게 정돈되어 마지막 문 하단이 `438px`(`66.4%`)로 상승했고, `시장동향(10월 기준) 동향 보기 ->` 카드까지 360×660 @ 21px 첫 화면 안에 수용됨.

### D. 부동산뉴스 0구독자 · 보내기 (`390×844 @ 21px`) ([before](../before/news-send-0sub-390-21.png) → [after](../after/news-send-0sub-390-21.png))
- 구독자 0명 및 제목 미입력 상태에서 초기 로딩 스피너 종료 후 확정 화면(`등록된 구독자가 없습니다. 웹에 공개한 뒤 카톡으로 공유할 수 있습니다.`)과 하단 단일 주 버튼 `1단계 제목 입력 후 웹에만 공개`(`#1E40AF`, 56px, 가로 넘침 `0px`)가 안정적으로 표시됨.

### E. 고객 소통함 익명 열람 `15회` (`390×844 @ 21px`) ([before](../before/inbox-anon-390-21.png) → [after](../after/inbox-anon-390-21.png))
- 상단 설명(`오늘 연락할 고객 · 보낼 자료`, `break-keep` 잘림 0건)·3버킷 요약(`회신할 요청 0건`, `오늘 다시 연락 0건`, `익명으로 본 매물 6건`), 목록 집계 `등록 고객 0명 · 익명 열람 6건`, 첫 카드 본문 `익명 열람 (관심 매물) — 이 매물 열람 15회 · 열람자 미확인`까지 폴드 위 첫 화면에 노출됨.

### F. 딜카드 유사 매물 목록 (`390×844 @ 21px`) ([before](../before/dealcards-similar-390-21.png) → [after](../after/dealcards-similar-390-21.png))
- 유사 매물 3건(`QA-PRIVATE-A/B/C`)이 `지역·용도·메모 검색` 및 가격대(`110억`/`85억`)·면적(`연면적 300평 이상 400평 미만`)·용도 우선 2행 레이아웃(`line-clamp-2 break-keep`)과 `#1E40AF` 활성 선택 강조·단일 붉은 삼각형 `▲ 면적 확인 필요`로 정리됨(`390px @ 21px` 가격·면적 잘림 해소).

## 3. PPTX · Vector HTML · Chromium PDF 산출물 육안 감사 및 오프라인 OCR

| 산출물 ID | 슬라이드 1 (표지) | 슬라이드 6 (임대현황 표) | 슬라이드 7 (수익률) | 누출 스캔 (`scanPdfBufferForLeaks` + WinRT OCR) | 비고 |
|---|---|---|---|---|---|
| `r4-t17-7photos` | [slide1](../artifacts/r4-t17-7photos-slide1.png) | [slide6](../artifacts/r4-t17-7photos-slide6.png) | [slide7](../artifacts/r4-t17-7photos-slide7.png) | PDF 0 hits · Pixel OCR 0 hits | 사용자가 선택한 `P02`가 표지 이미지로 정상 배치, 동 단위 마스킹(`서울시 마포구 동교동`), 임차인 `상호 비공개`, 합계 `13,000 / 950`. |
| `r4-t10-missing` | [slide1](../artifacts/r4-t10-missing-slide1.png) | [slide6](../artifacts/r4-t10-missing-slide6.png) | [slide7](../artifacts/r4-t10-missing-slide7.png) | PDF 0 hits · Pixel OCR 0 hits | `201호` 미입력 월세가 `-`로 유지되고 슬라이드 6 합계 `3개 호실 (2/3 확인)` / `650` 표기. 슬라이드 7 수익률(PPTX XML + Vector HTML/PDF)도 `매매가 미정`·`협의(미정)`·`매매가 확인 후 산출`·`대지 평당 매매가 -` 및 `확인 월 임대료 650만 원 (미입력 1건 제외)`로 거짓 `0원`·`신규 임차 구성 가능`·`대지면적 확인 중` 0건. |
| `r4-t10-zero` | [slide1](../artifacts/r4-t10-zero-slide1.png) | [slide6](../artifacts/r4-t10-zero-slide6.png) | [slide7](../artifacts/r4-t10-zero-slide7.png) | PDF 0 hits · Pixel OCR 0 hits | `101호` 명시적 `0`이 `0`으로 유지되고 합계 `3개 호실` / `560`(0+290+270) 정확 산출. |

> **오프라인 픽셀 OCR 검증 (`artifacts/r4-ocr-leak-report.json`)**: Windows 11 내장 오프라인 `Windows.Media.Ocr.OcrEngine`(`en-US`, `ko`)으로 음성 대조군(`artifacts/r4-ocr-negative-control.png`, `QA-SECRET-LOT`·`QA-SECRET-TENANT` 2/2 탐지 `passed=true`)과 9개 슬라이드 PNG 전부를 스캔해 카나리아 누출 `0건`(`allClean=true`)을 실측 확인했다. (외부 API 전송 0건)
