import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("CREDEAL v4 Precision Workbench Guard", () => {
  it("globals.css removes 7.5% slate border washout, border-2 flattening, and font-extrabold downgrade", () => {
    const css = readRel("src/app/globals.css");
    expect(css).not.toMatch(/\.broker-paper-theme\s+\.border-slate-200/);
    expect(css).not.toMatch(/\.broker-paper-theme\s+\.border-2\b/);
    expect(css).not.toMatch(/\.broker-paper-theme\s+\.font-extrabold\s*\{[^}]*font-weight:\s*600/s);
    expect(css).toContain('data-v4-input="true"');
  });

  it("WORKBENCH_V4 tokens and EditorPrimitives are exported and adopted across workspaces", () => {
    const tokens = readRel("src/components/workspace/tokens.ts");
    const primitives = readRel("src/components/workspace/EditorPrimitives.tsx");
    expect(tokens).toContain("export const WORKBENCH_V4");
    expect(primitives).toContain("export function EditorSectionCard");
    expect(primitives).toContain("export function FieldGroupWell");
    expect(primitives).toContain("export function GenerativeActionButton");
    expect(primitives).toContain("export function WorkspaceStepBar");

    const dealcardCard = readRel("src/components/broker/deal-card/Card4ConfirmCard.tsx");
    const imPanels = readRel("src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx");
    const inboxEditor = readRel("src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx");
    const dealSlots = readRel("src/components/magazine-editor/DealSlotAssigner.tsx");
    expect(dealcardCard).toContain("EditorSectionCard");
    expect(imPanels).toContain("WorkspaceStepBar");
    expect(inboxEditor).toContain("GenerativeActionButton");
    expect(dealSlots).toContain("FieldGroupWell");
  });

  it("IM and RentRoll eliminate warm cream (#FAF9F5) and off-palette purple triggers", () => {
    const imPanels = readRel("src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx");
    const imPreview = readRel("src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx");
    const rentRoll = readRel("src/components/workspace/RentRollGrid.tsx");

    expect(imPanels).not.toContain("#FAF9F5");
    expect(imPreview).not.toContain("#FAF9F5");
    expect(rentRoll).not.toContain("#FAF9F5");
    expect(rentRoll).not.toMatch(/\bbg-purple-/);
  });

  it("Column 3 primary CTAs preserve #1D4ED8 without #B45309 dirty override", () => {
    const imBottom = readRel("src/app/(broker)/broker/w/im/_components/ImBottomActionBar.tsx");
    const nlSlot = readRel("src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot.tsx");
    expect(imBottom).toContain("bg-[#1D4ED8]");
    expect(imBottom).not.toContain("#B45309");
    expect(nlSlot).toContain("bg-[#1D4ED8]");
    expect(nlSlot).not.toContain("#B45309");
  });

  it("Essentialism & clean hierarchy: removes dead planned outreach cards and keeps Col 2 dark slate Tier 2", () => {
    const outreach = readRel("src/components/magazine-editor/EditorOutreachTab.tsx");
    expect(outreach).not.toContain("PLANNED_OUTREACH");
    expect(outreach).not.toContain("준비 중");

    const axiosPanel = readRel("src/components/magazine-editor/AxiosIssuesEditorPanel.tsx");
    expect(axiosPanel).not.toContain("border-l-[6px]");
    expect(axiosPanel).not.toContain("toneMeta.cardBg");
  });

  it("Forbids legacy bg-[#0F172A] surface class across modified v4 workspace components", () => {
    const checkedFiles = [
      "src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx",
      "src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx",
      "src/app/(broker)/broker/w/im/_components/ImBottomActionBar.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxDispatchTimeline.tsx",
      "src/app/(broker)/broker/magazine-editor/page.tsx",
      "src/components/workspace/RentRollGrid.tsx",
    ];
    for (const rel of checkedFiles) {
      const src = readRel(rel);
      expect(src, `${rel} still contains bg-[#0F172A]`).not.toMatch(/bg-\[#0[fF]172[aA]\]/);
    }
  });

  it("EditionListSidebar orders cadence selector -> current issue label -> new newsletter CTA inside top well", () => {
    const sidebar = readRel(
      "src/app/(broker)/broker/magazine-editor/_components/EditionListSidebar.tsx",
    );
    const wellIdx = sidebar.indexOf('data-testid="edition-cadence-create-well"');
    const cadenceIdx = sidebar.indexOf('data-testid="quickstart-cadence-selector"');
    const issueLabelIdx = sidebar.indexOf('data-testid="current-issue-label"');
    const newBtnIdx = sidebar.indexOf('data-testid="new-newsletter-btn"');

    expect(wellIdx).toBeGreaterThan(-1);
    expect(cadenceIdx).toBeGreaterThan(wellIdx);
    expect(issueLabelIdx).toBeGreaterThan(cadenceIdx);
    expect(newBtnIdx).toBeGreaterThan(issueLabelIdx);
  });

  it("Enforces v4.1 cognitive mental-model causal order across DealCard, IM, and Inbox", () => {
    const card4 = readRel("src/components/broker/deal-card/Card4ConfirmCard.tsx");
    expect(card4.indexOf('data-testid="card4-og-quadrant-grid"')).toBeLessThan(
      card4.indexOf('data-testid="card4-headline-input"'),
    );

    const dcList = readRel(
      "src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx",
    );
    expect(
      dcList.indexOf('data-testid="dealcard-group-section-unconverted_memo"'),
    ).toBeLessThan(dcList.indexOf('data-testid="dealcard-group-section-ai_memo"'));

    const imPanels = readRel("src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx");
    expect(imPanels.indexOf('data-testid="im-address-input"')).toBeLessThan(
      imPanels.indexOf('testId="im-address-lookup-btn"'),
    );
    expect(imPanels.indexOf('data-testid="im-posture-selector-section"')).toBeLessThan(
      imPanels.indexOf('data-testid="im-price-section"'),
    );

    const inboxList = readRel(
      "src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx",
    );
    expect(inboxList.indexOf('data-testid="inbox-todo-summary-card"')).toBeLessThan(
      inboxList.indexOf('data-testid="open-new-client-modal-btn"'),
    );

    const inboxEditor = readRel(
      "src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx",
    );
    const copyIdx = inboxEditor.indexOf('data-testid="inbox-copy-bundle-btn"');
    const emailInputIdx = inboxEditor.indexOf('data-testid="inbox-client-email-input"');
    const sendEmailIdx = inboxEditor.indexOf('data-testid="inbox-send-email-btn"');
    expect(copyIdx).toBeGreaterThan(-1);
    expect(copyIdx).toBeLessThan(emailInputIdx);
    expect(emailInputIdx).toBeLessThan(sendEmailIdx);

    const inboxTimeline = readRel(
      "src/app/(broker)/broker/w/inbox/_components/InboxDispatchTimeline.tsx",
    );
    expect(inboxTimeline).not.toMatch(/\bbg-purple-/);
  });
});
