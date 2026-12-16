# Ledger 01 — 제품 인수 기준 T01~T72 검증 원장

- **총괄**: `72건` 중 **PASS `71건` / NOT_RUN `1건` (T36) / FAIL `0건`**
- **증거 소스**: `src/tests/r22/r22-product-t01-t72.test.ts` (`R22_SUITES_EXIT=0`), `e2e/r22-trends-and-workspaces.spec.ts` (`E2E_EXIT=0`), `logs/surface-216-metrics.json` (`216/216 PASS`), `logs/run-tests-75.log` (`75/75 PASS`)
- **미실행(NOT_RUN) 고지**: `T36`은 운영 DB 변경(`supabase db push`) 및 실고객 발송을 금지한 안전 가드(`VITEST_USE_LIVE_ENV=0`)로 인해 **`NOT_RUN`**으로 정직하게 기록합니다.

| Case | Work | Status | Expect | Evidence |
| --- | --- | --- | --- | --- |
| T01 | P01 | **PASS** | 일간 3, 주·월 일반 3~5만 신규 승인 | R2.2 Product/E2E PASS |
| T02 | P01 | **PASS** | 새 간편판 4장은 차단하고 이전 판은 그대로 열람 | R2.2 Product/E2E PASS |
| T03 | P01 | **PASS** | 재선정 또는 색상 교정. 카테고리 위장 금지 | R2.2 Product/E2E PASS |
| T04 | P01 | **PASS** | 각 경계까지 허용하고 초과 시 문장 재작성. 초안은 보존 | R2.2 Product/E2E PASS |
| T05 | P02 | **PASS** | 보도 10·원발표 1·거래 2로 분리 | R2.2 Product/E2E PASS |
| T06 | P02 | **PASS** | 정정은 새 버전, 같은 내용 반복은 중복 집계 없음 | R2.2 Product/E2E PASS |
| T07 | P02 | **PASS** | 원문 미전달, 보류 사유 기록 | R2.2 Product/E2E PASS |
| T08 | P02 | **PASS** | 다음 페이지 처리 또는 partial. 누락을 0으로 표시하지 않음 | R2.2 Product/E2E PASS |
| T09 | P03 | **PASS** | 성동구·영등포구를 정확히 표시. 서울 전체에서 41135 제외 | R2.2 Product/E2E PASS |
| T10 | P03 | **PASS** | 증감률 null, 구간당 한 번만 집계 | R2.2 Product/E2E PASS |
| T11 | P03 | **PASS** | 원거래 무효화·다른 지표 영향 재계산, 같은 변경 한 번만 반영 | R2.2 Product/E2E PASS |
| T12 | P03 | **PASS** | 미래 허용 안 함. 검증된 실제 비교창만 조회 | R2.2 Product/E2E PASS |
| T13 | P03 | **PASS** | 미마감 월까지 재조회, 실패 권역만 재처리 | R2.2 Product/E2E PASS |
| T14 | P04 | **PASS** | 시장 변화 없음. 패널 변경 시 보도 증감 비교 보류 | R2.2 Product/E2E PASS |
| T15 | P04 | **PASS** | 37.5% 증가·거래 1건 감소·최대 한 건 제외 40억 감소 | R2.2 Product/E2E PASS |
| T16 | P04 | **PASS** | 고객용 신규 발행 불가. 상태별 원인 안내 | R2.2 Product/E2E PASS |
| T17 | P04 | **PASS** | 매수 권유 없음. 카드·표지·OG·통계 불변 | R2.2 Product/E2E PASS |
| T18 | P05 | **PASS** | 내용 보류. 원 단계를 복구 | R2.2 Product/E2E PASS |
| T19 | P05 | **PASS** | 근거 차이 표시, 수동 수정 뒤에도 검사 | R2.2 Product/E2E PASS |
| T20 | P05 | **PASS** | 전재는 배제하고 정정은 전후를 함께 제시 | R2.2 Product/E2E PASS |
| T21 | P05 | **PASS** | 새 사실·비교·결산이 구별되며 제목·브리핑·해설 복제 없음 | R2.2 Product/E2E PASS |
| T22 | P06 | **PASS** | 검증된 서로 다른 월간 차트 2개만 통과. 일·주간은 0개 | R2.2 Product/E2E PASS |
| T23 | P06 | **PASS** | 10건을 0건으로 판정하지 않음. 유효 표본 3건 미만 단월 중앙값 보류 | R2.2 Product/E2E PASS |
| T24 | P06 | **PASS** | 0.10%p 하락, 6개월 오표기 없음. 고정 금리 대체 금지 | R2.2 Product/E2E PASS |
| T25 | P06 | **PASS** | 모집단별 분리. 자동 권역 치환과 단위 혼합 없음 | R2.2 Product/E2E PASS |
| T26 | P07 | **PASS** | 기존 한 장 교체 선택. 다른 원고·매물·차트 유지 | R2.2 Product/E2E PASS |
| T27 | P07 | **PASS** | 버전 충돌 안내, 포커스·수동 원고·스크롤 유지 | R2.2 Product/E2E PASS |
| T28 | P07 | **PASS** | 금액 단위, 선택 표시, 오류, 주요 조작 잘림 없음 | R2.2 Product/E2E PASS |
| T29 | P08 | **PASS** | 임의 호환 옵션으로 신규 정기호 검사 생략 불가 | R2.2 Product/E2E PASS |
| T30 | P08 | **PASS** | 원본 보존, 재승인 안내, 모의 발송 0회 | R2.2 Product/E2E PASS |
| T31 | P08 | **PASS** | 중복/차단 대상 전송 0, 취소 가능, 정상 수신자 한 번 | R2.2 Product/E2E PASS |
| T32 | P08 | **PASS** | 같은 버전과 수치. 축약판의 링크도 일치 | R2.2 Product/E2E PASS |
| T33 | P09 | **PASS** | 서로 다른 사건으로 기록. 미측정을 무반응으로 바꾸지 않음 | R2.2 Product/E2E PASS |
| T34 | P09 | **PASS** | 접근 거부·공개 본문과 분석 로그에 유출 0 | R2.2 Product/E2E PASS |
| T35 | P09 | **PASS** | 문의율 5%→약 3.3%, 시장 강세로 해석 금지 | R2.2 Product/E2E PASS |
| T36 | P10 | **NOT_RUN** | 블라인드 선호·이해도·검토시간과 표본 수 기록 | 운영 DB·실발송 금지로 NOT_RUN |
| T37 | P10 | **PASS** | 새 초안·발송 보류, 기존 승인본 조회·취소 유지, 수정 검증 후 재개 | R2.2 Product/E2E PASS |
| T38 | P01 | **PASS** | 모든 경로가 같은 심사 함수와 계약 버전을 반환한다. 수동 슬롯 손실 0 | R2.2 Product/E2E PASS |
| T39 | P01 | **PASS** | 과거 호로 채우거나 승인하지 않는다. 현재 유효 기본판만 재검 또는 초안 보류 | R2.2 Product/E2E PASS |
| T40 | P01 | **PASS** | 완결 문장 재작성·제안, 초과본 보존, 신규 승인은 96자 이내 | R2.2 Product/E2E PASS |
| T41 | P02 | **PASS** | 점수화·저장·모델 전송 전 용도별 제한. 원문이 로그와 공용 원장에 남지 않는다 | R2.2 Product/E2E PASS |
| T42 | P02 | **PASS** | 정상 시 RPC 사용, 실패 시 사유·범위 표시 및 동일 필터. 누락과 빈 결과를 분리 | R2.2 Product/E2E PASS |
| T43 | P02 | **PASS** | 앞 세 건은 당일 근거 제외. 새 정정은 정정일·이전판 명시 | R2.2 Product/E2E PASS |
| T44 | P02 | **PASS** | 원문 행 순서로 복구하지 않는다. 불명 항목 격리·다른 후보의 근거 불변 | R2.2 Product/E2E PASS |
| T45 | P03 | **PASS** | 해당 시점 활성 행 1→0→1. 이전 판 조회와 영향 재집계 | R2.2 Product/E2E PASS |
| T46 | P03 | **PASS** | 코드 집합과 차트 지역명이 동일하거나 명시적 미지원. 강남 등으로 자동 치환 0 | R2.2 Product/E2E PASS |
| T47 | P03 | **PASS** | 차이 +5%p, 최저 단정 및 미관측 지표 창작 0 | R2.2 Product/E2E PASS |
| T48 | P03 | **PASS** | 6월 말 유효값만 결합. 한 달이면 등락 표현 없음 | R2.2 Product/E2E PASS |
| T49 | P03 | **PASS** | 정정 입력이 바뀌면 새 판, 같은 입력 중복 저장 없음. 활성판 변경 내역 기록 | R2.2 Product/E2E PASS |
| T50 | P04 | **PASS** | 타 국가·다른 사건으로 귀속하지 않는다. 신규 미지원 계열은 보류 | R2.2 Product/E2E PASS |
| T51 | P04 | **PASS** | 한정어와 근거가 필요한 카드는 고객 후보에서 제외 | R2.2 Product/E2E PASS |
| T52 | P04 | **PASS** | 기간·권역·실행판 중 하나라도 다른 원자 채택 0, 자료 준비 중 안내 | R2.2 Product/E2E PASS |
| T53 | P04 | **PASS** | 세트 전환 실패와 사유 기록. 같은 범위의 유효한 기존 활성판만 유지 | R2.2 Product/E2E PASS |
| T54 | P05 | **PASS** | 어절 접합·목적어 이중화·조언 대상 변경 0. 직접 수정한 사실문 동결 | R2.2 Product/E2E PASS |
| T55 | P05 | **PASS** | 근거에서 자기 문구를 배제하고 불일치 검출, 근거 없는 교체 금지 | R2.2 Product/E2E PASS |
| T56 | P05 | **PASS** | 미완료는 미산출·보류. 전체 정상 무결함만 최고점 허용 | R2.2 Product/E2E PASS |
| T57 | P05 | **PASS** | 역할·관점 유지, 조합 전 모델 0회, 최종판 품질 재검 | R2.2 Product/E2E PASS |
| T58 | P05 | **PASS** | 표지·요약·브리핑 불일치 표시. 허용한 슬롯만 고치고 재승인 | R2.2 Product/E2E PASS |
| T59 | P06 | **PASS** | 동일 변환기로 유효한 통계 2개 유지. 금리 관측 수 2개월 표시 | R2.2 Product/E2E PASS |
| T60 | P06 | **PASS** | 10건을 무표본으로 해석하지 않는다. 상태별 주석 유지 | R2.2 Product/E2E PASS |
| T61 | P06 | **PASS** | 시계열과 값 6·2점 보전, 표·대체문구에 동일 의미 유지 | R2.2 Product/E2E PASS |
| T62 | P06 | **PASS** | 선택 문구·축·해설 일치, 대체는 명시적 재선택, 참고판 승인 차단 | R2.2 Product/E2E PASS |
| T63 | P07 | **PASS** | 예시와 근거 상태 분리, 제목만 채워도 승인 불가. 카드와 근거로 바로 이동 | R2.2 Product/E2E PASS |
| T64 | P07 | **PASS** | 수동 문구와 6건 의도 보존. 3건 초과 조립 한계를 알리고 승인 전 전수 확인 | R2.2 Product/E2E PASS |
| T65 | P08 | **PASS** | 허용 공개 필드로만 새 객체 구성, 두 경로 모두 금지 필드 0 | R2.2 Product/E2E PASS |
| T66 | P08 | **PASS** | 승인 당시 집합을 확대하지 않는다. 변경 대상 재확인·철회 제외 | R2.2 Product/E2E PASS |
| T67 | P08 | **PASS** | 부분 승인 없음, 멱등 처리, 유효 발행본 1개만 존재 | R2.2 Product/E2E PASS |
| T68 | P09 | **PASS** | 생성·통과·저장·활성 수 분리, 활성 0건. 실패를 적중으로 집계하지 않는다 | R2.2 Product/E2E PASS |
| T69 | P09 | **PASS** | 공용 원자·타사 초안 변경 0. 개인 메모와 매물 맥락은 공용 입력에 없음 | R2.2 Product/E2E PASS |
| T70 | P10 | **PASS** | 이전판/현행/신규를 분리하고 216개 누락 없이 검토, 필수 검사 미실행 0 | R2.2 Product/E2E PASS |
| T71 | P10 | **PASS** | 조립 p50/p95·정확 적중률·실패율·비용 분리, 준비 성공 일반 경로 모델 0회 | R2.2 Product/E2E PASS |
| T72 | P10 | **PASS** | 기존 승인본 보존, 영향받은 공개·예약 대기, 근거 재계산·재승인 후 재개 | R2.2 Product/E2E PASS |
