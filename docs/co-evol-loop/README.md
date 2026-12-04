# 크리딜(CRE DealCard) 최소 HITL 공진화 루프 v2 가이드 세트

본 폴더(`docs/co-evol-loop/`)는 크리딜의 **베타 텔레메트리 × 10종 파라메트릭 페르소나(`PPGT-Loop`) × 3분류 근본원인 게이트 × `/value-spec` 5단 스킬 체인**이 결합된 **최소 휴먼 피드백 기반 공진화 루프(Minimum-HITL Co-Evolution Loop v2)**의 공식 문서 세트입니다.

---

## 1. 세 줄로 읽는 핵심 설계 사상

1. **희소한 인간 피드백(3~5명 × 5분)은 ‘설문 수집’이 아니라 ‘페르소나 보정’에 쓴다.**
   - 참가자에게 긴 설문지를 주지 않고, 무힌트 과업 중 펼쳐 본 접기식 도움말과 빨간펜 교정 흔적을 비식별 정형 신호로 받아 합성 페르소나의 낙관 편향(맹점)을 교정합니다.
2. **결손 우선순위는 `p-score.json` 정본이 정하고, 사람은 예외(Tier 1 · Tier 2)만 승인한다.**
   - 비공통 파일의 명확한 구현 결함(Tier 0)은 PR 초안까지만 자동 준비하고, 표현·어조 선택(Tier 1, 회차당 최대 3건)은 1탭으로 결정하며, 미정의 정책·공통 코어 파급(Tier 2 `SPEC_DEFICIT`)은 **자동 스펙 생성을 금지**하고 마스터 기획자의 설계 결정을 기다립니다.
3. **한 번 고친 마찰은 ‘LLM 무호출 결정론 프로브 + 양·음성 샘플 쌍’으로 굳혀 두 번 묻지 않는다.**
   - 수정된 결함은 시드 고정 LLM이 아니라 순수 규칙(`R1_STATIC_35_RULES`)과 양성(`PC-UX`)·음성(`NC-UX`) 대칭 샘플로 영구 박제되어, 코드가 바뀌어도 같은 사용자 마찰을 비용 \$0로 즉시 잡아냅니다.

---

## 2. 문서 구성 및 독자별 추천 읽기 순서

| 순서 | 문서 파일 | 핵심 주제 | 주요 독자 |
|:---:|:---|:---|:---|
| **01** | [01-mental-model.md](./01-mental-model.md) | **정신 모델 (Mental Model)**<br>왜 수동 체크리스트와 무통제 자동 에이전트가 모두 실패하는지, 인지과학·소표본 통계·반(反)굿하트 원칙을 쉽게 설명 | 전 구성원 (기획자 · 마스터 · 개발자) |
| **02** | [02-architecture.md](./02-architecture.md) | **시스템 아키텍처 (Architecture)**<br>동의 경계, 이중 저장소, `p-score.json` 정본, PPGT 평가기, 3분류 게이트, 권한 경계 및 불변 보안 봉투 구조 | 아키텍트 · 백엔드/프론트엔드 개발자 |
| **03** | [03-workflow.md](./03-workflow.md) | **종단 간 워크플로우 (Workflow)**<br>`[0] 수집 → [1] 비모수 보정 → [1.5] 3분류 게이트 → [2~5] 5단 스킬 체인 → PR 초안 → 사람 머지` 전 과정과 상태 전이도 | 기획자 · 검수 진행자 · AI 에이전트 |
| **04** | [04-functional-spec.md](./04-functional-spec.md) | **기능·수식·API 명세 (Functional Spec)**<br>`P-Score` 공식, 파레토 `goldenHoldTolerance`, API 입출력·에러코드, 35개 결정론 규칙 카탈로그, 12대 불변식 대조표 | 개발자 · QA 엔지니어 · AI 에이전트 |
| **05** | [05-user-guide.md](./05-user-guide.md) | **역할별 사용자 가이드 (User Guide)**<br>중개사 참가자·기획자(`tester`)·총괄 마스터(`master`)·개발자별 화면 조작법, CLI 명령어, 트러블슈팅 FAQ | 현업 운영진 · 베타 진행자 · 개발자 |

---

## 3. 코드베이스 정본(SSOT) 빠른 연결

- **가중치·거버넌스 정본 JSON**: [`credeal/ssot/p-score.json`](../../credeal/ssot/p-score.json)
- **정본 로더 & 파레토·파급 검증기**: [`src/lib/qa/p-score-ssot.ts`](../../src/lib/qa/p-score-ssot.ts)
- **공진화 루프 v2 코어 엔진**: [`src/lib/qa/self-evolving-loop.ts`](../../src/lib/qa/self-evolving-loop.ts)
- **10종 페르소나 & 35개 결정론 규칙**: [`src/lib/qa/broker-ux-ppgt-loop.ts`](../../src/lib/qa/broker-ux-ppgt-loop.ts)
- **결정론 프로브 기준서**: [`docs/qa/R1_DETERMINISTIC_PROBE_SPEC.md`](../qa/R1_DETERMINISTIC_PROBE_SPEC.md)
- **워크벤치·감사 API 라우트**: [`src/app/api/public/qa-workbench/route.ts`](../../src/app/api/public/qa-workbench/route.ts)
- **웹 3계층 승인 보드 UI**: [`src/app/testguide/_components/SelfEvolvingHitlPanel.tsx`](../../src/app/testguide/_components/SelfEvolvingHitlPanel.tsx)
- **CLI 오케스트레이터**: [`scripts/qa/run-self-evolving-loop.ts`](../../scripts/qa/run-self-evolving-loop.ts)
- **v2 12대 불변식 회귀 스위트**: [`src/tests/qa/self-evolving-loop.test.tsx`](../../src/tests/qa/self-evolving-loop.test.tsx)

---

## 4. 30초 빠른 실행 요약

```powershell
# 1. 외부 API·DB 비용 $0 로컬 시드 기반 드라이런 및 브리프 생성
npm run loop:evolve:dry

# 2. 실측 Supabase activity_events 병합 실행 (artifacts/qa/self-evolving/ 출력)
npm run loop:evolve

# 3. 공진화 루프 v2 12대 불변식 단위 검증
npx vitest run src/tests/qa/self-evolving-loop.test.tsx
```
