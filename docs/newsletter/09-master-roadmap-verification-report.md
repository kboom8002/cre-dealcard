# 마스터 로드맵(`WP-M1` ~ `WP-M7`) 구현 및 5단계 골든 검증 보고서

> **기준일**: 2026-12-05  
> **기준 계획서**: [`08-master-roadmap-complete-development-plan.md`](./08-master-roadmap-complete-development-plan.md)  
> **최종 판정**: **PASS** (15개 `V-ID` 전 항목 구현 · 5단계 릴리즈 검증 게이트 통과 · 프로덕션 빌드 `0` 오류)

---

## 1. 검증 결과 총괄 (`Verification Gates 1~5`)

모든 최종 코드 수정 이후 재실행한 실측 결과입니다.

| 검증 게이트 | 실행 대상 | 실측 결과 |
|:--|:--|:--|
| **Gate 1 (TypeScript)** | `npx tsc --noEmit` | **PASS** (exit code `0`, 타입 오류 `0`건) |
| **Gate 2 (코어·보안·구조 단위)** | `viewer-e3-structure.test.ts` (26), `ux60-broker-editor.test.ts` (24), `unsubscribe-route.test.ts` (26), `newsletter-statutory-queue.test.ts` (4) | **PASS** (`4/4` 파일, `80/80` 테스트) |
| **Gate 3 (골든 오라클 · Playbook · Repo Kit)** | `newsletter-editorial-craft-oracle.test.ts` (6), `playbook-lexicon-and-rewrites.test.ts` (5), `playbook-tone-and-issues.test.ts` (5), `repokit-acceptance-t01-t18.test.ts` (15) | **PASS** (`4/4` 파일, `31/31` 테스트 — Gate 2+3 일괄 실행 `8/8` 파일 `111/111` 통과) |
| **Gate 4 (워크스페이스 & 단위 회귀)** | `buyer-temperature.test.ts` (27), `market-temp-emoji.test.ts` (7), `viewer-e3-logic.test.ts` (36), `viewer-e3-render.test.tsx` (12), `phase0-phase1-studio-viewer.test.tsx` (4), `ai-copy-v2-advancement.test.tsx` (14), `newsletter-70s-buyer-overhaul.test.tsx` (9), `newsletter-monthly-charts-and-cadence-audit.test.tsx` (7) *(+ `newsletter-editorial-craft-oracle.test.ts` 6 동반 확인)* | **PASS** (`9/9` 파일, `122/122` 테스트) |
| **Gate 5 (프로덕션 빌드 & 위생 센티널)** | `npm run build` (`next build`, 236/236 정적 페이지), `magazine-editor/page.tsx` 줄 수, 클라이언트 번들 서버 모듈 누출 검사 | **PASS** (빌드 exit `0`, `page.tsx = 763`줄 ≤ `850`상한, `pino`/`sharp`/`jsdom` 누출 `0`건) |

---

## 2. Work Package별 구현 및 `V-ID` 판정표 (`WP-M1` ~ `WP-M7`)

| V-ID | 구분 | 핵심 구현 내역 및 경계 | 주요 파일 | 판정 |
|:--|:--:|:--|:--|:--:|:--:|
| **`V-NL-M1-01`** | 필수 보장 | `reb_core3_trend`, `molit_priceband_counts`, `bok_total_new_loan_rate` 차트 타입과 메타 필드를 `MonthlyRegionalChart`·Zod 스키마에 통합 | `src/domain/magazine/types.ts`, `src/domain/magazine/edition-content.schema.ts`, `src/domain/magazine/monthly-stats-charts.ts` | **PASS** |
| **`V-NL-M1-02`** | 필수 보장 | ① `formatReaderMarketStatusLabel()`으로 독자 노출 시장 라벨 중립화(`거래 활발`/`선별 거래`/`보합·관망`/`가격 조정`/`거래 위축`) 및 `toneStance`→`marketTemp` 자동 덮어쓰기 차단, ② `deal-bridge-composer.ts` 기조 단정 앞머리 제거 및 수기 코멘트 보존, ③ `taxVisibleForTarget('buyer')` `true` 개통 및 `showMarketTempBadge === true` 명시 Opt-in | `src/domain/magazine/types.ts`, `src/lib/magazine/view-helpers.ts`, `src/domain/magazine/deal-bridge-composer.ts`, `src/app/(broker)/broker/magazine-editor/page.tsx`, `NewsletterPreviewCard.tsx`, `magazine-view.tsx` | **PASS** |
| **`V-NL-M1-03`** | 필수 보장 | 단일 발행·권원 게이트(`evaluateUnifiedPublishGate`, `filterPoolForExternalLlmInput`, `detectUnverifiedOnsiteClaims`, `projectPublicEditionContent`) 신설 및 AI 초안·클러스터링·발행·특집·공개 조회 7개 경로 일괄 연동 (`KOGL-4`/`synthetic`/폴백/무증빙 현장 취재 `422` 차단, 링크·사실 메모 대체 시 계속 진행, 공개 프로젝션 내부 메타 제거) | `src/domain/magazine/publish-rights-gate.ts`(신규), `ai-draft/route.ts`, `ai-news-cluster/route.ts`, `editions/[id]/publish/route.ts`, `issues/route.ts`, `special/route.ts`, `special-edition-generator.ts`, `get-published-issue.ts` | **PASS** |
| **`V-NL-M2-01`** | 필수 보장 | Playbook `lexicon.json` 100% 연동: `PLAYBOOK_BANNED_METAPHORS`(23종), `PLAYBOOK_CAUTION_WORDS`(12종), `PLAYBOOK_AI_MARKERS`(`M-01~M-14`), `READER_GLOSSARY_REPLACEMENTS`, `R1-NL-COPY-09`·`R1-NL-COPY-10` 추가 및 `CURATED_CHANNEL_POOL`·폴백 문구 금칙 은유 정제 | `src/domain/magazine/editorial-copy-contract.ts`, `src/domain/magazine/news-channels.ts`, `src/lib/magazine/newsletter-cadence.ts`, `src/domain/magazine/issue-clustering.ts` | **PASS** |
| **`V-NL-M2-02`** | 필수 보장 | 기사 정본(`canonicalBody`·`what`/`meaning`/`check`)과 카드 단문 분리, 웹 뷰어 `[글자 크게 보기 +]`(`ReaderFontScaleToggle.tsx`, `@/domain` 미임포트) 및 이메일 `20px`/`18px/#111111`/`56px+` 고대비·대형 CTA 업그레이드 | `src/components/magazine/ReaderFontScaleToggle.tsx`(신규), `AxiosGlassIssueCard.tsx`, `viewer-sections.tsx`, `magazine-view.tsx`, `src/domain/magazine/email-template.tsx` | **PASS** |
| **`V-NL-M3-01`** | 필수 보장 | ① `cre-financing-tax-sim.ts` & `price-band-filter.ts`(신규)에서 토지거래허가구역 LTV `40%`·보증금 차감 자기자본·복합건물 법인 취득세 `12~13.4%`·공시지가 `≤2.0배`·원 정수 가격대(`30억~500억` 포함) 정밀 계산 및 `computeEditorialConversion` 제공, ② `tax-rules-2026.ts`에 2026.06 대법원 사후 감정평가(`5억/10%`) 및 2026.05 상임법 §19의2·§10의4 관리비 공개 의무 등재 | `src/components/magazine/cre-financing-tax-sim.ts`, `src/components/magazine/RoiCalculator.tsx`, `src/domain/magazine/price-band-filter.ts`(신규), `src/domain/magazine/tax-rules-2026.ts` | **PASS** |
| **`V-NL-M3-02`** | 필수 보장 | `[자문 제N호]` 회차 표기 + 모바일 28자 제목 적합성 게이지(`measureMobileSubjectFit`), 수신거부 GET/POST `action=downgrade_monthly`(월 1회 주기 하향, RFC 8058 One-Click 즉시 해지 유지), `send-gate.ts` 당일 중복 발송 `ALREADY_SENT_TODAY`·`CADENCE_DOWNGRADED` 차단 | `NewsletterTitleStepPanel.tsx`, `src/app/api/public/magazine/unsubscribe/route.ts`, `src/domain/magazine/send-gate.ts`, `email-template.tsx` | **PASS** |
| **`V-NL-M4-01`** | 필수 보장 | 사실 고정형 거래 온도 엔진(`DEFAULT_EDITORIAL_TONE_STANCE = 'neutral'`, `assignSignalTemp`, `computeMarketSignalMix` `<0.25 cool / 0.25~0.75 mixed / >0.75 warm`, `computeTextTemperatureScore`, `validateSubsetAndUnobservedInvariants`) 및 `issue-clustering.ts` 내 필수 소식(`mustCarry`) 1~2 슬롯 고정 + 반대 신호 보존(`V-53`) | `src/domain/magazine/tone-signal-engine.ts`(신규), `src/domain/magazine/issue-clustering.ts`, `src/domain/magazine/news-channels.ts` | **PASS** |
| **`V-NL-M4-02`** | 필수 보장 | `resolveToneDecision()`의 신호 부재 시 `'neutral'` 안전 강등(`no_warm_signal` / `no_cool_signal` / `unconfirmed_rule_stage`), 범위 축소 대안 제목 제안, 간격 `2`·매물 동봉+긍정(`V-67`) 시 `tone.ack` 서명 UI 및 발행 게이트 검증 | `src/domain/magazine/tone-signal-engine.ts`, `src/domain/magazine/publish-rights-gate.ts`, `NewsletterContentStepPanel.tsx` | **PASS** |
| **`V-NL-M5-01`** | 필수 보장 | `C1~C8` 8대 사건 분류·Playbook 1:1 매핑, 모집단·분모 배지, `validateLegalStageAndFreshness()` 3일 경과 미시행 재확인 경고(`V-24`), `quality-gate.ts` 면적 공실률→점포 수 환산·중복 거래액 합산·저작권 모방(`C-16`) 차단 | `src/domain/magazine/event-taxonomy-c1-c8.ts`(신규), `src/domain/magazine/quality-gate.ts` | **PASS** |
| **`V-NL-M5-02`** | 필수 보장 | `pb_advisory_6070` 3칸(`what`/`meaning`/`check`) 및 Bottom-Up 순서(`본문→요약줄→한 줄→제목`, `V-26` 수치 포함 검증), `[Cadence-Headline-Identity]` 복원, 핀포인트 재시도 프롬프트(`buildPinpointElementRewritePrompt`), 무소식 주간 정직 고지(`buildZeroNewsWeeklyNotice`) | `src/ai/prompts/magazine-taskflow.ts`, `src/domain/magazine/quality-gate.ts`, `src/domain/magazine/edition-content.schema.ts` | **PASS** |
| **`V-NL-M6-01`** | 필수 보장 | `molit_priceband_counts` 자체 집계(`cancelled`/`share`/`hold` 분리 및 `confirmed_zero` vs `missing` 구분), 한국은행 ECOS `BECBLA01` vs `BECBLA02` 분리 및 교차 라벨 거부(`assertBokSeriesLabelMatchesCode`), 차트 제목 증감 방향 검사(`V-58`), HTML `<table role="table">` + 30일 신고 시차 주의문, `freezeMonthlyChartsSnapshot()` | `src/lib/external/bok-ecos-api.ts`, `src/domain/magazine/monthly-stats-hydration.ts`, `MonthlyGlassStatCard.tsx`, `email-template.tsx` | **PASS** |
| **`V-NL-M6-02`** | 필수 보장 | 톤 불변 월간 전 분류 점검표(`monthly-dashboard.ts`), 웹 뷰어 `@media print` 스타일(원문 URL 텍스트 노출), 한국 영업일 마감 경계(`business-cutoff-calendar.ts`, `18:00:00` 포함·`18:00:01`·익일 발표·시각 미명시 당일 자료 제외) | `src/domain/magazine/monthly-dashboard.ts`(신규), `src/domain/magazine/business-cutoff-calendar.ts`(신규), `magazine-view.tsx` | **PASS** |
| **`V-NL-M7-01`** | 필수 보장 | `BudgetEntityTier`(`tier1_individual_30_100` / `tier2_corp_100_500`) × 4대 `BuyerPurposeKind` 수집·저장·세그먼트 캐시 분기 및 목적별 단일 확인 서류 회신 문구(`buildSegmentTailoredPromptAndReply`) 연동 | `src/components/magazine/buyer-purpose-meta.ts`(신규), `subscriber-profile.ts`, `personalized-insert.ts`, `subscriber-consent-types.ts`, `consent-service.ts`, `subscribe-api.ts`, `SubscribeCard.tsx`, `DealInquirySheet.tsx` | **PASS** |
| **`V-NL-M7-02`** | 품질 목표 / 운영 가설 | ① VIP 승격(`isVipAdvisoryTarget`: 누적 10회 열람 또는 계산기+IM 요청) 및 1페이지 큰 글씨 인쇄용 진단 브리프 모달(`VipDiagnosticBriefPrintModal.tsx`)·`CallBriefingModal.tsx` 연동, ② 고유 수신자 기준 유효 회신율(`computeMeaningfulReplyMetrics`) + 오프라인 `+1` 카운터 마이그레이션·이력 패널 연동 | `src/domain/magazine/buyer-temperature.ts`, `VipDiagnosticBriefPrintModal.tsx`(신규), `CallBriefingModal.tsx`, `NewsletterHistoryStepPanel.tsx`, `supabase/migrations/20261206000002_magazine_edition_reply_metrics.sql`(신규) | **PASS** |

---

## 3. 신규 골든 테스트 스위트 및 기존 오라클 정렬 내역

### 3.1 신규 이식 골든 스위트 (`Gate 3`)
1. `src/tests/golden/playbook-lexicon-and-rewrites.test.ts` (5 tests): `golden/lexicon.json` 23금칙·12주의·`M-01..M-14`·13용어집, `CURATED_CHANNEL_POOL` 금칙어 0건, `golden/rewrites.jsonl` 34쌍 `before` 검출/`after` 무오탐, `golden/counterexamples.jsonl` 16건 반례 차단 100% 검증.
2. `src/tests/golden/playbook-tone-and-issues.test.ts` (5 tests): `DEFAULT_EDITORIAL_TONE_STANCE = 'neutral'`, `golden/issues.json` 12개 호의 신호 비율(`0.25` 경계 포함)·안전 강등·간격 100% 일치, `golden/items.jsonl` 21항목 `C1~C8` 왕복 매핑, `V-59` 3톤 온도 점수 단조 순서, `V-54/V-53/V-61/V-26` 검증.
3. `src/tests/golden/repokit-acceptance-t01-t18.test.ts` (15 tests): `editorial-acceptance.json` `T01~T18` 및 `editorial-factpack.json` 전수 검증(권원 게이트 422, A1~A5 계산·추론 차단, KRW 정수 가격대, BECBLA01/02 교차 거부, `confirmed_zero` vs `missing`, 공개 프로젝션 메타 제거, 이메일 HTML 표·수기 보존·무증빙 현장 취재 차단, 한국 영업일 18:00:00 마감 경계, 고유 수신자 유효 회신율).

### 3.2 마스터 로드맵 계약과의 기존 테스트 정렬 내역 (`0` 오라클 약화 원칙 준수)
- `viewer-e3-logic.test.ts` & `viewer-e3-render.test.tsx`: `V-NL-M1-02`에 따라 `taxVisibleForTarget('buyer') === true`, 중립화된 `MARKET_TEMP_VIEW` 설명어, 명시적 `showMarketTempBadge` 정책으로 기대값 정렬.
- `src/lib/qa/newsletter-ppgt-personas.ts`: `V-NL-M2-01`에서 신규 금지 은유로 확정된 `'알짜'`가 기존 긍정 대조군 `pcSimple60s`에 포함되어 있던 문구를 `'우량'`으로 정제하여 `PC-NL-COPY-03` 정합성 유지(`newsletter-editorial-craft-oracle.test.ts` 오라클 단언은 무변경 유지).
- `src/tests/workspace/ai-copy-v2-advancement.test.tsx`: `WP-M4` (`V-53` 반대 신호 보존) 계약에 맞춰 `clusterArticlesIntoFiveIssues` 긍정 톤 시 상위 4슬롯은 호재·중립(`posTop4BearCount = 0`), 5번째 슬롯에 반대 신호 1건 보존(`posBearCount = 1`)을 검증하도록 정렬.

---

## 4. 추가 E2E · 프리플라이트 · 원격 DB · 배포 후속 검증 증적

### 4.1 전체 `unit/magazine` 스위트 정비 결과 (Stage 1)
- 사전 존재 테스트 드리프트 3건(`email-template.test.ts:60` `소재지` 표기, `viewer-no-jsdom.test.ts:44~45` 고대비 클래스, `EditorOutreachTab.tsx:611,618` `bg-slate-900` 토큰 통일) 교정 후 전체 실행:
  - `npx vitest run src/tests/unit/magazine/` → **`94 passed | 1 skipped (95 files)`**, **`1,391 passed | 2 skipped (1,393 tests)`** (`0` failed)
  - 이후 `SubscribeFormClient.tsx`·`ReaderFontScaleToggle.tsx` 최종 보완 반영 뒤 `npx tsc --noEmit` (`0` 오류), `viewer-e3-structure.test.ts`(26), `ux60-subscribe-legal.test.ts`(14), `viewer-e3-render.test.tsx`(12), `phase0-phase1-studio-viewer.test.tsx`(4), `npm run build` (`236/236` 정적 페이지, exit `0`) 재통과.

### 4.2 실브라우저 프로덕션(`next start -p 3199`) UX·모바일(360px)·인쇄 검증 결과 (Stage 2)
- **`/magazine/yaky99-ba89ab/2026-12-05?target=buyer` (`1280×900` · `360×800`)**:
  - HTTP `200`, 콘솔·네트워크 오류 `0`건, 독성 토큰(`NaN`/`undefined`/`PGRST`) 및 금지 시장 라벨 `0`건.
  - 모바일 `360px` 가로 넘침 `0`px(`maxRight = 337.38 ≤ 360`), `ReaderFontScaleToggle` `16px → 18px → 20px → 16px` 정상 순환 및 줄바꿈 정돈 확인, `@media print` 스타일 존재 확인.
- **`/magazine/yaky99-ba89ab/subscribe` (`360×800`)**:
  - 실브라우저 점검에서 전용 폼(`SubscribeFormClient.tsx`)의 2-Tier·4대 매수 목적 칩 누락을 포착해 즉시 연동 후 재빌드·재검증 완료.
  - `30~100억 개인` / `100~500억 법인` 및 4대 매수 목적(`안정 임대소득`, `사옥·의원 실사용`, `리모델링·밸류애드`, `가족 장기보유·승계`) 렌더링·`aria-pressed="true"` 토글·모바일 `360px` 가로 넘침 `0`(`maxRight = 337.38 ≤ 360`) 확인.
- **`/broker/magazine-editor` (`1280×900`)**:
  - 비인증 접근 시 `/login?redirectTo=%2Fbroker%2Fmagazine-editor`로 안전 리다이렉트(오류 `0`건) 확인.

### 4.3 실발송 프리플라이트 및 원격 DB 마이그레이션 상태 (Stage 3 — `HOLD` 구분)
- **`node scripts/magazine-send-preflight.mjs`** (`.env.local` 안전 로드 반영):
  - **Active Stage**: `S-0 (Send Disabled — Web Publish & 1:1 VIP Kakao Copy Only)` (`Kill Switch=false`, `Dry-Run=true`)
  - **`[PASS]` (2건)**: `S-0.UNSUB_SECRET`, `S-0.SID_SECRET`
  - **`[HOLD]` (5건, 외부 벤더 키 미설정)**: `S-0.RESEND_KEY`, `S-0.EMAIL_FROM`, `S-0.WEBHOOK_SECRET`, `S-1.SOLAPI_KEYS`, `S-1.SOLAPI_DOI_TPL`
- **원격 Supabase (`cre-dealcard · production`) 마이그레이션**:
  - `npx supabase db query --remote -f ...` 실행 시 비대화형 에이전트 쓰기 동의 가드(`HostedMutationConsentRequiredError`)로 차단되어 원격 스키마를 임의 변경하지 않고 `HOLD` 기록(앱 코드는 JSON/로그 폴백으로 무중단 동작하며, 운영자가 SQL Editor 또는 `--yes`로 `20261206000001`·`20261206000002` 적용 가능).
