"use client";

import React from "react";
import { Building2 } from "lucide-react";
import { AiCommentRecommendButton } from "@/components/broker/studio/AiCommentRecommendButton";
import {
  EditorSectionCard,
  FieldGroupWell,
} from "@/components/workspace/EditorPrimitives";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";
import type { NewsletterToneStance } from "@/domain/magazine/news-channels";

export interface AssignableDealItem {
  id: string;
  title: string;
  address: string;
  price: string;
  yield: string;
  photoUrl: string | null;
  areaSignal?: string;
  assetType?: string;
  priceBand?: string;
  areaLabel?: string;
  hasIm?: boolean;
}

export interface DealSlotAssignerProps {
  deals: AssignableDealItem[];
  selectedDealIds: string[];
  onToggleDeal: (dealId: string) => void;
  dealComments?: Record<string, string>;
  onChangeDealComment?: (dealId: string, comment: string) => void;
  toneStance?: NewsletterToneStance;
}

export function DealSlotAssigner({
  deals,
  selectedDealIds,
  onToggleDeal,
  dealComments = {},
  onChangeDealComment,
  toneStance = "positive",
}: DealSlotAssignerProps) {
  return (
    <EditorSectionCard
      data-testid="deal-slot-assigner"
      ariaLabel="뉴스레터 추천 매물 고르기"
      title={
        <span className="inline-flex items-center gap-2">
          <Building2 className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
          <span>추천 매물 고르기</span>
        </span>
      }
      headerAction={
        <span className="rounded border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-sm font-bold text-[#1D4ED8]">
          선택됨 {selectedDealIds.length}건
        </span>
      }
      bodyClassName="p-4 space-y-3"
    >
      {deals.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center space-y-1">
          <p className="text-base font-bold text-[#1D1D1F]">
            아직 등록된 매물이 없습니다
          </p>
          <p className="text-sm font-medium text-[#515154]">
            매물 카드 작업공간에서 매물을 등록하면 이곳에서 바로 선택해 넣을 수 있습니다.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {deals.map((deal) => {
            const isSelected = selectedDealIds.includes(deal.id);
            const currentComment = dealComments[deal.id] ?? "";
            const commentInputId = `deal-comment-input-${deal.id}`;
            const fallbackSeed = [deal.title, deal.address, deal.price, deal.yield]
              .filter((v) => v && v !== "-")
              .join(" · ");

            return (
              <li
                key={deal.id}
                data-testid={`deal-slot-item-${deal.id}`}
                className={`rounded-lg border p-3.5 transition-all space-y-2.5 ${
                  isSelected
                    ? WORKBENCH_V4.choiceActive
                    : "border-[#CBD5E1] bg-white hover:bg-[#F8FAFC]"
                }`}
              >
                <label
                  htmlFor={`deal-checkbox-${deal.id}`}
                  className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <input
                      id={`deal-checkbox-${deal.id}`}
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleDeal(deal.id)}
                      aria-label={`${deal.title} 매물 선택`}
                      className="h-5 w-5 shrink-0 rounded border-[#94A3B8] text-[#1D4ED8] focus:ring-[#1D4ED8]"
                    />
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#CBD5E1] bg-[#F1F5F9]">
                      {deal.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={deal.photoUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Building2
                          className="h-6 w-6 text-[#515154]"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="break-keep text-[15px] font-bold text-[#1D1D1F]">
                        {deal.title}
                      </p>
                      <p className="break-keep text-sm font-medium text-[#515154]">
                        {deal.address} · 매매가 {deal.price}
                        {deal.yield && deal.yield !== "-" ? ` · 연 수익률 ${deal.yield}` : ""}
                      </p>
                    </div>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`shrink-0 inline-flex min-h-[44px] items-center rounded-md border px-3 py-1.5 text-sm font-bold transition ${
                      isSelected
                        ? "border-[#1E293B] bg-[#1E293B] text-white"
                        : "border-[#CBD5E1] bg-white text-[#1D1D1F]"
                    }`}
                  >
                    {isSelected ? "✓ 선택됨" : "+ 담기"}
                  </span>
                </label>

                {isSelected && onChangeDealComment && (
                  <FieldGroupWell
                    label="이 매물 한 줄 추천글"
                    htmlFor={commentInputId}
                    headerAction={
                      <AiCommentRecommendButton
                        currentValue={currentComment}
                        fallbackContext={fallbackSeed}
                        toneStance={toneStance}
                        dealContext={{
                          title: deal.title,
                          region: deal.areaSignal || deal.address,
                          posture:
                            (deal as { posture?: string }).posture || deal.assetType,
                          priceBand: deal.priceBand || (deal.price !== "-" ? deal.price : undefined),
                          area: deal.areaLabel,
                          points: Array.isArray((deal as { points?: string[] }).points)
                            ? (deal as { points?: string[] }).points
                            : undefined,
                        }}
                        onChangeValue={(next) => onChangeDealComment(deal.id, next)}
                        label="AI로 추천글 쓰기"
                        ariaLabel={`${deal.title} AI로 추천글 쓰기`}
                      />
                    }
                  >
                    <input
                      id={commentInputId}
                      type="text"
                      data-v4-input="true"
                      value={currentComment}
                      onChange={(e) => onChangeDealComment(deal.id, e.target.value)}
                      placeholder="예: 역세권 도보 3분 코너 건물로 임차 수요가 꾸준합니다."
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                    />
                  </FieldGroupWell>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </EditorSectionCard>
  );
}
