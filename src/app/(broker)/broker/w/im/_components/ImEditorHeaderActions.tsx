"use client";

import React from "react";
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
}

export function ImEditorHeaderActions({
  currentItem,
  onDuplicate,
  onDelete,
}: ImEditorHeaderActionsProps) {
  if (!currentItem) return null;
  const itemTitle = currentItem.title?.trim() || "새 IM";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <TrendOriginLinkButton
        sourceWorkspace="im"
        label="주변 실거래 보기"
        draftId={currentItem.id}
        returnPath={`/broker/w/im?buildingId=${encodeURIComponent(currentItem.buildingId)}`}
      />
      <WorkspaceHeaderActionsMenu
        menuTestId="im-header-actions-menu"
        duplicateTestId="im-header-duplicate-btn"
        deleteTestId="im-header-delete-btn"
        itemTitle={itemTitle}
        onDuplicate={(e) => onDuplicate(currentItem, e)}
        onDelete={(e) => onDelete(currentItem, e)}
      />
    </div>
  );
}
