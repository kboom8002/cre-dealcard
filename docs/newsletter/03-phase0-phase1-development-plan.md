# CRE DealCard 부동산 뉴스(뉴스레터) Phase 0 ~ Phase 1 보완·개선 개발 계획서

> **기준일**: 2026-12-05 · **선행 문서**: [`01-system-architecture-spec-and-prompts.md`](./01-system-architecture-spec-and-prompts.md), [`02-commercialization-advancement-strategy.md`](./02-commercialization-advancement-strategy.md)  
> **설계 원칙 (`value-spec` · `contract-plan` 준수)**:  
> 1. 모든 작업은 안정적인 **보장 ID(`V-NL-P0-*`, `V-NL-P1-*`)**로 정의하며 **필수 보장 · 품질 목표 · 운영 가설**을 분리합니다.  
> 2. **보장 경계(구현 위치)**와 **정답 관측 경계(독립 검증 위치)**를 분리하고, UI 토스트 알림 · DB 지속 저장 · 수신자 실제 전달 화면을 별개의 관측 대상으로 취급합니다.  
> 3. 기존 운영 스키마(`EditionContentV1`, `magazine_subscribers`, `magazine_dispatch_logs`) 및 회귀 잠금 테스트(`roi-calc.ts`, `newsletter-editorial-craft-oracle.test.ts` 등)와의 **하위 호환 및 즉시 롤백 경로**를 명시합니다.

---

## §1. 전체 개발 범위 및 병렬 Wave 구조 (8주 실행 계획)

Phase 0(1~3주)은 **"실발송 개통 차단 결함 봉쇄 및 전달·추적 레일 완결"**, Phase 1(4~8주)은 **"월요일 3분 작성 · 하이퍼로컬 실측 데이터 · 독자 의사결정 도구 · 핫리드 CRM 직결"**을 목표로 총 **11개 Work Package(WP)**로 구성합니다.

```mermaid
flowchart LR
    subgraph P0["Phase 0 (1~3주): 실발송 개통 및 차단 결함 봉쇄"]
        WP01["WP-P0-1: 커스텀 기사 422 자가차단 수정"]
        WP02["WP-P0-2: 카카오 알림톡/친구톡 이원화 및 Solapi v4 교정"]
        WP03["WP-P0-3: Resend 오픈·클릭 웹훅 원장/온도 연동"]
        WP04["WP-P0-4: 시니어 1:1 VIP 카톡 복붙 팩 고도화"]
        WP05["WP-P0-5: 보류 마이그레이션 및 S-0~S-6 카나리 개통"]
        WP01 --> WP05
        WP02 --> WP05
        WP03 --> WP05
        WP04 --> WP05
    end

    subgraph P1["Phase 1 (4~8주): 3분 작성 · 초개인화 · 리드 전환 루프"]
        WP11["WP-P1-1: Track A/B(TF8) 생성기 단일화 및 llm-guard 편입"]
        WP12["WP-P1-2: 브로커 주력권역 동적 ETL 확장 (8대 권역)"]
        WP13["WP-P1-3: 세그먼트 캐시 개인화 인서트 실전 연동"]
        WP14["WP-P1-4: 시니어 음성-투-브리핑 및 BYOD 문체 메모리"]
        WP15["WP-P1-5: RTI·법인취득세 계산기 및 핫리드->인박스 직결"]
        WP16["WP-P1-6: magazine-editor 3,798줄 훅/모듈 분할"]
        WP05 --> WP11
        WP05 --> WP12
        WP11 --> WP13
        WP11 --> WP14
        WP03 --> WP15
        WP14 --> WP16
    end
```

### 출시 차단 품질 예산 (Pre-Release Hard Budgets)
- **법정·보안 예산**: 미발행 초안 외부 노출 `0건`, 지번 상세 주소(`123-45`) 외부 산출물 노출 `0건`, 무동의/야간(21:00~08:00 KST, 야간동의 제외)/수신거부자 발송 `0건`, 웹훅/로그 평문 이메일 영구 저장 `0건`.
- **카피·수치 품질 예산**: `runNewsletterContentSuitabilityGate` 하드 위반 `0건`, `R1-NL-COPY-01~08` 골든 스위트 통과율 `100%`, `roi-calc.ts` 기존 회귀 케이스 오차 `0`.
- **성능·비용 예산**: 에디션 1호 생성당 LLM 호출 `≤3회`(`terra`), 구독자 `N`명 발송 시 추가 LLM 호출 `O(세그먼트 수)` 고정(`O(N)` 호출 절대 금지), 에디터 모바일(390/360px) 및 `xlarge(21px)` 가로 넘침 `0px`.

---

## §2. 가치 명세 및 계약 매트릭스 (`V-ID` Master Table)

| V-ID | 분류 | 대상 페르소나 | 사용자 약속 (정상 · 경계 · 복구) | 보장 경계 (구현) | 독립 관측 경계 (검증 오라클) |
|:--|:--:|:--|:--|:--|:--|
| **`V-NL-P0-01`** | 필수 보장 | `NL-MG-01`, `NL-MG-02` | 중개사가 요약 없이 직접 추가한 기사(`action='custom'`)가 포함된 에디션도 발행 시 내부 라벨(`핵심 팩트:`) 오류(`422`) 없이 정상 발행된다. 비부동산 가십 제목 입력 시 `400`으로 사전 차단된다. | `api/broker/magazine/news-channels/route.ts` | `POST /api/magazine/editions/[id]/publish` 응답 `200` + `magazine_issues` 저장 본문 `INTERNAL_READER_LABEL_RE` 매칭 `0건` |
| **`V-NL-P0-02`** | 필수 보장 | `NL-MG-03`, `NL-MG-04`, `NL-MG-05` | ① 이메일 없는 카카오 단독 구독자도 정보성 알림톡으로 더블 옵트인 확인 링크를 수신·확정(`confirmed`)할 수 있다. ② 광고성 매거진 발송은 `(광고)`·법정 표기·수신거부가 포함된 친구톡/대체채널 계약을 따르며 Solapi v4 `kakaoOptions` 규격으로 전송된다. | `consent-service.ts`, `send-providers.ts`, `send-gate.ts`, `subscribe/route.ts` | Solapi 요청 페이로드 스냅샷(`kakaoOptions.pfId/templateId`) + `magazine_subscribers.confirm_status='confirmed'` 전이 + `sendGate` 차단 사유 분포 |
| **`V-NL-P0-03`** | 필수 보장 | `NL-MG-05` | Resend `email.opened` · `email.clicked` 웹훅 수신 시 Svix 서명 검증 및 3일 중복 제거 후 원장(`magazine_dispatch_logs`)과 구독자 열람 이벤트에 반영되며, `activity_events`에는 해시·마스킹 이메일만 남는다. | `api/webhooks/resend/route.ts`, `buyer-temperature.ts` | 동일 `svix-id` 2회 전송 시 2회차 `duplicate:true` + 원장 상태 갱신 + `activity_events` 평문 이메일 정규식 검출 `0건` |
| **`V-NL-P0-04`** | 필수 보장 | `NL-MG-01`, `NL-MG-03` | 실발송 스위치 OFF 상태에서도 중개사가 Step 3에서 호칭 프리셋(`대표님/원장님/선생님`) + 60자 완결 훅(매달린 조사 0건) + `/m/[slug]` 단축링크가 결합된 1:1 카톡 문구를 1클릭 복사할 수 있다. | `lib/magazine/kakao-greeting.ts`, `NewsletterSendStepPanel.tsx` | 복사 문자열에 `R1-NL-COPY-08` 통과 + 상세 지번 `0건` + `/m/[slug]` 리다이렉트 `200` 확인 |
| **`V-NL-P0-05`** | 필수 보장 | `NL-MG-05`, `NL-MG-06` | 보류 마이그레이션 정리 후 S-0~S-6 단계별 스위치 전환 시 Dry-Run(`sent=0, recorded>0`) → Allowlist Canary(허용 외 `NOT_ALLOWLISTED`) → 실발송 순으로 무사고 개통되며, 이상 시 환경변수 1개로 즉시 차단된다. | `send-flags.ts`, `supabase/migrations/` | `magazine_dispatch_logs` 상태별 집계 쿼리 + 비허용 수신자 Provider 호출 `0회` 증명 |
| **`V-NL-P1-01`** | 필수 보장 | `NL-MG-01`, `NL-MG-02` | 월요일 자동 생성 크론(`weekly-generator`)이 스튜디오와 동일한 3줄 44자 명사형 브리핑 + AXIOS 5선(`unitIssues`) + 매물 브릿지를 생성하며, `pulse`·`oiticle`도 `getModel()` 및 `llm-guard`(`allowMock:false`)를 강제한다. | `weekly-generator.ts`, `pulse-generator.ts`, `oiticle-generator.ts` | 생성된 `magazine_editions.content`를 스튜디오 로드 시 빈 슬롯 없이 즉시 렌더 + `evaluateNewsletterEditorialCraft` 통과 |
| **`V-NL-P1-02`** | 필수 보장 | `NL-MG-02` | 모닝 인텔리전스 크론이 고정 3권역 대신 활성 브로커 주력 권역(최대 8대 권역 프리셋)을 동적으로 순회 수집하여, 해당 권역 월간 통계 API 호출 시 `sourceMode: 'public_db'`로 응답한다(데이터 부재 시에만 `reference_benchmark` 정직 표기). | `api/cron/morning-briefing/route.ts`, `active-region-resolver.ts` | `GET /api/broker/magazine/monthly-stats?region=mapo_yongsan|cbd` 응답의 `liveDbAvailable` 및 시간 예산(≤270s) 준수 |
| **`V-NL-P1-03`** | 필수 보장 | `NL-MG-03`, `NL-MG-05` | 관심 권역·자산 프로필이 있는 구독자에게 발송 이메일 및 `?sid=` 서명 뷰어 상단에 2~3줄 맞춤 인사이트와 블라인드 매물(최대 3건)이 노출되며, 동일 세그먼트는 6시간 캐시를 공유한다(취미 등 사적 속성 프롬프트 주입 0건). | `personalized-insert.ts`, `send-batch.ts`, `magazine/[brokerId]/[date]/page.tsx` | 100명(동일 세그먼트) 발송 시 LLM 호출 정확히 `1회` + 미검증/익명 뷰어 접근 시 개인화 블록 미노출 |
| **`V-NL-P1-04`** | 품질 목표 | `NL-MG-01`, `NL-MG-02` | ① 30초 이내 음성 메모 업로드 시 `magazine_briefing_polish_tf8`을 거쳐 3줄 44자 개조식 브리핑으로 변환된다(응답 P95 ≤8s). ② 중개사의 과거 발행 수정분(`qa_byod_anonymized_diff`)이 다음 초안 생성 시 선호 거래온도·회피 상투어로 반영된다. | `api/broker/studio/voice-transcribe/route.ts`, `broker-style-memory.ts` | 무도움 과업 시 신규 호 작성→발행 완료 중앙값 `≤5분` + 회피 상투어 재출현율 감소 |
| **`V-NL-P1-05`** | 필수 보장 / 운영 가설 | `NL-MG-03`, `NL-MG-05`, 법인 매수자(R2) | ① 뷰어 계산기에서 기존 `computeRoi()` 회귀값 변경 없이 개인 RTI(1.5배 기준) 충족 여부와 과밀억제권역 신설법인 취득세율(9.4% vs 4.6%)을 산출한다. ② 계산기 조작(`calc_simulate`)을 포함한 고관여 이벤트로 `🔥 적극검토(≥80)` 도달 시 실제 열람 매물 ID가 포함된 핫리드 알림·`broker_clients` 태그·통화 브리핑 문구가 생성된다. *(운영 가설: 계산기 노출 호수의 상담 문의 전환율 1.5배+ 상승, 4주 관측)* | `cre-financing-tax-sim.ts`, `RoiCalculator.tsx`, `public/magazine/analytics/route.ts`, `CallBriefingModal.tsx` | `roi-calc` 기존 단위테스트 100% 통과 + 지방세법/RTI 경계값 단위테스트 + 핫리드 트리거 시 `buildingsViewed.length >= 1` 및 `CallBriefingModal` 문구 일치 |
| **`V-NL-P1-06`** | 품질 목표 | 엔지니어링 / 전 페르소나 | `magazine-editor/page.tsx`(3,798줄)를 도메인별 커스텀 훅 3종으로 분리하여 진입 파일 크기를 `≤850줄`로 축소하되, 기존 워크스페이스/골든 테스트 회귀 `0건`을 유지한다. | `app/(broker)/broker/magazine-editor/` | `wc -l` 줄 수 검증 + `vitest` 뉴스레터 전체 스위트 & `npm run build` 무오류 통과 |

---

## §3. Phase 0 상세 엔지니어링 개발 명세 (Weeks 1–3)

### WP-P0-1 (`V-NL-P0-01`): 커스텀 기사 추가 시 발행 관문 `422` 자가 차단 결함 수정
- **현행 결함 원인**: `src/app/api/broker/magazine/news-channels/route.ts` 459~462라인에서 `rawSummary`가 비어 있을 때 `` `핵심 팩트: ${title} | 브로커 임플리케이션: 매수자·건물주 고객에게 추천하는 주요 소식입니다.` ``를 생성합니다. 이 문자열은 `src/domain/magazine/quality-gate.ts:404`의 `INTERNAL_READER_LABEL_RE = /(핵심\s*팩트|브로커\s*임플리케이션|...)\s*[:：]/i`에 적발되어 `publish/route.ts:236`에서 **422 `CONTENT_POLICY_BLOCKED`**를 일으킵니다.
- **변경 명세**:
  1. `src/app/api/broker/magazine/news-channels/route.ts`:
     - 기본 요약 생성식을 내부 라벨·파이프가 없는 순수 독자 노출 문장(`${title} 관련 주요 상업용 부동산 시장 소식입니다. 매수 및 임대차 조건 점검 시 함께 참고하시기 바랍니다.`)으로 교체합니다.
     - 사용자가 직접 입력한 `rawSummary`에 내부 라벨이 섞여 들어온 경우에도 저장 전 `sanitizeReaderText(rawSummary)`(`src/lib/magazine/llm-guard.ts`)를 통과시켜 정규화합니다.
  2. **하위 호환 (기존 초안 복구)**: `src/lib/magazine/edition-save.ts`의 `normalizeContentForPublish` 단계에서 `unitIssues` / `topNews` 요약에 잔존하는 레거시 `핵심 팩트:` / `브로커 임플리케이션:` 접두어를 `sanitizeReaderText`로 1차 정제한 뒤 적합성 게이트로 넘깁니다(악성/변형 누수는 여전히 게이트가 차단).
- **롤백**: 해당 라우트 단일 커밋 revert 가능(스키마 변경 없음).
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/unit/magazine/news-channels-curation.test.ts src/tests/golden/newsletter-content-oracle.test.ts
  ```

---

### WP-P0-2 (`V-NL-P0-02`): 카카오 알림톡/브랜드메시지 이원화 & Solapi v4 규격 교정 & 카카오 단독 DOI 개통
- **현행 결함 원인**:
  1. `src/lib/notification/notification-service.ts:46-53`은 Solapi v4 `/messages/v4/send-many` 호출 시 `kakaoOptions: { pfId, templateId, disableSms }` 중첩 객체 대신 최상위 `pfId`, `templateId`만 두어 실제 Solapi v4 규격과 어긋나며, 공유 파일이라 직접 수정 시 타 도메인 사이드이펙트 위험이 있습니다(`send-providers.ts` 주석 원칙).
  2. 카카오 알림톡(`ATA`)은 `(광고)` 표기 메시지를 심사 반려하나, `src/domain/magazine/send-gate.ts:226`은 모든 `kakao` 발송에 `(광고)` 접두어를 요구합니다.
  3. `src/domain/magazine/consent-service.ts:683` 및 `src/app/api/public/magazine/subscribe/route.ts:39`는 이메일이 없는 `channel='kakao'` 신청에 대해 확인 링크를 보내지 못해 구독자가 영구 `pending`에 머뭅니다.
- **변경 명세**:
  1. **카카오 메시지 클래스 분리 (`src/domain/magazine/templates/kakao-template-codes.ts`, `templates/`)**:
     - `KakaoMessageClass = 'alimtalk_doi' | 'friendtalk_ad' | 'lms_ad'` 도입.
     - 신규 정보성 알림톡 초안 `src/domain/magazine/templates/opt-in-confirm.kakao.md` (`TPL_MAGAZINE_OPTIN_CONFIRM`): `(광고)` 없이 *"신청하신 #{brokerName} 부동산 소식지 수신 확인 안내입니다. 본인이 신청하신 경우 아래 확인 링크를 눌러 구독을 완료해 주세요(7일 유효)."* 문안 정의.
  2. **전용 Solapi v4 어댑터 구현 (`src/domain/magazine/send-providers.ts`)**:
     - 공유 `notification-service.ts`를 건드리지 않고 `send-providers.ts` 내부에 `sendSolapiV4Message()`를 직접 구현합니다:
       - 정보성 DOI 확인(`alimtalk_doi`): `type: 'ATA'`, `kakaoOptions: { pfId, templateId, disableSms: false }` (실패 시 SMS 폴백 허용 여부 옵션화), Solapi `groupId`/`messageId` 실측 반환.
       - 광고성 뉴스레터 발송(`friendtalk_ad` / `lms_ad`): 환경변수 `MAGAZINE_KAKAO_AD_MODE` (`'friendtalk' | 'lms' | 'alimtalk_approved'`, 기본 `'friendtalk'`)에 따라 Solapi `CTA`(친구톡, 야간 제한 및 `(광고)`·무료수신거부 포함) 또는 `LMS`로 전송합니다.
  3. **카카오 단독 구독자 DOI 발송 연결 (`src/domain/magazine/consent-service.ts`, `src/app/api/public/magazine/subscribe/route.ts`)**:
     - `sendOptInConfirmation()` 파라미터에 `phone?: string | null`을 추가합니다.
     - `channel === 'kakao'`이고 이메일이 없을 때 `hasKakaoProvider()` 및 `SOLAPI_DOI_TEMPLATE_ID`가 설정되어 있으면 `alimtalk_doi`로 확인 링크(`buildConfirmUrl`)를 발송하고 `sent: true`를 반환합니다(미설정 시 기존 `CHANNEL_NOT_AVAILABLE` 정직 안내 유지 — 하위 호환 100%).
  4. **`sendGate` 계약 정밀화 (`src/domain/magazine/send-gate.ts`)**:
     - 매거진 정기/속보 본 발송(`GateKind = 'weekly' | 'flash'`)은 정보통신망법상 영리 목적 광고성 정보에 해당하므로 기존의 `hasAdLabel` + `(광고)` + `hasUnsubscribeLink` + `QUIET_HOURS` 강제를 **그대로 유지**하고, 전송 어댑터만 광고 허용 채널(`CTA`/`LMS`)로 일치시킵니다.
- **롤백**: `SOLAPI_DOI_TEMPLATE_ID` 미설정 시 즉시 기존 이메일 전용 DOI 동작으로 복귀; `MAGAZINE_SEND_ENABLED=false`로 전체 차단 가능.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/unit/magazine/ux60-subscribe-legal.test.ts src/tests/security/newsletter-statutory-queue.test.ts
  ```

---

### WP-P0-3 (`V-NL-P0-03`): Resend Svix Webhook `email.opened` · `email.clicked` 수집 및 리드 온도 연동
- **현행 결함 원인**: `src/app/api/webhooks/resend/route.ts`는 `email.bounced`, `email.complained`, `email.delivered` 3종만 처리하여 이메일만 열어본 구독자의 열람 여부가 발송 영수증과 `buyer-temperature`에 반영되지 않습니다.
- **변경 명세**:
  1. **선택적 원장 컬럼 추가 마이그레이션 (`supabase/migrations/20261206000001_magazine_dispatch_open_click.sql`)**:
     - `magazine_dispatch_logs`에 `delivered_at timestamptz`, `opened_at timestamptz`, `clicked_at timestamptz`, `open_count int default 0`, `click_count int default 0` 추가 (`IF NOT EXISTS`).
     - 마이그레이션 전 DB에서도 깨지지 않도록 기존의 `casUpdateLedger` / `isIgnorableSchemaError` 패턴으로 선택 컬럼 폴백을 유지합니다.
  2. **웹훅 핸들러 확장 (`src/app/api/webhooks/resend/route.ts`)**:
     - 허용 이벤트 집합에 `email.opened`, `email.clicked`를 추가합니다(Svix 서명 검증 및 3일 `svix-id` 멱등 차단은 동일 적용).
     - Resend 웹훅 페이로드의 `data.email_id`(= 발송 시 저장한 `magazine_dispatch_logs.provider_msg_id`)로 해당 원장 행을 1차 정확 매칭합니다(`provider_msg_id` 인덱스 활용, 테넌트 전체 스캔 금지).
     - 원장 행이 매칭되면 `opened_at = coalesce(opened_at, now)` / `clicked_at = coalesce(clicked_at, now)`를 갱신하고, `subscriber_id` 및 `edition_id`가 확인된 경우에 한해 `magazine_analytics_events`에 `page_view`(오픈 시, 30분 중복 억제 적용) 또는 `click`(클릭 URL `sanitizeTargetUrl` 정제) 이벤트를 기록합니다.
     - **프라이버시 불변식 유지**: `activity_events` 및 로그에는 기존 `recipientAuditFields(email)`(`email_hash`, `email_masked`)만 기록하고 평문 이메일은 절대 저장하지 않습니다.
- **롤백**: 마이그레이션 컬럼은 nullable/default이므로 코드만 이전 커밋으로 되돌려도 무중단 호환됩니다.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/unit/inbox/wave71e-inbox-remediation.test.ts src/tests/unit/magazine/
  ```

---

### WP-P0-4 (`V-NL-P0-04`): 시니어 중개사 전용 "1:1 VIP 카톡 복붙·공유 팩" 고도화
- **현행 상태 및 보완점**: `src/lib/magazine/kakao-greeting.ts`는 단순 `slice(0, 88)` 절단을 사용하며 호칭 선택 기능이 없고, Step 3에서 `MAGAZINE_SEND_ENABLED=false`일 때 시니어 중개사가 즉시 VIP 단골에게 1:1 카톡을 보낼 수 있는 주력 워크플로우 안내가 약합니다.
- **변경 명세**:
  1. `src/lib/magazine/kakao-greeting.ts`:
     - `honorificPreset?: 'general' | 'ceo' | 'director' | 'owner'`(`일반`, `대표님`, `원장님`, `건물주님`) 옵션 추가(기존 호출 시그니처 100% 하위 호환).
     - 본문 요약 스니펫 생성을 기존의 임의 `slice(0, 88)`에서 `editorial-copy-contract.ts`의 `buildMobileLead60CharHook` + `maskAddress` 기반으로 교체하여 매달린 조사·말줄임표·상세 지번 노출을 원천 제거합니다.
  2. `src/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel.tsx`:
     - 발송 런타임이 Dry-Run이거나 구독자 0명일 때도 막히지 않도록 상단에 **"VIP 단골 1:1 카톡 바로 전달 카드"**(호칭 칩 선택 + 실시간 말풍선 미리보기 + `[인사말+링크 한 번에 복사]` + `[카카오톡 공유]`)를 배치합니다.
     - 발행 완료 시 `/m/{editionId 또는 editionLabel}` 단축 URL 옵션 토글을 제공합니다.
- **롤백**: 순수 프론트엔드/헬퍼 변경으로 즉시 revert 가능.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/workspace/newsletter-distribute-outcome-ui.test.tsx src/tests/golden/newsletter-editorial-craft-oracle.test.ts
  ```

---

### WP-P0-5 (`V-NL-P0-05`): 보류 DB 마이그레이션 점검 및 S-0 ~ S-6 단계적 실발송 카나리 개통
- **변경 및 운영 절차**:
  1. **스키마 무결성 점검 (승인 기반)**:
     - `supabase/migrations/20261004000015_magazine_broker_user_id_backfill.sql`: 스테이징/백업 확인 후 `magazine_editions`, `magazine_issues`, `magazine_subscribers`의 `broker_user_id` NULL 행 건수 사전 조회 → 백필 적용.
     - 보류 `000008`(`broker_public_profiles`), `000009`(`activity_events` anon insert)는 IM/딜카드 공개 페이지의 anon 쿼리 전수 스캔 스크립트 통과 전까지 **적용 보류 유지**(`docs/magazine/11-향후-작업-로드맵.md` §9 준수).
  2. **S-0 ~ S-6 단계적 스위치 전이 계약 (`src/lib/magazine/send-flags.ts`)**:
     - **S-0**: `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`, 도메인 SPF/DKIM/DMARC 검증.
     - **S-1**: Solapi `SOLAPI_*` 4종 키 + `TPL_MAGAZINE_OPTIN_CONFIRM` 심사 승인 확인.
     - **S-3 (Dry-Run 검증)**: `MAGAZINE_SEND_ENABLED=true`, `MAGAZINE_SEND_DRY_RUN=true` → `magazine_dispatch_logs`에 `status='dry_run'`만 기록되고 `sent=0`임을 DB 쿼리로 실측 확인.
     - **S-4 (Allowlist Canary)**: `MAGAZINE_SEND_DRY_RUN=false`, `MAGAZINE_SEND_ALLOWLIST=<내부 테스트 이메일·전화 2~3개>`, `MAGAZINE_DAILY_CAP=20` → 실제 Gmail/네이버/카카오 수신 화면에서 `(광고)`, 5대 법정 표기, `List-Unsubscribe`, 원클릭 해지, 지번 마스킹 육안 Sign-off.
     - **S-5 ~ S-6 (파일럿 → 정식)**: 파일럿 브로커 3~5곳 대상 `MAGAZINE_DAILY_CAP=200` 운영 → 반송률 <2%, 스팸신고 <0.1% 1주 관측 후 제한 상향 (`MAGAZINE_AUTO_SEND_ALLOWED`는 최후순위 유지).
- **비상 롤백 (10초 이내)**: Vercel 환경변수 `MAGAZINE_SEND_ENABLED=false` 전환 즉시(런타임 `process.env` 직접 조회 구조이므로 무재배포 반영, 안전을 위해 재배포 병행) 모든 동기/비동기 워커 발송이 `SEND_DISABLED`로 즉시 정지합니다.

---

## §4. Phase 1 상세 엔지니어링 개발 명세 (Weeks 4–8)

### WP-P1-1 (`V-NL-P1-01`): Track A/B 생성 파이프라인 단일화 ("Zero-Blank-Page Monday") & `llm-guard` 전면 편입
- **현행 문제**: 월요일 10:00 KST 크론(`weekly-generator.ts`)이 생성하는 초안은 마크다운 3~5문단(`ai_briefing`) + `topNews` 6건 구조여서, 중개사가 `/broker/w/newsletter` 스튜디오에서 열었을 때 최신 표준인 **3줄 44자 개조식 브리핑 + AXIOS 5선(`unitIssues`)**과 포맷 괴리가 발생합니다. 또한 `pulse-generator.ts`와 `oiticle-generator.ts`는 `"gpt-5.6-terra"` 하드코딩 및 `llm-guard` 우회 상태입니다.
- **변경 명세**:
  1. `src/domain/magazine/weekly-generator.ts`:
     - 수집된 `sources.news`, `sources.transactions`, `sources.pulse`, `deals`를 바탕으로:
       - `clusterArticlesIntoFiveIssues()` 결정론적 5선 추출 → `buildTf8AxiosClusterPrompt` + `repairAxiosClusterOutputBlock`으로 `content.unitIssues` 5건을 정식 생성합니다(실패 시 결정론적 5선 폴백).
       - `buildTf8DraftPrompt`(`cadence: 'weekly'`) + `repairDraftOutputBlock`으로 36자 이내 `headline` 및 3줄 44자 명사 개조식 `briefing`을 생성합니다.
       - 추천 매물 `dealHighlights` 생성 시 `adaptBuildingToMagazineDeal` 내부의 `composeStoryToDealBridge`가 `toneStance`와 정합되도록 연결합니다.
     - **하위 호환 보장**: 기존 공개 뷰어/이메일 렌더러가 참조하는 `ai_briefing`, `topNews`, `theme_title`, `theme_body_md` 키도 함께 채워 과거 호수 및 기존 테스트와 100% 호환되게 유지합니다.
  2. `src/domain/pulse/pulse-generator.ts` & `src/domain/pulse/oiticle-generator.ts`:
     - `"gpt-5.6-terra"` 하드코딩을 `getModel("terra")`로 교체하고, `callMagazineJson` / `callMagazineLlm`(`src/lib/magazine/llm-guard.ts`)을 경유하도록 변경해 프로덕션 Mock 응답 저장 및 바이너리 오염을 원천 차단합니다.
- **롤백**: `EditionContentV1` 상위 호환(기존 키 보존 + `unitIssues` 추가) 구조이므로 코드 롤백 시에도 기생성 초안 열람이 깨지지 않습니다.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/golden/newsletter-editorial-craft-oracle.test.ts src/tests/unit/magazine/
  ```

---

### WP-P1-2 (`V-NL-P1-02`): 브로커 주력 권역 기반 하이퍼로컬 동적 ETL 확장
- **현행 문제**: `src/app/api/cron/morning-briefing/route.ts:88-111`이 `gbd`, `seongsu`, `ybd` 3개 권역과 하드코딩된 공시지가 PNU 3개만 호출하여, 마포·용산, 도심(종로·중구), 송파·잠실, 분당·판교, 인천·경기서부 주력 브로커의 월간 통계 차트가 항상 `reference_benchmark`(참고 기준치)에 머뭅니다.
- **변경 명세**:
  1. 신규 모듈 `src/domain/external/active-region-resolver.ts`:
     - `broker_profiles.specialty_regions` 및 `magazine_settings`를 조회해 실제 활성 브로커가 선택한 권역을 `BROKER_REGION_PRESETS`(`gbd`, `mapo`, `seongsu`, `ybd`, `cbd`, `songpa`, `bundang`, `west_gyeonggi`) 및 `MonthlyRegionKey` 코드로 정규화·우선순위 정렬(브로커 수 내림차순, 기본 최소 5개 권역 보장)합니다.
     - 고정 더미 PNU 대신 `building_ssot_lite`에 등록된 권역별 실제 대표 건물 PNU(존재 시)를 조회해 `fetchOfficialLandPrice`에 전달합니다(건물 없으면 공시지가 호출 생략 — 가짜 PNU 금지 원칙 준수).
  2. `src/app/api/cron/morning-briefing/route.ts`:
     - `maxDuration = 300` 내 안전 완주를 위해 `TIME_BUDGET_MS = 250_000` 가드를 추가하고, `BATCH_SIZE = 5`로 활성 권역별 `fetchCommercialTransactions`, `fetchRentalTrend`, `fetchCommercialDistrict`, `fetchConstructionPermits`를 순차 배치 실행합니다.
  3. `src/domain/magazine/monthly-stats-hydration.ts`:
     - `songpa`, `bundang` 등 추가 권역 시군구 코드(`11710`, `41135` 등) 매핑을 확장하여 `GET /api/broker/magazine/monthly-stats`에서 `sourceMode: 'public_db'` 승격 범위를 넓힙니다.
- **롤백**: `MORNING_BRIEFING_DYNAMIC_REGIONS=false` 환경변수 폴백 분기를 두어 문제 시 즉시 기존 3권역 모드로 복귀.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/domain/market-crawlers.test.ts src/tests/workspace/newsletter-monthly-charts-and-cadence-audit.test.tsx
  ```

---

### WP-P1-3 (`V-NL-P1-03`): 세그먼트 캐시 기반 초개인화 인서트(`personalized-insert`) 실전 가동
- **현행 문제**: `generatePersonalizedInsert` (`src/domain/magazine/weekly-generator.ts:787`)가 `luna` 티어 + 6시간/500건 세그먼트 캐시 + QG 검증까지 완비되어 있으나 실제 발송(`send-batch.ts`) 및 공개 뷰어(`magazine/[brokerId]/[date]`)에서 한 번도 호출되지 않고 있습니다.
- **변경 명세**:
  1. 모듈 분리: `generatePersonalizedInsert`를 `src/domain/magazine/personalized-insert.ts`로 추출합니다(`weekly-generator.ts`에서 re-export하여 기존 테스트 호환 100% 유지).
  2. **아웃바운드 이메일 연동 (`src/domain/magazine/send-batch.ts` & `email-template.tsx`)**:
     - `runTargets` / 워커 렌더 전, 대상 구독자 목록의 고유 `(regions, assetTypes, topics)` 세그먼트 조합만 먼저 추출(예: 구독자 500명이어도 고유 세그먼트는 보통 5~15개)하여 세그먼트별 인서트를 사전 워밍업합니다.
     - 구독자별 `interest_profile.tags`가 존재하고 세그먼트 인서트가 검증 통과한 경우에만 이메일 상단 브리핑 직후 `"맞춤 권역 브리핑"` 박스를 삽입합니다(실패/근거 부재 시 박스 자체 생략).
  3. **`?sid=` 서명 웹 뷰어 연동 (`src/app/(magazine)/magazine/[brokerId]/[date]/page.tsx`)**:
     - URL의 `?sid=` 토큰이 `verifySidToken`을 통과해 해당 브로커의 활성 구독자로 확인된 경우, 서버 컴포넌트에서 캐시된 세그먼트 인서트를 조회해 상단 개인화 콜아웃으로 내려줍니다(익명 방문자 또는 위조 토큰에는 절대 노출하지 않음).
  4. **프라이버시·비용 불변식**: `hobbies` 등 사적 속성은 캐시 키와 프롬프트에서 계속 배제하며, `MAGAZINE_PERSONALIZED_INSERT_ENABLED` 스위치(기본 `true`, 비상시 `false`)로 제어합니다.
- **롤백**: `MAGAZINE_PERSONALIZED_INSERT_ENABLED=false` 전환 시 즉시 공통 본문만 렌더링.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/unit/magazine/email-template.test.ts src/tests/unit/magazine/
  ```

---

### WP-P1-4 (`V-NL-P1-04`): 시니어 "3분 완주" 음성-투-브리핑 & 브로커 개인 문체 DNA(BYOD Style Memory)
- **현행 문제**: 60대 시니어 중개사(`NL-MG-01`)에게 키보드 직접 입력은 여전히 가장 큰 이탈 요인이며, 반복 발행 브로커(`NL-MG-02`)가 매번 고치는 표현(`qa_byod_anonymized_diff`로 수집 중)이 다음 호 AI 초안에 학습되지 않습니다.
- **변경 명세**:
  1. **음성-투-브리핑 (`src/app/api/broker/studio/voice-transcribe/route.ts` + `NewsletterContentStepPanel.tsx`)**:
     - 클라이언트: 브라우저 기본 Web Speech API(실시간 한국어 받아쓰기, 비용 \$0)를 1차 지원하고, 미지원 브라우저(일부 인앱/데스크톱)용으로 30초 이하 오디오 업로드(최대 4MB, `requireBroker` + `enforceBrokerAiQuota`) 엔드포인트를 제공합니다.
     - 받아쓰기 완료 즉시 기존 `POST /api/broker/studio/ai-comment` (`mode: 'market_briefing'`)와 체이닝하여 거친 구어체 메모를 **정확히 3줄 44자 명사형 개조식 브리핑**으로 자동 변환하고 Undo 스냅샷을 남깁니다.
  2. **브로커 문체 DNA 메모리 (`src/domain/magazine/broker-style-memory.ts`)**:
     - `magazine_settings` 테이블에 `style_profile jsonb default '{}'::jsonb` 컬럼 추가(미적용 DB에서는 메모리/기본값 폴백).
     - 브로커가 에디션을 발행할 때(`publish/route.ts:432`), 최근 5회 발행본에서 일관되게 선택한 `toneStance`, `voicePreset`, 그리고 중개사가 직접 삭제·교체한 어구(최대 8개 `avoidPhrases`, PII 마스킹 적용)를 집계해 `style_profile`을 비차단(non-blocking) 갱신합니다.
     - `POST /api/broker/studio/ai-draft` 및 `weekly-generator` 호출 시 해당 브로커의 `style_profile`을 읽어 `avoidHeadlines` 및 TF8 `[S]` 블록에 자동 반영합니다.
- **롤백**: 음성 버튼은 기능 감지 기반으로 숨김 가능하며, `style_profile`이 비어 있으면 기존 TF8 기본 프롬프트와 100% 동일하게 동작합니다.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/workspace/newsletter-70s-buyer-overhaul.test.tsx src/tests/workspace/newsletter-editor-preview-sota.test.tsx
  ```

---

### WP-P1-5 (`V-NL-P1-05`): RTI·법인 취득세 중과 시뮬레이터 & 핫리드 → 인박스 CRM 직결 루프
- **현행 결함 및 기회**:
  1. 법인·실수요 매수자(R2)의 핵심 의사결정 허들인 **개인 RTI(임대업이자상환비율 1.5배) 대출 제한**과 **수도권 과밀억제권역 5년 미만 법인 취득세 중과(9.4% vs 일반 4.6%)** 계산 기능이 없으며, 기존 `src/components/magazine/roi-calc.ts`의 `computeRoi()`는 회귀 테스트로 고정되어 직접 수정하면 안 됩니다.
  2. `src/app/api/public/magazine/analytics/route.ts`에서 **294라인 핫리드 트리거 배열에 `'calc_simulate'`가 누락**되어 있고, **358라인 `buildingsViewed: []`가 빈 배열로 하드코딩**되어 있어 독자가 어떤 매물을 봤는지 알림과 통화 대본에 전달되지 않습니다.
- **변경 명세**:
  1. **무회귀 금융·취득세 계산 확장 모듈 (`src/domain/magazine/cre-financing-tax-sim.ts`)**:
     - **`roi-calc.ts`의 `computeRoi()`는 1글자도 변경하지 않습니다.**
     - 순수 함수 `computeRtiAndCorpTaxSim(input)` 신규 작성:
       - **개인 RTI 판정**: `annualEffectiveRent + depositInterest` 대비 `annualInterest` 비율 산출 → 비주거용 기준 `1.50배` 미만 시 부족 자기자본 및 적정 대출 한도 역산 표시.
       - **매수 주체별 취득세율 비교 (지방세법 §11·§13 제2항 기준 일반 정보)**: `개인/적격법인(5년 이상 또는 비과밀) = 4.6%`(취득세 4.0% + 농특세 0.2% + 지방교육세 0.4%) vs `과밀억제권역 내 설립 5년 미만 법인(지점 설치 포함) = 9.4%`(중과 기준, 세무 전문가 상담 필수 면책 문구 고정 노출).
     - `RoiCalculator.tsx` 하단에 접이식 `<details>` 탭 *"개인 vs 법인 대출한도(RTI)·취득세 비교"*를 추가하고 조작 시 기존 `onInteract('rti_corp_tax')` → `calc_simulate` 비콘을 발화합니다(390/360px 가로 넘침 0px 유지).
  2. **핫리드 트리거 및 매물 컨텍스트 복원 (`src/app/api/public/magazine/analytics/route.ts`)**:
     - 294라인 트리거 배열에 `'calc_simulate'` 추가: `['page_view', 'im_request', 'phone_click', 'listing_click', 'poll_vote', 'calc_simulate', 'inquiry']`.
     - `maybeSendHotLeadAlert()`에서 `events`의 `target_url`(`/im-lite/([0-9a-f-]{36})` 등) 및 `metadata.meta`에서 열람한 매물 UUID 목록을 추출해 `buildingsViewed`에 실제 배열로 전달합니다.
     - `🔥 적극검토(≥80점)` 최초 진입(24시간 중복 방지) 시 `upsertBrokerClientFromInbound`를 호출해 해당 구독자의 `broker_clients` 행에 `'hot_lead'` 태그 및 열람 `buildingId`를 연결하고, 인박스 CRM 피드에 노출되는 `activity_events`(`event_type: 'magazine_hot_lead_detected'`)를 기록합니다.
  3. **통화 브리핑 고도화 (`src/components/magazine-editor/analytics/CallBriefingModal.tsx`)**:
     - `LeadForBriefing`에 선택 필드 `viewedDealTitles?: string[]`, `simulatedRoi?: boolean`을 추가하여, 열람 매물이나 수지/세금 계산 이력이 있을 때 인사말에 *"특히 이번 호의 [역삼역 인근 근생 매물]과 [수지·취득세 계산기]를 면밀히 살펴보신 것으로 확인되어..."*(지번 마스킹 유지, AI 환각 없이 실측 이벤트만 사용) 문구를 자동 조립합니다.
- **롤백**: 계산기 확장 탭은 독립 컴포넌트/순수 함수로 토글 비활성화 가능하며, `roi-calc.ts` 무수정으로 기존 수지분석 회귀 위험이 0입니다.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/unit/magazine/ src/tests/qa/newsletter-ppgt-rubric.test.ts
  ```

---

### WP-P1-6 (`V-NL-P1-06`): `magazine-editor/page.tsx` (3,798줄) 무회귀 모듈 분할 리팩터링
- **현행 문제**: `src/app/(broker)/broker/magazine-editor/page.tsx`가 3,798줄 단일 파일로 비대화되어 유지보수성·코드 리뷰·번들 관리 효율이 떨어집니다.
- **변경 명세 (외부 동작·DOM `data-testid`·라우트 URL 변경 0건)**:
  1. `_hooks/useNewsletterStudioDraftState.ts` (~650줄): 슬롯 선택, 주기/연월 메타, 로컬 스토리지 네임스페이스 동기화, `useNewsletterServerDraftSync` 연결 분리.
  2. `_hooks/useNewsletterCurationAndCharts.ts` (~550줄): 5대 채널 뉴스 풀 적재, AI 5선 재구성 + Undo 스냅샷, 월간 권역 통계(`monthly-stats`) 조회·수기 패치 로직 분리.
  3. `_hooks/useNewsletterPublishAndDispatch.ts` (~550줄): 발행(`publish`), 409 검토 확인 재발행, 즉시/08:30 예약 발송, 예약 취소, 발송 영수증(`historyReceipts`) 로드 분리.
  4. `page.tsx` (목표 **≤800줄**): `WorkspaceShell` 레이아웃 조립, 4단계 탭 전환, 우측 실시간 `MagazineView` 미리보기 및 클릭-투-에딧 포커스 라우팅만 담당.
- **롤백**: 순수 내부 구조 분할이므로 단계별(훅 1개 추출마다 테스트 실행) 커밋 후 단일 revert 가능.
- **검증 명령**:
  ```powershell
  npx vitest run src/tests/workspace/newsletter-editor-preview-sota.test.tsx src/tests/workspace/newsletter-full-pipeline-hardening.test.tsx
  npm run build
  ```

---

## §5. 다중 화면 교차 정합성(Cross-Surface Parity) & 릴리즈 검증 게이트

동일한 에디션 사례를 서로 다른 표면에서 검증할 때 아래 **동치/차등 계약**을 기준으로 판정합니다(`contract-plan` 교차 화면 원칙).

| 관측 표면 | 정답의 출처 | 반드시 **같아야** 하는 값 | 의도적으로 **달라야(차단되어야)** 맞는 값 |
|:--|:--|:--|:--|
| **1. 스튜디오 미리보기** (`/broker/w/newsletter`) | 현재 편집 폼 메모리 상태 | 헤드라인, 3줄 브리핑, AXIOS 5선, 월간 차트 2선, 선택 매물 브릿지 | 분석 비콘(`preview=true`) 발송 `0회`, 미발행 시에도 브로커 본인에게만 표시 |
| **2. DB 저장 초안** (`magazine_editions`, `draft`/`needs_review`) | 마지막 성공 저장 응답 이후 DB 행 | UI `저장됨` 배지 표시 시점과 DB `updated_at`/본문 일치 | `magazine_issues` 공개 테이블에는 행 부재(초안 비공개) |
| **3. 공개 웹 뷰어 & 단축링크** (`/magazine/[broker]/[date]`, `/m/[slug]`) | `publish` 승인 시점의 정규화된 `EditionContentV1` | 발행본 헤드라인, 주기 라벨, 법정 5대 푸터, `standard` 약어 한글 병기 | 미발행 초안 `/m/[draft]` 접근 시 `/pulse`로 리다이렉트(본문 노출 `0`), 매물 상세 지번(`736-12` 등) 마스킹, `?sid=` 검증 성공 시에만 개인화 인서트 표시 |
| **4. 아웃바운드 이메일** (`renderMagazineEmail`) | `magazine_editions` 발행본 + `BrokerIdentity` | 웹 뷰어와 동일한 주기 부제·핵심 브리핑·매물 가격대·법정 5대 표기 | 제목 앞 `(광고)` 필수 포함, `List-Unsubscribe` 헤더 포함, 첫 60자 프리헤더 완결 훅 |
| **5. 아웃바운드 카카오** (`opt-in-confirm` vs `friendtalk_ad`) | 메시지 클래스별 승인 템플릿 | 브로커명, 유효한 `https://` 절대 링크 | **DOI 확인 알림톡**: `(광고)` 및 매물 홍보 문구 **0건** / **매거진 본 발송**: `(광고)` + 수신거부 링크 필수, 1,000자 이하 |

### 통합 릴리즈 4단 게이트 (각 Phase 종료 시 필수 통과)
1. **정적 & 타입 검사**: `npx tsc --noEmit` (오류 0건)
2. **단위 · 보안 · 골든 오라클**:
   ```powershell
   npx vitest run src/tests/unit/magazine/ src/tests/security/newsletter-statutory-queue.test.ts src/tests/golden/newsletter-content-oracle.test.ts src/tests/golden/newsletter-editorial-craft-oracle.test.ts src/tests/qa/newsletter-ppgt-rubric.test.ts
   ```
3. **워크스페이스 통합 테스트**:
   ```powershell
   npx vitest run src/tests/workspace/newsletter-full-pipeline-hardening.test.tsx src/tests/workspace/newsletter-distribute-outcome-ui.test.tsx
   ```
4. **프로덕션 빌드 검증**: `npm run build` 성공 후 카나리 환경 점검.

---

## §6. 착수 전 사용자(PO) 확정 필요 항목 (Open Decisions)

코드 구현(`WP-P0-1`, `WP-P0-3`, `WP-P0-4`, `WP-P1-1~6`)은 외부 의존성 없이 **즉시 착수 가능**하며, 아래 3가지는 실발송 개통(`WP-P0-2`, `WP-P0-5`) 전 사용자 확인이 필요한 항목입니다.

1. **카카오 광고성 발송 기본 모드 결정 (`WP-P0-2`)**:
   - 더블 옵트인 확인(`alimtalk_doi`)은 정보성 알림톡으로 심사 진행하되, 매거진 본 발송(`(광고)` 포함)의 주력 채널을 **카카오 친구톡/브랜드메시지(`CTA`)**로 할지, 초기에는 **이메일 자동발송 + 시니어 1:1 카톡 복붙 팩(`WP-P0-4`) + 문자(`LMS` 무료수신거부 080 연동 시)** 조합으로 먼저 개통할지 선택이 필요합니다.
2. **카나리 실발송 허용목록(`MAGAZINE_SEND_ALLOWLIST`) 지정 (`WP-P0-5`)**:
   - S-4 단계에서 실제 수신 화면(Gmail/네이버/카카오)을 검수할 내부 테스트 이메일·휴대폰 번호 2~3개를 지정해 주셔야 합니다.
3. **`broker_user_id` 백필 마이그레이션(`000015`) 실행 승인 (`WP-P0-5`)**:
   - 운영 DB 스냅샷 확인 후 `000015` 백필 및 `magazine_dispatch_logs` 오픈/클릭 추적 컬럼 추가 마이그레이션 적용 시점을 승인해 주시면 안전 절차에 따라 반영합니다.
