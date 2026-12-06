# 크리딜(CRE DealCard) 최소 HITL 공진화 루프 v2.1 가이드 세트

본 폴더(`docs/co-evol-loop/`)는 크리딜의 **동의 기반 정형 텔레메트리 × 실운영 마찰 어댑터 × 10종 파라메트릭 페르소나(`PPGT-Loop`) × Single-SSOT 산출물(PPTX·Vector PDF) 정합 검증 × 3분류 근본원인 게이트 × `/value-spec` 5단 스킬 체인**이 결합된 **최소 휴먼 피드백 기반 공진화 루프(Minimum-HITL Co-Evolution Loop v2.1)**의 공식 문서 세트입니다.

---

## 1. 네 줄로 읽는 핵심 설계 사상 (v2.1)

1. **희소한 인간 피드백(3~5명 × 5분)은 ‘설문 수집’이 아니라 ‘페르소나와 센서의 영점 보정’에 쓴다.**
   - 긴 설문지 대신 무힌트 과업 중 펼쳐 본 접기식 도움말, 빨간펜 교정, 그리고 실운영 비자발적 마찰 신호(`im_upserted` 과잉 폭주·`ERR-XXXX` 런타임 예외)를 비식별 정형 신호로 흡수해 합성 페르소나의 ‘정적 1프레임 낙관 편향’을 교정합니다.
2. **결손 우선순위는 `p-score.json` 정본이 정하고, 사람은 예외(Tier 1 · Tier 2)만 승인한다.**
   - 비공통 리프 파일의 명확한 구현 결함(Tier 0)은 PR 초안까지만 자동 준비하고, 표현·어조 선택(Tier 1, 회차당 최대 3건)은 1탭으로 결정하며, 미정의 정책·공통 코어 파급(Tier 2 `SPEC_DEFICIT`)은 **자동 스펙 생성을 금지**하고 마스터 기획자의 설계 결정을 기다립니다.
3. **웹 화면뿐 아니라 고객이 실제로 받아 보는 산출물(PPTX · Vector PDF · 카톡 인앱 뷰어)까지 단일 SSOT로 검증한다.**
   - 웹 DOM 초기 로드만 보던 한계를 넘어 **시간·상호작용축(스크롤 헤더 비겹침 · 56KB `keepalive` 방어 · 포커스 동기화 쓰로틀 · `#ch2` 해시 동기화)** 과 **전달 산출물축(`PreparedSlideDeck` 단일 SSOT 기반 PPTX ↔ 6에디션 Vector PDF 1:1 정합)** 을 함께 채점합니다.
4. **한 번 고친 마찰은 ‘LLM 무호출 결정론 프로브(35 + 6 규칙) + 양·음성 샘플 쌍’으로 굳혀 두 번 묻지 않는다.**
   - 수정된 결함은 시드 고정 LLM이 아니라 순수 규칙(`R1_STATIC_35_RULES` + `R1_V21_DYNAMIC_AND_ARTIFACT_RULES`)과 양성(`PC-UX`)·음성(`NC-UX`) 대칭 샘플 및 단위 면역 테스트로 영구 박제되어, 코드가 바뀌어도 같은 마찰을 비용 \$0로 즉시 차단합니다.

---

## 2. 버전 진화 요약 (`v1 → v2 → v2.1`)

| 판본 | 핵심 전환점 | 해결한 구조적 한계 |
|:---:|:---|:---|
| **v1** | 10종 파라메트릭 페르소나(`PPGT`) + 무설문 도움말 비콘 + `/value-spec` 체인 연결 | 수동 QA 체크리스트 피로 해소 및 `P-Score` 기반 정량 우선순위화 도입 |
| **v2** | 12대 피어 리뷰 전량 반영 (`p-score.json` 분리, $N<20$ 모수 잠금, 3분류 게이트, `SPEC_DEFICIT` 동결, 35규칙·양음성 쌍, Zero-Content 동의제) | 소표본 과적합, 공통 코어 연쇄 회귀, 미정의 정책 억지 코딩, 자유 입력 수집 위험 원천 차단 |
| **v2.1** | **`261204` 현업 감사 실증 반영**: 동적 상호작용·산출물 6대 센서(`R1-DYN/ART`), 실운영 마찰 어댑터(`BURST-IM` · `ERR-*`), CSS Color 4(`oklch`) 명도비 파서, Single-SSOT Vector PDF 정합 통합 | 정적 1프레임 `5.00` 착시 제거, `37px` 터치 타깃(`P-Score 17.46`) 실브라우저 자동 적발·수선, PPTX↔PDF 이원화(Split-Brain) 종식 |

---

## 3. 문서 구성 및 독자별 추천 읽기 순서

| 순서 | 문서 파일 | 핵심 주제 | 주요 독자 |
|:---:|:---|:---|:---|
| **01** | [01-mental-model.md](./01-mental-model.md) | **정신 모델 (Mental Model)**<br>수동 QA와 무통제 자율 AI가 실패하는 이유, ‘정적 1프레임 맹점’ 교훈, 6대 인지·통계·거버넌스 원칙과 `261204` 실전 자가 진화 사례 | 전 구성원 (기획자 · 마스터 · 개발자) |
| **02** | [02-architecture.md](./02-architecture.md) | **시스템 아키텍처 (Architecture)**<br>동의 경계 + 실운영 로그 어댑터, `p-score.json` 정본, 동적 DOM/산출물 평가기, Single-SSOT Vector PDF 연동, RBAC 및 반(反)굿하트 보안 봉투 | 아키텍트 · 백엔드/프론트엔드 개발자 |
| **03** | [03-workflow.md](./03-workflow.md) | **종단 간 워크플로우 (Workflow)**<br>`[0] 다중 신호 수집 → [0.5] 실브라우저 PPGT → [1] 비모수·홀드아웃 감시 → [1.5] 3분류 게이트 → [2~5] 5단 스킬 체인` 전 과정과 서킷브레이커 복구 루프 | 기획자 · 검수 진행자 · AI 에이전트 |
| **04** | [04-functional-spec.md](./04-functional-spec.md) | **기능·수식·API 명세 (Functional Spec)**<br>`P-Score` 공식, 파레토 `goldenHoldTolerance`, `OperationalFrictionSummary` 스키마, `35 + 6 = 41` 결정론 규칙 및 면역 테스트 대조표 | 개발자 · QA 엔지니어 · AI 에이전트 |
| **05** | [05-user-guide.md](./05-user-guide.md) | **역할별 사용자 가이드 (User Guide)**<br>중개사 참가자·기획자(`tester`)·총괄 마스터(`master`)·개발자별 화면 조작법, `ppgt:ux → loop:evolve` 실행 순서, 트러블슈팅 FAQ | 현업 운영진 · 베타 진행자 · 개발자 |
| **06** | [06-frontier-llm-council.md](./06-frontier-llm-council.md) | **3대 프론티어 웹앱 공진화 가이드 (`v2.3`)**<br>Claude · ChatGPT · Gemini 교차 비평 합의(`CC-01~07`), 가상 픽스처 반출 게이트, `/qa-council` 보드, Stage 3 메타 보정 및 `$0` 면역 스텁 | 마스터 · 기획자 · QA 아키텍트 |

---

## 4. 코드베이스 정본(SSOT) 빠른 연결

- **가중치·거버넌스 정본 JSON**: [`credeal/ssot/p-score.json`](../../credeal/ssot/p-score.json)
- **정본 로더 & 파레토·파급 검증기**: [`src/lib/qa/p-score-ssot.ts`](../../src/lib/qa/p-score-ssot.ts)
- **공진화 루프 v2.1 코어 엔진 (실운영 마찰 어댑터 포함)**: [`src/lib/qa/self-evolving-loop.ts`](../../src/lib/qa/self-evolving-loop.ts)
- **10종 페르소나 & `35 + 6` 결정론 규칙 카탈로그**: [`src/lib/qa/broker-ux-ppgt-loop.ts`](../../src/lib/qa/broker-ux-ppgt-loop.ts)
- **실브라우저 10페르소나 동적 DOM·스크롤·`oklch` 러너**: [`scripts/qa/run-broker-ux-ppgt.ts`](../../scripts/qa/run-broker-ux-ppgt.ts)
- **공진화 루프 CLI 오케스트레이터**: [`scripts/qa/run-self-evolving-loop.ts`](../../scripts/qa/run-self-evolving-loop.ts)
- **Single-SSOT IM 입력 해석기 & Vector PDF 엔진**: [`src/lib/im-lite/resolve-im-pptx-input.ts`](../../src/lib/im-lite/resolve-im-pptx-input.ts), [`src/domain/building/mobile-im/pdf/basic-im-vector-html.ts`](../../src/domain/building/mobile-im/pdf/basic-im-vector-html.ts), [`src/lib/pdf/chromium-pdf-renderer.ts`](../../src/lib/pdf/chromium-pdf-renderer.ts)
- **결정론 프로브 기준서**: [`docs/qa/R1_DETERMINISTIC_PROBE_SPEC.md`](../qa/R1_DETERMINISTIC_PROBE_SPEC.md)
- **워크벤치·감사 API 라우트 & 웹 3계층 승인 보드**: [`src/app/api/public/qa-workbench/route.ts`](../../src/app/api/public/qa-workbench/route.ts), [`src/app/testguide/_components/SelfEvolvingHitlPanel.tsx`](../../src/app/testguide/_components/SelfEvolvingHitlPanel.tsx)
- **불변식 & 실전 감사 면역 회귀 스위트**: [`src/tests/qa/self-evolving-loop.test.tsx`](../../src/tests/qa/self-evolving-loop.test.tsx), [`src/tests/unit/audit-261204-immunity.test.ts`](../../src/tests/unit/audit-261204-immunity.test.ts)

---

## 5. 60초 표준 가동 요약

```powershell
# 1. 외부 API·DB 비용 $0 로컬 시드 기반 드라이런 및 브리프 생성
npm run loop:evolve:dry

# 2. 프로덕션 빌드 후 10대 페르소나 실브라우저 R1+R2 동적 측정 (artifacts/qa/ppgt-broker-ux/ 갱신)
npm run build
npm run ppgt:ux

# 3. 실측 PPGT 성적표 + Supabase activity_events(베타 신호 & 운영 이상 징후) 통합 합성
npm run loop:evolve -- --cohort all

# 4. 공진화 루프 v2.1 불변식 및 261204 감사 면역 스위트 검증
npx vitest run src/tests/qa/self-evolving-loop.test.tsx src/tests/unit/audit-261204-immunity.test.ts
```
