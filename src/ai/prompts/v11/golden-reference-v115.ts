/**
 * src/ai/prompts/v11/golden-reference-v115.ts
 *
 * Verified Golden Exemplars from v11.5 Unified (for style/structure reference ONLY).
 * Explicitly tagged `mode: 'fixture'` so live pipelines can never inject these numbers as facts.
 */

export const GOLDEN_HEADLINE_PATTERNS_V115 = [
  {
    pattern: "대비",
    example: "방배 상가 229억 통매각 유찰… 38년 된 서초 통건물은 119억 거래",
  },
  {
    pattern: "대칭",
    example: "파는 쪽도 사옥, 사는 쪽도 사옥… 내년 오피스 매물 15.9조",
  },
  {
    pattern: "내 돈 환산",
    example: "5년 전 3%대 대출 만기… 10억당 연 이자 1,540만 원 더 드는 대환",
  },
  {
    pattern: "통념 뒤집기",
    example: "2016년식 1.1억, 80년대식 2.16억… 강남 땅값 가른 용도지역",
  },
] as const;

export const GOLDEN_STYLE_EXEMPLAR_V115 = {
  mode: "fixture" as const,
  note: "문장 호흡과 2-Zone 분리 구조 참고용. 이 안의 수치·지명은 실호 작성 시 절대 복사 금지.",
  briefingStructure: [
    "결론부터 말씀드리면, 통매각 호가와 실제 실수요 거래 사이의 눈높이 차이가 커지고 있습니다.",
    "유형별·용도별 기준이 뚜렷하게 갈리고 있어 같은 권역에서도 일괄 비교가 어렵습니다.",
    "금리 변동성이 이어지는 만큼 자금 조달 가정은 최신 시장 지표로 다시 맞추는 편이 정확합니다.",
  ],
  zoneAExample:
    "입찰에 나선 매도 측과 매수 측의 가격 간격이 실제 개찰 결과로 확인되었습니다. 같은 시기 인근에서 체결된 거래는 규모와 용도 조건이 달랐던 만큼 단일 건으로 권역 전체 방향을 단정하기는 어렵습니다.",
  zoneBExample:
    "같은 권역이라도 매각 방식과 용도지역에 따라 가격 구간이 달라집니다. 실제 비교 사례와 잔금 조건을 함께 확인하시면 적정 협상 범위를 좁히는 데 도움이 됩니다.",
} as const;
