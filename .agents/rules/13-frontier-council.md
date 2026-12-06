<!-- BEGIN:cre-frontier-council-rules -->
# 3대 프론티어 LLM 위원회 공진화 운영 규칙 (`CC-01` ~ `CC-07`)

### 80. 외부 웹앱 반출은 가상화 픽스처 전용 (`CC-05`)
- Claude · ChatGPT · Gemini 외부 웹앱에 업로드하는 증거 팩(`.data/qa-council/latest-pack/`)에는 실매물 골든 스냅샷(`owner-seocho-r3` 등), `docs/income-golden-data`, `docs/income-im`, 운영 DB `im_share_links` 실공유 토큰을 절대 투입하지 않는다.
- 반드시 `npm run qa:council:fictionalize`가 생성·감사한 `e2e/golden-snapshots/council-fictional/*.json`, 가상 뉴스레터, 데모 시드 UUID(`f1111111-...`), DOM 마스킹 캡처만 사용하며 `EGRESS_AUDIT.md` 발생 시 원인을 제거하기 전까지 외부 업로드를 금지한다.

### 81. 구현자 배제(`CC-01`) 및 인간 결정 불가침(`CC-04`)
- 해당 패치를 작성한 모델은 반드시 `builderProvider`로 지정해 정족수 투표권에서 배제(`builder_advisory`)한다.
- 위원회 단독 합의(`llm_council`)는 인간 무힌트 단계 판정, 기획자 Tier 1 1탭 결정(상한 3건), 마스터 Tier 2 승인을 절대 대리할 수 없다. 단독 `CONTRACT_CHOICE`는 `DEFERRED_BACKLOG`(`copyOnlyScope = true`)에 머물러야 한다.

### 82. 정답 키·기준선 약화 금지 (`CC-06`, Rule 74·79 연계)
- 위원회 지적으로 `expected_facts.json`, `visual-baseline`, `ppgtFloorCap(2.85)`, `ncMaxScore(2.9)`를 완화하지 않는다. 사실 출처 간 상충은 `SPEC_DEFICIT`(Tier 2)으로 격상해 마스터가 판정한다.

### 83. 가중치 적용은 마스터 전용 + 소표본 이중 잠금 (`CC-07`)
- `credeal/ssot/frontier-council-weights.json`은 전체 매칭 진실 수 `>= 20`(`APPLICABLE`) 및 셀 매칭 수 `>= 5`를 충족할 때만 마스터가 `--apply --rationale="..."`로 갱신한다.

### 84. `R1_STATIC_35_RULES` 개수 불변 및 로컬 팩 커밋 금지 (Rule 41·42 연계)
- 위원회 거버넌스 검증은 `verifyCouncilGovernanceInvariants()`에 두어 기존 `35/35` 규칙 단언을 깨뜨리지 않는다.
- `.data/qa-council/` 하위 산출물(PNG·워크시트·임시 PDF)은 절대 git에 스테이징하지 않는다.
<!-- END:cre-frontier-council-rules -->
