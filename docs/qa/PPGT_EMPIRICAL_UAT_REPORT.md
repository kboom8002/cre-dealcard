# 진화적 PPGT 4대 실측 아키타입 감사 리포트

- 생성 시각: 2026-12-20T08:25:03.752Z
- 실행 모드: `full` / 대상: `https://www.credeal.net` (LLM 유료 토큰 0원 결정론 루프)
- 음성 대조군: 기본 2/2 PASS · 확장 5/5 PASS
- Dirty BYOD 8시드 L3 도메인 프로브: 8/8 PASS
- 카카오 OG 300×157 썸네일: PASS (1200x630, 51KB, stdev=52.83)

## 1. 4대 실측 아키타입 R2 점수표 (`[SIMULATED]`)

| 아키타입 | 관측 여부 | R2 총점 | 과락 위험 | 사유 | 요약 |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `EMP-QA-IOS` | PROBED | **5.00** | NO | - | [SIMULATED] iOS 시니어·IA 엄격 검증형 아키타입 목표 과업 통과 (5/5.00) |
| `EMP-BRK-BYOD` | PROBED | **5.00** | NO | - | [SIMULATED] 현업 실매물 투입·체면 최우선 중개 대표 아키타입 목표 과업 통과 (5/5.00) |
| `EMP-DAY0-NEW` | PROBED | **5.00** | NO | - | [SIMULATED] 10인 UAT 신규 빈 계정 중개인 아키타입 목표 과업 통과 (5/5.00) |
| `EMP-RCV-KAKAO` | PROBED | **5.00** | NO | - | [SIMULATED] 카톡 인앱 수신 5060 건물주·매수인 아키타입 목표 과업 통과 (5/5.00) |

## 2. Dirty BYOD 8대 적대적 시드 검증 결과

| 시드 | 결과 | 상세 |
| :--- | :---: | :--- |
| `DIRTY-BYOD-01` | PASS | sibling=syn-b1, converted=1, b2Status=merged_contract |
| `DIRTY-BYOD-02` | PASS | row2fStatus=unconfirmed, depInput=missing/inactive, rentInput=missing/inactive |
| `DIRTY-BYOD-03` | PASS | memo=1850㎡ vs register=980㎡ (ratio=1.89x) |
| `DIRTY-BYOD-04` | PASS | title="성남시 분당구 정자동 근생빌딩 매각 (샘플프라자)", pnus=3, parcels=3 |
| `DIRTY-BYOD-05` | PASS | captionLeaks=0, coverId=ph-dirty-4, photoCount=4 |
| `DIRTY-BYOD-06` | PASS | propMasked=true ("서울특별시 강남구 청담동 상업용 빌딩 매각"), genericPreserved=true |
| `DIRTY-BYOD-07` | PASS | 5/5 postures clean |
| `DIRTY-BYOD-08` | PASS | goldenBad=0, negHeadline=true, negRegister=true |

## 3. P-Score 결함 우선순위 백로그

- 검출된 잠재 결함 0건.

## 4. 관측 완료 vs 미관측 경계 (`Rule 104`)

### 관측 완료 (자동 검증됨)
- DIRTY_BYOD_SEEDS 8/8 domain SSOT probes
- Negative controls NC-EMP-01..05 (L1/L2/L3 non-compensatory floor cap <= 2.85)
- Kakao OG live PNG buffer downscaled to 300x157 (https://www.credeal.net/api/og/deal/5c0ca5e0-0001-4000-8000-000000000008/kakao-v2)
- EMP-QA-IOS 390x844 (16px + 21px xlarge) 5대 공간 실브라우저 순회 (https://www.credeal.net, 쓰기 차단 9건)
- EMP-DAY0-NEW 1280x800 빈 상태 진입 (/dealcards?fresh=1, /im?fresh=1, https://www.credeal.net)
- EMP-RCV-KAKAO 카톡 인앱 390x760 공개 /dc & /im-lite 실브라우저 점검 (https://www.credeal.net, 스크롤+lazy 이미지 대기 후)

### 미관측 / 수동 확인 필요
- 실제 iPhone iOS Safari / 카카오톡 네이티브 앱 웹뷰 캐시 및 소프트 키보드 애니메이션 체감 (수동 실기기 확인 필요)
- R3 반아첨 LLM 심판 (--with-llm-judge, 유료 토큰 0원 정책으로 본 실행에서 생략)
