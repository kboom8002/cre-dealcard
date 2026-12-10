"use client";

import React from "react";
import { LayoutGrid } from "lucide-react";

export interface NewsletterBlockItem {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
}

export const DEFAULT_NEWSLETTER_BLOCKS: readonly Omit<NewsletterBlockItem, "enabled">[] = [
  {
    id: "market_data",
    label: "이달의 시장 그래프 2선",
    description: "월간 전용 · 국토부 실거래 추이와 한국은행 대출금리·수익률 비교",
  },
  {
    id: "field_note",
    label: "시장 브리핑",
    description: "이번 주 시장 흐름을 3줄로 정리해요",
  },
  {
    id: "news_curation",
    label: "핵심 이슈 브리핑",
    description: "매수자·건물주도 쉽게 이해하는 분야별 이슈 카드",
  },
  {
    id: "featured_deals",
    label: "추천 매물",
    description: "고객에게 소개할 핵심 매물과 한 줄 추천글",
  },
] as const;

export interface BlockSelectionGridProps {
  sections: { id: string; enabled: boolean }[];
  onToggleSection: (sectionId: string, nextEnabled: boolean) => void;
  availableBlocks?: readonly Omit<NewsletterBlockItem, "enabled">[];
  cadence?: "daily" | "weekly" | "monthly";
}

export function BlockSelectionGrid({
  sections,
  onToggleSection,
  availableBlocks = DEFAULT_NEWSLETTER_BLOCKS,
  cadence = "monthly",
}: BlockSelectionGridProps) {
  const visibleBlocks = availableBlocks.filter((b) =>
    cadence === "monthly" ? true : b.id !== "market_data",
  );
  const isEnabled = (id: string) => {
    const found = sections.find((s) => s.id === id);
    return found ? found.enabled : true;
  };

  return (
    <section
      data-testid="block-selection-grid"
      aria-label="포함할 코너 켜기 및 끄기"
      className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 shadow-2xs space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <LayoutGrid className="h-4 w-4 text-blue-700" aria-hidden="true" />
          <h3 className="text-sm font-extrabold text-slate-900">
            포함 코너
          </h3>
        </div>
        <span className="text-sm font-medium text-slate-600">
          {isEnabled("featured_deals")
            ? "켜진 코너만 보입니다 · 추천 매물 포함 시 (광고)·수신거부 자동 표기"
            : "켜진 코너만 고객 화면에 보입니다"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {visibleBlocks.map((block) => {
          const enabled = isEnabled(block.id);
          return (
            <button
              key={block.id}
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={`${block.label} 코너 포함 여부`}
              title={block.description}
              data-testid={`block-switch-${block.id}`}
              onClick={() => onToggleSection(block.id, !enabled)}
              className={`min-h-[44px] rounded-lg border px-3.5 py-1.5 text-sm font-bold transition-all inline-flex items-center gap-2 cursor-pointer ${
                enabled
                  ? "border-emerald-300 bg-emerald-50/70 text-slate-900"
                  : "border-slate-200 bg-[#F8FAFC] text-slate-600 hover:bg-white"
              }`}
            >
              <span className={enabled ? "text-emerald-800 font-extrabold" : "text-slate-400"}>
                {enabled ? "✓" : "○"}
              </span>
              <span>{block.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
