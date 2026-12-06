---
document_id: CRE-COEVOL-006
title: "06. 3대 프론티어 웹앱(Claude · ChatGPT · Gemini) Feed-In 공진화 가이드"
version: 1.0.0
status: active
owner: master
last_updated: 2026-12-06
---

# 06. 3대 프론티어 웹앱 Feed-In 기반 CRE 공진화 루프

유료 외부 API 호출 없이(`Zero-API · $0`), **Claude · ChatGPT · Gemini 3사 공식 웹앱**에서 수행한 멀티모달 교차 비평 결과를 `/qa-council` 또는 CLI로 투입(Feed-In)하여 기존 공진화 루프(`self-evolving-loop.ts` 8번째 어댑터)와 결합하는 3단계 표준 절차입니다.

---

## 1. CRE 7대 안전 불변식 (`CC-01` ~ `CC-07`)

1. **`CC-01` 구현자–심사자 투표 배제**: 이번 수정 패치를 작성한 모델(`none | claude | chatgpt | gemini`)은 `builder_advisory`로만 기록하고 정족수 투표권에서 배제합니다(2사 참여 시 `2/2`, 3사 참여 시 `2/3` 합의).
2. **`CC-02` 강화된 3중 증거 접지**:
   - **표면 접지**: 증거 카탈로그(`grounding-catalog.json`)에 등록되지 않은 표면(`routePath` / `im:<posture>:<archetype>` / `nl:<edition>:<section>`)은 즉시 기각합니다.
   - **앵커 + 스팬 동시 접지**: 실제 `data-testid`/아키타입/섹션 앵커와 원문 4자 이상 연속 일치(또는 2자 이상 핵심 어절 2개 이상 일치 — 단일 어절 일치 불인정)를 모두 충족해야 합니다.
   - **수치 접지**: `numericClaim` 주장 시 번들 `[사실표]`의 `factId` 및 화면 노출값(`claimedValue`)이 모두 실재해야 합니다.
3. **`CC-03` 블라인드 반동조 검증**: 스포일러 없이 섞인 `Sample-K/L/M/P` 중 음성 대조군(`K/L/M`)에 `> 2.9`점을 부여한 모델은 즉시 투표권을 박탈(`sycophantic_disqualified`)하고, 양성 대조군(`P`)에 `< 3.5`점을 준 모델은 `overHarshWarning`을 표시합니다.
4. **`CC-04` 권위 상한 & 인간 결정 불가침**: 위원회 단독 안건은 `councilAuthorityCap(0.70)` 및 `councilOnlyMaxScore(3.49 < P0 3.50)` 이중 상한에 묶이며, 단독 `CONTRACT_CHOICE`는 `DEFERRED_BACKLOG`(`copyOnlyScope = true`)로 보내 **인간 기획자 Tier 1 활성 슬롯(상한 3건)을 절대 침범하지 않습니다.** 현장 인간 신호와 일치할 때만 `hybrid` 교차확증(`+1.15`, 독립 2원 출처 인정)으로 승격됩니다.
5. **`CC-05` 외부 반출 무오염 게이트**: 외부 웹앱 업로드용 팩은 오직 가상화된 픽스처(`council-fictional/*.json`, 가상 뉴스레터, 데모 시드 UUID)와 DOM 마스킹 본만 사용합니다. 원본 골든 needle·지번·도로번호·전화·이메일·PNU·좌표·공유토큰이 1건이라도 검출되면 `EGRESS_AUDIT.md`를 남기고 프롬프트·번들을 즉시 자동 폐기(`exit 1`)합니다.
6. **`CC-06` 정답 키 약화 금지 (Rule 74 연계)**: 위원회 지적으로 `expected_facts.json`이나 시각 회귀 기준선 임계값을 완화하는 행위를 금지하며, 사실 상충(`conflict: true`) 건은 자동으로 `SPEC_DEFICIT`(`Tier 2`)으로 격상합니다.
7. **`CC-07` 정본 무오염**: `p-score.json`, `frontier-council-weights.json`, `src/lib/qa/frontier-council/`, `council-latest.v1.json`은 `sharedBlastRadiusPatterns`에 잠겨 Tier 0 자동 수정 대상에서 영구 배제됩니다.

---

## 2. 표준 실전 루프 (`Fictionalize → Pack → Web Apps → /qa-council → Calibrate`)

```powershell
# Step 0 · 5대 포스처 가상 IM 스냅샷 생성 및 CC-05 반출 감사 (최초 1회 또는 골든 갱신 시)
npm run qa:council:fictionalize

# Step 1 · 웹 + 5대 포스처 IM 슬라이드 + 뉴스레터 3종 + 블라인드 샘플 증거 팩 추출
npm run qa:council:pack
# (빌드 없이 정본 카탈로그 기반 프롬프트만 즉시 뽑을 때는 -- --skip-capture)

# Step 2 · /qa-council 페이지(또는 .data/qa-council/latest-pack/prompt-*.md)에서
#          3사 학습 제외(Opt-Out) 확인 후 contact-sheet-web.png, contact-sheet-artifacts.png,
#          evidence-bundle.md 3개 파일을 첨부해 실행

# Step 3 · /qa-council 웹 보드에 3사 응답 붙여넣기 -> 미리보기 -> 마스터 확정 커밋
#          (CLI 오프라인 수집 시)
npm run qa:council:ingest -- --builder=none --write-snapshot

# Step 4 · Stage 3 인간 진실 8종 대조 보정 제안 및 $0 면역 스텁 추출
npm run qa:council:calibrate -- --fixture-only
```

---

## 3. 마스터 `p-score.json` 개정 시 감사 절차

`credeal/ssot/p-score.json` 개정으로 `P_SCORE_CONFIG_SHA256`이 갱신된 직후에는 다음 두 절차를 수행합니다.
1. `npm run ppgt:newsletter:kit`을 실행해 `docs/04-newsletter-copy-redpen-kit-v2.html`과 `credeal/ssot/qa-kits/` 미러 사본의 내장 SHA를 동기화합니다.
2. `/testguide` 또는 `/api/public/qa-workbench`에서 총괄 마스터 키(`QA_ACCESS_KEY`)로 `qa_tier2_governance_audit` 사유(`rationaleNote`) 1건을 기록해 변경 이력을 남깁니다.
