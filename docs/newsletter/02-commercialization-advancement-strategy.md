# CRE DealCard 부동산 뉴스(뉴스레터) 상용화 고도화 전략

> **기준일**: 2026-12-05 · **선행 참조**: [`01-system-architecture-spec-and-prompts.md`](./01-system-architecture-spec-and-prompts.md)  
> **전략 목표**: 현재 구축된 고신뢰 안전·품질 방어선(`sendGate`, `quality-gate`, `TF8/M11`, `R1-NL-COPY-01~08`, `PPGT-Loop`)을 기반으로, **주 사용자(중개사)의 작성·발송 마찰을 제거**하고 **타깃 독자(건물주·법인 매수자)의 의사결정 가치와 중개 리드 전환율**을 극대화하여 유료 SaaS 상용화 및 수익화 단계로 진입합니다.

---

## §1. 주 사용자(발행자) 및 타깃 독자(수신자) 심층 세분화

상업용 부동산 뉴스레터는 **중개사가 발행하고(B2B) 자산가·법인이 소비한 뒤(B2C) 다시 중개사에게 상담을 의뢰하는 B2B2C 구조**입니다. 두 축의 페르소나에 따라 요구되는 제품 경험과 콘텐츠 스펙이 완전히 다릅니다.

### 1.1 주 사용자(발행자 — B2B SaaS 유료 고객) 3대 페르소나

| 페르소나 | 대표 프로필 (`PPGT` 매핑) | 핵심 직무 및 제약 | 상용화 핵심 요구사항 |
|:--|:--|:--|:--|
| **P1. 60대 시니어 1인·대표 중개사** | `NL-MG-01` (P0 Conversion) | 자산가 인맥·현장 임장 경험은 풍부하나 긴 타이핑·복잡한 대시보드·영문 IT 용어에 거부감. 주 1회 10분 내 완주 원함 | 큰 글씨(`xlarge 21px`) 무깨짐, 말로/3줄 칩으로 3분 내 초안 완성, 카카오톡 1:1 전달까지 원클릭, 법적 위반 0건 |
| **P2. 30~40대 전략 팀장·중개법인 브로커** | `NL-MG-02` (P0 Conversion / Expansion) | 법인 사옥·밸류업 자문 경쟁. 가짜 통계/옛날 기사를 내보내면 팀 공신력 치명타 | 출처(`public_db` vs `reference_benchmark`) 정직 구분, 다권역·다주기 운영, IM/딜카드 전환, 팀 검수·승인 및 브랜드 도메인 |
| **P3. VIP CRM · 발송 운영 담당자** | `NL-MG-05` (P1 Retention) | 수백 명 구독자 DB 관리, 수신거부/반송 관리, "누구에게 먼저 전화할지" 선별 필요 | 대량 CSV 가져오기, 야간·미동의 자동 보호 투명성, 핫리드(🔥) 실시간 알림 및 구체적 통화 스크립트 |

### 1.2 타깃 독자(수신자 — B2B2C 의사결정권자) 3대 페르소나

| 페르소나 | 대표 프로필 (`PPGT` & 기획서 매핑) | 핵심 자산 고민 (Market Reality) | 킬러 콘텐츠 & 전환 트리거 |
|:--|:--|:--|:--|
| **R1. 50~70대 자산가·꼬마빌딩 건물주** | `NL-MG-03` (P0 Viral / Trust) | 카카오톡으로 모바일 30초 스캔. **국세청 비주거용 감정평가 대응, 증여·상속(가족법인·부담부 증여), 공실 방어, 노후 건물 수선**에 극도로 민감 | 영문 약어 0건(`simple` 모드) + 한글 우선 병기(`standard`), 검증된 세무·승계 클리닉, 품격 있는 문화/상권 교양 |
| **R2. 30~50대 법인 대표·영앤리치 사옥/밸류업 매수자** | High-Intent Buyer (`소형 부동산 뉴스레터 서비스 기획.md`) | 단순 매물 나열에 반응 안 함. **개인 RTI 1.5배 대출 제한 vs 법인 조달, 과밀억제권역 신설법인 취득세 중과(9.4% vs 4.6%), Cap Rate vs 조달금리, 밸류업 공사비·임대료 개선폭** 계산 필수 | 권역 실거래·금리·R-ONE 3대 지표 차트, **RTI/법인 취득세 시뮬레이터**, 오프마켓 블라인드 매물 IM 열람 버튼 |
| **R3. 신규 구독 · 수신거부 경계 독자** | `NL-MG-04` (P1 Retention / Compliance) | 개인정보 유출·스팸 문자 피로감. 동의 절차 불명확 시 즉시 스팸 신고 | PIPA·광고성·만14세 깔끔한 분리 동의, 더블 옵트인 신뢰, 원클릭 수신거부 즉시 반영 |

### 1.3 페르소나 × 현행 코드 충족도 × 상용화 격차 매트릭스

| 페르소나 | 현재 코드베이스의 강점 (충족) | 상용화 격차 (Gap) |
|:--|:--|:--|
| **P1 (시니어 중개사)** | 3단계 집중 편집, `xlarge` 가드, `CallBriefingModal` 통화 대본, TF8 3줄 개조식 | 3,798줄 에디터 모놀리스, 음성/초간편 입력 미지원, 실발송 스위치 OFF(`MAGAZINE_SEND_ENABLED=false`) |
| **P2 (팀장/법인)** | `public_db` vs `reference_benchmark` 정직성 배지, M11 교정, `R1-NL-COPY-01~08` | Track A/B 포맷 이원화, `morning-briefing` 3권역 고정, 커스텀 도메인·팀 승인 워크플로우 부재 |
| **P3 (CRM/운영)** | `sendGate` 10단계 + 멱등 원장 + `SKIP LOCKED` 큐 + Resend 반송/신고 억제 | Resend 오픈/클릭 웹훅 미수집, 핫리드 실시간 푸시/인박스 자동 스레드 미연결, 구독자 0명 콜드스타트 |
| **R1 (건물주 독자)** | 390/360px 무깨짐 뷰어, 지번 마스킹, 영문 약어 한글 병기/제거 | `tax-clinic`이 `UNREVIEWED` & 스튜디오 UI 미노출, `generatePersonalizedInsert` 미연결 |
| **R2 (법인 매수자)** | 월간 통계 6종 조합, `RoiCalculator`, 모바일 IM 브릿지(`im-to-magazine-bridge`) | RTI 1.5배·법인 취득세 중과(9.4% vs 4.6%) 시뮬레이터 및 밸류업 전후 수익률 카드 부재 |
| **R3 (구독/컴플라이언스)** | PIPA 분리 동의, HMAC 원클릭 해지, 2년 재확인 크론, `email_suppressions` | 카카오 알림톡 `(광고)` 심사 충돌로 미승인(`v1-draft`), 이메일 없는 카카오 단독 구독자 확인 불가 |

---

## §2. 현행 시스템 상용화 준비도 진단 (Codebase-Grounded Gap Audit)

현재 시스템은 **"법적·품질 안전장치(Guardrails)"는 최상위 수준(SOTA)으로 완성**되어 있으나, **"실전 전달 파이프라인 개통 및 수익화 루프"**에서 4대 관문 격차가 존재합니다.

| 관문 단계 | 코드 실측 근거 | 비즈니스 손실 |
|:--|:--|:--|
| **1. 런칭 블로커 (P0)** | `send-flags.ts` 기본값 전면 OFF / `weekly-issue.kakao.md`·`flash-issue.kakao.md` `v1-draft` + `(광고)` 심사 충돌 / `subscribe/route.ts:39` 카카오 단독 확인 불가 / `news-channels/route.ts:461` 커스텀 기사 내부 라벨 폴백 → `publish` 422 자가 차단 | **실발송 자체가 불가능하며**, 중개사가 기사를 직접 추가하면 발행이 막히는 치명적 UX 장애 발생 |
| **2. 작성·유지 마찰 (P1)** | `weekly-generator.ts`(마크다운 3~5문단) vs `magazine-taskflow.ts`(3줄 44자+AXIOS 5선) 포맷 불일치 / `qa_byod_anonymized_diff` 이벤트가 프롬프트 개인화로 환류되지 않음 / `morning-briefing` 3권역(`gbd/seongsu/ybd`) 고정 | 월요일 자동 생성 초안을 열어도 스튜디오 UX와 구조가 달라 재작성 필요. 비수도권·타권역 브로커의 데이터 공백 |
| **3. 독자 가치·전환 누수 (P1)** | `generatePersonalizedInsert` 미연결 / `tax-clinic` 스튜디오 미노출(`UNREVIEWED`) / `webhooks/resend` 오픈·클릭 미추적 / `/api/public/magazine/referral` 비활성(`enabled:false`) | 건물주·법인 매수자 핵심 니즈(절세·RTI·취득세)와 개인화 매물 매칭이 닫혀 있어 리드 전환율·바이럴 유입 정체 |
| **4. 수익화·확장 장벽 (P2)** | `tier-gate.ts`에 뉴스레터 발송/구독자/커스텀도메인 한도 없음 / Resend 2 req/s 페이싱(1분 80건) / `pulse-generator`·`oiticle-generator` 모델명 하드코딩 | 유료 업셀 트리거 부재, 대형 중개법인(구독자 2,000명+) 발송 지연(25분+) 및 도메인 평판 공유 리스크 |

---

## §3. 주 사용자·타깃 독자 맞춤형 6대 상용화 고도화 전략

### 전략 1. 전달 레일 상용화 & 카카오 비즈메시지 법규·정책 정면 돌파
- **대상 페르소나**: P1(시니어 중개사), P3(발송 운영), R1(건물주), R3(구독자)
- **현행 문제**: 카카오 **알림톡**은 정보통신망법상 `(광고)` 포함 메시지 심사를 반려하나, `sendGate`는 `(광고)`를 강제(`send-gate.ts:226`)하여 템플릿 심사 및 실발송이 교착 상태입니다. 또한 이메일 없는 카카오 전용 구독자는 더블 옵트인이 막혀 있습니다.
- **구체적 개선안**:
  1. **카카오 채널 이원화 라우팅 (`send-providers.ts`, `send-gate.ts`, `templates/`)**:
     - **정보성 알림톡 (심사용)**: `구독 확인(더블 옵트인)` 및 `구독자 요청 정기 발행 알림` 전용 템플릿으로 분리(광고성 매물 홍보·`(광고)` 제거) → 카카오 심사 통과 및 **카카오 단독 구독자 더블 옵트인 개통**.
     - **광고성 카카오 브랜드메시지/친구톡**: 매물 추천·호외 속보·마케팅 뉴스레터는 `(광고)` + 중개사 연락처 + 수신거부 + 썸네일 이미지·버튼을 포함한 친구톡/브랜드메시지 API로 라우팅.
  2. **시니어 전용 "1:1 VIP 카톡 복붙·공유 팩" 강화 (`NewsletterSendStepPanel.tsx`)**: 대량 발송 채널 개통 전/병행으로, 시니어 중개사가 단골 10~20명에게 직접 카톡으로 보낼 수 있는 `[구독자 호칭 + 이번 호 60자 핵심 훅 + /m/[slug] + OG 카드]` 원클릭 복사 카드 제공.
  3. **Resend 웹훅 확장 & 커스텀 발신 도메인 (`webhooks/resend/route.ts`, `send-providers.ts`)**: `email.opened`·`email.clicked` 이벤트를 수집해 `magazine_dispatch_logs` 전달 상태 및 `buyer-temperature.ts` 점수에 반영하고, 유료 Pro/Team 플랜에 **브로커 전용 발신 도메인(DKIM/SPF) 및 Reply-To 회신 인박스 연동** 제공.
  4. **즉시 P0 버그 수정 & S-0~S-6 카나리 개통**: `news-channels/route.ts:461`의 내부 라벨(`핵심 팩트: ... | 브로커 임플리케이션: ...`) 자동 생성 제거 → Allowlist 카나리 실발송 → 단계적 개통.
- **기대 임팩트**: "만들기만 하고 못 보내는" 상태 종료, 이메일·카카오 듀얼 전달률 95%+ 달성, 카카오 단독 60대 건물주 구독 전환율 상승.

### 전략 2. "월요일 3분 완주" 작성 경험 초단순화 & AI 파이프라인 단일화
- **대상 페르소나**: P1(시니어 대표 중개사), P2(전략 팀장)
- **현행 문제**: 자동 주간 생성기(`weekly-generator.ts`)와 스튜디오(`magazine-taskflow.ts`)가 서로 다른 콘텐츠 포맷을 만들고, 시니어 중개사가 빈 화면이나 3,798줄 에디터 복잡도에서 피로를 느낄 위험이 있습니다.
- **구체적 개선안**:
  1. **Track A/B 단일화 (Zero-Blank-Page Monday)**: `weekly-generator.ts`의 생성 파이프라인을 `buildTf8DraftPrompt` + `buildTf8AxiosClusterPrompt` + `composeStoryToDealBridge`로 통합하고 `pulse-generator.ts`·`oiticle-generator.ts`의 하드코딩 모델명(`"gpt-5.6-terra"`)을 `getModel("terra")` + `llm-guard.ts`로 통일합니다. 월요일 10:00 KST 크론이 만든 초안을 열면 즉시 스튜디오의 3줄 44자 브리핑 + AXIOS 5선 카드로 편집·발행 가능해집니다.
  2. **시니어 음성-투-브리핑 (Voice-to-Briefing)**: Step 2 상단에 30초 마이크 녹음(브라우저 Web Audio / Whisper STT) 버튼을 도입해 중개사가 운전·임장 후 말로 남긴 메모를 `magazine_briefing_polish_tf8`로 즉시 3줄 44자 명사형 개조식 브리핑으로 변환합니다.
  3. **브로커 개인 문체 DNA 학습 (BYOD Style Memory)**: `publish/route.ts`가 이미 기록하는 `qa_byod_anonymized_diff`에서 중개사별 반복 수정 패턴(선호 인사말, 어조, 회피 어휘, 선호 거래 온도)을 추출해 `magazine_settings.style_profile`로 저장하고 TF8 `[S]` 블록에 주입합니다.
  4. **에디터 모듈 분할 & 법인 승인 흐름**: `magazine-editor/page.tsx`를 단계별 커스텀 훅(`useEditionStudioState`, `useEditionDistribution`)으로 분리하고, Team 플랜용 `draft → review(팀장 승인) → published` 역할을 추가합니다.
- **기대 임팩트**: 주간·월간 1호 제작 시간 **15분 → 3분 이내** 단축, 중개사 주간 발행 유지율(W4 Retention) 대폭 개선.

### 전략 3. 타깃 독자(건물주 vs 법인 매수자) 초격차 콘텐츠 & 하이퍼로컬 데이터 고도화
- **대상 페르소나**: P2(전략 팀장), R1(50~70대 건물주), R2(30~50대 법인/사옥 매수자)
- **현행 문제**: `morning-briefing` 크론이 3개 권역(`gbd/seongsu/ybd`)과 고정 PNU 3건만 수집해 전국/타권역 브로커의 실측 데이터가 부족하며, 건물주·법인 매수자의 핵심 Pain Point(세무·RTI·취득세 중과·밸류업)를 해결하는 인터랙티브 코너가 미완결 상태입니다.
- **구체적 개선안**:
  1. **수요 연동 하이퍼로컬 ETL 확장 (`cron/morning-briefing`, `monthly-stats`)**: 고정 3권역/3 PNU 대신 `broker_profiles.specialty_regions` 및 `magazine_settings.preferred_regions`에서 활성 구독자가 존재하는 권역(8대 프리셋 + 지방 핵심 상권)을 동적으로 집계해 국토부 실거래·R-ONE·KOSIS 데이터를 수집합니다.
  2. **건물주(R1) 킬러 코너 — 전문가 감수 세무·승계 클리닉 승격 (`tax-clinic-generator.ts`, `tax-rules-2026.ts`)**:
     - 제휴 세무사·감정평가사 검수 워크플로우를 구축해 `reviewStatus`를 `'REVIEWED'`(감수자명·검수일·근거 조문 표시)로 전환하고, 스튜디오 Step 2의 선택 코너로 통합합니다.
     - 국세청 비주거용 감정평가 대응, 부담부 증여, 가족법인 전환 5년 사후관리 등 R1 핵심 주제를 시니어 눈높이(영문 약어 0건)로 제공합니다.
  3. **법인 매수자(R2) 킬러 도구 — RTI · 법인 취득세 중과 시뮬레이터 & 밸류업 카드 (`RoiCalculator.tsx`, `deal-bridge-composer.ts`)**:
     - 기존 수익률 계산기에 **① 개인 명의 RTI 1.5배 대출 가능 한도 시뮬레이터**, **② 과밀억제권역 5년 미만 신설법인 취득세 중과(9.4% vs 4.6%) 판정기**를 추가합니다. (모든 계산 이벤트는 `calc_simulate` 비콘으로 리드 점수에 반영)
     - 딜카드/IM 데이터를 연동해 "노후 근생 리모델링/임차 재구성 전후 예상 연 임대수익률 변화" 블라인드 밸류업 요약을 추천 매물 카드에 연결합니다.
  4. **초개인화 인서트 실전 가동 (`generatePersonalizedInsert`)**: 이미 6시간 세그먼트 캐시가 구현된 `generatePersonalizedInsert`를 `send-batch.ts` 이메일 본문 및 `?sid=` 서명 웹 뷰어 상단에 연동하여, 구독자의 관심 권역·예산에 맞는 2줄 요약과 블라인드 매물 TOP 3를 추가 LLM 비용 거의 없이(세그먼트당 1회 캐시) 제공합니다.
- **기대 임팩트**: 매거진 내 계산기·매물 IM 클릭률 2배 이상 상승, "단순 뉴스"에서 "세무·금융 실무 자문 미디어"로 포지셔닝 격상.

### 전략 4. 구독 → 열람 → 핫리드 → 중개 성사 Closed-Loop CRM & 바이럴 플라이휠
- **대상 페르소나**: P1(시니어 중개사), P3(CRM 운영), R1(건물주), R2(법인 매수자)
- **현행 문제**: 핫리드 점수가 대시보드에 수동 조회 형태로만 머물러 즉각적인 중개 영업으로 이어지지 않고, 신규 브로커의 "구독자 0명" 콜드스타트와 바이럴 레퍼럴(`/api/public/magazine/referral`)이 닫혀 있습니다.
- **구체적 개선안**:
  1. **실시간 핫리드 트리거 & 인박스 CRM 직결 (`buyer-temperature.ts`, `analytics/route.ts`, `CallBriefingModal.tsx`)**:
     - 구독자가 최근 14일 내 `im_request` / `phone_click` / `calc_simulate` 반복 실행으로 **🔥 적극검토(≥80점)**에 진입하면 브로커에게 즉시 알림(푸시/이메일/인박스)을 발송하고, 인박스 CRM에 후속 상담 스레드를 자동 생성합니다.
     - `CallBriefingModal`에 "어느 이슈·어느 매물·어떤 세무/ROI 시뮬레이션을 봤는지" 컨텍스트 기반 맞춤 첫마디를 자동 반영합니다.
  2. **구독자 0명 콜드스타트 돌파 & 바이럴 레퍼럴 복원 (`000004` 마이그레이션, `SubscribeFormClient.tsx`)**:
     - 보류 중인 `magazine_referrals` 테이블과 독자 고유 `ref` 토큰을 연동해 **"VIP 동료 건물주에게 공유하기"** 전달 추적을 활성화합니다.
     - 브로커 온보딩 시 **임장/명함용 인쇄 QR 코드 포스터·스탠드 PDF** 원클릭 생성 및 기존 고객 연락처 합법적 옵트인 초대(수신동의 링크 일괄 발송) 흐름을 제공합니다.
  3. **SEO 지식 아카이브 인바운드 퍼널 (`/magazine/[brokerId]`, `cre_pulses`, `cre_oiticles`)**:
     - 브로커의 발행 아카이브와 권역별 펄스/오이티클에 `Article`/`RealEstateAgent` JSON-LD 구조화 마크업을 적용하여, 포털 검색("성수동 꼬마빌딩 공실률", "과밀억제권역 법인 취득세")으로 유입된 잠재 자산가가 해당 권역 브로커의 뉴스레터를 즉시 구독하도록 전환합니다.

### 전략 5. 상용 SaaS 패키징 · 과금 모델 · AI/발송 단위 경제성 설계
- **대상 페르소나**: 전체 유료 고객 (1인 대표 중개사 ~ 중개법인)
- **현행 문제**: `src/domain/subscription/tier-gate.ts`에 뉴스레터 발송/구독자/커스텀 도메인 과금 한도가 정의되어 있지 않고 PG 연동 전 단계입니다.
- **구체적 패키징 제안 (`tier-gate.ts` 확장안)**:

| 구분 | Free / Starter (체험) | Pro (1인 대표 중개사 주력) | Team / Enterprise (중개법인) |
|:--|:--|:--|:--|
| **월간 발행 한도** | 월 1~2회 (웹 링크·카톡 공유 중심) | 주간·월간 무제한 + 월요일 AI 자동 초안 | 일간·주간·월간 무제한 + 속보(주 2회+) |
| **구독자 / 발송 상한** | 활성 구독자 50명 · 이메일 전용 | 활성 구독자 500명 · 이메일 + 카카오 비즈메시지(기본 쿼터) | 구독자 3,000명+ · 대량 발송 전용 큐 우선 처리 |
| **핵심 기능** | 4단계 스튜디오, 기본 통계(기준치), 1:1 카톡 복붙 | 공공DB 실측 통계, 세그먼트 개인화, 핫리드 알림·통화 브리핑 | 팀원 작성 → 팀장 검수/승인, **커스텀 발신 도메인**, 화이트라벨/공동 브랜드 |
| **종량제 애드온** | — | 카카오 알림톡/브랜드메시지 건당 과금, 추가 발송 팩 | 전용 IP/도메인 관리, 제휴 세무사 리드 라우팅 |

- **단위 경제성 (Unit Economics) 구조**:
  - **AI 생성 원가**: 스튜디오 1호당 `terra` 2~3회(`ai-draft` + `ai-news-cluster` + `ai-comment`) 기준 약 **\$0.02~\$0.05/호** 수준이며, 크롤링 채점(`luna`)·주 1회 공용 세무 클리닉 캐시·세그먼트 단위 `generatePersonalizedInsert` 캐시·\$0 결정론적 카피 오라클(`editorial-copy-contract.ts`) 덕분에 구독자 수가 늘어도 AI 원가가 선형 폭증하지 않습니다.
  - **발송 원가 & 인프라 분기점**: Resend 현재 워커 페이싱(~2 req/s, 분당 80건)은 초기 카나리·소규모 브로커에 적합하나, 전체 유료 브로커 월요일 동시 발송량(일 10,000통 이상) 도달 시 Resend Scale 플랜 상향 및 워커 동시성(`WORKER_PACE_MS` 하향) 조정이 필요합니다.

### 전략 6. 법적 해자 · 품질 거버넌스 · 자가 진화(Co-Evolution) 운영 체계
- **코드가 곧 컴플라이언스 해자**: 경쟁 프롭테크나 일반 뉴스레터 툴(스티비·메일침프 등)과 달리 본 시스템은 **공인중개사법 §18의2, 정보통신망법 §50(광고표기·야간금지·2년 재확인), PIPA 동의 분리, 비투자자문 그라운딩**이 코드 레벨 관문으로 내재화되어 있습니다.
- **상용 운영 거버넌스 3축**:
  1. **PR/CI 자동 회귀 게이트**: `editorial-copy-contract` 8대 규칙, `newsletter-statutory-queue` 보안 테스트, `rls-probe` 및 `policy-scan`, `schema:drift`를 CI 필수 관문으로 고정합니다.
  2. **Co-Evolution Loop v2.2 상시 가동**: `newsletter-copy-review-pack.ts`의 중개인 빨간펜 수정 쌍 + 실전 발행의 `qa_byod_anonymized_diff` + 실구독자 섹션 체류/해지율을 월 단위로 집계해 TF8 `[E]` 예시와 `humanizeBuyerCopy` 용어집을 지속 업데이트합니다.
  3. **연간 법령·데이터 캘린더**: 매년 1월 `tax-rules-2026.ts` 개정 반영 및 제휴 세무사 검수 갱신, `consent-reconfirm-2yr` 크론 실행 로그 주간 점검, `external_transactions` 등 공공 API 키/스키마 헬스 모니터링(`getSourceAvailability`)을 운영 루틴으로 정착시킵니다.

---

## §4. 단계별 상용화 실행 로드맵 (3-Phase Roadmap)

```mermaid
flowchart LR
    P0["Phase 0 (1~3주): 실발송 개통 및 P0 차단 해소"] --> P1["Phase 1 (4~8주): 작성 3분화 및 개인화 · 리드 루프 완성"]
    P1 --> P2["Phase 2 (9~16주): 유료 과금 · 팀 기능 · SEO/얼라이언스 확장"]
```

| 단계 | 핵심 추진 과제 | 주요 대상 파일 / 모듈 | 정량 Exit Gate (완료 기준) |
|:--|:--|:--|:--|
| **Phase 0**<br/>(1~3주)<br/>*런칭 개통* | ① `news-channels/route.ts:461` 내부 라벨 폴백 제거<br/>② 카카오 정보성 알림톡(구독확인/발행알림) vs 광고성 브랜드메시지/친구톡 분리 및 템플릿 심사 제출<br/>③ `webhooks/resend`에 `email.opened`·`email.clicked` 추가<br/>④ S-0~S-6 카나리 실발송 체크리스트 실행(`MAGAZINE_SEND_ENABLED`, `DRY_RUN=false`)<br/>⑤ 보류 마이그레이션(`000015`, `000008/000009` 검토) 정리 | `news-channels/route.ts`, `send-gate.ts`, `send-providers.ts`, `templates/*.kakao.md`, `webhooks/resend/route.ts`, `send-flags.ts` | - 실이메일/카톡 Allowlist 카나리 100% 정상 수신<br/>- 스튜디오 커스텀 기사 추가 후 발행 422 오류 0건<br/>- 법정 5대 표기·`(광고)`·수신거부 누락 0건<br/>- Resend 오픈/클릭 원장 반영률 100% |
| **Phase 1**<br/>(4~8주)<br/>*PMF & 리드 전환* | ① Track A/B 통합(`weekly-generator` → TF8 포맷) 및 `pulse`/`oiticle` `llm-guard` 편입<br/>② `morning-briefing` 크론 브로커 주력 권역 동적 확장<br/>③ `generatePersonalizedInsert` 이메일·뷰어 실연동<br/>④ 시니어 음성-투-브리핑 + BYOD 개인 문체 학습<br/>⑤ 핫리드(≥80) 실시간 알림 및 인박스 CRM 자동 스레드 + `RoiCalculator` RTI·법인 취득세 시뮬레이터 탑재<br/>⑥ `magazine-editor/page.tsx` 훅/패널 분할 | `weekly-generator.ts`, `magazine-taskflow.ts`, `cron/morning-briefing/route.ts`, `send-batch.ts`, `buyer-temperature.ts`, `RoiCalculator.tsx`, `magazine-editor/page.tsx` | - 신규 호수 작성→발행 중앙값 **≤5분** (목표 3분)<br/>- 유료 파일럿 브로커 10곳 이상 주간 발행 유지율 ≥70%<br/>- 구독자 평균 열람률 ≥35%, 계산기/IM 클릭률 ≥8%<br/>- PPGT-Loop Blended Score 전 페르소나 ≥4.7/5.0 |
| **Phase 2**<br/>(9~16주)<br/>*스케일 & 수익화* | ① `tier-gate.ts` 뉴스레터 플랜(Starter/Pro/Team) & PG 결제 연동<br/>② Team용 검수·승인(`draft→review→published`) & 브로커 커스텀 발신 도메인<br/>③ 제휴 세무사 검수 기반 `tax-clinic`(`REVIEWED`) 스튜디오 코너 승격<br/>④ `magazine_referrals`(`000004`) 바이럴 추적 & 명함 QR 스탠드 킷<br/>⑤ 아카이브/펄스/오이티클 JSON-LD SEO 최적화 및 Resend Scale 대량 워커 튜닝 | `tier-gate.ts`, `tax-clinic-generator.ts`, `tax-rules-2026.ts`, `public/magazine/referral/route.ts`, `distribute-queue.ts` | - 유료 구독 전환 브로커 50곳+ 달성<br/>- 뉴스레터 경유 월간 유효 매수/매각 상담 리드 전환 건수 기준치 대비 2배+<br/>- 대량 발송 1,000통 처리 지연 ≤5분 |

---

## §5. 상용화 핵심 성과 지표 (North Star & Funnel KPIs)

| 영역 | 지표명 | 측정 원천 (코드/DB) | 상용화 목표치 |
|:--|:--|:--|:--|
| **창작자 (중개사)** | **W4 주간/월간 지속 발행률** | `magazine_editions` (`status='published'`) | 유료 브로커 기준 ≥70% |
| | **초안→발행 소요 시간** | `activity_events` / 스튜디오 세션 계측 | 중앙값 ≤5분 (음성/자동 초안 활용 시 ≤3분) |
| **독자 (건물주·매수자)** | **이메일/알림톡 열람률 & 완독률** | `webhooks/resend` + `magazine_analytics_events` (`scroll_pct=100`, `dwell>=30s`) | 오픈률 ≥35% · 웹 완독률 ≥45% |
| | **고관여 인터랙션 CTR** | `calc_simulate`, `listing_click`, `im_request`, `poll_vote` | 발행 호수당 ≥8% |
| **비즈니스 · 리드** | **호수당 핫리드(🔥/📈) 생성 수** | `buyer-temperature.ts` (≥60 / ≥80) | 브로커당 월 3건+ 유효 상담 연결 |
| | **유료 전환율 & 매출총이익률** | `user_subscriptions` vs LLM/Resend/Solapi 원가 | Free→Pro 전환 ≥12%, 매출총이익률 ≥80% |
| **신뢰 · 컴플라이언스** | **스팸 신고/하드바운스 & 법정 차단 사고** | `email_suppressions`, `magazine_dispatch_logs`, `quality-gate` | 스팸신고 <0.1%, 법적 미준수 실발송 **0건** |

---

## §6. 상용화 리스크 레지스터 및 대응 전략

| 리스크 | 발생 시 피해 | 코드·운영 완화 전략 |
|:--|:--|:--|
| **1. 카카오 알림톡 심사 반려 / 채널 정지** | 모바일 최주력 도달 채널 마비 | 정보성 알림톡(구독확인·요청알림, `(광고)` 제외)과 광고성 브랜드메시지/친구톡(`(광고)` 필수)을 구조적으로 분리하고, 심사 전까지는 1:1 카톡 복붙 팩 + 이메일 듀얼 운영 |
| **2. 정보통신망법·PIPA 위반 과태료** | 법적 제재 및 B2B 신뢰 붕괴 | 기존 `sendGate()` 10단계 + 야간금지 + 2년 재확인 크론 + `email_suppressions` SHA-256 억제 유지, **절대 Fail-Open 예외 허용 금지** |
| **3. 세무 오안내 · 투자 권유 민원** | 손해배상 분쟁 및 중개사 이탈 | `tax-clinic`은 제휴 세무사 `REVIEWED` 메타데이터 확보 전까지 "감수" 표기 금지 유지, `FORBIDDEN_SOLICITATION_PHRASES` 422 차단 및 면책 조항 14px+ 고정 |
| **4. 공유 발송 도메인 스팸함 행** | 열람률 급락 및 유료 해지 | Resend 도메인 SPF/DKIM/DMARC 엄격 설정, 반송/신고 자동 억제 유지, Pro/Team 유료 고객에게 서브도메인/커스텀 도메인 격리 제공 |
| **5. 구독자 0명 콜드스타트 이탈** | 중개사가 첫 호를 만들고 보낼 곳이 없어 이탈 | 온보딩 시 명함/임장 QR 포스터 제공, 기존 고객 연락처 합법적 옵트인 초대 플로우, "웹 링크만 먼저 발행·카톡 1:1 전달" 경로 전면 배치 |
| **6. 크롤링·LLM 비용/장애 연쇄** | 월요일 초안 생성 실패 또는 마진 잠식 | `CURATED_CHANNEL_POOL` 정직 배지 폴백 및 결정론적 클러스터링 유지, `luna` 전처리 + 세그먼트 캐시 + `MAX_PROMPT_CHARS=30000` 상한 및 `enforceBrokerAiQuota` 엄수 |
