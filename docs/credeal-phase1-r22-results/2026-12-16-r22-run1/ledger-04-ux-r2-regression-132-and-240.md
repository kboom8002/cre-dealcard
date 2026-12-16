# Ledger 04 — 기존 UX R2 회귀 & 240-Path 재현 원장

- **240-Path 페르소나 재현 (`reaudit-r2-replay-240.test.tsx`)**: **`240 / 240` 유효 시도 PASS (실패 `0건`)**
- **UX R2 Vitest 13개 스위트 요약 (`logs/ux-r2-regression.log`, `ux-r2-touched-rerun.log`, `ux-step-a-rerun.log`)**:
  - **Step A 후 전량 통과 (`13 / 13` 파일, `74 / 74` 테스트 PASS, 실패 `0건`)**:
    - `tsv-parser.ts` / `RentRollGrid.tsx`에 보증금 전용 `rawKrwThreshold: 10_000_000` 옵션을 추가해 `[IM-03 & IM-04]`(300,000만 원 보증금 보존 + 50,000,000원→5,000만 원 변환 + `rent-roll-tsv-paste.test.ts` 15/15 PASS)를 해결
    - `reaudit-r2-cross-journeys.test.tsx` (`R2-X01`, `R2-X02` 포함 `8/8`) 및 병행 `mobile-im/**` PPTX 9개 스위트(`65/65`) 통과
    - `logs/ux-step-a-rerun.log`: 3파일 30/30 PASS (`STEP_A_EXIT=0`)
  - **정직한 `BLOCKED` / `NOT_RUN` 항목**:
    - **`R2-G08-04`**: **`BLOCKED`** (로컬 샌드박스 내 실고객 외부 발송·운영 DB 조작 금지)
    - **`R2-H01..H04`**: **`NOT_RUN`** (현업 공인중개사 대면 UAT)
`,
  Overwrite:true,
  Path: