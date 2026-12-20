"use client";

import React from "react";
import { Copy, Trash2 } from "lucide-react";
import { EditorHeaderActionButton } from "@/components/workspace/list/WorkspaceList";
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
        label="시장동향 근거"
        draftId={currentItem.id}
        returnPath={`/broker/w/im?buildingId=${encodeURIComponent(currentItem.buildingId)}`}
      />
      <details className="relative group" data-testid="im-header-actions-menu">
        <summary className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-2.5 py-1.5 text-sm font-bold text-[#334155] cursor-pointer list-none select-none whitespace-nowrap">
          <span>복제·삭제</span>
          <span aria-hidden="true">▾</span>
        </summary>
        <div className="absolute left-0 sm:left-auto sm:right-0 top-full z-40 mt-1 flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white p-1.5 shadow-md whitespace-nowrap">
          <EditorHeaderActionButton
            testId="im-header-duplicate-btn"
            label="복제"
            title={`${itemTitle} 복제`}
            icon={<Copy className="h-4 w-4" aria-hidden="true" />}
            onClick={(e) => onDuplicate(currentItem, e)}
          />
          <EditorHeaderActionButton
            testId="im-header-delete-btn"
            label="삭제"
            title={`${itemTitle} 삭제`}
            tone="danger"
            icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            onClick={(e) => onDelete(currentItem, e)}
          />
        </div>
      </details>
    </div>
  );
}
