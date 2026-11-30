# CREDEAL v3 베타 테스트 미션 배포 패키지 (`beta-missions-v3`)

본 폴더는 Minimal Essential v3 UI/UX 고도화(`commit 2db39a85`) 반영 이후, **기획자 베타 테스터**와 **현업 중개인 베타 테스터**에게 각각 배포하기 위해 최신 실브라우저 스크린 캡처와 함께 도출된 역할별 베타 테스트 미션 패키지입니다.

## 문서 구성 및 배포 대상

| 파일명 | 배포 대상 | 권장 소요 시간 | 핵심 구성 및 특징 |
|:---|:---|:---:|:---|
| [01_PLANNER_BETA_TESTER_MISSION_GUIDE.md](./01_PLANNER_BETA_TESTER_MISSION_GUIDE.md) | **기획자 베타 테스터**<br>(서비스 기획 · UX 디자이너 · 내부 QA) | **50분**<br>(`P-M1 ~ P-M6`) | • 인지과학 인체공학(4청크 상한 · `0건` 조건부 은닉 · `56px` 단일 주 행동) · CRE UX 라이팅 · 양방향 프리뷰 동기화 3대 검증 렌즈<br>• 데스크톱 `1400×880`, 최대 글씨 `21px`, 모바일 `390×844` `[입력\|미리보기]`, 카톡 인앱 `#047857` 명도비 & 키보드 회피, 22종 쇼룸 및 Sign-off 허브 마감 절차<br>• `PPGT-Loop` 도출 5대 중점 가설(`H1 ~ H5`) 체크리스트 포함 |
| [02_BROKER_BETA_TESTER_MISSION_GUIDE.md](./02_BROKER_BETA_TESTER_MISSION_GUIDE.md) | **중개인 베타 테스터**<br>(현업 상업용·꼬마빌딩 대표공인중개사) | **45분**<br>(`미션 1 ~ 4`) | • 개발자·내부 전문용어 **100% 배제** (현업 중개 친화 화법 & `TERMS` 단일 용어 준수)<br>• 큰글씨 조절 → 실제 매물 메모 블라인드 딜카드 & 내 카톡 열람 → 3분 IM·PPTX 완성 → 고객 요청 승인·`보낸 링크 잠그기`·부동산뉴스 초안 4단계 실전 미션<br>• `📌 화면 검수 핀`(`✏️ 빨간펜 교정`) 사용법 + 실전 발송 의향 3문항 & 원클릭 매물 삭제 안내 |

## 수록 스크린샷 자산 (`./assets/`)

모든 이미지는 최신 프로덕션 번들에서 실브라우저로 직접 캡처된 경량 고해상도 JPEG(`13종`)입니다.

- `01-home-4doors-and-fontscale.jpg` — 4-Door 홈 허브 및 상단 4단 글자 크기 조절 바
- `02-dealcard-3col-and-blind-shield.jpg` — 딜카드 3열 작업공간 (`매물 유형` · `[전체|카톡 말풍선|받는 화면]` · 비공개 보호 고지)
- `03-kakao-mobile-dealcard-recipient.jpg` — 스마트폰 카카오톡 인앱 딜카드 수신 상단 및 4팩트 히어로
- `03b-kakao-mobile-dealcard-cta-bar.jpg` — 카카오톡 딜카드 수신 하단 법정 표시사항 및 `#047857` `[전화하기]` · `[상세 제안서(IM) 요청]`
- `04-im-3col-and-9slides.jpg` — IM 3열 작업공간 (1줄 4단계 탭 · `준비도 N/5 채워짐` · 모바일 IM/9면 슬라이드 · `IM 만들기`/`PPTX 받기`)
- `05-inbox-3col-and-link-lock.jpg` — 고객 소통함 활성 문의 응대 · 전용 링크 발급 · 열람 분석 3열 화면
- `05a-inbox-zero-progressive-disclosure.jpg` — 고객 소통함 초기 `0건` 조건부 은닉(Progressive Disclosure) 화면
- `05c-recipient-locked-link-screen.jpg` — `[보낸 링크 잠그기]` 또는 미승인 접근 시 수신자 스마트폰 차단 화면
- `06-newsletter-3col-ai-draft.jpg` — 부동산뉴스 3열 작업공간 (추천 제목 · `고객 화면 미리보기` · `구독자에게 보내기`)
- `07-broker-full-loop-workbench.jpg` — 중개인 전용 전 과정 클릭스루 보드 (`/qa-broker/full-loop`)
- `08-redpen-and-issue-pin-widget.jpg` — 인앱 `📌 화면 검수 핀` (`⚠️ 오류·불편` / `✏️ 빨간펜 교정` / `🎯 요소 찍기`)
- `09-planner-mobile-390-input-preview.jpg` — 모바일 `390×844` 작업공간 `[입력 | 미리보기]` 탭 및 하단 주 행동 미러링
- `10-planner-desktop-xlarge-21px.jpg` — 데스크톱 `최대(21px)` 글자 배율 적용 시 3열 슬림 헤더 유지 화면
- `11-planner-showcase-390-viewer.jpg` — 22종 실물 산출물 기술 검증 쇼룸 (`/qa-tester/showcase`)
- `12-planner-signoff-hub.jpg` — 테스터 리허설 & 28건 재검증 마감 허브 (`/qa-tester/signoff`)

## 운영자 참고 문서

- 현장 무개입 진행 수칙 및 회차별 데이터 클러스터링(`npm run qa:redpen-insights`): [BETA_FACILITATOR_RUNBOOK.md](../BETA_FACILITATOR_RUNBOOK.md)
- Round 1 5명 코호트 배분 및 베이지안 사후 보정 키트: [BROKER_BETA_ROUND1_KIT.md](../../qa/ppgt-broker-ux/BROKER_BETA_ROUND1_KIT.md)
