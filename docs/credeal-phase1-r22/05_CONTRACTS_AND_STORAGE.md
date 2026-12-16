# 공통 데이터·API·저장 계약

**2.2판**　periodKey와 cycleId를 나누고 저장 후 재조회한 atomRevision을 두 예약이 공유한다. [권역별 배치 제안](contracts/slot-plan.json)을 참고한다. [최신 구현 명세](17_IMPLEMENTATION.md)

**2판 적용**　아래는 논리 원장이다. 신규 테이블 생성 전 v10 기존 저장소를 먼저 확장한다. 공용 원자·기본 호·활성판·승인판은 [통합 계약](11_INTEGRATION.md)을 따른다. 예제의 targetSlot은 stableSlotId에 매핑하고 운영에서는 beforeDigest가 필요하다.

**개발 제안 v1**　아래 새 이름은 논리 설계다. 설치된 DB와 타입의 실제 정의를 먼저 대조한다. 같은 책임의 테이블이나 API가 있으면 외부 동작을 보존하며 확장한다. 이 문서에는 실행용 운영 SQL이나 외부 발송 명령이 없다.

## 1. 데이터가 이동하는 단위

`external_news`, `external_reports`, `external_transactions`, `market_macro_series`에서 원천을 읽는다. `weekly_market_digests`와 `monthly_market_snapshots`는 빨리 읽기 위한 기존 집계다. 원천 정정 이력과 승인 시점 재현에는 별도 버전이 필요하다. 기존 `EventDossier`의 출처·팩트·법적 단계·범위 필드는 재사용한다.

| 논리 저장소 | 키와 중요한 열 | 쓰기 주체와 읽기 범위 |
|---|---|---|
| source_observation | provider + native_key + source_version 유일. observed_at, published_at, effective_at, use_scope, upstream_id, retrieval_ref, hash | 수집 작업만 기록. 에디터는 허용된 요약과 근거 링크만 조회 |
| event_revision | event_id + revision 유일. stage, source_refs, supersedes, recorded_at | 연결 작업. 불분명한 연결은 검토 대기. 독립 사건은 별개 ID |
| trend_snapshot | scope_hash + metric_definition_version + window + as_of + input_hash 유일. 값·표본·마감·단위·오류 | 계산 작업. 결과는 추가 저장, 과거 행 불변 |
| trend_insight | analysis_id + revision 유일. snapshot_ids, source_refs, question, caveat, state, review_after | 검증 과정이 상태 관리. 중개인은 허용된 공통 관측과 자기 사무소 범위만 조회 |
| edition_evidence | office_id + edition_id + edition_version + slot_key + analysis_id + revision. render_hash, approved_at, approved_by | 서버 승인 트랜잭션. 편집기와 발송 작업이 같은 버전을 참조 |
| edition_observation | event_id 유일. office_id, edition_version, slot_key, channel, event_type, occurred_at, measurable | 기존 분석 이벤트에 연결 가능. 허용 목적만 저장하고 시장 계산의 입력에서는 제외 |

`office_id`는 실제 프로젝트의 사무소·중개인 권한 식별자로 매핑한다. 사용자별 원문·메모, 비공개 가격, 비밀 키, 원문 수집 페이로드는 공통 분석 응답에 포함하지 않는다. 기존 공개 Pulse 조회, 공개 뉴스레터 응답, 웹·메일·OG 생성기에 내부 신호나 분석용 ID를 통째로 넣지 않는다.

**색인 제안**　관측은 (provider, native_key, observed_at DESC), 분석은 (region_key, metric_code, state, as_of DESC), 정정 역참조는 (analysis_id, revision), 발행 조회는 (office_id, edition_id, edition_version)로 시작한다. 새 인덱스는 표본 쿼리와 실행 계획을 보고 도입한다. RLS 기본 차단, 사무소 권한, 사용자 위임, 서비스 작업의 최소 접근 범위를 격리 DB에서 확인한다.

## 2. 실행 가능한 계약의 범위

[JSON Schema](contracts/analysis.schema.json)는 첫 번째 수직 구현인 **연속한 두 달의 거래 집중도 분석**만 규정한다. [계산 가능](fixtures/analysis.verified.json)과 [부분 수집 보류](fixtures/analysis.withheld.json) 두 예시는 가상이다. `synthetic=true`의 데이터는 검증 상태와 무관하게 운영 입력·발행·배포에서 거절한다. 빈 표본의 최대값은 카드 계산용 데이터에서는 0으로 두고 화면에는 ‘거래 없음’을 표시한다. 미수집은 null이다.

- `previous`와 `current`는 같은 행정 경계·모집단·계약 기준·월 단위다. 시작일은 포함, 끝은 제외한다. 두 기간은 연속이어야 하며 원천의 knownAt은 asOf보다 늦을 수 없다.
- 모든 원화는 정수 원으로 저장한다. 이번 지표의 `totalDeltaBp`는 (현재÷이전−1)×10,000을 반올림한 **상대 증감률**이다. 3,750은 37.50%다. 금리 차이는 별개 지표로 저장한다. 전월 0원인 경우 상대 증감률은 null이다.
- `exLargestDeltaKrw`는 (현재 총액−현재 최고액)−(이전 총액−이전 최고액)이다. 어느 한쪽이라도 2건 미만이면 null이다. 차트의 단위·마감월과 충돌하면 초안으로 넘기지 않는다.
- `verified`는 자료와 산식을 대조한 상태다. 공식 발행 승인 상태는 별도다. `withheld`는 이유 코드와 함께 차이값을 비우고, `superseded`는 과거 승인본 조회에만 쓴다. 검토기한이 지났거나 근거가 바뀌면 재확인한다.
- 다른 지표는 공통 식별·범위·시점·권한·상태를 유지하고 `contractVersion`별로 분리한다. 금리의 스냅샷은 series_code, period, frequency, rate_bp, rate_basis, base_as_of, official_release_at를 둔다. 뉴스 확산은 매체 패널 버전, articles_n, original_events_n, missing_feeds를 둔다. 축이나 분모를 임의 변환하지 않는다.

## 3. 내부 API 최소 범위

기존 인증·오류 응답 래퍼를 따르는 제안이다. 모든 사무소 범위는 인증 세션으로 확정한다. 명시적으로 허용한 필드만 내려준다. 공개 API에는 새 개인화·분석 응답을 노출하지 않는다.

| 접점 | 입력 | 응답과 부작용 |
|---|---|---|
| GET `/api/broker/trends` | region, window, population, asOf, cursor, limit | 기준일·집계 경계·상태·변화·이유·전후값·revision 목록. 첫 후보 한 건과 대안 두 건. 읽기 전용 |
| GET `/api/broker/trends/[id]` | revision, asOf | 검증된 근거·대상·산식·표본·수정 이력·사용 가능 주기. 이전 버전은 읽기만 가능 |
| 기존 POST `/api/broker/studio/ai-edition` 확장 | 기존 입력과 선택적인 analysisRefs, expectedDraftVersion, targetSlot, requestId | 서버에서 ID·근거·주기 재조회 후 기존 초안 형식과 교체 차이, 검수 결과 반환. 자동 발행 없음 |
| 기존 저장·발행 접점 | 승인할 draftVersion, evidenceVersions와 기존 요청 | 서버 기준 구조·권리·수치 재검사, 승인본과 연결 기록의 원자적 저장. 중복 요청은 기존 결과 반환 |
| 기존 발송·예약 접점 | 승인본 식별자, 허용한 수신 범위, 선택 채널 | 서버의 승인 버전과 대조하고 기존 동의·중복·제한 검사 후 처리. 실패 시 발송 사업자 호출 0회 |

예시 요청 조각은 다음과 같다. 이 JSON만으로 인증·필수 기존 입력을 대체할 수 없다.

```json
{
  "analysisRefs": [{"analysisId":"EX-TX-10","revision":1}],
  "expectedDraftVersion":4,
  "targetSlot":"slot-W1",
  "requestId":"fixture-apply-01"
}
```

첫 호출이 진행 중이면 같은 요청 키는 두 번째 생성 비용과 삽입을 만들지 않는다. 키가 같은데 요청 내용이 다르면 충돌이다. 다중 탭에서 이전 초안을 덮지 않도록 버전 불일치는 409로 돌려보낸다. 기존 API가 다른 HTTP 표준을 쓰면 외부 응답 모양을 보존하고 내부 사유 코드를 매핑한다.

| 사유 코드 제안 | 처리 | 중개인 안내 |
|---|---|---|
| REGION_REQUIRED / UNSUPPORTED_REGION | 422 | 집계할 지역을 다시 골라 주세요. |
| INCOMPLETE_WINDOW / LOW_SAMPLE | 조회 200, 비교 수치 없음 | 자료가 덜 모였습니다. 확인된 건수만 보여드립니다. |
| REVISION_CHANGED / STALE_DRAFT | 409 | 근거 또는 원고가 바뀌었습니다. 달라진 부분을 확인해 주세요. |
| CARD_COUNT / CHART_PAIR / FACT_MISMATCH | 422 | 어느 카드·차트에서 무엇을 고칠지 표시한다. |
| RIGHTS_BLOCKED / SCOPE_DENIED | 403 또는 기존 권한 처리 | 이 자료는 현재 범위에서 사용할 수 없습니다. |
| UPSTREAM_UNAVAILABLE | 제한된 재시도·초안 보존 | 자료를 불러오지 못했습니다. 작성한 글은 유지됩니다. |

## 4. 승인·정정·복구

1. 승인 요청에서 이미지·선택 매물·차트·개인화에 사용할 수 있는 범위까지 확정한다. 기준본 해시는 정렬을 고정한 승인 콘텐츠와 근거 버전에서 계산한다. 타임스탬프나 조회수는 해시에 넣지 않는다.
2. 승인본, 근거 연결, 발행 상태는 같은 트랜잭션에서 저장한다. 실패하면 일부 공개 상태가 남지 않게 한다. 기존 대기열과 중복 방지는 유지하며 외부 전송이 DB 트랜잭션 안에서 발생하지 않게 한다.
3. 예약 이후 정정이 들어오면 승인본을 보존하고 영향받은 발송만 보류한다. 수정 전후 값과 영향 지면을 보여주고 재승인 시 새 버전을 만든다. 이미 보낸 이메일을 고쳤다고 표시하지 않는다. 필요한 정정 안내는 중개인 검토를 거친다.
4. 입력·결과가 같으면 기존 버전을 재사용한다. 권역별 중복 키를 써서 한 권역의 성공으로 다른 권역이 건너뛰어지지 않게 한다. 미완료 항목만 재실행하고 시점이 다른 부분 결과를 하나의 마감본으로 합치지 않는다.
5. DB는 추가형 마이그레이션, 검토된 제한 범위 과거 자료 재계산, 기존 경로와 병렬 비교, 읽기 전환 순서로 적용한다. 기능을 끌 때 새 파생 자료는 보존하고 읽기·생성만 기존 안정 경로로 되돌린다. 권리와 형식 검사는 유지한다.
