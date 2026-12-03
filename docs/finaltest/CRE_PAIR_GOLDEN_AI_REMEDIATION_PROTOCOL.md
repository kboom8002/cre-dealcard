# CRE-DealCard · 인간 페어 골든 피드백 기반 AI 완전 고도화 환류 규약 (`v1.0`)

본 문서는 인간 테스터가 `docs/finaltest/CRE_PAIR_GOLDEN_HUMAN_TEST_KIT.html`을 통해 수집한 결과 패킷(`CRE_PAIR_GOLDEN_FEEDBACK_YYYYMMDD.json` 및 `.md`)을 Antigravity AI가 수신했을 때, **어떠한 추측이나 기대값 훼손 없이 100% 결정론적으로 결함 원인을 수정하고 검증하기 위한 실행 프로토콜**입니다.

---

## 1. 절대 불변 원칙 (`Golden Kit Iron Rules`)

1. **회차 간 증거 이월 금지 (`nonCarryoverLock = true`)**:
   - `CRE-01`, `CRE-02`, `CRE-03`는 각각 독립적인 약속·고정 원장·실행 ID를 가집니다. 어느 한 회차의 `PASS`를 다른 회차의 통과 근거로 삼지 않습니다.
2. **동결 원장 불변 (`Immutable Frozen Ledger`)**:
   - 제품 출력값이나 수정 후 변화에 맞춰 기존 기대값(`가람 업무시설 임대 현황`, `100억 · 6.0% · 4.8%`, `단일 문의자 승인 격리`)을 절대 덮어쓰지 않습니다.
3. **판정 코드별 분기 처리 (`PASS / FAIL / HOLD / INVALID`)**:
   - `INVALID` (예: 중개사 로그인 창에서 공개 링크를 열어 쿠키 오염 발생): **제품 코드 수정 금지**. 환경 복구 후 해당 체크포인트만 재측정 안내.
   - `HOLD` (예: 로컬 시험 환경에서 외부 실문자/실메일 발송 미연결, 참여자 미응답): 기계 검증 통과분과 분리해 보류 사유를 보존.
   - `FAIL` 또는 `hintUsed === true` 또는 `uiCueBlamed !== '혼란 없음 (직관적)'`: **수정 대상 확정** → 반드시 `gap-immunize` 원인 분류 후 `invariant-build`에서 **실패를 재현하는 회귀 테스트를 먼저 작성**한 뒤 최소 범위 제품 코드를 수정합니다.
4. **민감 정보 비노출**:
   - 공유 토큰 원문(`slk....`), 추적 파라미터(`sid=...`), 실제 전화번호·이메일은 코드 주석·테스트 픽스처·보고서 어디에도 남기지 않습니다.

---

## 2. 사전 기술 검수로 포착된 기확정 수정 대기 목록 (`검수+수정` 전환 시 병합 대상)

인간 테스터 피드백과 함께 아래 기포착 불일치를 동일 Wave에서 정밀 정비합니다.

| 회차 / 결함 ID | 구분 | 정확한 코드 경계 (`파일:행`) | 현상 및 최소 범위 수정 명세 |
|:---|:---|:---|:---|
| `CRE-01` **`F-01`** | 비동기 교차 매물 토스트 노출 (`V2b FAIL`) | `src/components/broker/deal-card/Card4ConfirmCard.tsx:419-429` | A에서 AI 제목 클릭 후 B로 이동 시 언마운트된 A가 B 화면 위에 매물명 없는 전역 `UndoToast`를 띄우고 정지된 `card4Ref`를 참조함 → `isMountedRef.current` 분기 또는 토스트에 대상 매물명 명시 + 부모 최신 스냅샷 기준 `headline` 원자 갱신 |
| `CRE-01` **`F-02`** | 좌측 목록 카드 제목 비노출 (`H-01-1`) | `src/app/(broker)/broker/w/dealcards/page.tsx:1585`<br>`src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx:152-166, 255-264` | 기본 `간단히` 보기에서 `마포구 상암동 …`만 보이고 `card4.headline`(`가람 업무시설 소개`)이 숨겨져 매물 탐색 혼선 발생 → 목록 행 제목/부제목 및 검색 인덱스에 `card4.headline` 반영 |
| `CRE-01` **`F-03`** | 미반영 상태에서 우측 프리뷰 라벨 오인 (`H-01-2`) | `src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx:99-109, 168-193`<br>`src/components/workspace/preview-sync/PreviewCausalityBar.tsx:71-104` | `published_dirty` 상태에서 `고객이 카톡에서 눌렀을 때 보는 화면` 박스가 미발행 초안 제목을 표시하고 실제 고객 노출 제목을 숨김 → 배너에 `현재 고객 노출 제목 vs 반영 후 바뀔 제목` 병기 및 미반영 프리뷰 라벨 명확화 |
| `CRE-01` **`F-04`** | 무본문 `mark_sent` 스냅샷 승격 누락 | `src/lib/workspace/summary/patch-lifecycle.ts:574-596, 662-676` | 최초 초안에 `card4` 본문 없이 `mark_sent` 호출 시 `200 OK`를 반환하나 `publishedSnapshot`이 비어 공개 `/dc/<id>`가 `404`가 됨 → 검증 통과한 `gateCard4`를 `persistedSentCard4`로 정규화해 승격 |
| `CRE-02` **`F-01`** | 다운로드 시 동적 타임스탬프로 인한 바이트 `SHA-256` 변동 | `src/app/api/broker/pptx-studio/projects/[id]/approve-file/route.ts:65-78`<br>`src/app/api/public/im-lite/[buildingId]/pptx/route.ts` | 매 다운로드마다 `MobileImPptxRenderer.render()`가 새 ZIP/OpenXML 생성 시각을 기록해 `Get-FileHash` 바이트 해시가 달라짐 → 승인 시점 바이너리 스냅샷 캐싱/스토리지 보관 또는 고정 승인 시각(`approved_at`) 기반 결정론적 ZIP 직렬화 적용 |
| `CRE-02` **`F-02`** | `approve-file` 반환 다운로드 URL 인증 불일치 | `src/app/api/broker/pptx-studio/projects/[id]/approve-file/route.ts:78`<br>`download/route.ts:29-33` | `approve-file`이 중개사 전용 인증 라우트를 `publicUrl`로 반환해 무쿠키 매수자 접근 시 `401` 발생 → 매수자 공유 토큰 기반 공개 다운로드 엔드포인트와 역할 분리 명확화 |
| `CRE-02` **`F-03`** | 워크스페이스 IM 저장 시 수기 NOI(`4.8억`) 덮어쓰기 | `src/lib/workspace/summary/patch-upsert-im.ts:70-81, 236, 639`<br>`src/domain/building/im-core/facts/valuation.ts:47-51` | `valuation.ts`는 `noiBaseKrw=4.8억` 주입 시 `6.0% / 4.8%`(`120억` 시 `5.0% / 4.0%`)를 정확히 계산하나 `patch-upsert-im.ts`는 `5% OPEX`(`5.7%` / `4.75%`)로 고정 계산함 → `noiManwon`/`noiBaseKrw` 지정 시 SSoT 우선 반영 |
| `CRE-03` **`F-01`** | 신규 문의 연속 클릭 시 중복 레코드 생성 | `src/app/api/public/im-inquiry/route.ts:263-267` | 동일 매물·동일 전화번호의 미결(`pending`/`submitted`) 요청이 짧은 시간 내 재전송될 때 중복 행이 생성됨 → 미결 문의 멱등 병합(기존 `inquiry_id` 재반환) 및 클라이언트 버튼 중복 제출 방지 |
| `CRE-03` **`F-03`** | 단일 스레드 토큰 철회 시 매물 전체 링크 연쇄 잠금 | `src/lib/inbox/inbox-actions-governance.ts:94-101` | `handleLinkRevokeAction`이 `revokeShareLinkToken` 호출 시 `scope: body?.scope`를 전달하지 않아, 특정 수신자 토큰만 철회하려 해도 동일 매물의 다른 정상 승인 매수자 링크까지 `403`으로 잠기는 결함 → `scope: shareToken && body?.scope !== 'building' ? 'thread' : 'building'` 명시 전달 |

---

## 3. 인간 피드백 JSON 패킷(`cre-pair-golden-feedback/v1`) 필드별 AI 소비 규칙

1. **`uiCueBlamed` 매핑 규칙**:
   - `'목록에서 매물 이름(가람 등) 찾기 어려움'` → `DealCardListColumn.tsx` / `ImListColumn` / `InboxListColumn` 행 타이틀 위계 개선
   - `'현재 선택된 매물 구분 어려움 (토스트·알림 혼선)'` → `UndoConfirmToast.tsx` & `Card4ConfirmCard.tsx` 매물명 컨텍스트 바인딩
   - `'발행 전·후 고객 노출 상태 표기 혼동 (미리보기 라벨)'` → `PreviewCausalityBar.tsx` & `DealCardPreviewColumn.tsx` 전·후 제목 비교 배지 추가
   - `'공식 승인본 vs 미승인 초안 구분 어려움'` → `/broker/w/im` 상단 상태 바 및 파일명 접미사(`_공식승인본` vs `_초안`) 구분 강화
   - `'두 수익률 비율·보증금 0원·미확인 표기 혼동'` → `a23-yield-formula.ts` 및 모바일 IM 수익률 카드에 `총임대료/매매가(Gross)` vs `순영업소득/매매가(NOI 환원율)` 산식 부제 병기, `0원(보증금 없음)`과 `미확인(자료 확인 중)` 문자열 엄격 분리
   - `'신규 문의 승인·대기·잠금 상태 표기 혼동'` → `InboxEditorColumn.tsx` 승인 대상자 배지 및 잠금/해제 상태 피드백 명확화

2. **필수 4단계 릴리즈 검증 게이트 (수정 후 보고 전 의무 실행)**:
   - Step A: 추가한 신규 회귀 단위/골든 테스트 및 변이 대조군(`M1` 포인트 순서 뒤바뀜, `M2` 보류 제목, `120억` 초안 비노출, 타 문의자 `B` 403 차단) 통과
   - Step B: `npm run test:oracle` (`PENDING 0`, `FAIL 0` 확인)
   - Step C: `npx tsc --noEmit` (`0 errors`)
   - Step D: `npm run build` (`0 errors`) 후 동일 동결 원장으로 새 실행 ID(`*-RUN-02`) 재검증 및 사람 오해 문항 3분 스팟 재확인 체크리스트 제공
