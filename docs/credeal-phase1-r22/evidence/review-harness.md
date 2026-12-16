# v10 시험 경로와 독립 평가 | P10 인수 보완

2026.12.16 KST · 소스 `d1681373` · 저장된 평가 자료와 코드 대조. 이번 검토에서는 모델 호출, DB 연결, 배치 재실행, 신규 렌더링과 외부 발송을 수행하지 않았다.

## 1. 현재 증거로 판정할 수 있는 범위

**v10으로 조합한 뉴스레터 8호를 확인했다. 월간 4호가 모두 참고 차트 한 장에 그쳐 1단계의 신규 발행 조건을 충족하지 못한다.** 저장된 자동 검사는 통과했다. 기존 검사 규격과 새 인수 조건이 다르다.

- **06:32:05** 생성된 `.data/qa-live-showcase/live-v2-gen2-dataset.json` 전체가 `git show d1681373:src/lib/qa/live-v2-gen2-snapshot.ts` 안의 JSON과 구조상 일치한다. 호별 `modelSlug` 8건 전부 `v10-ensemble-assembler`다. 생성물 파일의 SHA-256은 `b451b091cc9f195b0addcb1cb88cd9f8e9eef1fb66d647819e36983f3576e8fc`다.
- **06:32:44** 저장된 `.data/qa-live-showcase/LIVE_V2_L2_DOM_REPORT.json`에서 390px 프레임 웹 8건의 P0·P1이 각각 0이다. 웹 큰글씨는 M2·M4에 한정한다. 별도 이메일 HTML 표면 검사 M3 일반·M4 큰글씨는 통과했다. 실제 수신함, 모든 카드의 21px 줄 수, 월간 실측 차트 두 장의 동시 표시를 더 확인해야 한다.
- **06:34:10** 커밋 후 **06:39:40** 묶인 `.data/qa-council/live-v2-pack/pack-manifest.json`의 평가 대상은 `cre-live-v10-nl-r1-d1681373`이다. 같은 폴더의 `live-v2-grounding.json`에서 생성 시각·8개 사례·L0 및 L2의 각 P0·P1 0건을 대조했다. 원고 생성이 커밋보다 앞서므로 생성기 소스·DB 실행판의 동일성은 다시 고정한다.
- **00:13:47** 집계된 `.data/qa-council/live-v2-council-latest.json`의 대상은 `cre-live-v9-nl-r4-81d86c30`이다. 4.05/5점은 구판의 독립 평가다. 새 묶음의 독립 평가 점수는 미확인이다.

|호|카드|96자 초과|44자 초과 브리핑 줄|차트|C 조합 기록(ms)|
|---|---:|---:|---:|---:|---:|
|D1 / D2|3 / 3|3 / 3|3 / 3|0 / 0|29 / 4|
|W1 / W2|5 / 5|5 / 5|3 / 3|0 / 0|6 / 4|
|M1 / M2|5 / 5|4 / 5|3 / 2|1 / 1|3 / 5|
|M3 / M4|5 / 5|4 / 5|3 / 3|1 / 1|6 / 2|

해설은 공백을 포함한 유니코드 코드포인트 수로 집계했다. 36장 중 34장이 96자를 넘었고 중앙값은 110.5자다. 브리핑은 글머리표와 양끝 공백을 제외해도 24줄 중 23줄이 44자를 넘는다. 제목은 최장 22자다. 기존 원고는 보존하고 신규 발행에서는 사실을 지키면서 짧은 대안을 고르도록 한다.

출처 표시 기준으로 R-ONE 16장, ECOS 6장, 서울시 문화 공식 6장, 언론 8장이다. 일간 두 호는 모두 R-ONE 두 건과 ECOS 한 건씩이었다. 표지 6호가 공실을 다루며 카드 제목 17종, 본문 34종, 사건 ID 12개다. 한 호 안에 중복 사건 ID는 없었다. 서로 다른 독자·권역 사례이므로 동일 독자의 반복 노출은 동일 사무소·독자군의 연속 발행본으로 측정한다. 수집 기록 104건(DB 96·RSS 6·네이버 2)은 별도 수집 풀 규모다. 공용 원자의 기여율은 원자별 식별자로 추적해야 한다.

## 2. 통과 표시와 제품 성능을 분리할 지점

아래 G·B·D·P는 각각 `scripts/qa/`의 `generate-live-v2-holdout-showcase.ts`, `run-v10-ensemble-batch-and-benchmark.ts`, `run-live-v2-playwright-dom-audit.ts`, `live-v2-smart-council-pack.ts`를 가리킨다.

1. **편성**　G 1285~1286·1383·1650~1663행은 조립에 3/5/5를 넘기고 일간 최소 2장도 허용한다. 실제 `src/domain/magazine/v10-realtime-assembler.ts` 222~233행의 기본은 3/4/4다. 신규 기본판·상한판·최소 미달판을 따로 시험한다.
2. **차트**　G 1111~1123·1388~1393행은 조립 차트가 한 개만 있어도 그 배열을 쓰며 0개일 때만 사전 조회 차트로 대체한다. 네 월간호 모두 `sourceMode=reference_benchmark`, `chartType=bok_loan_rate_cap_spread`, `isPlaceholder=false`다. `src/lib/qa/live-pipeline-v2-linter.ts` 346~358행은 월간 1~2개를 허용한다. 신규 발행에는 실측·다른 지표·2개·기간과 수치 일치를 별도 필수 조건으로 둔다.
3. **근거와 대체**　G 1335~1417행은 기본 호가 없으면 오류를 내지만, 기본 기사 스냅샷 대체 시 경고만 추가하고 `clusterUsedFallback=false`를 기록한다. `v10-ensemble-repository.ts` 255~300·306~355행은 서울 공통판 또는 다른 기간 원자를 돌려줄 경로가 있다. 이번 표본의 경고 0건만으로 권역과 기간 일치를 보증할 수 없다. 요청·응답의 권역, 기간, 판, 대체 사유를 분리한다. G 1466~1523행의 유사 기사나 보충 후보를 카드의 단독 근거로 인정하지 않는다.
4. **시간·비용**　G 1394~1399·1638~1643·1650~1663행의 시간은 C 함수 내부 값이다. ‘1초’ 문구와 달리 NL-OR-01 조건에는 지연시간 비교가 없다. G 1525~1611행의 매물별 추가 모델 호출과 1738~1750행의 외부 수집은 별도다. B 215~256행은 8프로필 각각 DB 조회와 조립을 한 번씩 측정해 1,000ms 이상·미조회·S0를 실패로 처리한다. 프로필별 호출 수와 대체 여부는 로그에 남는다. 서버 요청 p95, 고객 화면 표시 시간, 추가 모델 호출 0건은 각기 별도 계측한다.
5. **범위**　B 25~127행의 `--all-gen2-regions`는 준비 단계 5개를 실행한다. 월간의 7개 키에는 서울 공통판이 포함되고 CBD가 빠진다. `--only-cadence`는 준비 단계만 필터링한다. `--skip-batch`도 DB를 읽는다. 8프로필에는 큰글씨·매물 입력이 없다. 80:20 토큰 가정의 Terra 추정 비용은 실제 청구와 구분한다.

## 3. 다음 검증 실행 방법

**기본 검토는 오프라인으로 한다.** 아래 명령은 저장소 루트에서 커밋 속 고정 스냅샷을 읽고 건수만 출력한다. 원고와 연락처를 출력하지 않는다.

```powershell
@'
import json, subprocess
raw = subprocess.check_output(["git", "show", "d1681373:src/lib/qa/live-v2-gen2-snapshot.ts"]).decode("utf-8")
d = json.loads(raw.split("ShowcaseDataset = ",1)[1].strip().removesuffix(";"))
rows = d["newsletterCases"]
assert len(rows) == 8 and all(r["modelSlug"] == "v10-ensemble-assembler" for r in rows)
for r in rows:
    cards = r["unitIssues"]
    lines = r["briefingBody"].splitlines()
    print(r["id"], len(cards), sum(len(c["brief"])>96 for c in cards),
          sum(len(s.strip().removeprefix("•").strip())>44 for s in lines),
          len(r["monthlyCharts"]), r["latencyMs"])
'@ | python -X utf8 -
```

**실연동 재평가 절차**는 승인된 격리 QA 환경에서만 사용한다. 비용이 발생하며 배치는 저장소 외부 DB를 변경할 수 있다. 각 실행에 독립된 작업 폴더, 시험 DB, 승인된 입력 자료, 비어 있는 평가 수신 폴더, 모의 발송기를 준비하고 사용 모델·코드 해시·데이터 마감·권역·실행 ID를 명시한다.

1. 고정된 시험판으로 `npx tsx --env-file=.env.local scripts/qa/run-v10-ensemble-batch-and-benchmark.ts --skip-batch`를 수행한다. 사전 준비가 필요하면 별도 실행에서 `--skip-batch`를 `--all-gen2-regions`로 교체한다. 빠진 권역은 별도 시드로 검증한다.
2. `npm run qa:live-v2:generate -- --engine=v10 --newsletters-only`를 사용한다. G 1723~1779·1847~1934행에 따라 해당 명령도 뉴스 수집과 파일 쓰기를 수행하며 이전 딜카드가 없으면 새로 생성한다. 사전 승인된 테스트 딜카드 8개를 준비한다. `--only` 부분 재시험은 기존 사례를 섞으므로 정식 비교에는 쓰지 않는다. 호별 엔진이 모두 일치하는지 확인한다.
3. 새 스냅샷으로 `npm run build` 후 `npm run qa:live-v2:dom-audit -- --newsletters-only`를 수행한다. D 110~124·153~175·626~637행의 기본 표면 외에 독자 2 × 관점 3 × 문체 3 × 주기 3의 54종을 웹·메일 두 크기에서 검사하는 216조건 시험을 추가한다. 실제 발행 경로의 저장 후 재조회·메일 변환도 별도로 비교한다.
4. `npm run qa:live-v2:council-pack -- --newsletters-only --build-tag=cre-live-v10-nl-r2-검증해시`에서 마지막 식별자를 실제 고유 판으로 바꾼다. P 84~118행은 태그 생략 시 구판 이름을 쓴다. 원문·개인정보·내부 메모를 검토하고 외부 제공 권한이 있는 자료만 독립 평가에 쓴다. 동일 판·동일 원고 지문이 확인된 응답만 모아 `npm run qa:live-v2:council-ingest`를 실행한다.
5. 기존 `src/lib/qa/live-14-council.ts` 1386~1392행의 평균 4.3 기준과 개정안의 평균 4.50 이상·FAIL 0·Tier A 0을 구분한다. 권역 미일치, 원천 검증 누락, 월간 실측 차트 미달, 계약 초과가 남으면 평균점수와 무관하게 승인 보류다.
