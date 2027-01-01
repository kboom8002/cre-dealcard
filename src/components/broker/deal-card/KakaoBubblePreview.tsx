'use client';

/**
 * HTML KakaoTalk Bubble & Mobile Recipient Detail Preview (WP-P1-08)
 *
 * - 4-item Kakao thumbnail (지역 / 용도 / 면적 / 가격) + 18-char 한 줄 제목
 * - 받는 화면 (장점 3줄 + 담당 중개사 안내 + [전화하기] [IM 요청하기] 두 버튼 고정)
 * - 내부 이중 스크롤을 제거하여 3열 전체가 위에서 아래로 자연스럽게 스크롤됨
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardPointTone,
} from '@/lib/deal-card/card4-schema';
import {
  DEAL_CARD_HEADLINE_MAX,
  deriveDealCardHeadline,
  repairDealCardLine,
} from '@/lib/deal-card/copy-limits';
import { POSTIT_TONE_STYLES } from '@/components/broker/deal-card/Card4ConfirmCard';
import { DealCardLineText } from '@/components/broker/deal-card/DealCardLineText';
import {
  PreviewConfidenceBanner,
  PreviewEditableUnit,
  PreviewInlineEditableText,
} from '@/components/workspace/preview-sync';
import { evaluateDealCardConfidence } from '@/domain/editorial/grounding-confidence';
import { cleanBlindPoints } from '@/lib/deal-card/blind-guard';
import { postFlywheelInlineSignal } from '@/lib/flywheel/client-signal';
import type { RevisionFeedbackTag } from '@/lib/flywheel/scrub-revision-diff';
import { normalizePriceBandInput } from '@/lib/deal-card/price-band';
import {
  projectPublicDealCardDisplay,
  splitSemanticAreaRangeLabel,
} from '@/lib/deal-card/readiness';
import { formatAreaBandSqmSuffix } from '@/lib/deal-card/format-area-band';
import { TERMS } from '@/lib/ux/lexicon';

export type DealCardPreviewViewFilter = 'all' | 'bubble' | 'detail';

export interface DealCardPreviewModeTabsProps {
  viewFilter: DealCardPreviewViewFilter;
  onChange: (next: DealCardPreviewViewFilter) => void;
}

export function DealCardPreviewModeTabs({
  viewFilter,
  onChange,
}: DealCardPreviewModeTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="미리보기 화면 전환"
      className="inline-flex max-w-full overflow-hidden rounded-[12px] ios-segmented-track bg-[#767680]/[0.11] p-[3px] border border-white/60 text-sm shrink-0"
    >
      <button
        type="button"
        role="tab"
        aria-selected={viewFilter === 'all'}
        data-testid="preview-mode-all"
        onClick={() => onChange('all')}
        className={`min-h-[44px] px-2.5 py-1 rounded-[9px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
          viewFilter === 'all'
            ? 'ios-segmented-pill bg-white text-[#0055D4]'
            : 'text-[#3A3A3C] hover:text-[#1D1D1F]'
        }`}
      >
        전체
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={viewFilter === 'bubble'}
        data-testid="preview-mode-kakao"
        onClick={() => onChange('bubble')}
        className={`min-h-[44px] px-2.5 py-1 rounded-[9px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
          viewFilter === 'bubble'
            ? 'ios-segmented-pill bg-white text-[#0055D4]'
            : 'text-[#3A3A3C] hover:text-[#1D1D1F]'
        }`}
      >
        {TERMS.previewBubbleTab}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={viewFilter === 'detail'}
        data-testid="preview-mode-postit"
        onClick={() => onChange('detail')}
        className={`min-h-[44px] px-2.5 py-1 rounded-[9px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
          viewFilter === 'detail'
            ? 'ios-segmented-pill bg-white text-[#0055D4]'
            : 'text-[#3A3A3C] hover:text-[#1D1D1F]'
        }`}
      >
        {TERMS.previewRecipientTab}
      </button>
    </div>
  );
}

export interface KakaoBubblePreviewProps {
  card4: Card4Data;
  dealId?: string;
  brokerName?: string;
  brokerOffice?: string;
  brokerRegNumber?: string;
  brokerOfficeAddress?: string;
  brokerSpecialty?: string;
  brokerPhone?: string;
  activeUnitId?: string | null;
  onActivateUnit?: (unitId: string) => void;
  viewFilter?: DealCardPreviewViewFilter;
  onViewFilterChange?: (next: DealCardPreviewViewFilter) => void;
  hideModeTabs?: boolean;
  lifecycle?: 'pre_generation' | 'live_draft' | 'published_clean' | 'published_dirty';
  caNotice?: string | null;
  className?: string;
  onInlineChangeHeadline?: (nextHeadline: string) => void;
  onInlineChangePoint?: (pointIdx: 0 | 1 | 2, nextPoint: string) => void;
}

const DEFAULT_TONES: [DealCardPointTone, DealCardPointTone, DealCardPointTone] = [
  'amber',
  'sky',
  'mint',
];

export function KakaoBubblePreview({
  card4,
  dealId,
  brokerName = '중개사 프로필 미설정',
  brokerOffice,
  brokerRegNumber,
  brokerOfficeAddress,
  brokerSpecialty = '상업용 부동산 중개',
  brokerPhone,
  activeUnitId = null,
  onActivateUnit,
  viewFilter: controlledViewFilter,
  onViewFilterChange,
  hideModeTabs = false,
  lifecycle,
  caNotice,
  className = '',
  onInlineChangeHeadline,
  onInlineChangePoint,
}: KakaoBubblePreviewProps) {
  const [confAcked, setConfAcked] = useState(false);
  const [internalViewFilter, setInternalViewFilter] =
    useState<DealCardPreviewViewFilter>('all');
  const viewFilter = controlledViewFilter ?? internalViewFilter;
  const setViewFilter = (next: DealCardPreviewViewFilter) => {
    setInternalViewFilter(next);
    onViewFilterChange?.(next);
  };
  const [previewHint, setPreviewHint] = useState<string | null>(null);
  const previewHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (previewHintTimerRef.current) {
        clearTimeout(previewHintTimerRef.current);
      }
    };
  }, []);

  const showPreviewHint = (msg: string) => {
    setPreviewHint(msg);
    if (previewHintTimerRef.current) {
      clearTimeout(previewHintTimerRef.current);
    }
    previewHintTimerRef.current = setTimeout(() => {
      setPreviewHint(null);
      previewHintTimerRef.current = null;
    }, 3000);
  };

  const publicDisplay = projectPublicDealCardDisplay(card4);
  const regionText = publicDisplay.region || '—';
  const useText = publicDisplay.use || '—';
  const resolvedAreaRaw = (publicDisplay.area || '').trim();
  const areaCellLabel = /^대지/.test(resolvedAreaRaw)
    ? '대지'
    : /^토지/.test(resolvedAreaRaw)
    ? '토지'
    : /^연면적/.test(resolvedAreaRaw)
    ? '연면적'
    : TERMS.areaLabel;
  const resolvedAreaStripped =
    areaCellLabel !== TERMS.areaLabel
      ? resolvedAreaRaw.replace(/^(?:연면적|토지면적|대지면적|토지|대지)\s*/, '').trim()
      : resolvedAreaRaw;
  const compactRangeMatch = resolvedAreaStripped.match(
    /^(\d[\d,]*)\s*평\s*이상\s*(\d[\d,]*)\s*평\s*미만$/,
  );
  const resolvedArea = (
    compactRangeMatch
      ? `${compactRangeMatch[1]}~${compactRangeMatch[2]}평`
      : resolvedAreaStripped
  ).replace(/^약\s+(\d[\d,]*평대)$/, '$1');
  const areaText = resolvedArea || '—';
  const areaParts = splitSemanticAreaRangeLabel(resolvedArea);
  const areaSqmSuffix = formatAreaBandSqmSuffix(resolvedArea);
  const rawPriceText = publicDisplay.priceBand || normalizePriceBandInput(card4.priceBand) || '';
  const hasCardContent = Boolean(
    card4.region?.trim() ||
      card4.use?.trim() ||
      card4.priceBand?.trim() ||
      card4.points?.some((p) => p?.trim())
  );
  const isEditorPreview = Boolean(
    onActivateUnit || onInlineChangeHeadline || onInlineChangePoint
  );
  const isPriceMissingInEditor = !rawPriceText && hasCardContent && isEditorPreview;
  const priceText =
    rawPriceText || (hasCardContent ? (isEditorPreview ? '가격 입력 필요' : '가격 협의') : '—');
  const cleanBrokerName = brokerName?.trim() || '중개사 프로필 미설정';
  const hasConfiguredBroker =
    Boolean(cleanBrokerName) &&
    cleanBrokerName !== '중개사 프로필 미설정' &&
    !/미설정|미입력|미등록/.test(cleanBrokerName);

  // SSOT: 편집기 "한 줄 제목" 입력값(card4.headline)을 그대로 24자 교정해 쓴다.
  // 비어 있을 때만 편집기의 "AI 추천"과 같은 파생 제목을 보여준다 (조용한 불일치 금지).
  const bubbleTitle =
    publicDisplay.headline ||
    repairDealCardLine(card4.headline, DEAL_CARD_HEADLINE_MAX) ||
    (hasCardContent ? deriveDealCardHeadline(card4) : '한 줄 제목을 입력해 주세요');

  const isInlineEditable =
    lifecycle !== 'pre_generation' && Boolean(onInlineChangeHeadline || onInlineChangePoint);
  const dcConfEval =
    isInlineEditable && hasCardContent
      ? evaluateDealCardConfidence({
          headline: bubbleTitle,
          price: priceText,
          area: areaText,
          points: card4.points,
          acknowledged: confAcked,
        })
      : null;

  const wrapUnit = (
    unitId: string,
    label: string,
    node: React.ReactNode,
    opts?: {
      testId?: string;
      badgeText?: string;
      activeBadgeText?: string;
      badgePosition?: 'top-rim' | 'inside';
      className?: string;
    }
  ) => {
    if (!onActivateUnit) return node;
    return (
      <PreviewEditableUnit
        unitId={unitId}
        label={label}
        onActivate={onActivateUnit}
        isActive={activeUnitId === unitId}
        badgeText={opts?.badgeText}
        activeBadgeText={opts?.activeBadgeText}
        badgePosition={opts?.badgePosition}
        testId={opts?.testId}
        className={opts?.className}
      >
        {node}
      </PreviewEditableUnit>
    );
  };

  return (
    <div
      className={`w-full max-w-full min-w-0 overflow-hidden flex flex-col items-center ${
        hideModeTabs
          ? 'space-y-3'
          : 'bg-slate-100 rounded-2xl border border-slate-300 p-3.5 space-y-4'
      } ${className}`}
      data-testid="kakao-bubble-preview"
    >
      {/* Top Controls: View Filter (omitted when hoisted into WorkspaceShell previewTabSlot) */}
      {!hideModeTabs && (
        <div className="w-full min-w-0 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <DealCardPreviewModeTabs viewFilter={viewFilter} onChange={setViewFilter} />
        </div>
      )}

      {dcConfEval?.attentionLabel && (
        <div className="w-full">
          <PreviewConfidenceBanner
            slotKey="dealcard.summary"
            attentionLabel={dcConfEval.attentionLabel}
            testId="dc-confidence-banner"
            onAcknowledge={(_slotK, feedbackTag: RevisionFeedbackTag | undefined) => {
              setConfAcked(true);
              postFlywheelInlineSignal({
                surface: 'dealcard',
                entityId: dealId || 'draft-dealcard',
                slotKey: 'dealcard.headline',
                confidencePct: dcConfEval.confidencePct,
                reasons: dcConfEval.reasons,
                beforeText: bubbleTitle,
                afterText: bubbleTitle,
                feedbackTag: feedbackTag ?? null,
                editOrigin: 'confidence_ack',
              });
            }}
          />
        </div>
      )}

      {/* 1. KakaoTalk Bubble Preview — 1:1 unified visual grammar with PreSendConfirmationSheet (#2) */}
      {viewFilter !== 'detail' && (
        <div className="w-full flex flex-col items-center py-4 px-3 bg-[#BACEE0] rounded-xl overflow-hidden shadow-inner space-y-2.5">
          <div className="w-full max-w-[320px] rounded-2xl overflow-hidden shadow-md border border-slate-700 bg-[#0F172A]">
            {/* Gold Accent Top Bar (matches PreSendConfirmationSheet & /dc/[id] & OG) */}
            <div className="h-1.5 bg-gradient-to-r from-[#D4A853] via-[#F3EBDA] to-[#B98A2E]" />
            {/* 4-Item Thumbnail Canvas (1.91:1 aspect ratio) */}
            <div
              data-testid="og-quadrant-preview"
              data-theme-lock="dark"
              className="w-full bg-[#0F172A] text-white grid grid-cols-2 grid-rows-2 relative overflow-hidden select-none"
            >
              {/* Item 1 (Top-Left): 지역 */}
              {onActivateUnit ? (
                <PreviewEditableUnit
                  unitId="dc-unit-region"
                  label="권역·동명"
                  onActivate={onActivateUnit}
                  isActive={activeUnitId === 'dc-unit-region'}
                  badgePosition="inside"
                  badgeText="✎"
                  activeBadgeText="편집"
                  testId="og-quadrant-region"
                  className="flex flex-col items-center justify-center p-3 border-r border-b border-slate-700/80 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">{TERMS.regionLabel}</span>
                  <span className="font-extrabold text-white leading-tight text-base mt-1 break-keep">
                    {regionText}
                  </span>
                </PreviewEditableUnit>
              ) : (
                <div
                  data-testid="og-quadrant-region"
                  className="flex flex-col items-center justify-center p-3 border-r border-b border-slate-700/80 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">{TERMS.regionLabel}</span>
                  <span className="font-extrabold text-white leading-tight text-base mt-1 break-keep">
                    {regionText}
                  </span>
                </div>
              )}

              {/* Item 2 (Top-Right): 용도 */}
              {onActivateUnit ? (
                <PreviewEditableUnit
                  unitId="dc-unit-use"
                  label="건물 용도"
                  onActivate={onActivateUnit}
                  isActive={activeUnitId === 'dc-unit-use'}
                  badgePosition="inside"
                  badgeText="✎"
                  activeBadgeText="편집"
                  testId="og-quadrant-use"
                  className="flex flex-col items-center justify-center p-3 border-b border-slate-700/80 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">{TERMS.useLabel}</span>
                  <span className="font-extrabold text-sky-300 leading-tight text-base mt-1 break-keep">
                    {useText}
                  </span>
                </PreviewEditableUnit>
              ) : (
                <div
                  data-testid="og-quadrant-use"
                  className="flex flex-col items-center justify-center p-3 border-b border-slate-700/80 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">{TERMS.useLabel}</span>
                  <span className="font-extrabold text-sky-300 leading-tight text-base mt-1 break-keep">
                    {useText}
                  </span>
                </div>
              )}

              {/* Item 3 (Bottom-Left): 면적 */}
              {onActivateUnit ? (
                <PreviewEditableUnit
                  unitId="dc-unit-area"
                  label="핵심 면적"
                  onActivate={onActivateUnit}
                  isActive={activeUnitId === 'dc-unit-area'}
                  badgePosition="inside"
                  badgeText="✎"
                  activeBadgeText="편집"
                  testId="og-quadrant-area"
                  className="min-w-0 flex flex-col items-center justify-center p-3 border-r border-slate-700/80 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">{areaCellLabel}</span>
                  <span
                    className={`font-extrabold text-white leading-tight mt-1 tabular-nums break-keep ${
                      areaParts.secondaryLine ? 'text-[14px]' : 'text-base'
                    }`}
                  >
                    {areaParts.secondaryLine ? (
                      <>
                        <span className="block">{areaParts.primaryLine}</span>{' '}
                        <span className="block">{areaParts.secondaryLine}</span>
                      </>
                    ) : (
                      areaText
                    )}
                  </span>
                  {areaSqmSuffix ? (
                    <span className="text-sm font-semibold text-slate-300 leading-tight mt-0.5 tabular-nums">
                      {areaSqmSuffix}
                    </span>
                  ) : null}
                </PreviewEditableUnit>
              ) : (
                <div
                  data-testid="og-quadrant-area"
                  className="min-w-0 flex flex-col items-center justify-center p-3 border-r border-slate-700/80 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">{areaCellLabel}</span>
                  <span
                    className={`font-extrabold text-white leading-tight mt-1 tabular-nums break-keep ${
                      areaParts.secondaryLine ? 'text-[14px]' : 'text-base'
                    }`}
                  >
                    {areaParts.secondaryLine ? (
                      <>
                        <span className="block">{areaParts.primaryLine}</span>{' '}
                        <span className="block">{areaParts.secondaryLine}</span>
                      </>
                    ) : (
                      areaText
                    )}
                  </span>
                  {areaSqmSuffix ? (
                    <span className="text-sm font-semibold text-slate-300 leading-tight mt-0.5 tabular-nums">
                      {areaSqmSuffix}
                    </span>
                  ) : null}
                </div>
              )}

              {/* Item 4 (Bottom-Right): 가격 */}
              {onActivateUnit ? (
                <PreviewEditableUnit
                  unitId="dc-unit-price"
                  label="매각 가격대"
                  onActivate={onActivateUnit}
                  isActive={activeUnitId === 'dc-unit-price'}
                  badgePosition="inside"
                  badgeText="✎"
                  activeBadgeText="편집"
                  testId="og-quadrant-price"
                  className="min-w-0 flex flex-col items-center justify-center p-3 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">매매 희망가</span>{' '}
                  <span
                    data-price-missing={isPriceMissingInEditor ? 'true' : undefined}
                    className={`font-extrabold leading-tight text-base mt-1 tabular-nums break-keep whitespace-nowrap ${
                      isPriceMissingInEditor ? 'text-rose-200' : 'text-[#F3D28B]'
                    }`}
                  >
                    {priceText}
                  </span>
                </PreviewEditableUnit>
              ) : (
                <div
                  data-testid="og-quadrant-price"
                  className="min-w-0 flex flex-col items-center justify-center p-3 text-center"
                >
                  <span className="text-sm font-bold text-slate-300 leading-none">매매 희망가</span>{' '}
                  <span
                    data-price-missing={isPriceMissingInEditor ? 'true' : undefined}
                    className={`font-extrabold leading-tight text-base mt-1 tabular-nums break-keep whitespace-nowrap ${
                      isPriceMissingInEditor ? 'text-rose-200' : 'text-[#F3D28B]'
                    }`}
                  >
                    {priceText}
                  </span>
                </div>
              )}
            </div>

            {/* Clean White Title Strip (matches PreSendConfirmationSheet #2 1:1) */}
            <div className="bg-white text-slate-900 px-3.5 py-2.5 border-t border-slate-200">
              {wrapUnit(
                'dc-unit-headline',
                '한 줄 제목',
                onInlineChangeHeadline && lifecycle !== 'pre_generation' ? (
                  <PreviewInlineEditableText
                    value={card4.headline?.trim() || bubbleTitle}
                    singleLine
                    maxLength={DEAL_CARD_HEADLINE_MAX + 12}
                    ariaLabel="딜카드 한 줄 제목"
                    testId="dc-inline-headline"
                    onCommit={(nextVal, m) => {
                      const blindSafe = (cleanBlindPoints([nextVal])[0] || nextVal)
                        .replace(/(?:문의|연락처|전화)?\s*\[(?:연락처|이메일)\s*비공개\]/g, '')
                        .replace(/\bOO(?:번지|-OO)\b/g, '')
                        .replace(/\s{2,}/g, ' ')
                        .trim();
                      if (blindSafe !== nextVal.trim()) {
                        showPreviewHint('고객 보호를 위해 연락처·지번을 뺐어요.');
                      }
                      const repaired =
                        repairDealCardLine(blindSafe, DEAL_CARD_HEADLINE_MAX) || blindSafe;
                      setConfAcked(true);
                      onInlineChangeHeadline(repaired);
                      postFlywheelInlineSignal({
                        surface: 'dealcard',
                        entityId: dealId || 'draft-dealcard',
                        slotKey: 'dealcard.headline',
                        confidencePct: dcConfEval?.confidencePct ?? 90,
                        reasons: dcConfEval?.reasons ?? [],
                        beforeText: m.beforeBaseline,
                        afterText: repaired,
                        editOrigin: 'inline_preview',
                      });
                    }}
                  >
                    <DealCardLineText
                      as="h4"
                      testId="kakao-bubble-og-title"
                      text={bubbleTitle}
                      preRepaired
                      className="font-extrabold text-slate-900 text-base"
                    />
                  </PreviewInlineEditableText>
                ) : (
                  <DealCardLineText
                    as="h4"
                    testId="kakao-bubble-og-title"
                    text={bubbleTitle}
                    preRepaired
                    className="font-extrabold text-slate-900 text-base"
                  />
                ),
                {
                  testId: 'preview-unit-headline',
                  badgePosition: 'inside',
                  className: 'rounded-lg px-1.5 py-1 -mx-1.5',
                }
              )}
            </div>
          </div>

          <button
            type="button"
            data-testid="kakao-bubble-detail-btn"
            onClick={() => {
              setViewFilter('detail');
              showPreviewHint(
                '고객이 카톡 말풍선을 눌렀을 때 열리는 상세 화면입니다.'
              );
            }}
            className="sr-only"
          >
            고객이 누르면 열리는 상세 화면 보기 →
          </button>
        </div>
      )}

      {/* 2. Recipient Detail Screen Preview (D3 Daylight #F3F2EE) */}
      {viewFilter !== 'bubble' && (
        <div
          data-testid="dealcard-postit-preview-list"
          className="w-full rounded-2xl bg-[#F3F2EE] text-slate-900 border-2 border-slate-300 shadow-lg overflow-hidden"
        >
          <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between">
            <span className="text-sm font-extrabold text-slate-900">
              {lifecycle === 'published_dirty'
                ? '수정 후 미리보기'
                : '받는 화면'}
            </span>
          </div>

          <div
            data-testid="dealcard-mobile-detail-scroll"
            className="p-4 space-y-4"
          >
            {/* Dark Navy 2x2 Summary Card (1:1 parity with /dc/[id] & PreSendConfirmationSheet) */}
            <div
              data-theme-lock="dark"
              data-testid="dealcard-detail-dark-card"
              className="rounded-xl overflow-hidden border border-slate-700/80 shadow-md"
              style={{
                backgroundColor: '#0F172A',
                borderTop: '4px solid #FBBF24',
                color: '#FFFFFF',
              }}
            >
              <div className="px-3 pt-2.5 pb-1 flex items-center justify-between gap-2">
                <span
                  data-testid="dealcard-detail-posture-badge"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-600/80 text-sm font-bold text-[#F3D28B]"
                >
                  {card4.posture === 'owner_occupied'
                    ? '사옥용'
                    : card4.posture === 'value_add'
                      ? '개발형'
                      : '임대수익형'}
                </span>
              </div>
              <div className="grid grid-cols-2 text-center divide-x divide-slate-700/70 border-b border-slate-700/70">
                <div
                  data-testid="dealcard-detail-region-chip"
                  className="min-w-0 flex flex-col items-center justify-center py-2.5 px-2.5 gap-0.5"
                >
                  <span className="text-sm font-bold text-slate-300">지역</span>
                  <span className="text-sm font-extrabold text-white leading-snug break-keep">
                    {regionText}
                  </span>
                </div>
                <div
                  data-testid="dealcard-detail-use-chip"
                  className="min-w-0 flex flex-col items-center justify-center py-2.5 px-2.5 gap-0.5"
                >
                  <span className="text-sm font-bold text-sky-200">용도</span>
                  <span className="text-sm font-extrabold text-sky-300 leading-snug break-keep">
                    {useText}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 text-center divide-x divide-slate-700/70">
                {resolvedArea ? (
                  <div
                    data-testid="dealcard-detail-area-chip"
                    className={`min-w-0 flex flex-col items-center justify-center py-2.5 px-2.5 gap-0.5 tabular-nums ${
                      areaParts.isCompoundRange ? 'col-span-2' : ''
                    }`}
                  >
                    <span className="text-sm font-bold text-slate-300">{areaCellLabel}</span>
                    {areaParts.secondaryLine ? (
                      <span className="text-sm font-extrabold text-white leading-snug break-keep text-center">
                        <span className="block">{areaParts.primaryLine}</span>{' '}
                        <span className="block">{areaParts.secondaryLine}</span>
                      </span>
                    ) : (
                      <span className="text-sm font-extrabold text-white leading-snug break-keep">
                        {resolvedArea}
                      </span>
                    )}
                    {areaSqmSuffix ? (
                      <span className="text-sm font-semibold text-slate-300 leading-tight tabular-nums">
                        {areaSqmSuffix}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <div
                  data-testid="dealcard-detail-price-chip"
                  className={`min-w-0 flex flex-col items-center justify-center py-2.5 px-2.5 gap-0.5 tabular-nums ${
                    !resolvedArea || areaParts.isCompoundRange ? 'col-span-2 border-t border-slate-700/70' : ''
                  }`}
                >
                  <span className="text-sm font-bold text-amber-200">매매 희망가</span>
                  <span
                    data-price-missing={isPriceMissingInEditor ? 'true' : undefined}
                    className={`text-sm font-extrabold leading-snug break-keep whitespace-nowrap ${
                      isPriceMissingInEditor ? 'text-rose-200' : 'text-amber-400'
                    }`}
                  >
                    {priceText}
                  </span>
                </div>
              </div>
              <div className="px-3 py-2 bg-slate-900/90 border-t border-slate-700/70">
                <DealCardLineText
                  testId="dealcard-preview-customer-title"
                  text={bubbleTitle}
                  preRepaired
                  className="text-sm font-extrabold text-white text-center"
                />
              </div>
            </div>

            {/* 핵심 포인트 */}
            <div className="space-y-2.5">
              <span className="block text-sm font-extrabold text-amber-900 px-0.5">
                핵심 투자 포인트
              </span>

              {([0, 1, 2] as const).map((idx) => {
                const ptTitle =
                  repairDealCardLine(publicDisplay.points[idx] || card4.points[idx] || '') || '—';
                const toneKey: DealCardPointTone = card4.pointTones?.[idx] || DEFAULT_TONES[idx];
                const toneStyle = POSTIT_TONE_STYLES[toneKey] || POSTIT_TONE_STYLES.amber;

                return (
                  <React.Fragment key={idx}>
                    {wrapUnit(
                      `dc-unit-point-${idx}`,
                      `핵심 장점 ${idx + 1}`,
                      <div
                        data-testid={`dealcard-postit-preview-item-${idx}`}
                        style={{
                          backgroundColor: toneStyle.bgHex,
                          borderColor: toneStyle.borderHex,
                        }}
                        className="rounded-xl border border-l-4 px-3.5 py-3 flex items-center gap-2.5 shadow-2xs"
                      >
                        <span
                          style={{
                            backgroundColor: toneStyle.badgeBgHex,
                            color: toneStyle.badgeTextHex,
                          }}
                          className="text-sm font-extrabold px-2.5 py-0.5 rounded shrink-0"
                        >
                          0{idx + 1}
                        </span>
                        {onInlineChangePoint && lifecycle !== 'pre_generation' ? (
                          <div className="flex-1 min-w-0">
                            <PreviewInlineEditableText
                              value={card4.points[idx]?.trim() || (ptTitle === '—' ? '' : ptTitle)}
                              singleLine
                              maxLength={48}
                              placeholder={`핵심 포인트 ${idx + 1} 입력`}
                              ariaLabel={`딜카드 핵심 포인트 ${idx + 1}`}
                              testId={`dc-inline-point-${idx}`}
                              onCommit={(nextVal, m) => {
                                const blindSafe = (cleanBlindPoints([nextVal])[0] || nextVal)
                                  .replace(/(?:문의|연락처|전화)?\s*\[(?:연락처|이메일)\s*비공개\]/g, '')
                                  .replace(/\bOO(?:번지|-OO)\b/g, '')
                                  .replace(/\s{2,}/g, ' ')
                                  .trim();
                                if (blindSafe !== nextVal.trim()) {
                                  showPreviewHint('고객 보호를 위해 연락처·지번을 뺐어요.');
                                }
                                const repaired = repairDealCardLine(blindSafe) || blindSafe;
                                setConfAcked(true);
                                onInlineChangePoint(idx, repaired);
                                postFlywheelInlineSignal({
                                  surface: 'dealcard',
                                  entityId: dealId || 'draft-dealcard',
                                  slotKey: `dealcard.point.${idx}`,
                                  confidencePct: dcConfEval?.confidencePct ?? 90,
                                  reasons: dcConfEval?.reasons ?? [],
                                  beforeText: m.beforeBaseline,
                                  afterText: repaired,
                                  editOrigin: 'inline_preview',
                                });
                              }}
                            >
                              <DealCardLineText
                                testId={`dealcard-postit-preview-text-${idx}`}
                                text={ptTitle}
                                preRepaired
                                className="flex-1 text-base font-extrabold text-slate-950"
                              />
                            </PreviewInlineEditableText>
                          </div>
                        ) : (
                          <DealCardLineText
                            testId={`dealcard-postit-preview-text-${idx}`}
                            text={ptTitle}
                            preRepaired
                            className="flex-1 text-base font-extrabold text-slate-950"
                          />
                        )}
                      </div>,
                      {
                        badgeText: '✎ 눌러서 수정',
                        activeBadgeText: '수정 중',
                        className: 'rounded-xl',
                      }
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* 담당 중개사 안내 카드 */}
            {wrapUnit(
              'dc-unit-broker',
              '내 연락처·중개사 정보',
              <div
                data-testid="preview-broker-profile-card"
                className="rounded-xl bg-white border border-slate-200 p-3.5 flex items-center justify-between gap-3 shadow-2xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-extrabold text-slate-950 break-keep">
                      {cleanBrokerName}
                    </span>
                    {hasConfiguredBroker && brokerRegNumber && (
                      <span className="text-sm px-2 py-0.5 rounded bg-slate-50 text-slate-700 border border-slate-300 font-bold shrink-0">
                        등록번호 표시
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-1 break-keep">
                    {brokerOffice ? `${brokerOffice} · ${brokerSpecialty}` : brokerSpecialty}
                  </p>
                  {(brokerRegNumber || brokerOfficeAddress || brokerPhone) && (
                    <div className="text-sm text-slate-600 mt-0.5 space-y-0.5 break-keep" data-testid="preview-broker-statutory-lines">
                      {brokerRegNumber && <p>{brokerRegNumber}</p>}
                      {brokerOfficeAddress && <p>{brokerOfficeAddress}</p>}
                      {brokerPhone && (
                        <p className="tabular-nums font-semibold text-slate-700">
                          {brokerPhone}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>,
              {
                testId: 'preview-unit-broker',
                badgePosition: 'inside',
                badgeText: '내 정보 수정 ›',
                activeBadgeText: '이동 중',
                className: 'rounded-xl',
              }
            )}

            {/* 하단 두 버튼 고정: [전화하기] [상세 제안서(IM) 요청] — 40:60 비례로 390px 1행 고정 */}
            <div
              data-testid="preview-bottom-cta-group"
              className="grid grid-cols-[minmax(0,1.14fr)_minmax(0,1fr)] [[data-font-scale=xlarge]_&]:grid-cols-1 gap-2 pt-1"
            >
              <a
                href={brokerPhone ? `tel:${brokerPhone.replace(/[^0-9]/g, '')}` : '#call'}
                onClick={(e) => {
                  if (!brokerPhone) {
                    e.preventDefault();
                    showPreviewHint(
                      '미리보기 화면입니다 — 중개사 연락처가 연결되면 고객이 바로 전화를 걸 수 있습니다.'
                    );
                  }
                }}
                data-testid="preview-cta-call-btn"
                className="min-h-[48px] py-3 px-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border border-[#1D4ED8] text-sm font-extrabold flex items-center justify-center text-center whitespace-normal break-keep shadow-sm cursor-pointer"
              >
                <span>전화로 물어보기</span>
              </a>
              <button
                type="button"
                data-testid="preview-cta-im-request-btn"
                onClick={() =>
                  showPreviewHint(
                    '미리보기 화면입니다 — 실제 고객이 누르면 고객 소통에 제안서 요청이 도착합니다.'
                  )
                }
                className="min-h-[48px] py-3 px-2.5 rounded-xl bg-white hover:bg-blue-50 text-[#1D4ED8] border-2 border-[#1D4ED8] text-sm font-extrabold flex items-center justify-center text-center whitespace-normal break-keep shadow-sm cursor-pointer"
              >
                <span>제안서 요청</span>
              </button>
              <button
                type="button"
                data-testid="preview-cta-copy-contact-btn"
                onClick={() =>
                  showPreviewHint(
                    '미리보기 화면입니다 — 실제 고객 화면에서 담당 중개사 연락처를 복사할 수 있습니다.'
                  )
                }
                className="col-span-full min-h-[44px] py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 text-sm font-bold flex items-center justify-center text-center whitespace-normal break-keep cursor-pointer"
              >
                <span>연락처 복사</span>
              </button>
            </div>
            {caNotice && (
              <p
                data-testid="preview-ca-requirement-notice"
                className="text-sm font-bold text-slate-700 text-center break-keep"
              >
                {caNotice}
              </p>
            )}
            <p
              data-testid="preview-private-proposal-notice"
              className="text-sm leading-snug text-slate-600 text-center break-keep"
            >
              상세 면적·임대 현황은 제안서 요청 시 안내해 드립니다.
            </p>
            {previewHint && (
              <p
                role="status"
                aria-live="polite"
                data-testid="preview-cta-im-request-hint"
                className="text-sm font-semibold text-amber-950 bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2.5 break-keep"
              >
                {previewHint}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
