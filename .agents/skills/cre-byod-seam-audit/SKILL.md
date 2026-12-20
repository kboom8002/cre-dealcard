---
name: cre-byod-seam-audit
description: >-
  현업 중개인의 비정형 실매물 자료(카톡 메모, 다필지 주소, 부분 확인 렌트롤, 렌트프리, 아이폰 HEIC 사진)가
  딜카드에서 웹 제안서(IM) 및 PPTX 슬라이드까지 막힘이나 수치 불일치 없이 이어지는지 감사할 때 사용합니다.
---

# 실매물 BYOD 종단 이음매(Seam) 감사 워크플로우

## Step 1: 4대 이음매 코드·계약 점검
1. **메모 → 딜카드(`DC`)**: 비정형 메모 파싱 후 상세 번지·건물명·민감 정보 블라인드 마스킹 기본값 및 가격대·면적대 산출 정합성 확인.
2. **딜카드 → 웹 IM 인계(`DC → IM`)**:
   - 건축물대장 조회 시 다필지(`getBrAtchJibunInfo`) 및 연면적 단일 해석기(`resolveDisplayAreas`, Rule 75) 일치 확인.
   - 딜카드 면적 구간과 IM 연면적 불일치 시 `422 AREA_BAND_MISMATCH` 안내 및 복구 경로 확인.
3. **렌트롤 · 렌트프리 · 포스처 게이트**:
   - `snake_case`(`deposit_manwon` 등)와 `camelCase` 양방향 표시 호환(`0` 오표시 금지).
   - 수익형 포스처의 미입력 층 `'미확인'` 처리 시 발행 허용 vs `'임대중'` 빈칸 시 `422 IM_RENTROLL_AMOUNTS_INCOMPLETE` 동작 확인(`shouldEnforceRentRollYieldCompleteness`).
4. **사진 · 법정표시 · PPTX 패리티**:
   - 아이폰 `.HEIC` 업로드 시 `"아이폰 사진 변환 중"` 스피너 → 서버 `heic-convert` + `sharp` 변환 완료 흐름 확인.
   - 법정표시정보 5항목 완비 검증 및 웹 IM ↔ Basic/Pro PPTX 10면의 가격·면적·수익률·블라인드 배지 일치 확인.

## Step 2: 검증 명령
1. 집중 테스트:
   - `npx vitest run src/tests/unit/pre-uat-blocker-guards.test.ts src/tests/deal-card/reaudit-r2-g01.test.tsx src/tests/preventive/l8-multiparcel-edgecases.test.ts`
2. PPTX 오프라인 오라클(바인더/표시 변경 시, Rule 73·79):
   - `npx tsx scripts/golden-snapshot/rerender.ts core`
   - `npx tsx scripts/golden-snapshot/oracle.ts core`
