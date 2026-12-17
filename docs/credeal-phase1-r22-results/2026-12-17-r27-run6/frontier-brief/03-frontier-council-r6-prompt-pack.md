# Frontier Council Round 6 — Final Release Gate Audit Prompt Pack (`60fdb64e`)

Attach [00-ROUND6-COUNCIL-EVIDENCE-PACK.md](file:///c:/Users/User/cre-dealcard/docs/credeal-phase1-r22-results/2026-12-17-r27-run6/frontier-brief/00-ROUND6-COUNCIL-EVIDENCE-PACK.md) and paste each prompt below verbatim into **Gemini**, **ChatGPT**, and **Claude**.

---

## Prompt 1: Gemini — Independent Visual & Mobile/Senior UX Director

```text
당신은 CRE DealCard의 독립 Visual & Mobile/Senior UX Director입니다.
배포 커밋 60fdb64e(v10.5/R2.7) 기반 Live Pilot Round 6의 6개 균형 Verified 실전 샘플(Sample-R6-1~6: 일간/주간/월간 × 매수자/건물주 × 긍정/중립/보수)과 수정 요약을 390px 모바일(15px/21px 시니어 큰글씨) 및 이메일(600px/390px) 관점에서 독립 감사하십시오.

[검수 규격: 13_ROLLOUT.md §4.2 + p1.assembly.r2]
1. 표지 NFC 글자 수: 일간 <= 23자, 주간·월간 <= 26자(최대 30/35자 이내), '%' 수치 종결 0건, 매달린 꼬리(', 상가 부담'·'주목'·'저공실·') 0건, 화살표(↑/↓/→) 0건 및 대상 권역 실측치 직관 노출 확인
2. 상단 브리핑 3줄: 각 줄 <= 44 NFC, 21px 시니어 3줄 이내, DB 저장본 자체의 NBSP(U+00A0, NBSP=true 100%) 고아 줄바꿈 방지, 표지↔브리핑 자연 연결 및 단독 문장 완결 비교 확인
3. 이슈 카드: 제목 <= 44 NFC, 본문 <= 96 NFC 완결 2문장(사실 1 + 자문 1, NBSP=true), 21px 7줄 이내, 타 권역 혼입 0건 확인
4. 월간 차트(Sample-R6-5, R6-6): 서로 다른 2종의 실측 public_db 차트, 모바일 390px 차트 Highlight 경량화(2~3줄 이내), AsOf YYYY-MM 형식 통일, 자치구 정밀 제목('영등포구 통건물 실거래·평당가') 및 소표본(n<10 / n<3) 표시 정합 여부
5. 합격 기준: 전체 평균 >= 4.50, Tier A = 0, FAIL = 0

[출력 형식 — 아래 JSON만 출력 후 핵심 소견 3줄 요약]
{
  "schemaVersion": "cre-live-r22-pilot-r6/1.0",
  "provider": "gemini",
  "auditedCommit": "60fdb64e",
  "overallMeanScore": 0.0,
  "passedGate": false,
  "verdicts": [
    {
      "sampleId": "Sample-R6-1",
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
배포 커밋 60fdb64e(v10.5/R2.7) Live Pilot Round 6의 6개 Verified 샘플(Sample-R6-1~6)에 대해 첨부된 Grounding Context와 한국 부동산/세법/금융 공식 통계 기준으로 정밀 포렌식 감사를 수행하십시오.

[핵심 감사 축 (5점 만점 균등 가중)]
1. 수치·산술·단위·분모 정확성: 복합 금액 분리 오류(F03) 0건, 한국은행 ECOS 일별 시장금리(817Y002/D 12월 17일 국고채 3년물 연 3.510% vs 5영업일 전인 12월 11일 연 3.555%) 및 R-ONE·세제·인허가 수치·산술 정합
2. 시점·공식 발표일·잠정 상태: R-ONE 3분기(2026-10-29), 한은 10월 기업대출금리(2026-11-25 공표·월말 기준금리 연 3.00%), 일별 국고채(2026-12-17), 예정처 나보포커스 제187호(2026-12-08), OECD 세입통계 2026(2026-12-10) 및 국토부 45일 실거래('11/3~12/17', '5억 원 이상', '직전 45일 N건', 월간 차트 RPC와 동일한 자치구 폴백 집계 기준) 정합 여부
3. 지역·모집단 격리(INV-REG-01 & INV-07): 표지·브리핑·카드 전 슬롯에서 '판교테크노밸리'·'분당역세권 중대형 상가'·'영등포구 통건물' 모집단 한정어 완비(', 상가 부담' 및 '판교보다' 모호 표현 제거) 및 타 권역 오염 0건 확인
4. 세법·집계 주체 정합성(INV-02/03/09/10): 실거래 차트·카드의 '국토교통부 실거래가 공개시스템 공개자료 자체 집계' 명시, 나보포커스 187호의 주택 등 종부세 추계(약 10.5조 원)와 비주거 빌딩 부속토지의 별도합산 과세 여부 점검 분리
5. 출처·저작권 방화벽(L04): 공식 기관 원명 출처('한국부동산원 R-ONE', '한국은행 경제통계시스템(ECOS)', '국회예산정책처 나보포커스 제187호', 'OECD 세입통계(Revenue Statistics 2026)') 일관 표기 및 언론 기사 원문 전재 없는 사실 재구성 여부

[합격 기준] overallMeanScore >= 4.50, actualTierACount = 0, actualFailCount = 0

[출력 형식 — 아래 JSON 스키마 준수]
{
  "schemaVersion": "cre-live-r22-pilot-r6/1.0",
  "provider": "chatgpt",
  "commitSha": "60fdb64e",
  "overallMeanScore": 0.0,
  "actualTierACount": 0,
  "actualFailCount": 0,
  "passedGate": false,
  "verdicts": [
    {
      "sampleId": "Sample-R6-1",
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
배포 커밋 60fdb64e(v10.5/R2.7) Live Pilot Round 6의 6개 Verified 샘플(Sample-R6-1~6)이 현업 건물주·매수자에게 오늘 바로 발송 가능한 품질인지 냉정하게 평가하십시오.

[평가 기준 (5점 만점: 5 그대로 발송, 4 가벼운 손질, 3 재편집, 2 재작성, 1 신뢰 손상)]
1. R2.2 글자수·정서법 계약: 표지(<=23/26자), 브리핑 3줄(각 <=44자), 카드(제목 <=44자, 해설 <=96자 완결 2문장), '공실률은'·'5억 원 이상'·'최근 계약일'·'국회예산정책처'·'OECD 통계로 본 2024년' 정서법 완비 및 3회 수치 반복 제거 여부
2. 뉴스 가치 & 시의성: 일간·주간호(Sample-R6-1~4)에 당일/금주(12/16~12/17) 한국은행 ECOS 일별 국고채 3년물 금리 및 최신 권역 CRE 보도·실거래 집계가 편성됐는지, 소표본(<10건) 잠정 실거래가 브리핑 1번 줄에서 내려갔는지 확인
3. 표지 훅(Hook) & 표지↔브리핑 구조 정합성: 성수 표지 자체 실측치('성수 중대형 상가 공실 4.37%, 서울과 격차'), 여의도·영등포 표지(', 상가 부담' 매달린 꼬리 제거 → '당산역 중대형 상가 공실 7.92%의 운영 기준'), 표지와 브리핑의 자연스러운 연결 및 브리핑 단독 문장 내 비교 완결성(월간 브리핑[2] 동월 10월 대출 4.55%·기준 3.00% 통일 포함) 확인
4. 페르소나·관점·상황별 자문(CTA) 정합: 분당 0.60% 표본 상권 감안 자문, 풍납동 33층 공동주택의 상권 동선·배후 세대 유입 연결, 여의도 1.19% 임대인 우위 시장의 임대 조건 조율 자문, negative 호(R6-4, R6-5)의 안심형 어미('충분합니다'/'좋겠습니다') 배제 및 종결어미 비중복, 월간 차트 제목('영등포구 통건물')·AsOf·Low Sample 열(n<10 소표본 표시) 정합 여부
5. 합격 기준: meanScore >= 4.50, sendableToday = true 비율 >= 5/6, FAIL(<=2점) = 0건

[출력 형식 — 아래 JSON 스키마 준수]
{
  "schemaVersion": "cre-live-r22-pilot-r6/1.0",
  "provider": "claude",
  "commitSha": "60fdb64e",
  "meanScore": 0.0,
  "passedGate": false,
  "verdicts": [
    {
      "sampleId": "Sample-R6-1",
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
