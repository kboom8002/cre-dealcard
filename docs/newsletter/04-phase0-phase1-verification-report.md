# CRE DealCard 부동산 뉴스(뉴스레터) Phase 0 ~ Phase 1 골든 런 검증 보고서 (`golden-run`)

> **검증 기준일**: 2026-12-05 · **참조 계약서**: [`03-phase0-phase1-development-plan.md`](./03-phase0-phase1-development-plan.md)  
> **판정 원칙 (`golden-run` · `invariant-build`)**:  
> - 목표 결함/계약 누락을 사전 실패(RED) 테스트 10건으로 먼저 재현한 뒤 구현하여 전체 통과(GREEN)를 확인했습니다.  
> - 로컬 코드·단위/워크스페이스/보안/골든 오라클·프로덕션 빌드(`next build`)로 실측 검증된 보장은 **`PASS`**, 외부 실자격증명(`RESEND_*`, `SOLAPI_*`)·카카오 템플릿 본심사·운영 DB 마이그레이션 적용·실제 수신함 육안 검수가 필요한 운영 개통 단계는 가짜 완료 처리 없이 정직하게 **`HOLD`**로 구분합니다.

---

## §1. 통합 릴리즈 게이트 실행 요약

| 게이트 단계 | 실행 명령 / 관측 대상 | 결과 | 실측 수치 |
|:--|:--|:--:|:--|
| **1. RED→GREEN 불변식 검증** | `npx vitest run src/tests/unit/magazine/phase0-phase1-commercialization.test.ts` | **PASS** | 사전 RED `10/10 실패` 재현 → 구현 후 **`10/10 통과`** |
| **2. 정적 타입 검사** | `npx tsc --noEmit` | **PASS** | 오류 **`0건`** |
| **3. 단위 · 보안 · 골든 · QA 스위트** | `viewer-e3-structure`, `weekly-generator`, `public-analytics-route`, `ux60-subscribe-legal`, `ux60-broker-editor`, `wave74b-newsletter-closure`, `newsletter-v2-advancement`, `newsletter-statutory-queue`, `newsletter-content-oracle`, `newsletter-editorial-craft-oracle`, `newsletter-ppgt-rubric` | **PASS** | **12개 파일 · `171/171` 통과** |
| **4. 워크스페이스 UI · 웹훅 통합** | `phase0-phase1-studio-viewer`, `newsletter-editor-preview-sota`, `newsletter-distribute-outcome-ui`, `newsletter-70s-buyer-overhaul`, `newsletter-monthly-charts-and-cadence-audit`, `wave71e-inbox-remediation` | **PASS** | 신규 UI 4건 포함 통과 |
| **5. 프로덕션 빌드 및 의존성 무결성** | `npm run build` (`Next.js 16.2.6 Turbopack`) + `pino`/`sharp`/`jsdom` 센티넬 점검 | **PASS** | 236개 정적/동적 라우트 컴파일 성공 (`exit 0`), 센티넬 `3/3 True` |
| **6. 에디터 진입 파일 크기 예산** | `src/app/(broker)/broker/magazine-editor/page.tsx` 줄 수 | **PASS** | **3,798줄 → `799줄`** (목표 `≤850줄` 달성, 약 79% 축소) |
| **7. 실발송 마스터 킬스위치 안전** | `node scripts/magazine-send-preflight.mjs` | **PASS (Fail-Closed)** | `MAGAZINE_SEND_ENABLED=false`, `MAGAZINE_SEND_DRY_RUN=true` 유지 (`S-0`) |

---

## §2. `V-ID`별 보장 판정 매트릭스 (`PASS` vs `HOLD`)

| V-ID | Work Package | 코드·테스트·빌드 판정 | 운영 실환경 판정 | 핵심 구현 파일 및 독립 검증 근거 |
|:--|:--|:--:|:--:|:--|
| **`V-NL-P0-01`** | 커스텀 기사 추가 시 발행 `422` 자가 차단 해소 | **PASS** | **PASS** (배포 즉시 반영) | `src/app/api/broker/magazine/news-channels/route.ts`, `src/lib/magazine/llm-guard.ts`, `src/lib/magazine/edition-save.ts` — 기본 요약에서 `핵심 팩트:`/`브로커 임플리케이션:` 제거 및 기존 초안 발행 정규화 시 레거시 내부 라벨 정제 확인 (`hardViolations = []`). |
| **`V-NL-P0-02`** | 카카오 정보성 DOI 알림톡 vs 광고성 브랜드메시지 이원화 & Solapi v4 교정 | **PASS** | **HOLD** (`SOLAPI_*` 실키 및 `TPL_MAGAZINE_OPTIN_CONFIRM` 심사 승인 대기) | `src/domain/magazine/send-providers.ts` (`buildSolapiV4RequestBody`, `sendSolapiV4Message`), `src/domain/magazine/templates/opt-in-confirm-kakao.ts`, `src/domain/magazine/consent-service.ts`, `src/app/api/public/magazine/subscribe/route.ts` — 공유 `notification-service.ts` 무수정 원칙 준수, 중첩 `kakaoOptions` 규격 및 카카오 단독 DOI 발송 경로 검증 완료. |
| **`V-NL-P0-03`** | Resend Svix `email.opened` · `email.clicked` 원장 및 온도 연동 | **PASS** | **HOLD** (운영 DB 마이그레이션 `20261206000001` 반영 및 Resend 콘솔 이벤트 체크 대기) | `src/app/api/webhooks/resend/route.ts`, `supabase/migrations/20261206000001_magazine_dispatch_open_click.sql` — `provider_msg_id` 원장 매칭, `svix-id` 중복 차단, `activity_events` 평문 이메일 `0건`(`email_hash`+`email_masked` 전용) 검증 완료. 미적용 DB에서도 폴백 동작. |
| **`V-NL-P0-04`** | 시니어 1:1 VIP 카톡 복붙·공유 팩 | **PASS** | **PASS** (실발송 OFF 상태에서도 즉시 사용 가능) | `src/lib/magazine/kakao-greeting.ts`, `src/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel.tsx` — 호칭 프리셋(`일반/대표님/원장님/건물주님`), 60자 완결 훅, 지번 마스킹(`736-12` 제거), `/m/[slug]` 단축링크 토글 및 1클릭 복사 UI 검증 완료. |
| **`V-NL-P0-05`** | S-0 ~ S-6 카나리 개통 프리플라이트 및 안전 게이트 | **PASS** | **HOLD** (PO 허용목록 지정 및 S-3 Dry-Run → S-4 Canary 승인 대기) | `scripts/magazine-send-preflight.mjs`, `supabase/migrations/20261206000001_magazine_dispatch_open_click.sql` — 비밀값 출력 없이 단계(`S-0`~`S-6`) 및 필수 환경변수 7종 상태를 판정하는 읽기 전용 진단 도구 완비. |
| **`V-NL-P1-01`** | 주간 자동 생성기 Track A/B(TF8·AXIOS 5선) 단일화 및 `llm-guard` 편입 | **PASS** | **PASS** | `src/domain/magazine/weekly-generator.ts`, `src/domain/pulse/pulse-generator.ts`, `src/domain/pulse/oiticle-generator.ts` — 단일 LLM 호출(`llmCalls=1`) 유지 하에 `unitIssues` 5선 자동 클러스터링 생성, `"gpt-5.6-terra"` 하드코딩 전량 제거 및 `callMagazineJson`/`callMagazineLlm`(`tier: 'terra'`) 강제 완료. |
| **`V-NL-P1-02`** | 브로커 주력 8대 권역 동적 ETL 수집기 | **PASS** | **PASS** (`MORNING_BRIEFING_DYNAMIC_REGIONS=false` 즉시 롤백 지원) | `src/domain/external/active-region-resolver.ts`, `src/domain/external/gov-premium-apis.ts`, `src/app/api/cron/morning-briefing/route.ts` — 활성 브로커 선호 권역 우선순위 정렬(최소 5~최대 8권역), 가짜 하드코딩 PNU 제거(`building_ssot_lite` 실존 19자리 PNU만 조회), 250초 시간 예산 가드 적용. |
| **`V-NL-P1-03`** | 세그먼트 캐시 기반 이메일 · `?sid=` 뷰어 개인화 인서트 실전 가동 | **PASS** | **PASS** (`MAGAZINE_PERSONALIZED_INSERT_ENABLED=false` 즉시 차단 지원) | `src/domain/magazine/personalized-insert.ts`, `src/domain/magazine/send-batch.ts`, `src/domain/magazine/email-template.tsx`, `src/app/(magazine)/magazine/[brokerId]/[date]/{page.tsx,magazine-view.tsx}` — 고유 세그먼트 단위 워밍업(`hobbies` 배제), 익명/미리보기 뷰어 비노출 보장 검증 완료. |
| **`V-NL-P1-04`** | 시니어 음성-투-브리핑 & 브로커 문체 DNA(`style_profile`) | **PASS** | **HOLD** *(품질 목표: 실중개사 무도움 발행 중앙값 ≤5분 측정 대기)* | `src/app/api/broker/studio/voice-transcribe/route.ts`, `src/components/broker/studio/VoiceToBriefingButton.tsx`, `src/domain/magazine/broker-style-memory.ts`, `publish/route.ts`, `ai-draft/route.ts` — Web Speech API 실시간 한국어 받아쓰기 + TF8 3줄 브리핑 정돈 및 최근 발행본 기반 문체·회피어(PII 마스킹) 자동 주입 완료. |
| **`V-NL-P1-05`** | 개인 RTI(1.5배)·법인 취득세 중과(9.4% vs 4.6%) 계산기 & 핫리드 CRM 직결 | **PASS** | **HOLD** *(운영 가설: 상담 전환율 1.5배+ 상승 4주 관측 대기)* | `src/components/magazine/cre-financing-tax-sim.ts`, `src/components/magazine/RoiCalculator.tsx`, `src/app/api/public/magazine/analytics/route.ts`, `CallBriefingModal.tsx` — `roi-calc.ts` 무수정(`5.70% / 8.63% / +1,438만` 회귀 오차 0), 클라이언트 섬 번들 격리(`viewer-e3-structure` 통과), `calc_simulate` 핫리드 트리거 및 열람 매물 UUID 복원·`broker_clients` 자동 동기화 완료. |
| **`V-NL-P1-06`** | `magazine-editor/page.tsx` 모듈·훅 3종 분할 | **PASS** | **PASS** | `src/app/(broker)/broker/magazine-editor/{page.tsx,_hooks/useNewsletterStudioDraftState.ts,_hooks/useNewsletterCurationAndCharts.ts,_hooks/useNewsletterPublishAndDispatch.ts,_components/NewsletterHistoryStepPanel.tsx}` — `page.tsx` 3,798줄 → **799줄** 축소, 기존 스튜디오 프리뷰/초안 동기화 테스트 100% 통과. |

---

## §3. 운영 실개통(Cutover) 시 사용자/운영자 실행 체크리스트 (`HOLD` 해소 절차)

1. **DB 마이그레이션 반영 (무중단 Additive 컬럼)**:
   - 스테이징/프로덕션 Supabase에 `supabase/migrations/20261206000001_magazine_dispatch_open_click.sql`을 적용합니다(`magazine_dispatch_logs`의 오픈·클릭 카운트 컬럼 및 `magazine_settings.style_profile`).
2. **프리플라이트 점검 실행**:
   ```powershell
   node scripts/magazine-send-preflight.mjs
   ```
   - `S-0` ~ `S-1` 필수 시크릿(`RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`, `UNSUBSCRIBE_SECRET`, `MAGAZINE_SID_SECRET`, `SOLAPI_*`)이 모두 `[PASS]`인지 확인합니다.
3. **S-3 Dry-Run → S-4 Allowlist Canary 육안 검수**:
   - `MAGAZINE_SEND_ENABLED=true`, `MAGAZINE_SEND_DRY_RUN=true`에서 `magazine_dispatch_logs.status='dry_run'` 및 `sent=0`을 먼저 확인합니다.
   - 이후 `MAGAZINE_SEND_DRY_RUN=false`, `MAGAZINE_SEND_ALLOWLIST=<내부 검수 이메일·전화번호 2~3개>`로 설정하여 Gmail·네이버·카카오 실제 수신 화면에서 `(광고)` 표기, 5대 법정 푸터, 원클릭 수신거부, 상세 지번 마스킹을 육안 승인(Sign-off)한 뒤 파일럿(`S-5`)으로 전환합니다.
