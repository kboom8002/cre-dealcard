import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isGenericEntityPlaceholderTitle,
  resolveWorkspaceEntityDisplayTitle,
  stripInternalTestPrefix,
} from "@/lib/workspace/entity-display";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

function normalizeEol(raw: string): string {
  return raw.replace(/\r\n/g, "\n");
}

describe("Commercial Cleanroom & 5-Space Mobile UX Invariants (Rules 85~89)", () => {
  it("Zero-Dev-Leak: keeps developer/QA widgets and tokens out of commercial workspace UI", () => {
    const forbiddenTokens = [
      "V115StudioToolkitBar",
      "UAT 한 줄 피드백",
      "v11.5 초안 다시 생성",
      "(테스트 시뮬레이션)",
      "(?token=)",
    ];
    const commercialFiles = [
      "src/app/(broker)/broker/_components/BrokerHome4Doors.tsx",
      "src/app/(broker)/broker/magazine-editor/page.tsx",
      "src/app/(broker)/broker/w/dealcards/page.tsx",
      "src/app/(broker)/broker/w/im/page.tsx",
      "src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx",
      "src/app/(broker)/broker/w/inbox/page.tsx",
      "src/app/(broker)/broker/w/trends/_components/TrendsWorkspaceClient.tsx",
    ];
    for (const rel of commercialFiles) {
      const src = readRepoFile(rel);
      for (const token of forbiddenTokens) {
        expect(src, `${rel} must not contain forbidden dev token "${token}"`).not.toContain(token);
      }
    }
    expect(
      fs.existsSync(path.join(process.cwd(), "src/components/magazine-editor/V115StudioToolkitBar.tsx")),
      "Dead V115StudioToolkitBar.tsx must stay deleted",
    ).toBe(false);
  });

  it("enforces mobileStartOnList across all 5 broker workspaces", () => {
    const workspacePages = [
      "src/app/(broker)/broker/w/dealcards/page.tsx",
      "src/app/(broker)/broker/w/im/page.tsx",
      "src/app/(broker)/broker/magazine-editor/page.tsx",
      "src/app/(broker)/broker/w/inbox/page.tsx",
      "src/app/(broker)/broker/w/trends/_components/TrendsWorkspaceClient.tsx",
    ];
    for (const rel of workspacePages) {
      expect(readRepoFile(rel), `${rel} must wire mobileStartOnList`).toContain("mobileStartOnList");
    }
  });

  it("enforces iOS safe-area opaque chrome and shared mobile-safe header actions menu", () => {
    const sharedMenuSrc = readRepoFile("src/components/workspace/WorkspaceHeaderActionsMenu.tsx");
    expect(sharedMenuSrc).toContain("left-0 sm:left-auto sm:right-0");
    expect(sharedMenuSrc).toContain("whitespace-nowrap");

    for (const rel of [
      "src/app/(broker)/broker/magazine-editor/page.tsx",
      "src/app/(broker)/broker/w/dealcards/page.tsx",
      "src/app/(broker)/broker/w/im/_components/ImEditorHeaderActions.tsx",
    ]) {
      expect(readRepoFile(rel), `${rel} must reuse WorkspaceHeaderActionsMenu`).toContain(
        "WorkspaceHeaderActionsMenu",
      );
    }

    const shellSrc = readRepoFile("src/components/workspace/WorkspaceShell.tsx");
    expect(shellSrc).toContain("env(safe-area-inset-top");
    expect(shellSrc).toMatch(/#E[89]EEF5/);

    const bottomNavSrc = readRepoFile("src/components/workspace/WorkspaceBottomNav.tsx");
    expect(bottomNavSrc).toContain("env(safe-area-inset-bottom");
    expect(bottomNavSrc).toContain("bg-[#FFFFFF]/95");
  });

  it("resolves generic placeholder entity titles via single entity-display SSOT", () => {
    expect(stripInternalTestPrefix("[GT-UAT-05] 매물 IM")).toBe("매물 IM");
    expect(isGenericEntityPlaceholderTitle("매물")).toBe(true);
    expect(isGenericEntityPlaceholderTitle("매물 IM")).toBe(true);
    expect(isGenericEntityPlaceholderTitle("[GT-UAT-05] 매물 IM")).toBe(true);
    expect(isGenericEntityPlaceholderTitle("마포구 동교동 근생빌딩")).toBe(false);

    expect(
      resolveWorkspaceEntityDisplayTitle({
        title: "매물 IM",
        address: "서울시 마포구 동교동 189-6",
        fallback: "작업 중인 제안서(IM)",
      }),
    ).toBe("서울시 마포구 동교동 189-6");

    expect(
      resolveWorkspaceEntityDisplayTitle({
        title: "매물",
        address: "",
        areaSignal: "",
        fallback: "작업 중인 딜카드",
      }),
    ).toBe("작업 중인 딜카드");

    expect(
      resolveWorkspaceEntityDisplayTitle({
        title: "[GT-UAT-05] 매물 IM",
        address: "서울시 서초구 서초동 1300",
        fallback: "작업 중인 제안서(IM)",
      }),
    ).toBe("서울시 서초구 서초동 1300");

    expect(
      resolveWorkspaceEntityDisplayTitle({
        title: "마포구 동교동 근생빌딩",
        address: "서울시 마포구 동교동 189-6",
        fallback: "작업 중인 제안서(IM)",
      }),
    ).toBe("마포구 동교동 근생빌딩");
  });

  it("keeps public UAT HTML guides mirrored with docs/ and aligned to ?tab=list & representative account", () => {
    const unifiedPublic = normalizeEol(readRepoFile("public/uat/unified-clickthrough-uat-v1.html"));
    const unifiedDocs = normalizeEol(readRepoFile("docs/08-unified-3tester-clickthrough-uat-guide-v1.html"));
    expect(unifiedPublic).toBe(unifiedDocs);

    const gyoseokPublic = normalizeEol(readRepoFile("public/uat/gyoseok-broker-real-listing-uat-v1.html"));
    const gyoseokDocs = normalizeEol(readRepoFile("docs/09-gyoseok-broker-real-listing-uat-guide-v1.html"));
    expect(gyoseokPublic).toBe(gyoseokDocs);
    expect(gyoseokPublic).toContain("/broker/w/newsletter?tab=list");
    expect(gyoseokPublic).toContain(".net 대표 계정");
    expect(gyoseokPublic).not.toContain("gyoseok@hanmail.net");
    expect(gyoseokPublic).toContain('content="noindex, nofollow"');
  });
});
