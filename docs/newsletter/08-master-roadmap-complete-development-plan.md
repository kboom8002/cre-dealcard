# CRE DealCard 부동산 뉴스(뉴스레터) 마스터 로드맵 완전 개발 계획서 (`WP-M1` ~ `WP-M7`)

> **기준일**: 2026-12-05 (Phase 0 ~ Phase 1 11개 패키지 구현·검증 완료 코드베이스 기준)  
> **선행 정본 문서**:  
> - 아키텍처·Phase 0~1 베이스라인: [`01`](./01-system-architecture-spec-and-prompts.md), [`03`](./03-phase0-phase1-development-plan.md), [`04`](./04-phase0-phase1-verification-report.md)  
> - 3대 외부 벤치마크·레포 정밀 분석: [`05` (Google Doc 리서치)](./05-gdoc-benchmark-and-advancement-points.md), [`06` (Claude Playbook v0.5)](./06-claude-playbook-v05-synthesis-and-roadmap.md), [`07` (ChatGPT Repo Kit & 4자 통합)](./07-chatgpt-repokit-and-4way-master-synthesis.md)  
> **설계 규율 (`value-spec` · `contract-plan` · `invariant-build` · `golden-run` 준수)**:  
> 1. 모든 요구사항은 독립적인 **보장 ID(`V-NL-M1-*` ~ `V-NL-M7-*`, 총 18개)**로 분해하며 **필수 보장 · 품질 목표 · 운영 가설**을 혼동 없이 분리합니다.  
> 2. **보장 경계(구현 모듈)**와 **독립 관측 경계(검증 오라클 `T01~T18` · `V-01~V-67`)**를 분리하고, UI 토스트 · DB 지속 저장 · 5대 전달 표면(미리보기·웹·이메일·카카오·인쇄/OG)을 각각 독립된 관측 대상으로 취급합니다.  
> 3. 모든 변경은 `schemaVersion: 1` 하위 호환 및 즉시 롤백 경로를 갖추며, 기존 프로덕션 불변식 6조를 한 줄도 깨뜨리지 않습니다.

---

## §1. 출시 차단 품질 예산(Hard Budgets) 및 코드베이스 6대 불변식

개발 착수 전 전 패키지에 공통 적용되는 **출시 차단(Release-Blocking) 기준**입니다.

### 1.1 출시 차단 품질 예산 (Pre-Release Hard Budgets)
* **법무·권원·보안 예산**:
  * 권원 미확인 본문·공공누리 제4유형(`KOGL-4`)·교육용 합성 데이터(`datasetKind: 'synthetic'`)·정적 폴백 전용 초안의 실고객 발송 및 외부 LLM 원문 유출 **`0건`** (`T01~T03`, `T11`, `T13`).
  * 공개 JSON(`magazine_issues`, 웹 뷰어 props, 이메일·카카오 페이로드) 내 내부 권리 검토 메모·계약 식별자·검수자 PII·상세 번지(`123-45`) 노출 **`0건`** (`T13`).
  * 독자 노출 화면에서 행동 권유성 시장 라벨(`적극 매수`, `신규 투자 보류 권고`) 및 실사 기록(`onsiteRecord`) 없는 허위 현장 목격담·인터뷰 문장 노출 **`0건`** (`W1-4`, `T15`).
* **수치·편집 정합성 예산**:
  * 본문 수치의 `facts[]` / `conversions[]` 미일치 **`0건`**, 계약가 vs 잔금이자 차액의 시세 상승 오표기 **`0건`**(`T04`), 면적 기준 공실률의 점포 수 환산 **`0건`**(`T07`), 전체·부분집합 거래 합산 **`0건`**(`T05`), 차트 `결측`의 `0건` 둔갑 **`0건`**(`T09`).
  * 한국어 AI 문장 표지(`M-01~M-14`) 및 과장 은유 금칙어(`banned_all` 23종) 본문 잔존 **`0건`** (`V-56`, `V-60`).
* **성능·비용·가독성 예산**:
  * 에디션 1호 생성 LLM 호출 **`≤3회`**(국소 재시도 포함 최대 4회), 구독자 `N`명 발송 시 추가 LLM 호출 **`O(고유 세그먼트 수)`** 고정(`O(N)` 호출 절대 금지).
  * 모바일 `360px` 폭 및 `[글자 크게 보기 +]` 최대 단계(`20px` / 브라우저 텍스트 200%)에서 가로 스크롤 넘침 **`0px`**, 주요 CTA 터치 높이 **`≥56px`**(`T14`).

### 1.2 현행 코드베이스 보호 6대 불변식 (Regression Guards)
1. **클라이언트 아일랜드 번들 격리 (`viewer-e3-structure.test.ts`)**: `src/components/magazine/*.tsx` 클라이언트 섬은 **`@/domain/...` 런타임 import가 금지**됩니다. 뷰어 섬과 서버 도메인이 공유하는 순수 계산·상수 모듈은 반드시 `src/components/magazine/`(또는 `src/lib/magazine/`)에 정본을 두고 `src/domain/magazine/`에서 `re-export`합니다.
2. **스튜디오 진입 파일 라인 상한 (`ux60-broker-editor.test.ts` · `wave74b`)**: `src/app/(broker)/broker/magazine-editor/page.tsx`는 **항상 `≤850줄`**(현재 `799줄`)을 유지합니다. 모든 신규 UI·상태 로직은 `_components/` 및 `_hooks/` 하위 모듈로만 추가합니다.
3. **수익률 원형 계산기 불변 (`roi-calc.ts`)**: 기존 `computeRoi()`의 입출력 시그니처와 기존 회귀 수치는 수정하지 않고, 확장 시뮬레이션은 `src/components/magazine/cre-financing-tax-sim.ts`에서 수행합니다.
4. **중개사 수기 코멘트 절대 보존 (`CRE-01` · `T15`)**: 중개사가 직접 작성한 매물 코멘트·현장 노트는 AI 재생성이나 브릿지 합성기가 덮어쓰지 못합니다(상세 번지 마스킹만 수행).
5. **RFC 8058 원클릭 수신거부 무결성 (`unsubscribe-route.test.ts`)**: 이메일 클라이언트가 헤더로 호출하는 `POST /api/public/magazine/unsubscribe?t=...` (`List-Unsubscribe=One-Click`, `action` 파라미터 없음)는 기존과 100% 동일하게 즉시 해지로 처리되어야 합니다.
6. **레거시 `EditionContentV1` 무중단 열람 (`T10` · `T17`)**: 신규 메타(`editorialRevision`, `rightsDecisions`, `what/meaning/check`, `monthlyDashboard`, `calendar`)가 없는 과거 발행본(`schemaVersion: 1`)도 편집기·뷰어·이메일에서 오류 없이 열리고 렌더링되어야 합니다.

---

## §2. 전체 실행 아키텍처 및 병렬 Wave 의존성 그래프

총 **7개 마스터 패키지(`WP-M1` ~ `WP-M7`) · 21개 원자 작업(`M1.1` ~ `M7.3`)**을 파일 충돌 없는 3개 Phase(6개 병렬 Wave)로 배치합니다.

```mermaid
flowchart LR
    subgraph PH15["Phase 1.5: 바닥 안전선 · 시니어 UX · 2026 실무 환산기"]
        M1["WP-M1: 스키마/발행3경로/권원/라벨 안전선 (M1.1~M1.4)"]
        M2["WP-M2: 기자문체·AI표지14종 & 시니어 확대뷰어 (M2.1~M2.3)"]
        M3["WP-M3: 2026 5대규제 코드환산기 & 주기하향 리텐션 (M3.1~M3.3)"]
    end

    subgraph PH20["Phase 2.0: 사실 고정형 온도 엔진 & C1~C8 3칸 생성기"]
        M4["WP-M4: 사실고정 거래온도·필수소식·반대근거 엔진 (M4.1~M4.3)"]
        M5["WP-M5: C1~C8 분류·법령단계 & 3칸 Bottom-Up 생성 (M5.1~M5.3)"]
    end

    subgraph PH25["Phase 2.5: 월간 차트 무결성 · 마감달력 · 목적별 VIP 회신"]
        M6["WP-M6: 월간 차트(0건vs결측·표병기) & 영업일 마감 (M6.1~M6.3)"]
        M7["WP-M7: 4대 매수목적 서류회신·1p PDF·유효회신율 (M7.1~M7.2)"]
    end

    M1 --> M4
    M2 --> M4
    M2 --> M5
    M3 --> M5
    M1 --> M6
    M4 --> M6
    M5 --> M6
    M3 --> M7
    M5 --> M7
```

* **병렬 실행 가능 그룹**:
  * **Wave 1 (독립 병렬)**: `WP-M1`(발행·권원·스키마·라벨) ∥ `WP-M2`(카피 오라클·뷰어 확대·이메일 타이포) ∥ `WP-M3`(세무·여신 계산기·수신거부 주기하향·회차 채번) — 수정 파일 집합이 상호 배타적입니다.
  * **Wave 2 (코어 엔진)**: `WP-M4`(거래 온도 고정선 엔진) → `WP-M5`(`C1~C8` 분류 + 3칸 Bottom-Up 프롬프트·핀포인트 재시도).
  * **Wave 3 (완성·수익화 병렬)**: `WP-M6`(월간 차트 무결성·7분류 점검표·마감 달력) ∥ `WP-M7`(4대 매수목적·2-Tier 스왑·인쇄용 1p 진단 PDF·고유 회신율 CRM).

---

## §3. 가치 명세 및 계약 매트릭스 (`V-ID` Master Table)

| V-ID | 구분 | 사용자 약속 (정상 · 경계 · 복구) | 보장 경계 (구현 위치) | 독립 관측 경계 (검증 오라클) |
|:--|:--:|:--|:--|:--|
| **`V-NL-M1-01`** | 필수 보장 | 월간 차트 프리셋 `'reb_core3_trend'` 및 신설 차트 타입을 포함한 에디션이 저장·발행·재열기 왕복 시 Zod 스키마 오류 없이 보존된다. | `edition-content.schema.ts`, `monthly-stats-charts.ts` | `T10` 왕복 단위테스트 + `check:schema-drift` 통과 |
| **`V-NL-M1-02`** | 필수 보장 | ① 편집 논조(`toneStance`) 변경이 독자 노출 시장 라벨을 `"적극 매수"`로 자동 덮어쓰지 않으며, 독자 라벨은 객관적 상태 묘사어(`거래 활발` 등)만 사용한다. ② 매물 브릿지는 근거 없는 기조 단정 앞머리(`수요 회복 기조 속에서`)를 생성하지 않고 수기 코멘트를 보존한다. ③ `?target=buyer` 뷰어에서도 매수·승계 세무 클리닉이 정상 노출된다. | `magazine-workspace-types.ts`, `types.ts`, `deal-bridge-composer.ts`, `view-helpers.ts` | 이메일/웹 렌더 HTML 내 `"적극 매수\|보류 권고\|회복 기조 속에서"` 검출 `0건` + `?target=buyer` 렌더 내 `tax_clinic` 존재 확인 + `T15` |
| **`V-NL-M1-03`** | 필수 보장 | 일반호 두 발행 라우트(`issues`, `editions/[id]/publish`), 정정(`correction`), 특집(`special`)이 **단일 승인·권원 게이트**를 공유하여 ① 권원 미확인 본문·`KOGL-4`·`synthetic`·폴백 전용 초안 및 무증빙 현장 인터뷰는 확인 체크로도 우회 불가(`422`)하고, ② 권원 미확인 개별 조각만 링크/독립 사실 메모로 대체하면 계속 편집·발행 가능하며, ③ 공개 JSON에서 내부 권리·검토 메타가 완전 제거된다. | `publish-rights-gate.ts`(신규), `issues/route.ts`, `publish/route.ts`, `special-edition-generator.ts` | `T01~T03`, `T11`, `T13`, `T15`, `T17` 시나리오 전수 통과 |
| **`V-NL-M2-01`** | 필수 보장 | 본문·제목에서 과장 은유 금칙어 23종(`훈풍`, `큰손`, `껑충`, `알짜` 등) 및 한국어 AI 문장 표지 14종(`M-01~M-14`)이 결정론적으로 검출되며, `RTI/DSR/PM/렌트프리` 등 전문용어가 타깃 모드(`simple` 순한글 / `standard` 첫 등장 한글 병기)에 맞게 변환된다. | `editorial-copy-contract.ts`, `news-channels.ts` | `golden/counterexamples.jsonl`(16건) 차단율 `100%` + `golden/rewrites.jsonl`(34건) `before` 검출·`after` 통과 `100%` |
| **`V-NL-M2-02`** | 필수 보장 | 기사 정본(`brief`)은 조건·분모가 보존된 자연 존댓말로 저장되고 모바일·카드·카카오 단문은 동일 근거에서 별도 파생되며, 공개 웹 뷰어 상단 `[글자 크게 보기 +]`(`16→18→20px`, 행간 155%) 토글과 이메일 `18px/#111111`·`60px` CTA 버튼이 이미지 차단·360px 환경에서도 깨지지 않는다. | `ReaderFontScaleToggle.tsx`(신규), `magazine-view.tsx`, `email-template.tsx`, `viewer-e3-structure.test.ts` | `T14` (360px · 200% 확대 · 이미지 차단) + `viewer-e3-structure.test.ts` 통과 |
| **`V-NL-M3-01`** | 필수 보장 | ① `computeRoi()` 회귀 변경 없이 토지거래허가구역 LTV(`70%→40%`)·보증금 차감 자기자본, 복합건물 주택분 법인 취득세(`12~13.4%`), 공시지가 배율(`≤2.0배`), 원(KRW) 정수 가격대(`30억 이상~500억 이하 포함`, 비매매 금액 오염 차단), 정밀 이자·공사비 환산(`conversions[]`)을 코드가 정확히 계산한다. ② `tax-rules-2026.ts`에 2026.06 대법원 사후 감정평가(`5억/10%`·2곳 사전감정) 및 2026.05 상임법 §19조의2 관리비 공개 의무가 법령 조문과 함께 등재된다. | `cre-financing-tax-sim.ts`, `price-band-filter.ts`(신규), `tax-rules-2026.ts`, `RoiCalculator.tsx` | `T04`, `T06`, `T08`, `V-18~V-19` 경계값 테스트 + 기존 `roi-calc` 테스트 `100%` 통과 |
| **`V-NL-M3-02`** | 필수 보장 | ① 중개사별 누적 발행 호수를 기준으로 `[자문 제N호]` 말머리와 모바일 28자 제목 노출 게이지가 작동한다. ② 수신거부 확인 화면(`GET`)에서 완전 해지 외에 **「월 1회 핵심 요약본만 받기」**를 선택(`POST action=downgrade_monthly`)하면 해지 대신 주기가 `monthly`로 변경되고, RFC 8058 One-Click `POST`는 기존대로 즉시 해지되며, 동일 구독자에게 하루 2통 이상 중복 발송되지 않는다. | `unsubscribe/route.ts`, `send-gate.ts`, `NewsletterTitleStepPanel.tsx` | `unsubscribe-route.test.ts` 기존 케이스 100% 통과 + `downgrade_monthly` 전이 테스트 + 당일 중복 발송 `ALREADY_SENT_TODAY` 차단 확인 (`R-CAD-02`, `R-CAD-05`) |
| **`V-NL-M4-01`** | 필수 보장 | 거래 온도 기본값은 `neutral`이며, 신호 부호는 지표×방향 표(`R-TON-02`)로 코드가 산정한다. 어떤 톤을 선택하더라도 **필수 소식(`must_carry`: 기준금리·확정 세제/대출 규제)은 1~2번 슬롯에 유지**되고, 반대 부호 신호 및 통계 전체 대표값이 첫 화면/본문에 수치와 함께 보존되며, 전체와 부분집합(구 전체 vs 역세권)을 합산하거나 미관측 가격을 추론하지 않는다. | `tone-signal-engine.ts`(신규), `issue-clustering.ts` | `golden/issues.json`(12개 호) `V-50~V-59` 전수 통과 + `GAON` `T05` 3논조 테스트 통과 |
| **`V-NL-M4-02`** | 필수 보장 | 수집 신호와 요청 톤의 간격이 `2`이거나 매물 동봉 호수가 `positive` 톤이면 스튜디오에 경고를 띄우고, 중개인의 명시적 확인 서명(`tone.ack = { by, at }`) 없이는 발송을 차단(`409`)한다. 요청 톤 방향의 신호가 0개면 자동으로 `applied: 'neutral'`로 낮추고 범위 축소 대안 제목을 제안한다. | `tone-signal-engine.ts`, `publish-rights-gate.ts`, `NewsletterContentStepPanel.tsx` | `V-52`, `V-66`, `V-67` 단위·발행 API 테스트 |
| **`V-NL-M5-01`** | 필수 보장 | 모든 수집·큐레이션 기사는 `C1~C8` 주분류, `infoNature`, `legalStage`(`발의~시행` 5단계 + 정정고시 여부), 통계 모집단·분모 배지(`임대 가능 면적 기준`, `R-ONE 일반빌딩 vs 프라임 A급`)로 분류되며, 미시행 제도 기사가 발행일보다 3일 초과 경과했으면 재확인 경고(`V-24`)를 발생시키고 면적 공실률의 점포 수 환산을 차단한다. | `event-taxonomy-c1-c8.ts`(신규), `quality-gate.ts`, `news-channels.ts` | `T07`, `V-23`, `V-24` 및 `golden/items.jsonl` 21개 분류 매핑 테스트 |
| **`V-NL-M5-02`** | 필수 보장 | `pb_advisory_6070` 모드 선택 시 ① **`무슨 일 / 매수자에게는 / 확인할 것`** 3칸 구조와 문장별 근거 ID(`claimMap`)가 생성되고, ② **`본문 → 요약 줄 → 한 줄 → 제목`** Bottom-Up 순서로 합성되어 제목에만 있는 수치(`V-26`)가 `0건`이며, ③ 검증 실패 시 해당 요소만 `rewrites.jsonl` 예시로 국소 재작성하고, ④ 발행 기사 수를 `0~N건`으로 유연 편성(무소식 주간 정직 고지 지원)한다. | `magazine-taskflow.ts`, `ai-draft/route.ts`, `edition-content.schema.ts` | `V-01~V-11`, `V-26`, 국소 재시도 시 통과 슬롯 불변 검증 |
| **`V-NL-M6-01`** | 필수 보장 | 월간 차트는 ① 국토부 실거래 자체 집계 시 해제·지분·보류 건수를 분리하고 **확인된 `0건`(`confirmed_zero`)과 조회 미완결·타임아웃 `결측`(`missing`)을 구분**하며(`T09`), ② 한국은행 ECOS `기업대출(BECBLA02)`과 `전체 신규(BECBLA01)` 라벨 교차를 거부하고(`T08`), ③ 모든 차트 하단에 동일 수치 HTML `<table>` 및 실거래 신고 30일 시차 주의문을 병기하며(`R-CHT-10`, `R-CHT-14`), ④ 차트 제목 서술어와 마지막 변화 방향 불일치를 차단(`V-58`)하고 발행 시점 스냅샷(`snapshotId`)을 고정(`T10`)한다. | `monthly-stats-hydration.ts`, `bok-ecos-api.ts`, `MonthlyGlassStatCard.tsx`, `email-template.tsx` | `T08~T10`, `V-35~V-49`, `V-58` 단위·렌더 테스트 |
| **`V-NL-M6-02`** | 필수 보장 | ① 월간호에 톤과 무관하게 불변인 **`7~8대 분류 전체 점검표(소식 없음 포함)`**와 `이달의 흐름`, 웹 인쇄용 `@media print` 스타일(원문 URL 텍스트 노출)이 제공된다. ② 자동·예약 편성은 한국 영업일 달력 기준 `직전 마감(초과) < availableAt ≤ 이번 마감(이하)` 경계를 엄수하여 마감 후 발표 자료 혼입을 차단한다. | `monthly-dashboard.ts`(신규), `business-cutoff-calendar.ts`(신규), `magazine-view.tsx` | `V-30~V-32`, `V-61`, `R-MON-07`, `T16` (`17:59:59` 포함 · `18:00:01` 및 익일 발표 제외) 테스트 |
| **`V-NL-M7-01`** | 필수 보장 | 구독자 프로필이 **예산·주체 2계층(`Tier 1: 30~100억 개인` / `Tier 2: 100~500억 법인`) × 4대 매수 목적(`임대소득 / 사옥·의원 / 밸류애드 / 가족보유`)**을 지원하여, 3번 실전 케이스 슬롯과 말미 **단일 확인 서류 회신 문구(`수납표 / 인도 가능일 / 견적표 / 지분 약정`)**가 맞춤 조립된다. | `subscriber-profile.ts`, `personalized-insert.ts`, `SubscribeCard.tsx`, `DealInquirySheet.tsx` | 세그먼트 캐시 키 분기 및 `O(unique segments)` 호출 상한 유지 검증 |
| **`V-NL-M7-02`** | 품질 목표 / 운영 가설 | ① VIP 독자(`누적 10회+ 오픈` 또는 계산기·서류 문의 실행)에 대해 중개사가 스튜디오/인박스에서 **큰 글씨(14~16pt) 1페이지 인쇄용 지번·세무 약식 진단 브리프(HTML/PDF 인쇄 뷰)**를 1클릭 생성할 수 있다. ② 호별 성과 화면이 단순 오픈율과 분리된 **‘정상 도달 고유 수신자 대비 유효 회신율(`T18`)’** 및 오프라인 전화·답장 건수 기록을 제공한다. *(운영 가설: 목적별 서류 회신 프롬프트 적용 시 유효 회신율 1.5배+ 상승, 4주 파일럿 관측)* | `buyer-temperature.ts`, `CallBriefingModal.tsx`, `NewsletterHistoryStepPanel.tsx`, `VipDiagnosticBriefPrintModal.tsx`(신규) | `T18` 고유 수신자 분모·고유 회신자 분자 계산 단위테스트 (`10명 도달, 동일인 2회 포함 3건 답장 → 20%`) |

---

## §4. Work Package별 정밀 엔지니어링 개발 명세 (`WP-M1` ~ `WP-M7`)

---

### WP-M1 (`Phase 1.5`): 코드 정합성 픽스 · 단일 발행/권원 게이트 · 법무 안전선 (`V-NL-M1-01~03`)

#### 1) 현행 결함 및 원인 위치
* `src/domain/magazine/edition-content.schema.ts:110-117`: `monthlyRegionalChartSchema.chartType`에 `'reb_core3_trend'`가 누락되어 `monthly-stats-charts.ts:21`과 불일치.
* `src/app/(broker)/broker/magazine-editor/_components/magazine-workspace-types.ts:81-87`: `mapToneStanceToMarketTemp`가 `positive → '적극 매수'`로 자동 매핑하여 독자 이메일/뷰어에 권유성 표현 노출.
* `src/domain/magazine/deal-bridge-composer.ts:122-147`: 사실 검증 없이 `"수요 회복 기조 속에서"`, `"거래 회복 흐름 속에서"`를 앞머리에 부착.
* `src/lib/magazine/view-helpers.ts:80-83`: `taxVisibleForTarget('buyer')`가 `false`를 반환하여 매수자 뷰어에서 세무 클리닉을 비노출.
* `issues/route.ts`, `editions/[id]/publish/route.ts`, `special-edition-generator.ts`: 공개·권원·합성데이터 차단 규칙이 3개 경로에 완전히 통일되어 있지 않으며 `.passthrough()`로 내부 필드가 공개 JSON에 섞일 여지가 있음.

#### 2) 세부 원자 작업 및 데이터 계약
* **`M1.1` 차트 스키마 드리프트 해소 (`edition-content.schema.ts`)**:
  * `monthlyRegionalChartSchema.chartType` enum에 `'reb_core3_trend'`, `'molit_priceband_counts'`, `'bok_total_new_loan_rate'`를 추가합니다(기존 6개 값 100% 유지).
* **`M1.2` 시장 라벨 중립화 · 브릿지 앞머리 정제 · 매수자 세무 복구**:
  * `src/domain/magazine/types.ts` & `view-helpers.ts` & `email-template.tsx`: 독자 표시용 라벨 매핑 함수 `formatReaderMarketStatusLabel(temp)`를 도입하여 내부 DB 저장값(하위 호환용 레거시 문자열 포함)을 독자 화면에서는 **`거래 활발` · `선별 거래` · `보합·관망` · `가격 조정` · `거래 위축`**으로만 렌더링하고, 설명문에서 `"강한 매수 신호"`, `"신규 투자 보류 권고"`를 제거합니다. `mapToneStanceToMarketTemp` 자동 덮어쓰기를 해제하고 `showMarketTempBadge` 기본값을 이메일에서도 명시적 `true`일 때만 노출하도록 통일합니다.
  * `src/domain/magazine/deal-bridge-composer.ts`: `composeStoryToDealBridge`에서 `"수요 회복 기조 속에서"` 등 시장 단정 앞머리를 제거하고, `"${loc} ${asset} — 보증금 차감 연 임대수익률 ${validGrossYield}% 및 층별 임차 구성을 현장 수납 내역으로 확인해 볼 매물입니다."`처럼 **매물 자체의 검증 지표 + 확인 행동** 문장으로 교체합니다(`CRE-01` 수기 코멘트 보존 유지).
  * `src/lib/magazine/view-helpers.ts`: `taxVisibleForTarget`가 `'all' | 'buyer' | 'seller'` 모두 `true`를 반환하도록 수정합니다.
* **`M1.3` 자산×채널 6종 권원 모델 및 단일 발행 승인 게이트 (`src/domain/magazine/publish-rights-gate.ts` 신규)**:
  ```ts
  export type AssetLicenseKind =
    | 'public_stat_open'       // KOGL-1 / 공공데이터포털 상업 허용 원표
    | 'gov_notice_fact'        // 법령·고시·공시(저작권법 §7)에서 독립 추출한 사실 메모
    | 'kogl_type4_restricted'  // 공공누리 제4유형(상업 이용·변경 금지 — 본문/사진 발송 불가)
    | 'publisher_contracted'   // 계약 범위 내 허용된 민간 매체 자산
    | 'publisher_link_only'    // 권원 미확인 민간 기사 (URL 링크 안내만 허용, 본문 모델입력·발송 제외)
    | 'synthetic_training'     // 교육·시연용 가상 데이터 (실발송 절대 금지)
    | 'curated_static_fallback'; // 오프라인 정적 예시 풀 (최신 뉴스로 자동 승인 금지)

  export type DeliverySurfaceKind =
    | 'external_llm_input'
    | 'editor_preview'
    | 'public_web'
    | 'commercial_email'
    | 'commercial_kakao'
    | 'syndication';
  ```
  * **모델 입력 전 필터 (`filterPoolForExternalLlmInput`)**: `ai-draft/route.ts`, `ai-news-cluster/route.ts`, `ai-comment/route.ts` 진입부에서 `kogl_type4_restricted`, `publisher_link_only`의 원문 본문을 제거하고 독립 사실 메모만 프롬프트에 넣습니다(`T01`, `T02`).
  * **단일 발행 게이트 (`evaluateUnifiedPublishGate`)**: `POST /api/magazine/issues`(발행 분기), `POST /api/magazine/editions/[id]/publish`(신규·정정), `generateSpecialEdition` & `/api/broker/magazine/special` 모두가 이 함수를 호출합니다(`T11`):
    * **우회 불가 하드 차단 (`422`)**: `synthetic_training` 포함, 모든 기사가 `curated_static_fallback`뿐인 일간/주간 최신호(`T03`), `kogl_type4_restricted` 각색문·사진 포함(`T02`), `onsiteRecord` 증빙 없는 1인칭 현장 취재·상인 인터뷰 문장(`T15`), 미출처 수치·법정 금칙어.
    * **부분 대체 안내**: 특정 기사가 권원 미확인이면 호 전체를 망가뜨리지 않고 어떤 카드(`unitIssues[i].id`)를 ‘링크 전용’ 또는 ‘독립 사실 메모’로 바꾸면 되는지 필드 경로를 반환합니다.
* **`M1.4` 공개 JSON 화이트리스트 프로젝션 (`projectPublicEditionContent`)**:
  * `edition-save.ts` 및 `get-published-issue.ts`에서 공개 행(`magazine_issues`)과 뷰어·이메일 전달 객체 생성 시 내부 필드(`rightsDecisions`, `rawSourceExcerpts`, `internalReviewNotes`, `contractRef`, `editorUserId`)를 명시적으로 제거합니다(`T13`).

#### 3) 하위 호환 · 롤백 · 검증
* **하위 호환**: `rightsDecisions` 필드가 없는 과거 `schemaVersion: 1` 발행본 열람 시 기존 공개본을 그대로 보여주되, 과거 호를 **수정 재발행하거나 새 채널에 재발송**할 때만 새 권원 판정을 적용합니다(`T17`).
* **검증**: `npx vitest run src/tests/golden/newsletter-upgrade-m1-rights-and-publish.test.ts src/tests/unit/magazine/market-temp-emoji.test.ts`

---

### WP-M2 (`Phase 1.5`): 경제부 기자 문체 · AI 표지 14종(`M-01~M-14`) & 시니어 확대 뷰어 (`V-NL-M2-01~02`)

#### 1) 세부 원자 작업 및 모듈 경계
* **`M2.1` `lexicon.json` 기반 문체·은유 오라클 통합 (`src/domain/magazine/editorial-copy-contract.ts`)**:
  * `PLAYBOOK_BANNED_METAPHORS` 23종(`훈풍`, `빨간불`, `청신호`, `먹구름`, `한파`, `봄바람`, `큰손`, `뭉칫돈`, `막차`, `골든타임`, `껑충`, `무려`, `쏠쏠`, `알짜`, `로또`, `바닥을 쳤`, `꼭지`, `기지개`, `날개`, `직격탄`, `찬물`, `숨통`, `온기`) 및 `PLAYBOOK_CAUTION_WORDS` 12종(`급증`, `급감`, `호재`, `악재`, `회복`, `침체` 등 — 무수치 단독 사용 시 경고)을 상수화합니다.
  * 한국어 AI 문장 표지 14종(`M-01` 번역투 조사 ~ `M-14` 진행형 남용) 정규식을 **`R1-NL-COPY-09` (`ai_style_markers`)** 규칙으로 추가하고, 문장당 수치 ≥3개 경고(`V-20`) 및 변화율 비교 기준(`전달보다`, `전 분기보다`, `1년 전보다`) 누락 검사를 **`R1-NL-COPY-10` (`numeric_basis_and_density`)**으로 추가합니다.
  * `STANDARD_CRE_GLOSS_RULES` 및 `READER_GLOSSARY_RULES`에 `RTI`(`임대업 이자상환비율(RTI)` / `simple`: `임대료로 이자를 감당하는 정도`), `DSR`, `PM/FM`, `렌트프리`(`무상임대 기간`), `Share Deal`(`법인 지분 매매`), `전월 대비→전달보다`, `차주→대출받은 사람`, `금번→이번` 등을 보강합니다.
  * `src/domain/magazine/news-channels.ts` 내 `CURATED_CHANNEL_POOL`의 `"껑충"`, `"알짜"` 표현을 담백한 사실 문장으로 정제합니다.
* **`M2.2` 본문 자연 존댓말 정본 vs 모바일·카드 파생 단문 분리 (`src/domain/magazine/issue-clustering.ts`, `edition-content.schema.ts`)**:
  * `axiosUnitIssueSchema`에 `canonicalBody?: string` (조건·분모·비교기간이 온전한 3~6문장 존댓말 정본)과 `mobileCardBrief?: string` (카드·미리보기용 파생 요약)을 분리 지원합니다(하위 호환을 위해 `brief`도 유지).
  * 본문 정본에는 어절 절삭(`compressKoreanTitle`류의 강제 자르기)을 적용하지 않아 *"잔금일까지의 이자를 포함한 양수총액"* 같은 핵심 단서가 손실되지 않게 보장합니다(`01 §5`).
* **`M2.3` 시니어 원터치 `[글자 크게 보기 +]` 클라이언트 섬 & 이메일 타이포 상향**:
  * **신규 파일**: `src/components/magazine/ReaderFontScaleToggle.tsx` (`'use client'`, **`@/domain/...` import 금지 준수!**).
    * 상태: `'base' (16px) | 'large' (18px, 행간 1.55) | 'xlarge' (20px, 행간 1.6)` 3단계 순환 버튼(`최소 높이 48px`, `localStorage` 키 `cre_mag_font_scale` 영속화, 뷰어 컨테이너 루트 CSS 커스텀 프로퍼티 `--reader-font-size` / `--reader-line-height` 제어).
    * `src/app/(magazine)/magazine/[brokerId]/[date]/magazine-view.tsx` 상단 헤더 바로 아래에 장착하여 Server Component 본문 구조는 100% 유지하면서 독자가 터치 1회로 글자를 키울 수 있게 합니다.
  * **`src/domain/magazine/email-template.tsx` 가독성 상향**:
    * 주요 뉴스 제목 `15px → 18px Bold (#111111)`, 뉴스 요약 `14px #475569 → 16px #111111 (line-height: 1.65)`, 섹션 헤더 `18px → 20px Bold`.
    * 주요 전환 CTA 버튼(`매거진 전체 보기`, `전화 상담`) 패딩 및 `min-height: 56px`, `font-size: 17px Bold` 적용(`T14`).

#### 2) 검증 명령
```powershell
npx vitest run src/tests/unit/magazine/viewer-e3-structure.test.ts src/tests/golden/playbook-lexicon-and-rewrites.test.ts
```

---

### WP-M3 (`Phase 1.5`): 2026 5대 규제·판례 코드 환산기(`conversions[]`) · 회차 채번 · 수신거부 주기하향 (`V-NL-M3-01~02`)

#### 1) 세부 원자 작업 및 데이터 계약
* **`M3.1` 2026 5대 실무 변수 계산기 & 원(KRW) 정수 가격대 필터 (`src/components/magazine/cre-financing-tax-sim.ts`, `RoiCalculator.tsx`)**:
  * **번들 격리 준수**: 정본 코드를 `src/components/magazine/cre-financing-tax-sim.ts`에 작성하고 `src/domain/magazine/cre-financing-tax-sim.ts`에서 `re-export`합니다.
  * 확장 입력 및 산출:
    1. `isLandPermitZone?: boolean` (토지거래허가구역 지정 시 비주택 LTV 상한 `70% → 40%` 자동 제한) + `deductDepositFromLoan?: boolean` (임대보증금 차감 반영 실승인 한도 및 **실제 필요 자기자본 원화** 계산).
    2. `residentialAreaRatioPct?: number` (주택 혼합 복합빌딩 법인 매수 시 주택 안분 가액에 지방세법 §13의2 **법인 주택 중과 `12~13.4%`** 및 종부세 합산 경보 산출).
    3. `officialLandValueTotalWon?: number` & `buildingDepreciatedValueWon?: number` 입력 시 **공시지가 대비 토지가격 배율(`≤2.0배` 안전권 배지)** 및 **추정 시가 - 기준시가 차액(`≥5억 원` 또는 `≥10%` 시 국세청 사후 감정평가 대상 경보)** 자동 판정.
    4. `rentFreeMonths?: number` 반영 **명목 vs 실질 임대수익률(Effective Cap Rate)** 비교.
  * **결정론적 코드 환산기(`computeEditorialConversion`)**:
    * `interest_delta` (`principalKrw * (deltaPp / 100) * years` — 예: `20억 × 0.07%p × 1년 = 140만 원`, `50억 × 0.25%p × 1년 = 1,250만 원`, `T08`), `cost_scale` (`baseCostKrw * (1 + pct / 100)`), `vacancy_rent_loss` (`monthlyRentKrw * vacantMonths`), `ltv_equity_delta` 4종 순수 함수 및 `formatExactKrw` (`10억 5,900만 원` 표기 + `"~라고 가정하면"` 전제 문자열 자동 생성, `V-19` 재검산 보장).
  * **원(KRW) 정수 가격대 판정기 (`classifyCreDealPriceBandKrw`, `T06`)**:
    * `< 3_000_000_000` → `'out'`, `3_000_000_000 .. 9_999_999_999` → `'b30_100'`(`low`), `10_000_000_000 .. 29_999_999_999` → `'b100_300'`(`mid`), `30_000_000_000 .. 50_000_000_000`(**500억 포함**) → `'b300_500'`(`high`), `> 50_000_000_000` → `'out'`, `null | undefined` → `'unknown'` (대출금·관광객 수 등 비매매 수치 대입 금지).
* **`M3.2` `src/domain/magazine/tax-rules-2026.ts` 법령·판례 정본 보강**:
  * 기존 5개 토픽 유지 + ① `inheritance-valuation`에 **2026.06 대법원 꼬마빌딩 국세청 사후 감정평가 적법 판결**(평가기간 밖 가격변동 없음 과세관청 입증 책임, 시가차이 5억/10% 선정 기준, 법정 평가기간 내 2개 감정기관 평균가 선제 신고 및 수수료 공제 최대 500만 원) 추가, ② 신규 토픽 `mixed-use-corp-acquisition`(**복합건물 법인 취득 시 주택분 12~13.4% 중과**, 지방세법 제13조의2), ③ 신규 토픽 `commercial-mgmt-fee-disclosure`(**2026.05 시행 상가건물 임대차보호법 제19조의2 관리비 내역 공개 의무** 및 리모델링 시 권리금 회수 보호 주의, 상임법 제10조의4) 추가.
* **`M3.3` `[자문 제N호]` 자동 채번 · 모바일 제목 게이지 · 수신거부 ‘주기 하향’ & 당일 중복 발송 차단**:
  * `NewsletterTitleStepPanel.tsx` & `email-template.tsx`: 중개사 누적 발행 호수 기반 `[자문 제N호]` 토글 및 `(광고)` 포함 스마트폰 수신함 첫 줄(28자) 핵심 수치 노출 신호등 제공.
  * `src/app/api/public/magazine/unsubscribe/route.ts`:
    * `GET` 확인 페이지에 완전 수신거부 버튼 위쪽으로 보조 폼 버튼 **`[메일이 너무 잦으신가요? 월 1회 핵심 요약본만 받기]`**(`name="action" value="downgrade_monthly"`) 추가.
    * `POST`에서 `action === 'downgrade_monthly'`일 때만 `email_suppressions`에 등록하지 않고 해당 구독자의 `interest_profile.preferredCadence = 'monthly'`로 갱신 + `activity_events`(`magazine_cadence_downgraded`) 기록 후 완료 안내 반환(**`action`이 없는 일반 폼 제출 및 RFC 8058 One-Click POST는 기존과 100% 동일하게 즉시 수신거부 처리!**).
  * `src/domain/magazine/send-gate.ts`: 동일 수신자에게 같은 KST 날짜(`todayKst`)에 다른 주기의 매거진이 이미 `sent` 상태이면 `ALREADY_SENT_TODAY`로 발송을 건너뛰어 하루 2통 발송을 원천 방지합니다(`R-CAD-05`). 또한 구독자의 `preferredCadence === 'monthly'`이면 `daily`/`weekly` 자동 배치 대상에서 제외합니다.

---

### WP-M4 (`Phase 2.0`): 사실 고정형 거래 온도 엔진 · 필수 소식 · 반대 근거 보장 (`V-NL-M4-01~02`)

#### 1) 신규 도메인 모듈: `src/domain/magazine/tone-signal-engine.ts` (클라이언트·서버 공용 순수 모듈)
* **`M4.1` 3축 분리 및 지표×방향 부호표 (`R-TON-02`)**:
  * **3축 명확 분리**: ① 중개인 희망 편집 관점(`editorialLens: 'positive' | 'neutral' | 'negative'`, 미선택 기본값 `'neutral'`), ② 수집 사실에서 계산된 객관적 신호 분포(`signalMix: { warm, cool, share, label: 'warm' | 'mixed' | 'cool' }`), ③ CRM 구독자 매수 온도(`buyerTemperature`).
  * **부호 산정 순수 함수 (`assignSignalTemp(indicator, direction, legalStage)`)**:
    * `deals | rent`: `up → warm`, `down → cool`
    * `vacancy | base_rate | loan_rate | construction_cost | confirmed_tax_burden`: **`up → cool`, `down → warm`** (기존 단어 정규식이 `"금리 인상 폭 확대"`를 긍정으로 오판하던 결함 완전 해결!)
    * `rule_change` (`legalStage !== 'effective' && legalStage !== 'promulgated'`): **`none`** (`R-TON-08`: 입법예고·상임위 단계 법안에 톤 부여 금지)
    * `development`: 절차 진전 → `warm`, 취소·지연·미확정 → `cool`
* **`M4.2` 필수 소식(`must_carry`) 락 & 반대 신호·부분집합 불변식 (`issue-clustering.ts` 개편)**:
  * `issue-clustering.ts`에서 반대 감성 기사에 `-20~-24점`을 주던 탈락형 패널티를 제거하고, 톤은 **동일 후보군 내 배치 순서(`select`, `place`)**에만 작동시킵니다.
  * **필수 소식(`must_carry: true`)**: 한국은행 기준금리 결정, 시행 확정된 대출·세법 규제는 어떤 톤에서도 1번 또는 2번 슬롯에 강제 고정합니다(`V-54`).
  * **반대 신호 및 부분집합 가드(`T05`, `V-53`, `V-55`)**: 긍정/부정 톤 선택 시 반대 부호 신호 1개 이상과 통계 대표값(전체 수치)을 첫 화면 요약 및 본문에 반드시 남기며, `subsetOf` 관계인 두 수치(예: 구 전체 20건 vs 역세권 8건)의 합산을 금지하고 미관측 지표(`state: 'unknown'`)에 대한 가격·문의량 추론을 차단합니다.
* **`M4.3` 간격(`gap`) 계산 · `tone.ack` 서명 게이트 · 범위 축소 대안 제목 제안**:
  * `gap = |num(intent) - num(signalMix.label)|` (`0 | 1 | 2`).
  * 희망 톤 방향의 신호가 풀에 **0개**이면 자동으로 `applied = 'neutral'`, `limited_by = 'no_warm_signal' | 'no_cool_signal'`로 안전 강등하고, 부분 범위에서만 증가 신호가 있을 때(예: 구 전체 감소·역세권만 증가) 스튜디오에 **범위를 좁힌 대안 제목**을 역제안합니다(`04:213`).
  * `gap === 2`이거나 매물 동봉 호수(`featuredDeals.length > 0`)에서 `applied === 'positive'`(`V-67`)인 경우, 발행 API가 `tone.ack = { by: userId, at: nowIso }` 확인 서명 유무를 검증합니다(`V-66`).

---

### WP-M5 (`Phase 2.0`): `C1~C8` 통합 사건 분류 · 법령 단계 · 3칸 Bottom-Up 생성 파이프라인 (`V-NL-M5-01~02`)

#### 1) 세부 원자 작업 및 스키마·프롬프트 계약
* **`M5.1` `C1~C8` 사건 분류기 및 모집단·법령단계 메타 (`src/domain/magazine/event-taxonomy-c1-c8.ts` 신규)**:
  * [`07` 전략서 §3 조견표](./07-chatgpt-repokit-and-4way-master-synthesis.md)의 **`C1`(`[시세·거래]`) ~ `C8`(`[세제·승계]`)** 8대 사건 코드(Claude 7분류와 1:1 호환 변환 함수 `mapEventCodeToPlaybookCategory` 포함) 및 `culture_lifestyle` 별도 보조 코너(`[쉬어가기]`, 온도·필수소식 판정 제외) 구현.
  * **모집단·분모 자동 배지**: R-ONE 상가 공실률에는 `(임대 가능 면적 기준)` 및 건물 규모(`일반상가` vs `소규모 상가(2층·330㎡ 이하)`), 오피스 공실률에는 `(한국부동산원 6층+ 일반빌딩)` vs `(글로벌 프라임 A급 한정)` 배지를 부착하고, 면적 공실률을 점포 개수로 환산하는 문장을 `quality-gate.ts`에서 하드 차단합니다(`T07`).
  * **법령·고시 단계(`legalStage`) 및 정정고시(`correctedNoticeDate`)**: `proposed | committee | passed | promulgated | effective` + 도시정비 단계(`promoter_committee_approved` 추진위 승인 ≠ `착공` 승격 차단) 및 발행일 대비 3일 경과 미시행 기사 재확인 경고(`V-24`).
* **`M5.2` `pb_advisory_6070` 3칸 구조(`what / meaning / check`) & Bottom-Up 생성기 (`src/ai/prompts/magazine-taskflow.ts`)**:
  * 스튜디오에 `editorialFormatPreset: 'axios_5card' | 'pb_advisory_6070'` 선택기를 추가합니다(기존 `axios_5card` 100% 보존).
  * `axiosUnitIssueSchema` 선택 확장 필드:
    ```ts
    primaryCategory: z.enum(['C1','C2','C3','C4','C5','C6','C7','C8']).optional(),
    infoNature: z.enum(['fact','rule_change','outlook','case']).optional(),
    legalStage: z.enum(['proposed','committee','passed','promulgated','effective']).optional(),
    what: z.string().max(400).optional(),     // 1칸: 무슨 일 (사실·비교기준만, 해석 금지)
    meaning: z.string().max(450).optional(),  // 2칸: 매수자에게는 (코드 계산 conversions[] 원화 대입 + 반대 근거)
    check: z.string().max(300).optional(),    // 3칸: 확인할 것 (은행·세무사·관청·수납표 확인 행동만, 권유 금지)
    claimFactIds: z.array(z.string()).max(20).optional(),
    originOrg: z.string().max(100).optional(),
    publishedAtYmd: z.string().max(20).optional(),
    ```
  * **Bottom-Up 생성 순서(`D-09`)**: TF8 스키마 및 프롬프트 출력 순서를 **`① 핵심 기사(items: what → meaning → check) 작성 → ② 요약 줄(leadLines: 핵심 기사 수와 1:1 일치) 축약 → ③ 이번 호 한 줄(verdict ≤45자) 합성 → ④ 1번 기사 기반 제목(subjectBody ≤28자) 생성`** 순으로 강제하고, `V-26`(제목·한 줄·요약 줄의 모든 수치가 본문 `what/meaning`에도 존재하는지)을 자동 검증합니다.
* **`M5.3` 국소 핀포인트 재시도(`W3-3`) & `0~N건` 유연 편성**:
  * 검증에서 특정 슬롯(예: `items[1].meaning`의 `M-02` 표지 위반)이 적발되면 통과한 나머지 기사는 고정한 채 해당 요소와 `golden/rewrites.jsonl`의 동일 규칙 예시 2~3쌍만 보내 국소 교정합니다.
  * 초안 추천 풀은 5칸을 유지하더라도 실제 발행 시에는 주기별 승인 기사(`일간 1건`, `주간 0~3건`, `월간 1~5건`)만 내보낼 수 있게 허용하며, 주간 승인 기사가 0건일 때 *"이번 주에는 매수 판단을 바꿀 확정 소식이 없었습니다"* + 다음 주 일정 템플릿을 지원합니다(`R-CAD-04`).

---

### WP-M6 (`Phase 2.5`): 월간 차트 무결성(`0건 vs 결측` · 표 병기 · 스냅샷) & 영업일 마감 달력 (`V-NL-M6-01~02`)

#### 1) 세부 원자 작업 및 데이터 계약
* **`M6.1` 월간 실거래 예산대별 자체 집계(`confirmed_zero vs 결측`) 및 한국은행 ECOS 계열 분리 (`monthly-stats-hydration.ts`, `bok-ecos-api.ts`)**:
  * **예산대별 계약 건수 프리셋 (`molit_priceband_counts`)**: 법정동 앞 5자리 + 계약연월 기준 `30억~100억 미만` / `100억~300억 미만` / `300억~500억 이하` 구간별 통건물 계약을 집계하며, `cancelledCount`(해제), `shareDealExcludedCount`(지분 제외), `holdCount`(식별 보류) 메타를 함께 반환합니다.
  * **`completenessStatus` 분리 (`T09`)**: 전체 페이지를 끝까지 정상 조회해 0건이 확인된 경우만 `'confirmed_zero'`로 `0건` 막대를 그리고, API 타임아웃·키 미설정·페이지 상한 도달(`page_limit_reached`) 상태는 `'missing'`으로 표기하여 결측 월을 `0건`으로 오인시키는 렌더링을 원천 금지합니다.
  * **한국은행 ECOS 금리 분리 (`T08`)**: `bok-ecos-api.ts`에서 `BECBLA02`는 `corporate_loan_rate`(`예금은행 기업대출 평균금리`)로, 신규 추가하는 `BECBLA01`은 원천 항목 메타(`StatisticItemList`) 대조 후 `total_new_loan_rate`(`예금은행 신규취급액 전체 대출평균`)로 엄격히 분리하며 두 코드를 교차 라벨링하면 검증기가 즉시 거부합니다. 또한 한 차트 내 `public_db` 계열과 `reference` 계열이 혼재할 때 계열별 `sourceMode`를 개별 표시합니다.
* **`M6.2` 차트 하단 동일 수치 HTML `<table>` 병기 · 방향 일치 게이트(`V-58`) · 발행 스냅샷 불변성(`T10`)**:
  * `MonthlyGlassStatCard.tsx` 및 `email-template.tsx`의 `monthlyChartsHtml`에서 차트 바로 아래에 **월별 수치 HTML `<table role="table">`**, `읽는 법`, **`주의: 최근 달은 실거래 신고 기한(계약 후 30일) 전이라 추후 건수가 늘어날 수 있습니다`(`R-CHT-14`)**, `자료 출처 및 집계 기준일(vintage)`을 이미지 밖 텍스트로 렌더링합니다(`R-CHT-08`, `R-CHT-10`).
  * 차트 제목(`~니다` 완결 문장, ≤40자)의 증감 동사(`올랐습니다/늘었습니다` vs `내렸습니다/줄었습니다`)가 강조 계열 마지막 두 관측치의 실제 차이와 반대이면 `V-58` 게이트가 차단합니다.
  * 발행 확정 시 차트 데이터와 `cutoffKst`·`snapshotId`를 `magazine_issues` 스냅샷에 고정하여 이후 달의 DB 재조회가 과거 발행호 수치를 몰래 바꾸지 못하게 보장합니다(`T10`).
* **`M6.3` 월간 톤 불변 ‘전체 분류 점검표(`MonthlyDashboard`)’ · 인쇄 CSS · 한국 영업일 마감 달력(`cutoffKst`)**:
  * 월간 전용 블록으로 `이달의 흐름`(2~3문장), **톤(`positive/neutral/negative`)과 무관하게 상태·수치가 100% 고정되는 전 분류 점검표(`부담 커짐 / 부담 줄어듦 / 엇갈림 / 지켜볼 것 / 변화 없음 / 소식 없음`, `R-TON-13`, `V-61`)**, `앞으로의 일정`(`confirmed | expected` 구분, 예상 일정에 `"예상"` 자동 표기 `V-32`)을 렌더링합니다.
  * `magazine-view.tsx`에 월간호 `@media print` 스타일(배경 순백, 인터랙티브 섬 숨김, 원문 링크 URL 텍스트 병기 `R-MON-07`)을 추가합니다.
  * **신규 순수 모듈 `src/domain/magazine/business-cutoff-calendar.ts` (`T16`)**: 대한민국 공휴일·주말을 반영한 영업일 마감 경계(`prevCutoffExclusiveKst < availableAt <= currentCutoffInclusiveKst`, 시각 불명 당일 자료 마감 전 소급 추정 금지) 계산기 및 스튜디오 **투트랙 발송 예약 프리셋**(① 정례 자산관리 VIP: 월·화 08:30 / ② 주말 현장 답사 체크리스트: 금요일 09:00·목요일 18:00 마감)을 제공합니다.

---

### WP-M7 (`Phase 2.5`): 4대 매수 목적 서류 회신 · 2-Tier 케이스 스왑 · 1p 진단 PDF · 유효 회신율 CRM (`V-NL-M7-01~02`)

#### 1) 세부 원자 작업 및 데이터·UI 계약
* **`M7.1` 구독자 `2-Tier 예산·주체 × 4대 매수 목적` 프로필 확장 및 3번 슬롯·회신 문구 맞춤화**:
  * **무중단 스키마 확장 (`src/domain/magazine/subscriber-profile.ts`)**: 기존 `magazine_subscribers.interest_profile` JSONB 내부에 선택 필드로 추가하여 테이블 마이그레이션 장애 위험 없이 기존 전 구독자와 100% 호환합니다:
    ```ts
    export type BudgetEntityTier = 'tier1_individual_30_100' | 'tier2_corp_100_500';
    export type BuyerPurposeKind = 'rental_income' | 'self_use' | 'value_add' | 'family_hold';
    export type BuyerJourneyStage = 'exploring' | 'reviewing' | 'contracting' | 'holding';
    ```
  * `SubscribeCard.tsx`: 구독 신청 시 선택형 칩(건너뛰기 가능)으로 **예산대(`30~100억 개인` / `100~500억 법인·사옥`)**와 **매수 목적(`임대수익 / 사옥·의원 실사용 / 리모델링·밸류애드 / 가족 장기보유`)**을 수집합니다.
  * `personalized-insert.ts` & `send-batch.ts`: 세그먼트 캐시 키(`O(unique segments <= 8)`, 6시간 TTL)에 `budgetEntityTier`와 `buyerPurpose`를 반영하여 ① `Tier 1`에는 `simple` 순한글 모드 + 30~100억 근생 실전 사례를, `Tier 2`에는 `standard` 한글 병기 모드 + 100~500억 법인·사옥 사례를 조합하고, ② 레터 말미에 매수 목적별 **단일 확인 서류 회신 프롬프트**(`층별 월세 수납표` / `인도 가능일 현황` / `공사 범위별 견적표` / `지분·관리 약정 기준`) 및 비압박형 **`[검토 지번 1:1 비공개 세무·적정시세 약식 진단 신청]`** 버튼을 배치합니다(`DealInquirySheet.tsx`).
* **`M7.2` VIP 누적 열람 승격 · ‘1페이지 인쇄용 지번·세무 약식 진단 브리프’ · 고유 회신율(`T18`) 대시보드**:
  * `src/domain/magazine/buyer-temperature.ts`: 단기 30일 점수 외에 `cumulativeOpens >= 10` 또는 `calc_simulate` + 서류 회신 조합 감지 시 **`🏛️ VIP 핵심 자문 대상`** 플래그를 부여합니다.
  * **신규 컴포넌트 `src/components/broker/studio/VipDiagnosticBriefPrintModal.tsx`**: VIP 고객이 문의한 지번 또는 클릭한 세무·여신 시뮬레이션 결과를 당사 `cre-financing-tax-sim.ts`·`tax-rules-2026.ts`와 결합해 **시니어 친화 큰 글씨(14~16pt) A4 1페이지 인쇄/PDF 저장용 비공개 약식 진단서**로 즉시 출력할 수 있도록 `CallBriefingModal.tsx` 및 인박스에 연결합니다.
  * **고유 수신자 기준 유효 회신율 계산기 (`computeMeaningfulReplyMetrics`, `T18`) & 오프라인 문의 카운터**:
    * `NewsletterHistoryStepPanel.tsx`에 단순 오픈율(Apple MPP 착시 주의 배지 병기)과 분리된 **`유효 회신율 = count(distinct meaningfulReplierId) / count(distinct deliveredRecipientId)`** 지표를 표시하고, 시니어 고객의 전화·카톡 답장 건수를 중개사가 호별로 1클릭(`+1`) 기록할 수 있는 경량 입력기를 제공합니다(선택 마이그레이션 `supabase/migrations/20261206000002_magazine_edition_reply_metrics.sql`: `magazine_editions`에 `offline_inquiry_count int default 0` 추가, 미적용 DB에서는 `content.metrics` JSON 폴백).

---

## §5. 5대 전달 표면 교차 정합성 계약 (Multi-Surface Invariants vs Intentional Deltas)

`contract-plan` 지침에 따라 동일 에디션을 5개 표면에서 관찰할 때 **반드시 일치해야 하는 값**과 **의도적으로 달라야 맞는 값**을 사전 고정합니다.

| 검증 항목 | ① 스튜디오 미리보기 | ② 공개 웹 뷰어 (`/magazine/...`) | ③ 이메일 HTML/Text | ④ 카카오 알림톡/공유팩 | ⑤ 월간 인쇄 뷰 / 1p 진단 PDF |
|:--|:--|:--|:--|:--|:--|
| **핵심 수치 · 단위 · 비교 기간 · 반대 사실** | 승인 정본과 100% 일치 | 승인 정본과 100% 일치 | 승인 정본과 100% 일치 | 요약 시에도 방향·단위·지역 왜곡 0건 (`T14`) | 승인 정본과 100% 일치 |
| **상세 지번 마스킹 (`123-45` → `○○동 인근`)** | 마스킹 적용 | 마스킹 적용 | 마스킹 적용 | 마스킹 적용 | *중개사 대면 전달용 비공개 1p 진단서에만 중개사 입력 지번 표시 가능(공개 URL 없음)* |
| **내부 권리 메모 · `claimMap` · 검수자 ID** | **표시됨 (편집·검수용)** | **완전 제거 (`0건`, `T13`)** | **완전 제거 (`0건`)** | **완전 제거 (`0건`)** | **완전 제거 (`0건`)** |
| **구독자 맞춤 인서트 & 목적별 회신 문구** | 세그먼트 프리뷰 토글로 확인 | **`?sid=` 서명 검증 시에만 노출** (익명 접근 시 비노출) | 수신자 세그먼트별 노출 | 호칭 프리셋(`대표님/원장님/회장님`) 반영 | 고객 맞춤 출력 |
| **`(광고)` 접두어 · 수신거부 링크** | 발송 탭에서 실시간 표시 | 웹 아카이브 본문에는 미부착 (하단 5대 법정 표기만 노출) | **제목 맨 앞 `(광고)` + 원클릭/주기하향 링크 필수** | **광고 채널 발송 시 `(광고)` + 수신거부 필수** (DOI 확인 알림톡만 제외) | 해당 없음 (비광고 자문 리포트 면책 문구 표기) |
| **차트 렌더링** | 인터랙티브 카드 + 하단 표 | 인터랙티브 카드 + 하단 HTML 표 + `alt` | 이미지 차단 대비 **하단 HTML 표 + 비교 문장 필수** | 핵심 수치 1줄 텍스트 요약 + 웹 링크 | 고대비 정적 차트 + 표 + 원문 URL 텍스트 노출 (`R-MON-07`) |

---

## §6. 골든 데이터셋 이식 및 5단계 릴리즈 검증 게이트 (`golden-run` Protocol)

### 6.1 외부 레포 픽스처 → Vitest 자동화 스위트 직결 매핑
1. `src/tests/golden/playbook-lexicon-and-rewrites.test.ts` *(신규)*:
   * [`golden/lexicon.json`](../cre-dealcard-newsletter-playbook-v0.5/newsletter-playbook/golden/lexicon.json), [`golden/rewrites.jsonl`](../cre-dealcard-newsletter-playbook-v0.5/newsletter-playbook/golden/rewrites.jsonl)(34쌍), [`golden/counterexamples.jsonl`](../cre-dealcard-newsletter-playbook-v0.5/newsletter-playbook/golden/counterexamples.jsonl)(16건)을 직접 로드하여 `M-01~M-14` 탐지율 100%, 교정문 오탐 0건, 반례 차단율 100% 검증.
2. `src/tests/golden/playbook-tone-and-issues.test.ts` *(신규)*:
   * [`golden/issues.json`](../cre-dealcard-newsletter-playbook-v0.5/newsletter-playbook/golden/issues.json)(12개 호) 및 [`golden/items.jsonl`](../cre-dealcard-newsletter-playbook-v0.5/newsletter-playbook/golden/items.jsonl)(21개 항목)으로 신호 부호(`R-TON-02`), 필수 소식 고정(`V-54`), 반대 신호 포함(`V-53`), 3톤 온도 점수 순서(`V-59`: `positive > neutral > negative`), 월간 점검표·차트 톤 불변성(`V-61`) 검증.
3. `src/tests/golden/repokit-acceptance-t01-t18.test.ts` *(신규)*:
   * [`fixtures/editorial-acceptance.json`](../CRE_DealCard_Newsletter_Upgrade_Repo_Kit_KO/docs/newsletter-upgrade/fixtures/editorial-acceptance.json)의 **`T01~T18`** 및 [`fixtures/editorial-factpack.json`](../CRE_DealCard_Newsletter_Upgrade_Repo_Kit_KO/docs/newsletter-upgrade/fixtures/editorial-factpack.json)(`A1~A5`, `GAON`) 전 시나리오를 자동 단언으로 연결.

### 6.2 매 Wave 완료 및 최종 출하 5단계 검증 게이트
모든 Wave 병합 전 아래 5단계를 순서대로 통과해야 `PASS`로 판정합니다.

```powershell
# Gate 1: TypeScript 전역 타입 무결성 (에러 0건)
npx tsc --noEmit

# Gate 2: 번들 격리 · 스튜디오 라인 예산 · 기존 회귀 잠금 스위트
npx vitest run src/tests/unit/magazine/viewer-e3-structure.test.ts src/tests/unit/magazine/ux60-broker-editor.test.ts src/tests/unit/magazine/unsubscribe-route.test.ts src/tests/security/newsletter-statutory-queue.test.ts

# Gate 3: 신규 4자 통합 골든 오라클 스위트 (Playbook v0.5 + Repo Kit T01~T18 + 기존 Craft Oracle)
npx vitest run src/tests/golden/newsletter-editorial-craft-oracle.test.ts src/tests/golden/playbook-lexicon-and-rewrites.test.ts src/tests/golden/playbook-tone-and-issues.test.ts src/tests/golden/repokit-acceptance-t01-t18.test.ts

# Gate 4: 스튜디오 · 뷰어 · 월간 차트 워크스페이스 통합 스위트
npx vitest run src/tests/workspace/phase0-phase1-studio-viewer.test.tsx src/tests/workspace/newsletter-monthly-charts-and-cadence-audit.test.tsx src/tests/workspace/newsletter-70s-buyer-overhaul.test.tsx

# Gate 5: Next.js 프로덕션 빌드 및 런타임 센티넬 확인
npm run build
```

---

## §7. 롤백 및 단계적 안전 개통 전략 (Fail-Safe Rollout)

1. **스키마 무중단 원칙**: 모든 신규 에디션·구독자 필드는 기존 `EditionContentV1` 및 `interest_profile` JSONB의 **선택(optional) 필드**로 추가되며, 유일한 SQL 마이그레이션(`offline_inquiry_count`)도 `IF NOT EXISTS` + 코드 측 JSON 폴백을 갖춰 DB 마이그레이션 전후 어느 시점에도 서비스 중단이 발생하지 않습니다(`T17`).
2. **기능 플래그 및 프리셋 공존**:
   * 에디토리얼 포맷(`axios_5card` vs `pb_advisory_6070`)과 월간 차트 프리셋(기존 6종 vs 신설 예산대·전체대출 조합)은 공존하므로, 특정 중개사 테넌트에서 이전 스타일을 선호할 경우 데이터 손실 없이 즉시 전환됩니다.
   * 단, **권원 미확인 자산·`KOGL-4`·`synthetic` 훈련 데이터의 실발송 하드 차단(`WP-M1`)**은 롤백 토글과 무관하게 상시 강제하여 법적 사고를 원천 봉쇄합니다(`07-delivery-and-acceptance.md:17`).
3. **실발송 게이트 유지**: 본 마스터 로드맵 전체 개발 완료 후에도 `MAGAZINE_SEND_ENABLED`는 운영자의 `S-0 ~ S-5` 카나리 승인 전까지 기본 `false`(Fail-Closed)를 유지합니다.
