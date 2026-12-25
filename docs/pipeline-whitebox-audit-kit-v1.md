# 시장동향 · 뉴스 수집/분석 · 뉴스레터 작성 파이프라인 3-LLM 화이트박스 감사 키트 (v1.0)

## 개요
본 가이드는 시장동향(`src/domain/trends/`), 외부 데이터·뉴스 수집(`src/domain/external/`), 에디토리얼 단일 SSoT(`src/domain/editorial/`), 뉴스레터 v12 작성·게이트·크론(`src/domain/magazine/v11/`, `src/app/api/cron/`) 전체 파이프라인을 **Claude · ChatGPT · Gemini 3대 프론티어 LLM에 화이트박스(실제 코드 + 실DB 무균 증거팩)로 교차 감사**받기 위한 표준 절차입니다.

## 키트 재생성 명령
```powershell
npm run qa:pipeline:whitebox-kit
```
- 읽기 전용으로 실행되며 DB를 수정하지 않습니다.
- 시크릿(`sk-`, `AIza`, JWT, `sbp_`) 및 개인정보(이메일·전화번호) 정규식 무균 스캔(`0건`)을 통과해야만 파일이 생성됩니다.
- 실데이터 스냅샷을 포함한 산출물은 커밋 제외 경로인 `.data/pipeline-whitebox-audit/`에 저장됩니다.

## 프론티어 LLM별 투입 파일 매핑

3개 LLM 모두 아래 **공통 첨부 파일 2개**를 함께 업로드한 뒤, 각 역할 전용 프롬프트를 붙여넣어 실행합니다.

### 공통 첨부 파일 (2종)
1. `.data/pipeline-whitebox-audit/01-pipeline-code-whitebox.md` — 3계층 핵심 코드 원문 + 도메인 파일·LOC 인벤토리 + 5대 병목 정의
2. `.data/pipeline-whitebox-audit/02-live-db-sample-pack.json` — 운영 DB `external_news` 최근 60건(SSoT 차단 사유 태그 포함), `market_macro_series` 최신값, 통건물 실거래 25건, 대표 검증 발행본 4종

### 모델별 전용 프롬프트 (3종)
| 대상 LLM | 프롬프트 파일 | 중점 감사 역할 |
|:---|:---|:---|
| **Claude** | `.data/pipeline-whitebox-audit/ready-prompts/01-claude-prompt.md` | 데이터 저널리즘 스토리 아톰 합성 · `UnifiedRegionalMarketSnapshot` ↔ `FactPackV11` 단일 스냅샷 통합 · `v3~v10` 레거시 40여 파일 감산 로드맵 |
| **ChatGPT** | `.data/pipeline-whitebox-audit/ready-prompts/02-chatgpt-prompt.md` | 과거 기사·거시 수치 불일치 차단(Temporal & Macro-SSOT Cross-Check) · 권역 간 단작화 방지 `TopicRanker` 수식 · `vercel.json` 크론 토폴로지 및 토큰/지연 최적화 |
| **Gemini** | `.data/pipeline-whitebox-audit/ready-prompts/03-gemini-prompt.md` | 한국 30억~300억 빌딩 1차 알파 공공/공시 소스(`OpenDART`, 도시계획, 세움터 인허가, 경매/공매, 고시공고) 확장 및 8권역×5채널 정밀 검색식 개편 |

## 회수 및 3자 합의 반영 절차
1. 각 LLM으로부터 **한국어 심층 설계 마크다운 + `cre-pipeline-whitebox-audit/1.0` JSON 블록**을 회수합니다.
2. 3자 합의된 P0/P1 아키텍처 개선안을 도메인 헌법([00-domain-constitution.md](file:///c:/Users/User/cre-dealcard/.agents/rules/00-domain-constitution.md))과 대조하여 단계별 구현 및 회귀 게이트로 반영합니다.
