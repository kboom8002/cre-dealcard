# golden: 뉴스레터 글의 본보기

해설서(`guide/`)의 규칙대로 쓴 글을 모았다. LLM에게 예시로 주거나 회귀 테스트에 쓴다.

## 먼저 알 것

- 수치는 2026년 12월 5일 시점의 기사에서 뽑은 픽스처다. 현재 사실로 쓰지 않는다.
- 글은 형식과 문체의 본보기다. 새 글의 수치는 그 호의 `facts`와 `conversions`에서만 꺼낸다.
- 규칙과 예시가 어긋나 보이면 해설서의 규칙이 우선이다.

## 파일

| 파일 | 내용 |
|---|---|
| `issues.json` | 사실 묶음(`sources`, `facts`, `conversions`, `signals`)과 호 12개. `guide/06-data-contract.md` 6.1의 `GoldenBundle` 모양 |
| `issues.md` | 같은 호를 글로 펼친 것. 호마다 톤 기록과 쓴 장치 |
| `items.jsonl` | 분류 7 × 톤 3 = 21개 항목. `tone_applied`가 `tone_intent`와 다르면 `lock`에 이유가 있다 |
| `rewrites.jsonl` | 기계가 쓴 티가 나는 문장을 고친 쌍. `after`가 null이면 지운다 |
| `counterexamples.jsonl` | 반례. `bad`, 어긴 규칙, 까닭, 고친 글 |
| `lexicon.json` | 온도 부호 표, 쓰지 않는 말, 톤별 어휘, 표지 패턴, 더한 용어 |

## 호 12개

| 묶음 | 호 | 무엇을 보여 주나 |
|---|---|---|
| `dA` 일간, 11월 26일 | `g-dA-pos`, `g-dA-neu`, `g-dA-neg` | 필수 소식뿐인 날. 긍정 요청이 중립으로 나간다 |
| `dB` 일간, 12월 2일 | `g-dB-pos`, `g-dB-neu`, `g-dB-neg` | 방향이 갈리는 통계. 제목과 첫 문장에 무엇을 두느냐로 온도가 갈린다 |
| `w` 주간, 12월 1주 | `g-w-pos`, `g-w-neu`, `g-w-neg` | 필수 소식의 글은 그대로 두고 순서와 둘째 소식으로 조절한다 |
| `m` 월간, 12월호 | `g-m-pos`, `g-m-neu`, `g-m-neg` | 이달의 흐름과 짧은 소식 선택이 더해진다. 점검표와 차트 자료는 같다 |

## 예시를 고르는 규칙 (guide/07의 7.5)

| 쓰는 자리 | 고르는 것 | 수 |
|---|---|---|
| 항목 작성 | `items.jsonl`에서 `category`와 `tone_applied`가 같은 항목 | 1~2 |
| 제목, 한 줄, 요약 줄, 이달의 흐름 | `issues.json`에서 `edition`과 `tone.applied`가 같은 호의 그 요소 | 1 |
| 다시 쓰기 | 검증에 걸린 표지 번호와 `rule`이 같은 `rewrites.jsonl`의 쌍 | 2~3 |
| 필수 소식, 확정 전 제도 소식 | `lock`이 있는 항목 | 1 |

반례는 프롬프트에 넣지 않는다. 나쁜 글을 보여 주면 따라 쓸 수 있다.

## 테스트로 쓰기

- `issues.json`은 `GoldenBundle.parse`를 통과해야 한다.
- 호마다 `guide/08-validation.md`의 V-01~V-61을 돌려 오류가 0이어야 한다. 월간 세 호의 V-24 두 건과 V-46 두 건은 뜨는 것이 맞는 경고다.
- 같은 묶음의 세 호를 온도 점수(V-59)로 줄 세우면 긍정 > 중립 > 부정이어야 한다. `g-dA-pos`는 중립과 같다.
- `rewrites.jsonl`의 `before`는 `markers_found_in_before`의 표지가 잡혀야 하고, `after`는 표지가 없어야 한다.
- 규칙이나 어휘 사전을 바꾸면 이 폴더를 다시 돌려 본다. 참고 구현은 `tools/verify_golden.py`다.

## 아직 하지 않은 것

- 톤을 가리고 사람에게 읽히는 시험.
- 따뜻한 달의 사실 묶음.
- 원 발표 자료(서울시 보도자료 등)로 다시 확인하기. 지금의 사실은 기사에서 뽑았다.
