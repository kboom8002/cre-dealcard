"use client";

import React from "react";
import { Copy, Trash2 } from "lucide-react";
import { EditorHeaderActionButton } from "@/components/workspace/list/WorkspaceList";

export interface WorkspaceHeaderActionsMenuProps {
  menuTestId: string;
  duplicateTestId: string;
  deleteTestId: string;
  itemTitle: string;
  deleteLabel?: string;
  onDuplicate: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onDelete: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Shared mobile-safe "복제·삭제 ▾" header popover across Newsletter, DealCard, and IM.
 * Anchors to left-0 on mobile viewports to prevent left-edge clipping and switches to right-0 on sm+.
 */
export function WorkspaceHeaderActionsMenu({
  menuTestId,
  duplicateTestId,
  deleteTestId,
  itemTitle,
  deleteLabel = "삭제",
  onDuplicate,
  onDelete,
}: WorkspaceHeaderActionsMenuProps) {
  return (
    <details className="relative group" data-testid={menuTestId}>
      <summary className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-2.5 py-1.5 text-sm font-bold text-[#334155] cursor-pointer list-none select-none whitespace-nowrap">
        <span>복제·삭제</span>
        <span aria-hidden="true">▾</span>
      </summary>
      <div className="absolute left-0 sm:left-auto sm:right-0 top-full z-40 mt-1 flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white p-1.5 shadow-md whitespace-nowrap">
        <EditorHeaderActionButton
          testId={duplicateTestId}
          label="똑같이 하나 더 만들기"
          title={`${itemTitle} 똑같이 하나 더 만들기`}
          icon={<Copy className="h-4 w-4" aria-hidden="true" />}
          onClick={onDuplicate}
        />
        <span className="h-6 w-px bg-slate-200 mx-0.5" aria-hidden="true" />
        <EditorHeaderActionButton
          testId={deleteTestId}
          label={deleteLabel === "삭제" ? "지우기" : deleteLabel}
          title={`${itemTitle} ${deleteLabel === "삭제" ? "지우기" : deleteLabel}`}
          tone="danger"
          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
          onClick={onDelete}
        />
      </div>
    </details>
  );
}
