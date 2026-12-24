"use client";

import React from "react";
import { TrendingUp } from "lucide-react";
import { WorkspaceHeaderActionsMenu } from "@/components/workspace/WorkspaceHeaderActionsMenu";
import { TrendOriginLinkButton } from "@/components/trends/TrendHandoffBridge";
import type { ImListItem } from "./im-workspace-types";

export function buildDuplicatedImItem(
  source: ImListItem,
  dupIds: { id: string; buildingId: string },
  ownerUserId?: string | null
): ImListItem {
  const sourceLabel = source.title?.trim() || "새 IM";
  return {
    ...source,
    id: dupIds.id,
    buildingId: dupIds.buildingId,
    ...(ownerUserId ? { ownerUserId } : {}),
    documentId: undefined,
    title: `${sourceLabel} (사본)`,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: new Date().toISOString(),
    isDirty: true,
    hasUnpublishedEdits: false,
    isSample: false,
  };
}

export interface ImEditorHeaderActionsProps {
  currentItem: ImListItem | null | undefined;
  onDuplicate: (item: ImListItem, e: React.MouseEvent) => void;
  onDelete: (item: ImListItem, e: React.MouseEvent) => void;
  onOpenTrendsDrawer?: () => void;
}

export function ImEditorHeaderActions({
  currentItem,
  onDuplicate,
  onDelete,
  onOpenTrendsDrawer,
}: ImEditorHeaderActionsProps) {
  if (!currentItem && !onOpenTrendsDrawer) return null;
  const itemTitle = currentItem?.title?.trim() || "새 IM";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {onOpenTrendsDrawer ? (
        <button
          type="button"
          data-testid="im-open-trends-drawer-btn"
          onClick={onOpenTrendsDrawer}
          className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-sm font-bold text-[#334155] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>시장동향</span>
        </button>
      ) : currentItem ? (
        <TrendOriginLinkButton
          sourceWorkspace="im"
          label="주변 실거래 보기"
          draftId={currentItem.id}
          returnPath={`/broker/w/im?buildingId=${encodeURIComponent(currentItem.buildingId)}`}
        />
      ) : null}
      {currentItem && (
        <WorkspaceHeaderActionsMenu
          menuTestId="im-header-actions-menu"
          duplicateTestId="im-header-duplicate-btn"
          deleteTestId="im-header-delete-btn"
          itemTitle={itemTitle}
          onDuplicate={(e) => onDuplicate(currentItem, e)}
          onDelete={(e) => onDelete(currentItem, e)}
        />
      )}
    </div>
  );
}
