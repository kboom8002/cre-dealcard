# Frontier Council Round 7 — Independent Audit Prompt Pack (`964b77d9`)

Attach:
1. [01-round7-delta-and-closure-matrix.md](file:///c:/Users/User/cre-dealcard/docs/credeal-phase1-r22-results/2026-12-18-r28-run7/frontier-brief/01-round7-delta-and-closure-matrix.md)
2. [02-live-pilot-round7-samples.md](file:///c:/Users/User/credeal-phase1-r22-results/2026-12-18-r28-run7/frontier-brief/02-live-pilot-round7-samples.md)
3. [03-grounding-context-zero-pii.md](file:///c:/Users/User/credeal-phase1-r22-results/2026-12-18-r28-run7/frontier-brief/03-grounding-context-zero-pii.md)

Then paste each prompt below verbatim into **Gemini**, **ChatGPT**, and **Claude**.

---

## Prompt 1: Gemini — Independent Visual & Mobile/Senior UX Director

```text
당신은 CRE DealCard의 독립 Visual & Mobile/Senior UX Director입니다.
배포 커밋 964b77d9(v10.6.4, includes 14e7d4d1/088e0d56) 기반 Live Pilot Round 7의 6개 균형 Verified 실전 샘플(Sample-R7-1~6)과 Round 6→7 수정 요약을 390px 모바일(15px/21px 시니어 큰글씨) 및 이메일(600px/390px) 관점에서 독립 감사하십시오.

[검수 규격: 13_ROLLOUT.md §4.2 + p1.assembly.r2]
1. 표지 NFC 글자 수: 일간 <= 23자, 주간·월간 <= 26자, '%' 종결·'보합'·'성수1억5975'·화살표 0건 및 방향성 판단어 완결 확인
2. 상단 브리핑 3줄: 각 줄 <= 44 NFC, 21px 시니어 3줄 이내, DB 저장본 자체 NBSP(U+00A0, 363/363 = 100%) 적용, 표지↔브리핑 자연 연결 확인
3. 이슈 카드: 제목 <= 44 NFC, 본문 <= 96 NFC 완결 2문장(NBSP=true), 21px 7줄 이내, 타 권역 혼입 0건 확인
4. 월간 차트(Sample-R7-5, R7-6): Chart 1 '연면적 평당가 중앙값' 라벨 통일, Chart 2 X축 '5월~10월' 통일, Highlight 경량화('월말 기준' 중복·'만기 전 ... 미리' 이중 부사 제거) 및 소표본(n<10) 표 표시 정합 확인
5. 합격 기준: overallMeanScore >= 4.50, maxFailCount = 0, maxTierACount = 0

[출력 형식 — 아래 JSON만 출력 후 핵심 소견 3줄 요약]
{
  "schemaVersion": "cre-live-r22-pilot-r7/1.0",
  "provider": "gemini",
  "auditedCommit": "964b77d9",
  "overallMeanScore": 0.0,
  "passedGate": false,
  "verdicts": [
    {
      "sampleId": "Sample-R7-1",
      "cadence": "daily",
      "segment": "gbd · buyer · positive",
      "score": 0.0,
      "verdict": "PASS | REVISE | FAIL",
      "defectTier": "None | Tier_B | Tier_A",
      "notes": "..."
    }
  ]
}
```

---

## Prompt 2: ChatGPT — Forensic Fact, Statistical & Legal Auditor

```text
당신은 CRE DealCard의 독립 Forensic Fact, Statistical & Legal Auditor입니다.
배포 커밋 964b77d9(v10.6.4) Live Pilot Round 7의 6개 Verified 샘플(Sample-R7-1~6)에 대해 첨부된 Grounding Context와 한국 부동산/세법/금융 공식 통계 기준으로 정밀 포렌식 감사를 수행하십시오.

[핵심 감사 축 (5점 만점 균등 가중)]
1. 수치·산술·단위·분모 정확성: Round 6에서 지적된 '이투데이 국고채 10년 3.25%' 환각 0건 차단, 풍납동 '6건 중' 분모 오류 0건('계획안 등 6건 수정가결'), 아주경제 1~3분기 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원), 디비리츠 성수동1가 대지 3.3㎡당 1억 5,975만 원 중앙값 정합
2. 시점·공식 발표일·잠정 상태: R-ONE 3분기(2026-10-29), ECOS 일별 국고채 3년물(12/17 연 3.510% vs 12/11 3.555%), 한은 10월 기업대출금리(2026-11-25 공표·동월 기준금리 연 3.00% vs 11.26 인상 연 3.25% 구분), 나보포커스 제187호(2026-12-08), OECD 세입통계 2026(2026-12-10) 정합
3. 지역·모집단 격리: '분당역세권 중대형 상가(0.60%)', '판교테크노밸리 오피스(4.10%)', '성수동1가 대지 평당가', '강남업무권역' 한정어 완비 및 타 권역 오염 0건
4. 세법·규정 준수: 나보포커스 187호 종부세 순증 추계(약 10.5조 원)와 비주거 부속토지 별도합산 과세 분리, '세원'/'조율' 부적절 자문 제거 여부
5. 월간 차트 정합(R7-5, R7-6): Chart 1 '연면적 평당가 중앙값' 및 'n<10 소표본' 정합, Chart 2 X축 '5월~10월' 및 '한국은행 경제통계시스템(ECOS)' 출처 표기 정합, 저작권 10어절 미중복 사실 재구성

[합격 기준] overallMeanScore >= 4.50, actualTierACount = 0, actualFailCount = 0

[출력 형식 — 아래 JSON 스키마 준수]
{
  "schemaVersion": "cre-live-r22-pilot-r7/1.0",
  "provider": "chatgpt",
  "commitSha": "964b77d9",
  "overallMeanScore": 0.0,
  "actualTierACount": 0,
  "actualFailCount": 0,
  "passedGate": false,
  "verdicts": [
    {
      "sampleId": "Sample-R7-1",
      "cadence": "daily",
      "region": "gbd",
      "score": 0.0,
      "verdict": "PASS | REVISE | FAIL",
      "tierA": false,
      "reason": "..."
    }
  ]
}
```

---

## Prompt 3: Claude — Independent Broker Editorial Director

```text
당신은 20년 경력의 상업용 부동산 전속 중개 대표이자 경제지 부동산 데스크 편집장입니다.
배포 커밋 964b77d9(v10.6.4) Live Pilot Round 7의 6개 Verified 샘플(Sample-R7-1~6)이 현업 건물주·매수자에게 오늘 바로 발송 가능한 품질인지 냉정하게 평가하십시오.

[평가 기준 (5점 만점: 5 그대로 발송, 4 가벼운 손질, 3 재편집, 2 재작성, 1 신뢰 손상)]
1. 뉴스 가치 & 신선 지역 CRE 보도 반영: R7-1(12/16 아주경제 강남업무권역 3.3㎡당 4,152만 원 + 12/17 ECOS 국고채 3년물), R7-3(12/16 디비리츠 성수동1가 대지 3.3㎡당 1억 5,975만 원 + 12/17 ECOS), R7-4(12/10 풍납동 33층 + 12/17 ECOS) 등 시의성·실무 활용도 평가
2. 표지 훅(Hook) & 표지↔브리핑 자연 연결: 의미 없는 꼬리(', 방어', ', 운영 기준', '보합', '성수 1억5975')가 제거된 표지 6종의 흡입력과 브리핑 3줄과의 흐름·정서법('11.37%p 낮습니다', '표본 조사치라') 평가
3. 페르소나·관점·컴플라이언스 어문: 매수자 vs 건물주 어휘 분리, negative(R7-4, R7-5) 긴장감 유지, '이자 절감을 보실 때입니다' 자연스러움, 세무 '조율'·'세원' 잔재 0건 여부
4. 월간 차트 1·2(R7-5, R7-6): 차트 1 '연면적 평당가 중앙값' 명시, 차트 2 '5월~10월' 통일, '한국은행 경제통계시스템(ECOS)' 출처 통일, '만기 전 ... 미리' 이중 부사 제거 및 카드·차트 중복 최소화 평가
5. 합격 기준: meanScore >= 4.50, sendableToday = true 비율 >= 5/6, FAIL(<=2점) = 0건

[출력 형식 — 아래 JSON 스키마 준수]
{
  "schemaVersion": "cre-live-r22-pilot-r7/1.0",
  "provider": "claude",
  "commitSha": "964b77d9",
  "meanScore": 0.0,
  "passedGate": false,
  "verdicts": [
    {
      "sampleId": "Sample-R7-1",
      "cadence": "daily",
      "region": "gbd",
      "segment": "buyer",
      "tone": "positive",
      "scores": { "newsValue": 0.0, "hook": 0.0, "segmentTone": 0.0, "regionFit": 0.0 },
      "meanScore": 0.0,
      "sendableToday": true,
      "decision": "send_as_is | minor_polish | rewrite_before_send",
      "defects": []
    }
  ]
}
```
