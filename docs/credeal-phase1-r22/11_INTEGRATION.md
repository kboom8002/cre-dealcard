# 통합 계약 | 원천부터 최종 발행 승인까지

**R2.2**　[이번 변경과 실제 시험](16_DELTA.md) · [구현 계약](17_IMPLEMENTATION.md) · [108건 검수 대장](18_TEST.md) · 기간·회차·점유·실제 승인판의 구분은 17번 3절을 우선한다.

[시장동향 3열 명세](14_TRENDS_WORKSPACE.md)의 인계는 이미 검증된 분석 ID와 판 번호를 재사용한다. 사용자·사무소·업무 범위는 목적지에서 다시 검사한다. 공개 /pulse와 업무용 시장동향을 분리한다.

## 1. 시스템 경계와 코드 연결

같은 카드가 어디에서 만들어지든 각 단계는 같은 입력 판본과 같은 오류 코드를 사용한다. 아래는 제품 구현 지시다. 동봉한 JSON 계약과 검산기는 구현 전 합의를 확인하는 참조 자료다.

|구간|기존 연결|개정의 최소 단위|
|---|---|---|
|수집·선별|market-crawlers, external-news-loader, public-data-stories, cadence-rollup|보도 전체의 관측 메타와 상위 70건·v10 요청 최대 64건·별도 전권역 후보·기본 선별 18건·조립 조회 최대 30건을 각각 다른 지표로 기록한다. 원장의 분모는 선별 이전에 고정한다.|
|공용 원자 A|newsletter_issue_atoms, claimIr, actionVariants|정규화한 eventRevision과 claimSetDigest에 자료판·권원·가격대·근거 유형을 연결한다. 빈 객체는 대기다.|
|기본 호 B|newsletter_master_ensembles 및 실행 원장|주기·자료 마감·권역·역할·관점별 불변 버전. 조합 6개를 각각 검증한다.|
|맞춤 C|/api/broker/studio/assemble-edition|요청 키와 같은 기간·지역·실행의 활성 결과만 읽는다. 1~2장, 잘못된 차트, 기존 수동 수정 충돌은 저장 가능한 미완성 상태다.|
|초안 경로|ai-edition, ai-draft, ai-news-cluster, weekly-generator, 중개인 직접 편집|공통 resolve → assemble → validate → project 절차를 통과한다. 선택한 매물과 직접 고친 제목·카드·차트 상태를 먼저 읽는다.|
|발행·전달|POST /api/magazine/issues, /api/magazine/editions/[id]/publish, /api/magazine/[brokerId]|모든 분기를 공통 검사한다. 공개 투영 뒤 승인본을 고정하고 서버에서 승인본을 다시 읽어 전달한다.|

세부 검토 파일은 [공용판](evidence/master.md), [승인·전달](evidence/release.md), [수집](evidence/sources.md), [통계](evidence/pulse.md)를 본다. 모듈 실행에 필요한 프레임워크 가이드는 저장소 AGENTS.md에 따라 확인한다.

## 2. 판본 및 상태 전환

원천의 조회 성공, 근거 확인, 편집 가능, 배치 저장, 실제 발행 승인은 별도의 사건이다. 기존 `verified`의 의미는 배치 중간 결과로 제한한다.

- 관측은 `sourceId + nativeId + version`이다. 동일 사실 재수집은 한 번만 반영하고 정정·삭제·해제는 원본을 보존한 별도 판본으로 기록한다. 원문 저장이 허용되지 않는 경우 허가된 식별자와 근거 코드만 둔다. 공공 원문도 이용 조건이 불명확하면 배포를 보류한다.
- 원천 용도는 discovery, store, extract, sendToModel, quote, derive, display로 구분한다. 각 처리 직전에 권원과 만료일을 확인한다. 권한을 획득하지 못한 경로는 실행하지 않는다. 링크 전용 기사에 소제목·요약·발췌문을 붙여 모델에 보내지 않는다. 공개 참조는 매체명·일자·검증한 원문 링크만 허용한다.
- 사실 잠금에는 원천 ID·수정판, 대상·행위자·상태, 통계 단위·부호·분모, 기준일, 근사·범위, 원표 셀이나 검증된 근거 코드가 필요하다. 연율·변동폭·누적·격차를 나눈다. 공시된 합계와 부분합은 구성원을 분리한다. 법령·세무는 시행일·충족 조건·검토 이력 없이는 개인별 결론을 보류한다. R4 오류 문장·가상 수치와 원고 자체는 새 주장의 근거가 될 수 없다.
- 권역 정의는 명칭과 분리한다. 거래는 행정코드 집합, 공실은 조사 권역·자산 유형·표본 판본, 기사는 태그다. 요청과 다른 행정 범위는 화면에서 ‘확인할 수 있는 자료’로 제안하되 선택 전에는 반영하지 않는다.
- 시간은 `occurredAt, observedPeriod, releasedAt, collectedAt, asOf, issueDate, reviewAfter`를 구분한다. KST 반개구간에서 releasedAt·collectedAt 모두 asOf 이하여야 한다. 과거 재생은 그때의 데이터만 쓴다. KST ISO 주차는 정렬용 시작일과 표기용 키를 별도로 둔다. 기존 W51-2026과 예시의 2026-W51은 같은 주의 시작일로 정규화하고 W52-2025와 W01-2026을 문자열 정렬하지 않는다.
- 발전 단계는 `collecting → staged → checked → active → superseded/revoked`로 둔다. 산출물은 `draft → needs_review → ready_for_approval → approved → published`가 기본이다. 미완성은 draft, 근거 충돌 또는 승인 후 변경은 needs_review다. 발송 예약·취소·전달 상태는 별도 원장이다. 승인 성공이 곧 발송은 아니다.

## 3. 저장소 증분 이행

기존 `newsletter_issue_atoms`와 `newsletter_master_ensembles`에 대한 단순 upsert는 같은 키의 과거판을 갱신할 수 있다. 기존 키를 참조하는 호가 있으므로 처음에는 원본 행을 보존하고 아래 기능을 담당하는 추가 판본 테이블 또는 동등한 기존 테이블을 사용한다. 이 표의 이름은 제안이다.

|논리 객체|유일 키와 보존 내용|쓰는 시점|
|---|---|---|
|source_observation / event_revision|원천·고유키·수정판 / 사건 ID·판. 원발표·후속·수집 상태·권원|선별 전|
|analysis_revision|분석 ID·판. 권역 코드 집합·모집단·계열 버전·마감·입력 해시·표본·산식|공용 계산|
|issue_atom_revision|논리 원자·버전. 실행판, 근거 ID 배열, 사실문, 역할별 행동, 검증자 상태|A단계 완료|
|master_revision|호 키·실행판. 원자와 차트의 특정 판 참조, 본문 스냅숏, 심사 내역|B단계 완료|
|active_master|주기·기간 시작일·권역·역할·관점·포맷·정책 버전. 활성 masterRevision 하나|원자·차트·조합 저장 후 원자적 전환|
|edition_evidence|사무소·호·편집 버전·stableSlot. claim/analysis/atom/graph 판, 가시 문구 해시, 직접 수정 여부|C 적용과 수동 수정|
|approved_revision / dispatch_binding|사무소·호·승인판, 고객용 공개본, 표면별 해시, 대상 집합 해시, 채널, 시각, 취소·재시도 키|승인 및 전송 직전|

**이행 순서** ① 기존 읽기 유지 및 추가 구조 생성 → ② 과거 발표근거가 입증되는 자료만 역참조 등록 → ③ 기존·신규 병행 계산 → ④ 사내 계정부터 조회·조립 전환 → ⑤ 기본 발행과 대체 발행의 승인 결과 동등성 확인 → ⑥ 실사용 대상 확대. 근거가 비어 있는 구형 공용판은 과거판 조회용으로 남긴다. 롤백은 활성 포인터만 직전 유효판으로 되돌린다. 철회된 근거를 복구하지 않는다.

**갱신 키** 같은 호를 1·15·28일에 다시 계산할 때 `cadence + periodStart + cycleId + phase + sortedRegionSet + inputDigest + policyVersion`으로 중복을 판정한다. 같은 슬롯 재시도는 같은 성공 결과를 돌려준다. 입력 정정은 새 판을 만든다. 실행 중 처리한 원자 수와 실제 저장 후 다시 읽은 원자 수를 비교한다. 저장 실패 시 새로운 기본 호는 활성화하지 않는다. 유효한 기존판이 없을 때 과거 주차로 넘어가지 않는다.

**개인정보 및 권한** 공용판에는 공개를 허용한 사실과 역할 일반론만 보관한다. 중개사 매물·코멘트·개별 문의·독자 정보는 별도 사무소 범위다. 승인된 세션의 사무소 소유권을 다시 확인한다. 내부 추적·근거 문맥 전체를 공개 응답에 넣지 않는다. 배열·하위 객체·OG·대체텍스트도 허용 항목으로 다시 만든다. 동일 판을 두 사무소가 각자 편집해도 서로 영향을 주지 않아야 한다.

## 4. 승인 API 계약

기존 응답 구조와 호환되도록 부가 `review` 객체를 추가한다. 서버가 산출한 검토 결과만 인정한다. 아래는 합성 응답 사례다.

```json
{
  "ok": true,
  "assembled": true,
  "review": {
    "status": "needs_review",
    "readyForApproval": false,
    "deliveryAllowed": false,
    "reasons": [
      {"code":"CHART_PAIR_INCOMPLETE","slotId":"chart:finance","required":2,"available":1}
    ],
    "draftVersion": 9,
    "message": "금리 자료가 아직 한 달뿐입니다. 거래 차트와 작성한 글은 저장했습니다."
  }
}
```

- 조회는 `GET /api/broker/trends`와 `GET /api/broker/trends/[id]`를 제안한다. 자세한 필드는 [저장·API](05_CONTRACTS_AND_STORAGE.md) 참고. 추천 목록은 검증 완료·유효 기한·권역·주기 일치 후에만 순위를 매긴다.
- 새 한 장 적용은 `{requestId, editionId, expectedDraftVersion, stableSlotId, beforeDigest, analysisId, analysisRevision}`을 받는다. 슬롯 순번만 믿지 않는다. 새 주장을 원장에 역조회한다. 같은 요청의 재실행은 같은 결과, 같은 키·다른 본문이나 버전은 409, 권한 부족은 403, 해결되지 않은 입력 결함은 422로 분리한다. 공개·발송 엔드포인트에서는 내부 실패를 성공으로 반환하지 않는다.
- 원고 변경 때 기존 근거·문구를 비교한다. 바꿀 슬롯 외 해시가 같아야 한다. 연결 표지·브리핑·요약의 불일치는 별도 제안으로 남긴다. 원자 ID 불명, 심사 중단, 미승인 부분 수선의 경우 이전 안전본을 유지한다.
- 발행 시 `editionId + draftVersion + evidenceDigest + templateVersion + audienceHash + channel + scheduleAt`을 묶는다. 발송 전에 승인 인원과 현재 유효 동의 인원의 교집합만 인정한다. 새로 추가된 사람과 교체 대상은 재승인한다. 철회자는 무조건 제외한다. 수신자 목록은 서버에서만 취급한다.
- 모델 비평 성공 수와 검사 상태를 함께 기록한다. 필수 모델 중 하나라도 실패·스키마 오류·미인용이면 점수는 null이고 보류한다. S0·S1과 필수 미검증 항목이 하나라도 남으면 신규 발행할 수 없다. 기존 INV-01~16과 과거 제안 15개는 ID가 같은 경우도 의미가 다르므로 `namespace+version+rule+reason`을 함께 기록한다. 자체 점수로 독립 감사 점수를 대체하지 않는다.

## 5. 배포를 막아야 할 대표 상태

|발견 상태|코드|사용자 조치|
|---|---|---|
|근거 없음·추출 실패|UNBOUND_CLAIM|출처 확인 또는 해당 기사 교체|
|시점·권역·판 불일치|CONTEXT_MISMATCH|요청 권역 유지, 사용 가능한 자료 재조회|
|정보원 미수집·부분 수집|PARTIAL_SOURCE|재실행 후 같은 기간 확인|
|차트 1개 또는 예시|CHART_PAIR_INCOMPLETE|실측 조합 재선택 또는 대기|
|표지·브리핑과 카드 불일치|ANCHOR_MISSING|다른 항목을 변경하지 않고 차이 보기|
|심사기 실패|CHECK_INCOMPLETE|재시도, 근거 있는 대체 심사 절차|
|동시 편집|REVISION_CONFLICT|내 원고와 최신본 차이 확인|
|대상·예약 변경|APPROVAL_STALE|새 대상과 시점 확인 후 재승인|

키트의 [참조 입력 계약](contracts/assembly.schema.json)은 사전 조립과 검증 시험의 최소 모형이다. [검산기](tools/check-r2.cjs)는 판본·근거·기간·표본·검증 결과의 일부 형식과 숫자를 검사한다. 이것만으로 운영 승인·권한 제어·실발송 검증을 대체할 수 없다.
