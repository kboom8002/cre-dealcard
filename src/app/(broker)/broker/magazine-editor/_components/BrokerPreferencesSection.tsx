"use client";

import React from "react";
import { RotateCcw, Sparkles } from "lucide-react";
import { BROKER_REGION_PRESETS } from "@/domain/magazine/broker-preferences";
import {
  SPECIFIC_NEWS_CHANNELS,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import {
  EditorSectionCard,
  FieldGroupWell,
  GenerativeActionButton,
} from "@/components/workspace/EditorPrimitives";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";

export interface BrokerPreferencesSectionProps {
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  isPrefsOpen: boolean;
  onTogglePrefsOpen: () => void;
  canUndoRecluster: boolean;
  onUndoRecluster: () => void;
  savingPrefs: boolean;
  isAiClustering: boolean;
  prefsPendingRecluster?: boolean;
  issueCount?: number;
  onSavePreferencesOnly?: () => void;
  onBrowseCandidateIssues?: () => void;
  onSavePreferencesAndCluster: () => void;
  onTogglePreferredRegion: (regionLabel: string) => void;
  onTogglePreferredChannel: (channelId: SpecificNewsChannelId) => void;
}

export function BrokerPreferencesSection({
  preferredRegions,
  preferredChannels,
  isPrefsOpen,
  onTogglePrefsOpen,
  canUndoRecluster,
  onUndoRecluster,
  savingPrefs,
  isAiClustering,
  prefsPendingRecluster = false,
  issueCount = 5,
  onSavePreferencesOnly,
  onBrowseCandidateIssues,
  onSavePreferencesAndCluster,
  onTogglePreferredRegion,
  onTogglePreferredChannel,
}: BrokerPreferencesSectionProps) {
  const preferredRegionsSummary =
    preferredRegions.length === 0
      ? "미선택"
      : preferredRegions.length <= 2
        ? preferredRegions.join(" · ")
        : `${preferredRegions.slice(0, 2).join(" · ")} 외 ${preferredRegions.length - 2}곳`;

  return (
    <EditorSectionCard
      testId="broker-newsletter-preferences-card"
      ariaLabel="내 주력 권역 및 맞춤 뉴스 분야 설정"
      title={`맞춤 상권·분야: ${preferredRegionsSummary} · ${preferredChannels.length}개 분야`}
      headerAction={
        <button
          type="button"
          data-testid="toggle-broker-prefs-btn"
          aria-expanded={isPrefsOpen}
          onClick={onTogglePrefsOpen}
          className={WORKBENCH_V4.tier3Utility}
        >
          {isPrefsOpen ? "접기 ▴" : "설정 바꾸기 ▾"}
        </button>
      }
      bodyClassName={isPrefsOpen ? "p-4 space-y-3.5" : "hidden"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-[#515154]">
          선택한 권역과 관심 분야로 핵심 이슈{issueCount > 0 ? ` ${issueCount}선` : ""}과 초안을 맞춥니다. (칩 선택만으로는 기존 편집 카드가 바뀌지 않습니다.)
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {canUndoRecluster && (
            <button
              type="button"
              data-testid="prefs-undo-recluster-btn"
              onClick={onUndoRecluster}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>이전 이슈 복원</span>
            </button>
          )}
          {onSavePreferencesOnly && (
            <button
              type="button"
              data-testid="save-broker-prefs-only-btn"
              disabled={savingPrefs || isAiClustering}
              onClick={onSavePreferencesOnly}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm font-bold text-[#1E293B] hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
            >
              관심 권역·분야만 저장
            </button>
          )}
          <GenerativeActionButton
            testId="save-broker-prefs-btn"
            disabled={savingPrefs || isAiClustering}
            busy={savingPrefs || isAiClustering}
            busyLabel="맞춤 설정 반영 중…"
            icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
            onClick={onSavePreferencesAndCluster}
          >
            설정 저장 · 맞춤 이슈 다시 고르기
          </GenerativeActionButton>
        </div>
      </div>

      {prefsPendingRecluster && (
        <div
          data-testid="prefs-pending-recluster-banner"
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-[#1E3A8A]"
        >
          <span className="font-bold">
            조건이 바뀌었습니다 · 기존 편집 카드는 그대로 유지됩니다.
          </span>
          {onBrowseCandidateIssues && (
            <button
              type="button"
              data-testid="prefs-browse-candidates-btn"
              onClick={onBrowseCandidateIssues}
              className="inline-flex min-h-[44px] items-center rounded-md border border-blue-300 bg-white px-3 py-1.5 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
            >
              후보 기사 보기 / 선택 카드만 교체 →
            </button>
          )}
        </div>
      )}

      <FieldGroupWell label="주력 상권 · 권역 선택 (복수 선택)">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="주력 권역 선택">
          {BROKER_REGION_PRESETS.map((preset) => {
            const active = preferredRegions.includes(preset.label);
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`pref-region-chip-${preset.id}`}
                data-active-pill={active ? "true" : undefined}
                aria-pressed={active}
                onClick={() => onTogglePreferredRegion(preset.label)}
                className={`min-h-[44px] rounded-md border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
                  active ? WORKBENCH_V4.choiceActive : WORKBENCH_V4.choiceIdle
                }`}
              >
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </FieldGroupWell>

      <FieldGroupWell label="관심 분야 맞춤 뉴스 선택 (복수 선택)">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="맞춤 뉴스 분야 선택">
          {SPECIFIC_NEWS_CHANNELS.map((ch) => {
            const active = preferredChannels.includes(ch.id);
            return (
              <button
                key={ch.id}
                type="button"
                data-testid={`pref-channel-chip-${ch.id}`}
                data-active-pill={active ? "true" : undefined}
                aria-pressed={active}
                onClick={() => onTogglePreferredChannel(ch.id)}
                style={{
                  backgroundColor: active ? "#1D4ED8" : "#F8FAFC",
                  borderColor: active ? "#1E40AF" : "#CBD5E1",
                  color: active ? "#FFFFFF" : "#1E293B",
                }}
                className={`min-h-[44px] rounded-md border px-3 py-1.5 text-sm font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  active ? "border-[#1E40AF] bg-[#1D4ED8] text-white" : "border-[#CBD5E1] bg-[#F8FAFC] text-[#1E293B] hover:bg-[#F1F5F9]"
                }`}
              >
                <span aria-hidden="true">{ch.emoji}</span>
                <span style={{ color: active ? "#FFFFFF" : "#1E293B" }}>
                  {ch.label}
                </span>
              </button>
            );
          })}
        </div>
      </FieldGroupWell>
    </EditorSectionCard>
  );
}
