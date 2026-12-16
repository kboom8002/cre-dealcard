# CREDEAL 1단계 | 뉴스레터·트렌드 개발 문서 2.2판

**R2.2**　[이번 변경과 실제 시험](16_DELTA.md) · [구현 계약](17_IMPLEMENTATION.md) · [108건 검수 대장](18_TEST.md)

**첫 개발 목표**　적격 후보가 비어 있으면 반환을 중지하고 월간 두 실측 차트와 편집 길이 검사를 복원한다. 7개 지역판과 서울 공통판을 빠짐없이 한 번씩 처리한다. [개발 에이전트의 첫 지시](00_START_HERE.md)를 사용한다.

|R2.2 현행 증거|도구·집계|
|---|---|
|[뉴스 가치와 주기·지역](evidence/review-regions.md)|[합성 입력 결과](evidence/regions.json)|
|[한국어와 21px](evidence/review-copy.md)|[조립](evidence/copy.json) · [축소 DOM](evidence/measure.json)|
|[비용·분할 예약](evidence/review-ops.md)|[현행 모의 결과](evidence/ops.json) · [개정 계획](contracts/slot-plan.json)|
|[평가 하네스와 판본](evidence/review-harness.md)|[v10 원고 집계](evidence/snapshot-v10.json) · [기존 시험 결과](evidence/test-r22.txt)|

운영 서비스에는 변경을 적용하지 않았다. 이전 판이 없어도 설치할 수 있다. 코드 진단과 제안된 동작은 파일 이름과 각 시험의 예상·관측 항목으로 구별한다.

**유지할 UI 결정**　상단과 홈에 독립된 다섯 번째 공간 ‘시장동향’을 추가한다. 경로는 `/broker/w/trends`다. 부동산뉴스에서 하던 짧은 근거 확인은 그대로 제공한다. 기존 2판의 네 공간 한정 방침을 이 결정으로 대체한다. 기존 R2가 없는 환경에서도 이 ZIP 하나로 검토할 수 있다.

**먼저 볼 자료**　[시장동향을 직접 조작해 보기](TRENDS.html) · [시장동향 3열 명세](14_TRENDS_WORKSPACE.md) · [공간 전환과 원고 보존 시험](15_TRENDS_ACCEPTANCE.md)

**검수 구분**　제품 72건·UI 12건·추가 변경 24건을 따로 집계한다. 문서 검사나 가상 시안 검사는 운영 제품 인수를 대신하지 않는다. 지면 예시 PREVIEW.html과 시장동향 조작 예시 TRENDS.html은 독립된 가상 자료다. 두 화면 사이에서 저장 데이터는 전송되지 않는다.

**기준**　2026.12.16 KST · 저장소 d1681373 · v10 저장 원고 8호 및 합성 진단 · 이전 운영 관찰과 v9 R4는 대조 자료

## 바로 시작하기

- 경영·제품 담당자는 [완성 후 기능과 산출물](10_PRODUCT_SPEC.md)과 [가상 원고 6편 비교 화면](PREVIEW.html)을 먼저 본다.
- 개발 책임자는 [코드 연결표와 이전 판 대비 변경점](03_REPO_MAP.md), [통합 계약](11_INTEGRATION.md), [10개 작업](08_WORK_PACKETS.md), [개발 에이전트 지시문](00_START_HERE.md)을 사용한다.
- QA 담당자는 [인수 시험 72건](09_QA_RELEASE.md)과 [현재 시험과 배포 조건](13_ROLLOUT.md)을 분리한다. [신규 실행 대장](tests/all-acceptance.json)을 사용한다. 현재 7개 파일의 75건 중 73건 통과, 2건 실패다.

ZIP을 CRE DealCard 저장소 루트에 풀면 `docs/credeal-phase1-r22/` 한 곳에 설치된다. 기존 판을 보존하는 새 경로다. 이번 개발에는 이 폴더의 명세만 사용한다. 같은 이름의 작업 폴더가 이미 있다면 변경분을 먼저 대조한다. 이번 산출물은 개발 지시와 검증 자료다. 서비스·DB·배포 설정을 자동 변경하지 않는다.

## 주요 설계 결정

1. 새 생성기를 추가하기보다 기존 v9 검증과 v10 공용 이슈·권역별 기본 호·맞춤 조립을 한 근거판으로 연결한다. 표지 작성, 한 번에 쓰기, 이슈 교체, 자동 생성, 수동 입력, 발행 경로에 같은 승인 기준을 둔다.
2. 권원·출처·기간·금리 계열·통계 권역과 실제 전달본이 일치한 후에만 발행할 수 있다. 배치 통과와 중개인 승인, 공급자 접수와 도달을 구분한다. 이름이 verified인 것만으로 출고할 수 없다.
3. 주간과 월간 기본은 4장이며 일반판 허용 3~5장이다. 일간과 기존 간편판은 3장이다. 월간만 그래픽 두 장이다. 최초의 월간 5장 시안은 상한 회귀시험으로 유지한다.
4. 시장동향은 독립 업무공간이면서 홈과 편집기에서 열 수 있다. 뉴스레터에는 한 장만 적용한다. 중개인은 분석을 열지 않고도 뉴스레터를 작성할 수 있다. 지면 확대, 고객별 행동 분석, 역경매 및 매칭 개편은 제외한다.

## 이전 진단과 유지할 제품 규격

|업무|상세 자료|
|---|---|
|운영 UI와 조립|[기존 초안·월간 예시·기간 교차 시험](evidence/runtime.md)|
|수집과 정보 가공|[소스 선언·권원·저장 진단](evidence/sources.md) · [14개 기존 자료 후보와 계산 기준](04_DATA_AND_CALCULATIONS.md)|
|공용 원고와 배치|[현재 분기·실행·보완 지점](evidence/master.md)|
|산출물 품질|[8호·30카드·누락 분석](evidence/outputs.md) · [편집 원칙](01_NEWSLETTER.md) · [선정과 문장 보완](12_EDITORIAL.md)|
|트렌드 분석|[기능과 산식](02_TRENDS.md) · [권역·시계열·메일 감사](evidence/pulse.md)|
|승인·발송|[코드와 경계 시험](evidence/release.md) · [저장·API](05_CONTRACTS_AND_STORAGE.md)|
|사용자 경험|[업무 동선과 조사 지시](06_UX_AND_PROMPT.md) · [1판 대조용 3편](07_GOLDEN_EDITIONS.md) · [2판 6편](fixtures/editions.r2.json)|

## 파일 검산

저장소 루트에서 다음 세 명령은 키트의 문서·예제·집계만 읽는다.

```powershell
node docs/credeal-phase1-r22/tools/check-pack.cjs
node docs/credeal-phase1-r22/tools/check-r2.cjs
node docs/credeal-phase1-r22/tools/check-r22.cjs
```

[거래 분석 입력 계약](contracts/analysis.schema.json), [조립 검사 입력 계약](contracts/assembly.schema.json), [실행 대상](tests/acceptance.json), [T시리즈 전용 기존 기록 양식](tests/results-template.json)을 함께 쓴다. 원본 자료를 공개하지 않고 각 검증 단계가 무엇을 검사하며 무엇을 확인하지 못했는지 남긴다. 감사용 결함 예문과 합성 시안은 운영 프롬프트·기사 원천·실발송에 넣지 않는다.
