# CRE DealCard R4 롤백 및 복구 절차 (`rollback.md`)

> 현재 R4 작업물은 모두 **미커밋 로컬 작업 트리**에만 존재하며(커밋·푸시·배포 0건), 동시 작업 보호 파일(`protected-files.txt`)은 수정하지 않았습니다.

---

## 1. 즉시 무영향 롤백 (UI 플래그 1줄 전환 — 1분)
IM 모바일 컴팩트 크롬(`R4-01`, `R4-06`, `R4-10`, `R4-15`)만 즉시 기존 탭바·하단 내비게이션 레이아웃으로 되돌리려면 아래 파일의 상수를 `false`로 변경합니다.

```ts
// src/app/(broker)/broker/w/im/_lib/r4-flags.ts
export const IM_R4_STEP_PRIMARY = false;
```

변경 후 확인 명령:
```powershell
npx tsc --noEmit
npx vitest run src/tests/workspace/r4-im-navigation-workarea.test.tsx
```

---

## 2. 트랙 단위 부분 롤백 (`patches/` 역적용)
각 트랙의 독립 패치가 `docs/chatgpt-ux-results/R4-20261218-010347-f2ee5e64/patches/`에 보존되어 있습니다. 특정 트랙만 되돌려야 할 경우 역순(Phase 3 → E → D → C2 → C1 → B → A)으로 역적용(`git apply -R`)합니다.

```powershell
$p = "docs/chatgpt-ux-results/R4-20261218-010347-f2ee5e64/patches"
git apply -R --check "$p/phase3-qa-fixes.patch"
git apply -R "$p/phase3-qa-fixes.patch"
# 필요 시 track-e -> track-d -> track-c2 -> track-c1 -> track-b -> track-a 순으로 점검 후 역적용
```

---

## 3. R4 변경 파일만 원복 (동시 작업 Wave 1–3 / `protected-files.txt` 보존)
**주의**: 레포 루트에 이전 Wave 1–3 미커밋 변경 및 동시 세션의 `protected-files.txt` 변경이 공존하므로 `git reset --hard`나 전체 `git checkout -- .`를 **절대 실행하지 마십시오**.  
반드시 `changed-files.md`에 명시된 R4 대상 파일만 개별 검토 후 되돌려야 합니다.

---

## 4. 롤백 후 필수 재시험 명령
```powershell
npx tsc --noEmit
npx vitest run --no-file-parallelism `
  src/tests/workspace/r4-im-navigation-workarea.test.tsx `
  src/tests/workspace/r4-rentroll-amounts-paste.test.tsx `
  src/tests/workspace/r4-state-autosave-and-counts.test.tsx `
  src/tests/workspace/r4-publish-gate-and-readiness.test.tsx `
  src/tests/workspace/r4-inbox-and-newsletter-flows.test.tsx
```
