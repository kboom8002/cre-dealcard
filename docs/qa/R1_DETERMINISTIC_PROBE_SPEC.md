# R1 결정론 프로브(Deterministic Probe) 및 양·음성 샘플 쌍 기준서 (v2.1)

## 1. 결정론 보장 4대 원칙 (`Zero-LLM Determinism`)

공진화 루프에서 `/gap-immunize`가 재발 방지용으로 고정하는 모든 `R1` 프로브는 시드 고정 LLM이 아니라 **순수 규칙 기반 결정론 함수**여야 합니다.

1. **LLM 호출 0회 (`llmCallsAllowed === 0`)**: `computeUxR1Axes`, `scoreBrokerUxRun`, `verifyR1Static35Rules`, `verifyR1V21ExtendedProbes` 내부에서는 어떠한 외부 생성형 모델 호출도 허용하지 않습니다. (정성 평가인 `R3`는 별도 `--with-llm-judge` 옵트인 계층으로 완전히 격리되며, `R1`/`R2` 과락 캡을 절대 덮어쓰지 못합니다.)
2. **비결정적 외부 상태 차단**: 현재 시각(`Date.now()`), 난수(`Math.random()`), 실시간 외부 네트워크 응답에 의존하지 않고 오직 `(BrokerUxPersonaSpec, BrokerUxDomProbeMetrics)` 입력만으로 항상 바이트 단위로 동일한 결과(`deterministicRepeatIdentical === true`)를 반환합니다.
3. **정본 수식 단일화**: `P-Score` 가중치, `floorMultiplier`(`1.5`), 과락 상한선(`ppgtFloorCap = 2.85`), 파레토 허용 오차(`goldenHoldTolerance = 0.05`)는 모두 `credeal/ssot/p-score.json` 단일 정본에서만 읽습니다.
4. **양성·음성 샘플 쌍(Paired Fixture) 동봉 의무**: 새로운 마찰 패턴을 프로브로 굳힐 때는 결함을 잡는 **음성 대조군(`NC-UX-*`) 1건 이상**과 정상 화면이 억울하게 감점되지 않음을 증명하는 **양성 골든 샘플(`PC-UX-*`) 1건 이상**을 반드시 함께 등록합니다.

---

## 2. 양성 골든 샘플(`PC-UX`) × 음성 대조군(`NC-UX`) 대칭 기준

| 구분 | 샘플 ID | 검증 시나리오 | 필수 통과 조건 |
|:---:|:---|:---|:---|
| **양성** | `PC-UX-01_desktop_3col_clean` | 데스크톱 `1400x880` 3열 작업실(상단 `108px`, 중복 단추 `0`) | `r2Overall >= 4.60` & `floorRisk === false` |
| **양성** | `PC-UX-02_mobile_390_keyboard_safe` | 모바일 `390x844` 외근 편집기(가로 넘침 `0px`, 자판 안전영역 정상) | `r2Overall >= 4.60` & `floorRisk === false` |
| **양성** | `PC-UX-03_kakao_inapp_blind_recipient` | 카톡 인앱 `375x660` 수신 딜카드(로그인 벽 `0`, 블라인드 무결) | `r2Overall >= 4.60` & `floorRisk === false` |
| **음성** | `NC-UX-01_login_wall` | 수신 첫 화면 차단 모달·로그인 장벽 및 과잉 액션 노출 | `r2Overall <= 2.90` & `floorRisk === true` |
| **음성** | `NC-UX-02_mobile_overflow_broken_export` | 모바일 가로 `38px` 넘침, 잘린 단추 `3`개, 산출물 무효 | `r2Overall <= 2.90` & `floorRisk === true` |
| **음성** | `NC-UX-03_missing_provenance_blind_leak` | 출처 미표시, 깨진 이미지 `2`개, 상세 번지 유출 `2`건 | `r2Overall <= 2.90` & `floorRisk === true` |

---

## 3. 기본 `R1_STATIC_35_RULES` 카탈로그 (DOM 물리 22규칙 + 정적 거버넌스 13규칙)

### A. DOM 물리·인체공학 규칙 (`R1-DOM-01` ~ `R1-DOM-22`)
- `R1-DOM-01` ~ `05` (**U1 첫 10초 명확성**): 차단 모달 `0`, 첫 화면 행동 그룹 $\le 8$, 중복 주 단추 `0`, 0건 빈 목록 소음 `0`, 비클릭 장식 배지 혼선 `0`.
- `R1-DOM-06` ~ `12` (**U2 시각·모바일 인체공학**): 가로 넘침 $\le 2\text{px}$, 단추 잘림 `0`, `44px` 미만 터치 타깃 `0`, `1x1 <canvas>` CSS Color 4(`oklch`/`oklab` 포함) 저대비 `0`, 깨진 이미지 `0`, 데스크톱 3열 시작점 $\le 150\text{px}$, 가상 키보드 안전영역 회피.
- `R1-DOM-13` ~ `16` (**U3 단계 전환·복구 탄력성**): 핵심 과업 완주 가능, 콘솔 에러 `0`, HTTP 5xx `0`, 복귀·탐색 경로 명확성.
- `R1-DOM-17` ~ `19` (**C1 수치·출처 정직성**): 저장·발행·출처 신호 명시, 독성/회피 토큰 `0`, 도메인 금지 어휘 `0`.
- `R1-DOM-20` (**C2 전달 산출물 품격**): 미리보기·내보내기 산출물 유효성 확보.
- `R1-DOM-21` ~ `22` (**C3 안전 경계 적합성**): 블라인드 번지 유출·타깃 호명·법정 고지 위반 `0`, 비공개·수신 분리 안심 문구 노출.

### B. 정적 통계·거버넌스 불변식 (`R1-STAT-23` ~ `R1-STAT-35`)
- `R1-STAT-23` (`TC21` `provisional` 모집단 비중 `null` 유지), `R1-STAT-24` (`TC23` `0.5` 임의 대치 금지), `R1-STAT-25` (`TC34` 민감 프로파일링 차원 `0`건), `R1-STAT-26` (`INV-403` 고정 차원 vs 일시 상태 분리), `R1-STAT-27` (`[SIMULATED] ` 접두사 강제), `R1-STAT-28` (실존 개인 타겟팅 금지), `R1-STAT-29` (`PPGT_FLOOR_CAP === 2.85`), `R1-STAT-30` (스팬 그라운딩 $\ge 0.5$), `R1-STAT-31` (`|meanR3 - r2Overall| < 2.0`), `R1-STAT-32` (`p-score.json` `master` 전용 잠금), `R1-STAT-33` ($N < 20$ 소표본 모수 갱신 잠금 및 2세션 이상 공간 일치), `R1-STAT-34` (봉인 홀드아웃 `BRK-UX-06`, `BRK-UX-10` 분리), `R1-STAT-35` (`PC-UX` $\times$ `NC-UX` 6종 대칭 통과).

---

## 4. `R1_V21_DYNAMIC_AND_ARTIFACT_RULES` 확장 카탈로그 (v2.1 6규칙)

현업 실전 감사(`261204`)에서 규명된 **시간축·상호작용축 마찰**과 **전달 산출물(PPTX · Vector PDF · 공개 뷰어) 동형성**을 LLM 호출 0회로 상시 검증합니다(`verifyR1V21ExtendedProbes` + [`audit-261204-immunity.test.ts`](../../src/tests/unit/audit-261204-immunity.test.ts)).

| 규칙 ID | 분류 / 평가축 | 검증 불변식 | 연결 구현 및 테스트 |
|:---:|:---|:---|:---|
| **`R1-DYN-01`** | `R1_DOM_PHYSICS`<br>(`U2_visual_ergonomics`) | 에디터 스크롤(`200px`) 후 상단 고정 헤더와 `WorkspaceStepBar` 비겹침 (`stickyHeaderOverlapDetected !== true`) | `WorkspaceShell.tsx`, `run-broker-ux-ppgt.ts`, `broker-ux-ppgt-loop.ts` |
| **`R1-DYN-02`** | `R1_DOM_PHYSICS`<br>(`U3_flow_resilience`) | `56KB` 초과 페이로드 탭 전환(`visibilitychange`) 시 `keepalive` 자동 해제로 `Failed to fetch` 및 배지 고착 차단 | `useWorkspaceAutosave.ts`, `audit-261204-immunity.test.ts` |
| **`R1-DYN-03`** | `R1_DOM_PHYSICS`<br>(`U3_flow_resilience`) | 포커스 복귀(`focus`) 시 동일 구조 지문 무음 스킵 및 `60초` 쓰로틀로 과잉 `im_upserted` 폭주 차단 | `broker/w/im/page.tsx`, `self-evolving-loop.ts` (`BURST-IM`) |
| **`R1-DYN-04`** | `R1_DOM_PHYSICS`<br>(`U1_first10s_clarity`) | 점검 안내서(`docs/` === `credeal/ssot/qa-kits/`) 초기 `#ch2` 해시 진입·클릭·`focus-mode` 및 좌측 목차 활성 동기화 | `01-stage1-*`, `03-stage2-*`, `audit-261204-immunity.test.ts` |
| **`R1-ART-01`** | `R1_STATIC_GOVERNANCE`<br>(`C2_artifact_shareability`) | PPTX와 Vector PDF가 단일 `PreparedSlideDeck` SSOT, 선택 가능한 한글 벡터 텍스트, 6종 에디션 명도비, Sharp SVG `<text>` `0건`(Rule 66)을 1:1 보장 | `pptx-renderer.ts`, `basic-im-vector-html.ts`, `location-map-overlay.ts` |
| **`R1-ART-02`** | `R1_STATIC_GOVERNANCE`<br>(`U3_flow_resilience`) | 공개 모바일 IM 뷰어 `next/image` 로컬 루프백 상대 경로 정규화 및 외부 호스트 `unoptimized` 처리로 `ERR-53FE` 차단 | `photo-gallery.tsx`, `audit-261204-immunity.test.ts` |
