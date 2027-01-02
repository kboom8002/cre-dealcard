'use client';

import React, { useState, useRef, useEffect } from 'react';
import type { PptxSlide } from '@/domain/building/pptx-studio/studio-service';
import { useTheme } from '@/contexts/ThemeContext';
import { getEditorialEditionSpec } from '@/domain/building/mobile-im/pptx/pptx-theme';
import { formatSlidePageNumber } from '@/domain/building/mobile-im/pptx/header-footer';
import { splitFloorAndUnit } from '@/domain/building/mobile-im/floor-unit-resolver';
import { sanitizeCoverPhotoBadgeCaption } from '@/lib/im-lite/photo-caption-sanitize';
import { sqmToPyeong } from '@/lib/utils/area-conversion';
import {
  formatCanonicalBlindAreaBand,
  formatImPublicTitle,
  maskImAddressToDong,
  maskImTenantDisplay,
  replaceTenantBrandInKoreanProse,
  resolveImDisclosurePolicy,
  scrubExactAreasInProse,
} from '@/domain/building/mobile-im/disclosure-policy';
import { collapseRepeatedBlindTenantPlaceholders } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import { stripTrailingKoreanParticle } from '@/lib/deal-card/memo-redaction-chips';

interface SlidePreviewProps {
  slide: PptxSlide;
  totalSlides?: number;
  visibleSlideNumber?: number;
  buildingContext?: Record<string, any>;
  disclosurePolicy?: { hideAddressDetail?: boolean; mode?: string } | null;
  onInlineChange?: (fieldKey: string, value: unknown) => void;
  onTitleChange?: (title: string) => void;
  onKickerChange?: (kicker: string) => void;
  onPrevSlide?: () => void;
  onNextSlide?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

interface InlineEditableProps {
  fieldKey: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  onCommit?: (fieldKey: string, nextValue: string) => void;
  className?: string;
  style?: React.CSSProperties;
}

function InlineEditableText({
  fieldKey,
  value,
  placeholder = '',
  multiline = false,
  onCommit,
  className = '',
  style,
}: InlineEditableProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  if (!onCommit) {
    return (
      <span className={className} style={style}>
        {value || placeholder}
      </span>
    );
  }

  if (editing) {
    const commit = () => {
      setEditing(false);
      if (draft !== value) {
        onCommit(fieldKey, draft);
      }
    };
    if (multiline) {
      return (
        <textarea
          autoFocus
          rows={3}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              setDraft(value);
              setEditing(false);
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              commit();
            }
          }}
          className="w-full px-2 py-1 text-sm font-medium rounded border-2 border-[#1D4ED8] bg-white text-[#0F172A] shadow-lg focus:outline-none z-30 relative"
        />
      );
    }
    return (
      <input
        autoFocus
        type="text"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="w-full min-w-[80px] px-1.5 py-0.5 text-inherit font-bold rounded border-2 border-[#1D4ED8] bg-white text-[#0F172A] shadow-lg focus:outline-none z-30 relative"
      />
    );
  }

  return (
    <span
      onClick={e => {
        e.stopPropagation();
        setDraft(value);
        setEditing(true);
      }}
      title="클릭하여 슬라이드 위에서 바로 수정"
      className={`group/edit cursor-pointer rounded px-1 -mx-1 transition-all hover:ring-2 hover:ring-[#1D4ED8]/60 hover:bg-[#EFF6FF]/25 inline-block ${className}`}
      style={style}
    >
      {value || <span className="opacity-60 italic">{placeholder}</span>}
    </span>
  );
}

export function SlidePreview({
  slide,
  totalSlides = 10,
  visibleSlideNumber,
  buildingContext,
  disclosurePolicy,
  onInlineChange,
  onTitleChange,
  onKickerChange,
  onPrevSlide,
  onNextSlide,
  isFullscreen = false,
  onToggleFullscreen,
}: SlidePreviewProps) {
  const { tokens, editorialEdition, coverStyle, layoutStyle, headerFooterConfig } = useTheme();
  const edSpec = getEditorialEditionSpec(editorialEdition);
  const [galleryPreviewPage, setGalleryPreviewPage] = useState<0 | 1>(0);
  const [rentRollPreviewPage, setRentRollPreviewPage] = useState<0 | 1>(0);
  const [failedCadSrc, setFailedCadSrc] = useState<string | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(896);
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof window === 'undefined') return;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (Number.isFinite(w) && w > 0) setStageWidth(w);
    };
    updateWidth();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect?.width;
        if (Number.isFinite(w) && w > 0) setStageWidth(w);
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);
  const canvasScale = Math.max(0.2, Math.min(2, stageWidth / 1280));
  const rawDiscPolicy =
    disclosurePolicy ??
    buildingContext?.disclosure_policy ??
    buildingContext?.disclosurePolicy ??
    null;
  const resolvedDiscPolicy = resolveImDisclosurePolicy(rawDiscPolicy);
  const isBlindPreview = Boolean(
    resolvedDiscPolicy.hideAddressDetail || rawDiscPolicy?.mode === 'blind'
  );
  const rawOv = (slide.slideOverrides || {}) as Record<string, any>;
  const ssot = buildingContext?.ssot_summary ?? {};
  const enrichment = buildingContext?.enrichment ?? {};
  const hasVerifiedLedger = Boolean(
    buildingContext?.ledgerApplied === true ||
      ssot?.building_register_source === 'api' ||
      Number(enrichment?.buildingRegister?.totArea || enrichment?.buildingRegister?.totalArea || 0) > 0 ||
      Number(enrichment?.buildingRegister?.platArea || 0) > 0
  );
  const ov: Record<string, any> = isBlindPreview
    ? (() => {
        const blindLeaseRows: any[] = Array.isArray(buildingContext?.floor_leases)
          ? buildingContext.floor_leases
          : Array.isArray(rawOv.tenantData)
            ? rawOv.tenantData
            : [];
        const blindTenantTokens = Array.from(
          new Set(
            blindLeaseRows
              .flatMap((r: any) => {
                if (!r || typeof r !== 'object') return [];
                const rn = String(r.tenant_name ?? r.tenantName ?? r.tenant ?? '').trim();
                const stripped = rn.replace(/^\d+(?:,\d{3})*(?:\.\d+)?\s*(?:평|㎡|m2|m²)\s*/i, '').trim();
                const core = stripTrailingKoreanParticle(stripped);
                return [rn, stripped, core];
              })
              .filter((t: string) => t.length >= 2 && !/^(?:공실|자가사용|자가|미확인|상호\s*비공개|임차업종|임대\s*중|전세|-)$/.test(t)),
          ),
        ).sort((a, b) => b.length - a.length);
        const maskedAddr = (val: unknown) =>
          typeof val === 'string' && val.trim()
            ? maskImAddressToDong(val, resolvedDiscPolicy)
            : val;
        const maskedTitle = (val: unknown) => {
          if (typeof val !== 'string' || !val.trim()) return val;
          let out = formatImPublicTitle(val, resolvedDiscPolicy);
          for (const tok of blindTenantTokens) {
            out = replaceTenantBrandInKoreanProse(out, tok, '임차업종');
          }
          out = collapseRepeatedBlindTenantPlaceholders(out);
          return scrubExactAreasInProse(out);
        };
        const maskedArea = (val: unknown) => {
          if (typeof val !== 'string' || !val.trim()) return val;
          // T2-08: Never double-mask an already-banded area string (prevents "약 비공개대 (약 비공개대)").
          if (/(?:~|평대|㎡대|미만|이상|비공개)/.test(val)) return val;
          const sqmM = val.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:㎡|m2|m²)/i);
          if (sqmM) {
            const sqmVal = parseFloat(sqmM[1].replace(/,/g, ''));
            if (Number.isFinite(sqmVal) && sqmVal > 0) return formatCanonicalBlindAreaBand(sqmVal);
          }
          const pyM = val.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*평/);
          if (pyM) {
            const pyVal = parseFloat(pyM[1].replace(/,/g, ''));
            if (Number.isFinite(pyVal) && pyVal > 0) return formatCanonicalBlindAreaBand(pyVal * 3.305785);
          }
          return val;
        };
        const maskedYear = (val: unknown) => {
          if (typeof val !== 'string' || !val.trim()) return val;
          const m = val.match(/((?:19|20)\d{2})/);
          return m ? `${Math.floor(Number(m[1]) / 10) * 10}년대` : val;
        };
        const maskedParking = (val: unknown) => {
          if (typeof val !== 'string' || !val.trim()) return val;
          return val.replace(/(\d{1,3})\s*대(?=\s*(?:\/|$))/, (_m, c: string) => {
            const n = Number(c);
            return n <= 5 ? '5대 미만' : `약 ${Math.ceil(n / 5) * 5}대 내외`;
          });
        };
        return {
          ...rawOv,
          ...(rawOv.address !== undefined ? { address: maskedAddr(rawOv.address) } : {}),
          ...(rawOv.title !== undefined ? { title: maskedTitle(rawOv.title) } : {}),
          ...(rawOv.buildingName !== undefined ? { buildingName: maskedTitle(rawOv.buildingName) } : {}),
          ...(rawOv.leadSentence !== undefined ? { leadSentence: maskedTitle(rawOv.leadSentence) } : {}),
          ...(rawOv.keyInvestmentPoint !== undefined ? { keyInvestmentPoint: maskedTitle(rawOv.keyInvestmentPoint) } : {}),
          ...(rawOv.investmentPoint2 !== undefined ? { investmentPoint2: maskedTitle(rawOv.investmentPoint2) } : {}),
          ...(rawOv.investmentPoint3 !== undefined ? { investmentPoint3: maskedTitle(rawOv.investmentPoint3) } : {}),
          ...(rawOv.rightCallout !== undefined ? { rightCallout: maskedTitle(rawOv.rightCallout) } : {}),
          ...(rawOv.closingLine !== undefined ? { closingLine: maskedTitle(rawOv.closingLine) } : {}),
          ...(rawOv.landArea !== undefined ? { landArea: maskedArea(rawOv.landArea) } : {}),
          ...(rawOv.grossArea !== undefined ? { grossArea: maskedArea(rawOv.grossArea) } : {}),
          ...(rawOv.archArea !== undefined ? { archArea: maskedArea(rawOv.archArea) } : {}),
          ...(rawOv.completionYear !== undefined ? { completionYear: maskedYear(rawOv.completionYear) } : {}),
          ...(rawOv.parkingElevator !== undefined ? { parkingElevator: maskedParking(rawOv.parkingElevator) } : {}),
          cadastralMapImage: '',
          cadastralMapUrl: '',
        };
      })()
    : rawOv;
  const dataKey = slide.dataKey || 'overview';
  const slideNo = visibleSlideNumber ?? slide.slideIndex;

  const isLightCoverEdition =
    editorialEdition === 'institutional_standard' ||
    editorialEdition === 'swiss_minimal_modern' ||
    editorialEdition === 'heritage_comfort' ||
    editorialEdition === 'editorial_monograph' ||
    editorialEdition === 'deal_sheet_compact';
  const isLightClosingEdition =
    editorialEdition === 'swiss_minimal_modern' ||
    editorialEdition === 'heritage_comfort';
  const isDarkSlide =
    (dataKey === 'cover' && !isLightCoverEdition) ||
    (dataKey === 'closing' && !isLightClosingEdition);
  const titleFontStyle: React.CSSProperties | undefined =
    tokens.titleFont === '바탕'
      ? { fontFamily: "'Batang', '바탕', 'Noto Serif KR', Georgia, serif" }
      : undefined;
  const surfaceBgHex = `#${edSpec.surfaceHex}`;
  const pageNumText = headerFooterConfig.showPageNumbers
    ? formatSlidePageNumber(slideNo, totalSlides, headerFooterConfig.pageNumberFormat)
    : '';

  const handleFieldCommit = (fieldKey: string, nextValue: string) => {
    if (fieldKey === '__slide_title__') {
      onTitleChange?.(nextValue);
      onInlineChange?.('title', nextValue);
      return;
    }
    if (fieldKey === '__slide_kicker__') {
      onKickerChange?.(nextValue);
      onInlineChange?.('kicker', nextValue);
      return;
    }
    onInlineChange?.(fieldKey, nextValue);
  };

  // Layout frame border helper
  const frameBorderStyle: React.CSSProperties =
    layoutStyle === 'executive'
      ? { borderTop: `4px solid #${tokens.accent}`, borderBottom: `3px solid #${tokens.ink}` }
      : layoutStyle === 'modern'
      ? { borderTop: `3px solid #${tokens.accent}` }
      : layoutStyle === 'dramatic'
      ? { borderLeft: `6px solid #${tokens.accent}` }
      : {};

  // ── 01 COVER SLIDE (Apple-Style Clean Layout, Zero Redundancy) ──
  const renderCoverSlide = () => {
    const rawTitleVal = String(ov.title || slide.title || buildingContext?.buildingName || '상업용 빌딩 매각 IM').trim();
    const rawBldgName = String(buildingContext?.buildingName || ssot.building_name || '').trim();
    const titleVal = isBlindPreview
      ? (() => {
          let masked = rawTitleVal.replace(/\s*\([^)]*\)\s*$/, '').trim();
          if (rawBldgName && rawBldgName.length >= 2) {
            masked = masked.split(rawBldgName).join('').replace(/\s{2,}/g, ' ').trim();
          }
          masked = masked.replace(/^·\s*|\s*·$/g, '').trim();
          return formatImPublicTitle(masked, resolvedDiscPolicy) || `${String(ssot.main_use || '상업용 빌딩').trim()} 제안서`;
        })()
      : rawTitleVal;
    const rawSubVal = String(ov.subtitle || ssot.main_use || '').trim();
    const isSubRedundant =
      !rawSubVal ||
      titleVal.includes(rawSubVal) ||
      (titleVal.includes('근생') && (rawSubVal.includes('근생') || rawSubVal.includes('근린생활'))) ||
      (titleVal.includes('근린생활') && (rawSubVal.includes('근생') || rawSubVal.includes('근린생활'))) ||
      (titleVal.includes('업무시설') && rawSubVal.includes('업무시설')) ||
      (titleVal.includes('오피스') && (rawSubVal.includes('오피스') || rawSubVal.includes('업무시설')));
    const subVal = isSubRedundant ? '' : rawSubVal;
    const rawAddrVal = String(ov.address || ssot.address || '').trim();
    const addrVal = isBlindPreview
      ? maskImAddressToDong(rawAddrVal, resolvedDiscPolicy)
      : rawAddrVal;
    const askVal = String(ov.askingPrice || '').trim();
    const dateVal = String(ov.date || new Date().toISOString().slice(0, 10)).replace(/-/g, '.');
    const companyVal = String(headerFooterConfig.companyName || ov.brokerCompany || tokens.companyName);
    const firstPhotoObj =
      (Array.isArray(buildingContext?.photos) && buildingContext.photos[0]) ||
      (Array.isArray(buildingContext?.photos_v2) && buildingContext.photos_v2[0]) ||
      null;
    const rawCoverPhotoUrl =
      ov.coverImageUrl ||
      buildingContext?.coverImageUrl ||
      (firstPhotoObj && typeof firstPhotoObj === 'object' ? firstPhotoObj.url || firstPhotoObj.src : undefined) ||
      (Array.isArray(buildingContext?.photo_urls) && buildingContext.photo_urls[0]) ||
      '';
    const coverPhotoUrl =
      typeof rawCoverPhotoUrl === 'string' && /^(https?:\/\/|\/|data:image\/)/i.test(rawCoverPhotoUrl.trim())
        ? rawCoverPhotoUrl.trim()
        : '';
    const coverPhotoCaption = sanitizeCoverPhotoBadgeCaption(
      ov.coverPhotoCaption ||
        (firstPhotoObj && typeof firstPhotoObj === 'object' ? firstPhotoObj.caption || firstPhotoObj.label : undefined)
    );
    const rawLandAreaOv = String(ov.landArea || '').trim();
    const rawGrossAreaOv = String(ov.grossArea || '').trim();
    const landAreaSqm = Number(ssot.land_area_sqm || ssot.landAreaSqm || enrichment?.landInfo?.landAreaSqm || 0);
    const grossAreaSqm = Number(ssot.gross_area_sqm || ssot.grossAreaSqm || enrichment?.buildingRegister?.totArea || 0);
    const formatAreaSummary = (sqm: number): string => {
      if (!Number.isFinite(sqm) || sqm <= 0) return '';
      const py = sqmToPyeong(sqm);
      return `${sqm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}㎡${py > 0 ? ` (${py.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}평)` : ''}`;
    };
    const landAreaText = isBlindPreview
      ? rawLandAreaOv || (landAreaSqm > 0 ? formatCanonicalBlindAreaBand(landAreaSqm) : '')
      : rawLandAreaOv || formatAreaSummary(landAreaSqm);
    const grossAreaText = isBlindPreview
      ? rawGrossAreaOv || (grossAreaSqm > 0 ? formatCanonicalBlindAreaBand(grossAreaSqm) : '')
      : rawGrossAreaOv || formatAreaSummary(grossAreaSqm);
    const effectiveCoverStyle =
      slide.layoutType === 'A01_SPLIT'
        ? 'split'
        : slide.layoutType === 'A01_HERO'
        ? 'hero_dark'
        : coverStyle;
    const contentMaxWidthClass = effectiveCoverStyle === 'hero_dark' ? 'max-w-[88%]' : 'max-w-[66%]';

    if (isLightCoverEdition) {
      const coverBgHex = editorialEdition === 'institutional_standard' ? '#FAF9F5' : `#${tokens.bg}`;
      const captionBadge =
        coverPhotoCaption && coverPhotoCaption !== '건물 외관'
          ? `${coverPhotoCaption} · EXTERIOR`
          : '대상 자산 외관 전경 · EXTERIOR';
      return (
        <div
          data-testid="studio-light-cover"
          className="w-full h-full relative flex overflow-hidden select-none"
          style={{
            backgroundColor: coverBgHex,
            color: `#${tokens.ink}`,
          }}
        >
          {editorialEdition === 'deal_sheet_compact' && (
            <div
              data-theme-lock="dark"
              className="absolute top-0 left-0 right-0 z-20 px-[44px] py-[16px] flex items-center justify-between text-white"
              style={{ backgroundColor: `#${tokens.ink}`, borderBottom: `4px solid #${tokens.accent}` }}
            >
              <span className="text-[16px] font-extrabold tracking-[0.14em] uppercase">
                INVESTMENT COMMITTEE FACT SHEET · 투자심의자료
              </span>
              <span className="text-[16px] font-bold opacity-90">{companyVal}</span>
            </div>
          )}
          {editorialEdition === 'heritage_comfort' && (
            <div
              className="absolute inset-[16px] z-20 pointer-events-none border-2"
              style={{ borderColor: `#${tokens.accent}` }}
            />
          )}

          {/* Left 56% Editorial Copy Column (1280×720 scaled pixels) */}
          <div
            className={`relative z-10 w-[56%] h-full flex flex-col justify-between px-[52px] ${
              editorialEdition === 'deal_sheet_compact' ? 'pt-[84px] pb-[36px]' : 'py-[44px]'
            }`}
          >
            {editorialEdition === 'editorial_monograph' ? (
              <div className="w-full pb-[14px] border-b-2 flex items-center justify-between" style={{ borderColor: `#${tokens.ink}` }}>
                <span className="text-[15px] font-extrabold tracking-[0.2em] uppercase" style={{ color: `#${tokens.accent}` }}>
                  COMMERCIAL PROPERTY MONOGRAPH
                </span>
                <span className="text-[15px] font-mono font-bold" style={{ color: `#${tokens.mute}` }}>{dateVal}</span>
              </div>
            ) : editorialEdition === 'deal_sheet_compact' ? (
              <div className="w-full pb-[12px] border-b flex items-center justify-between" style={{ borderColor: `#${tokens.line}` }}>
                <span className="text-[15px] font-extrabold tracking-[0.16em] uppercase" style={{ color: `#${tokens.accent}` }}>
                  CONFIDENTIAL BRIEF
                </span>
                <span className="text-[15px] font-mono font-bold" style={{ color: `#${tokens.mute}` }}>{dateVal}</span>
              </div>
            ) : (
              <div className="w-full pb-[14px] border-b flex items-center justify-between" style={{ borderColor: `#${tokens.ink}` }}>
                <span className="text-[15px] font-extrabold tracking-[0.22em] uppercase" style={{ color: `#${tokens.mute}` }}>
                  INVESTMENT MEMORANDUM
                </span>
                <span className="text-[15px] font-mono font-bold" style={{ color: `#${tokens.mute}` }}>{dateVal}</span>
              </div>
            )}

            <div className="my-auto flex flex-col gap-[18px]">
              {editorialEdition === 'heritage_comfort' && (
                <div className="text-[16px] font-extrabold tracking-wider" style={{ color: `#${tokens.accent}` }}>
                  매각 안내서 · CONFIDENTIAL ASSET BRIEF
                </div>
              )}
              <div className="w-[56px] h-[4px]" style={{ backgroundColor: `#${tokens.accent}` }} />
              <h2
                data-testid="studio-cover-title"
                className="text-[44px] font-black tracking-tight leading-[1.16] break-keep"
                style={{ color: `#${tokens.ink}`, ...titleFontStyle }}
              >
                <InlineEditableText
                  fieldKey="title"
                  value={titleVal}
                  placeholder="빌딩 매각 제목 입력"
                  onCommit={isBlindPreview ? undefined : handleFieldCommit}
                />
              </h2>
              {subVal && (
                <p className="text-[19px] font-bold" style={{ color: `#${tokens.accent}` }}>
                  <InlineEditableText fieldKey="subtitle" value={subVal} onCommit={handleFieldCommit} />
                </p>
              )}
              {addrVal && (
                <p className="text-[18px] font-semibold break-keep" style={{ color: `#${tokens.body}` }}>
                  <InlineEditableText fieldKey="address" value={addrVal} onCommit={handleFieldCommit} />
                </p>
              )}
              {askVal && (
                <div
                  className="self-start inline-flex items-baseline gap-[16px] px-[22px] py-[14px] border"
                  style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}
                >
                  <span className="text-[15px] font-extrabold uppercase tracking-wider" style={{ color: `#${tokens.mute}` }}>
                    매매 희망가
                  </span>
                  <span className="text-[24px] font-black tabular-nums" style={{ color: `#${tokens.accent}` }}>
                    <InlineEditableText fieldKey="askingPrice" value={askVal} onCommit={handleFieldCommit} />
                  </span>
                </div>
              )}
              {(landAreaText || grossAreaText) && (
                <div
                  className="grid grid-cols-2 gap-[16px] pt-[16px] border-t"
                  style={{ borderColor: `#${tokens.line}` }}
                >
                  <div>
                    <div className="text-[14px] font-bold tracking-wide" style={{ color: `#${tokens.mute}` }}>
                      대지면적
                    </div>
                    <div className="text-[18px] font-extrabold tabular-nums mt-[2px]" style={{ color: `#${tokens.ink}` }}>
                      {landAreaText || '확인 필요'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[14px] font-bold tracking-wide" style={{ color: `#${tokens.mute}` }}>
                      연면적
                    </div>
                    <div className="text-[18px] font-extrabold tabular-nums mt-[2px]" style={{ color: `#${tokens.ink}` }}>
                      {grossAreaText || '확인 필요'}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div
              className="pt-[16px] border-t flex items-center justify-between text-[16px]"
              style={{ borderColor: `#${tokens.line}`, color: `#${tokens.mute}` }}
            >
              <span className="font-extrabold" style={{ color: `#${tokens.ink}` }}>
                <InlineEditableText fieldKey="brokerCompany" value={companyVal} onCommit={handleFieldCommit} />
              </span>
              <span className="font-mono text-sm">{isBlindPreview ? '상세 주소 비공개' : dateVal}</span>
            </div>
          </div>

          {/* Right 44% Full-Bleed Exterior Photo Panel (or Architectural Fallback) */}
          <div
            data-testid="studio-cover-right-panel"
            className="relative w-[44%] h-full overflow-hidden shrink-0"
            style={{
              backgroundColor: `#${tokens.darkCard || '0F172A'}`,
              borderLeft: `3px solid #${tokens.accent}`,
            }}
          >
            {coverPhotoUrl ? (
              <>
                <img
                  src={coverPhotoUrl}
                  alt={isBlindPreview ? '대상 자산 외관 사진' : `${titleVal} 외관 사진`}
                  className="w-full h-full object-cover"
                />
                <div
                  className="absolute inset-x-0 bottom-0 h-[120px] pointer-events-none"
                  style={{
                    background: 'linear-gradient(180deg, rgba(15,23,42,0) 0%, rgba(15,23,42,0.82) 100%)',
                  }}
                />
                <div className="absolute right-[24px] bottom-[22px] z-10 px-[14px] py-[7px] rounded-full bg-slate-900/80 border border-white/20">
                  <span className="text-[14px] font-bold text-white tracking-wide">
                    {captionBadge}
                  </span>
                </div>
              </>
            ) : (
              <div className="w-full h-full flex flex-col justify-between p-[40px]">
                <div className="self-end flex items-start gap-[8px] opacity-80">
                  <div className="w-[46px] h-[170px]" style={{ backgroundColor: `#${tokens.ink}` }} />
                  <div className="w-[38px] h-[132px] mt-[24px]" style={{ backgroundColor: `#${tokens.ink2}` }} />
                  <div className="w-[34px] h-[96px] mt-[48px]" style={{ backgroundColor: `#${tokens.accentD}` }} />
                </div>
                <div className="space-y-[8px]">
                  <div className="w-[42px] h-[3px]" style={{ backgroundColor: `#${tokens.accent}` }} />
                  <div className="text-[15px] font-extrabold tracking-[0.2em] uppercase text-white/85">
                    {headerFooterConfig.companyTagline || 'COMMERCIAL REAL ESTATE'}
                  </div>
                  <div className="text-[14px] font-semibold text-white/60">
                    외관 사진 등록 시 표지 우측에 자동 배치됩니다
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        className="w-full h-full relative flex flex-col justify-between p-5 sm:p-7 xl:p-10 overflow-hidden select-none"
        style={{
          backgroundColor: `#${tokens.darkCard}`,
          color: `#${tokens.darkBody}`,
        }}
      >
        {/* Cover Style Minimalist Architectural Geometry (Zero Text Duplication) */}
        {effectiveCoverStyle === 'split' ? (
          <div
            className="absolute right-0 top-0 bottom-0 w-[30%] flex flex-col justify-end p-6"
            style={{ backgroundColor: `#${tokens.accent}` }}
          >
            <div className="text-sm font-bold tracking-widest uppercase text-white/90 text-right">
              {headerFooterConfig.companyTagline || tokens.companyTagline}
            </div>
          </div>
        ) : effectiveCoverStyle === 'hero_dark' ? (
          <>
            <div className="absolute top-0 left-0 right-0 h-1.5" style={{ backgroundColor: `#${tokens.accent}` }} />
            <div className="absolute bottom-0 left-0 right-0 h-1.5" style={{ backgroundColor: `#${tokens.accent}` }} />
          </>
        ) : effectiveCoverStyle === 'corporate_card' ? (
          <div
            className="absolute right-8 top-8 bottom-8 w-[26%] rounded-lg overflow-hidden pointer-events-none flex flex-col justify-between p-5"
            style={{
              backgroundColor: `#${tokens.darkBlock}`,
              border: `1px solid #${tokens.darkBorder}`,
            }}
          >
            <div className="w-8 h-0.5" style={{ backgroundColor: `#${tokens.accent}` }} />
            <div className="space-y-2 opacity-40">
              <div className="h-24 w-full rounded-sm" style={{ backgroundColor: `#${tokens.ink}` }} />
              <div className="h-12 w-3/4 rounded-sm" style={{ backgroundColor: `#${tokens.ink2}` }} />
            </div>
            <div className="text-sm font-semibold tracking-widest uppercase" style={{ color: `#${tokens.darkMute}` }}>
              {headerFooterConfig.companyTagline || 'COMMERCIAL REAL ESTATE'}
            </div>
          </div>
        ) : (
          /* Default: institutional_masses / obsidian_glow */
          <div className="absolute right-0 top-0 flex items-start gap-1.5 pr-6 pointer-events-none">
            <div className="w-14 h-44" style={{ backgroundColor: `#${tokens.ink}` }} />
            <div className="w-12 h-36 mt-6" style={{ backgroundColor: `#${tokens.ink2}` }} />
            <div className="w-12 h-28 mt-12" style={{ backgroundColor: `#${tokens.accentD}` }} />
          </div>
        )}

        {/* Top Bar: Clean Single Kicker */}
        <div className={`relative z-10 flex items-center ${contentMaxWidthClass}`}>
          <span
            className="text-sm font-extrabold tracking-[0.2em] uppercase"
            style={{ color: `#${tokens.accentL}` }}
          >
            <InlineEditableText
              fieldKey="__slide_kicker__"
              value={slide.kicker && slide.kicker !== '표지' ? slide.kicker : 'INVESTMENT MEMORANDUM'}
              onCommit={handleFieldCommit}
            />
          </span>
        </div>

        {/* Center Hero Title & Non-Redundant Key Metadata */}
        <div className={`relative z-10 ${contentMaxWidthClass} my-auto space-y-3.5`}>
          <div className="w-10 h-0.5" style={{ backgroundColor: `#${tokens.accent}` }} />
          <h2 className="text-xl sm:text-2xl xl:text-3xl font-black tracking-tight text-white leading-tight break-keep">
            <InlineEditableText
              fieldKey="title"
              value={titleVal}
              placeholder="빌딩 매각 제목 입력"
              onCommit={handleFieldCommit}
            />
          </h2>
          {subVal && (
            <p className="text-sm font-semibold" style={{ color: `#${tokens.accentL}` }}>
              <InlineEditableText
                fieldKey="subtitle"
                value={subVal}
                placeholder="부제목 입력"
                onCommit={handleFieldCommit}
              />
            </p>
          )}
          {addrVal && (
            <p className="text-sm font-medium" style={{ color: `#${tokens.darkBody}` }}>
              <InlineEditableText
                fieldKey="address"
                value={addrVal}
                onCommit={handleFieldCommit}
              />
            </p>
          )}
          {askVal && (
            <div
              className="pt-1 pl-3 border-l-2 inline-flex items-baseline gap-2.5"
              style={{ borderColor: `#${tokens.accent}` }}
            >
              <span className="text-sm font-semibold uppercase tracking-wider" style={{ color: `#${tokens.darkMute}` }}>
                매매 희망가
              </span>
              <span className="text-lg sm:text-xl font-black tracking-tight" style={{ color: `#${tokens.accentL}` }}>
                <InlineEditableText
                  fieldKey="askingPrice"
                  value={askVal}
                  onCommit={handleFieldCommit}
                />
              </span>
            </div>
          )}
        </div>

        {/* Bottom Clean Branding Bar */}
        <div
          className={`relative z-10 pt-3 border-t flex flex-col gap-1 text-sm ${contentMaxWidthClass}`}
          style={{ borderColor: `#${tokens.darkBorder}` }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              {headerFooterConfig.logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={headerFooterConfig.logoUrl}
                  alt="로고"
                  className="h-4 w-auto object-contain rounded-sm bg-white/90 px-1 shrink-0"
                />
              )}
              <span className="font-bold text-white break-keep">
                <InlineEditableText
                  fieldKey="brokerCompany"
                  value={companyVal}
                  onCommit={handleFieldCommit}
                  className="break-keep"
                />
              </span>
              {ov.representativeName && (
                <span
                  className="inline-flex items-center gap-1.5 min-w-0"
                  style={{ color: `#${tokens.darkMute}` }}
                >
                  <span aria-hidden="true" className="shrink-0 opacity-70">
                    ·
                  </span>
                  <span className="shrink-0">대표자</span>
                  <InlineEditableText
                    fieldKey="representativeName"
                    value={String(ov.representativeName)}
                    onCommit={handleFieldCommit}
                    className="break-keep"
                  />
                </span>
              )}
              {ov.brokerName &&
                (!ov.representativeName ||
                  String(ov.brokerName).trim() !== String(ov.representativeName).trim()) && (
                  <span
                    className="inline-flex items-center gap-1.5 min-w-0"
                    style={{ color: `#${tokens.darkMute}` }}
                  >
                    <span aria-hidden="true" className="shrink-0 opacity-70">
                      ·
                    </span>
                    <span className="shrink-0">담당</span>
                    <InlineEditableText
                      fieldKey="brokerName"
                      value={String(ov.brokerName)}
                      onCommit={handleFieldCommit}
                      className="break-keep"
                    />
                  </span>
                )}
            </div>
            <span className="font-mono text-sm shrink-0 whitespace-nowrap" style={{ color: `#${tokens.darkMute}` }}>
              <InlineEditableText fieldKey="date" value={dateVal} onCommit={handleFieldCommit} />
            </span>
          </div>
          {(ov.brokerPhone || ov.brokerRegNo || ov.officeAddress) && (
            <div
              className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm"
              style={{ color: `#${tokens.darkMute}` }}
            >
              {ov.brokerPhone && (
                <InlineEditableText
                  fieldKey="brokerPhone"
                  value={String(ov.brokerPhone)}
                  onCommit={handleFieldCommit}
                />
              )}
              {ov.brokerRegNo && (
                <span>
                  등록번호{' '}
                  <InlineEditableText
                    fieldKey="brokerRegNo"
                    value={String(ov.brokerRegNo)}
                    onCommit={handleFieldCommit}
                  />
                </span>
              )}
              {ov.officeAddress && (
                <span>
                  소재지{' '}
                  <InlineEditableText
                    fieldKey="officeAddress"
                    value={String(ov.officeAddress)}
                    onCommit={handleFieldCommit}
                  />
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── 02 HIGHLIGHTS / SUMMARY SLIDE ──
  const renderHighlightsSlide = () => {
    const isExecutiveLayout = slide.layoutType === 'A02_EXECUTIVE';
    const kpis = [
      { key: 'askingPrice', label: '매매 희망가', value: ov.askingPrice || '상담 요망', highlight: true },
      { key: 'grossYield', label: '실투자 수익률', value: ov.grossYield || '-', highlight: true },
      { key: 'stabilizedYield', label: '안정화 기대수익률', value: ov.stabilizedYield || '산정 불가(공실 임대료 미입력)', highlight: false },
      { key: 'vacancySignal', label: '임대 가동 현황', value: ov.vacancySignal || '임대 현황 확인 중', highlight: false },
    ];

    const points = [
      { key: 'keyInvestmentPoint', num: '01', title: '핵심 입지 및 수익 구조', text: ov.keyInvestmentPoint || '' },
      { key: 'investmentPoint2', num: '02', title: '토지·건물 물리적 제원 강점', text: ov.investmentPoint2 || '' },
      { key: 'investmentPoint3', num: '03', title: '밸류애드(Value-Add) 및 수익 상승 여력', text: ov.investmentPoint3 || '' },
    ];

    if (editorialEdition === 'swiss_minimal_modern') {
      return (
        <div className="flex-1 flex flex-col justify-between gap-2.5 min-h-0">
          <div className="grid grid-cols-4 gap-3 pb-2 border-b" style={{ borderColor: `#${tokens.line}` }}>
            {kpis.map((k, idx) => (
              <div key={k.key} className="pt-1.5 border-t" style={{ borderColor: idx === 0 ? `#${tokens.accent}` : `#${tokens.ink}` }}>
                <div className="text-xs font-bold tracking-wider uppercase" style={{ color: `#${tokens.mute}` }}>{k.label}</div>
                <div className="text-base sm:text-lg font-black mt-0.5 truncate" style={{ color: idx === 0 ? `#${tokens.accent}` : `#${tokens.ink}` }}>
                  <InlineEditableText fieldKey={k.key} value={String(k.value)} onCommit={handleFieldCommit} />
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 flex-1 min-h-0">
            {points.map(pt => (
              <div key={pt.key} className="pt-2 border-t flex flex-col justify-between min-h-0" style={{ borderColor: `#${tokens.ink}` }}>
                <div>
                  <div className="text-xs font-mono font-bold mb-1" style={{ color: `#${tokens.accent}` }}>{pt.num}</div>
                  <div className="text-sm font-bold leading-snug line-clamp-3" style={{ color: `#${tokens.ink}` }}>
                    <InlineEditableText fieldKey={pt.key} value={String(pt.text)} placeholder={`${pt.title} 입력`} onCommit={handleFieldCommit} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (editorialEdition === 'heritage_comfort') {
      return (
        <div className="flex-1 flex flex-col justify-between gap-2.5 min-h-0">
          <div className="grid grid-cols-2 gap-2">
            {kpis.map((k, idx) => (
              <div
                key={k.key}
                className="px-3 py-2 border flex items-center justify-between"
                style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}
              >
                <span className="text-sm font-extrabold" style={{ color: `#${tokens.ink2}` }}>{k.label}</span>
                <span className="text-base sm:text-lg font-black" style={{ color: idx === 0 ? `#${tokens.accent}` : `#${tokens.ink}` }}>
                  <InlineEditableText fieldKey={k.key} value={String(k.value)} onCommit={handleFieldCommit} />
                </span>
              </div>
            ))}
          </div>
          <div className="space-y-1.5 flex-1 flex flex-col justify-center min-h-0">
            {points.map((pt, idx) => (
              <div
                key={pt.key}
                className="flex items-stretch border overflow-hidden"
                style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}
              >
                <span
                  className="w-8 flex items-center justify-center text-sm font-black shrink-0"
                  style={{ backgroundColor: idx === 0 ? `#${tokens.accent}` : `#${tokens.ink2}`, color: '#FAF7F0', ...titleFontStyle }}
                >
                  {idx + 1}
                </span>
                <div className="px-3 py-1.5 text-sm font-bold leading-snug line-clamp-2 flex-1" style={{ color: `#${tokens.ink}` }}>
                  <InlineEditableText fieldKey={pt.key} value={String(pt.text)} placeholder={`${pt.title} 입력`} onCommit={handleFieldCommit} />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (editorialEdition === 'editorial_monograph') {
      return (
        <div className="flex-1 grid grid-cols-12 gap-3 min-h-0">
          <div className="col-span-5 pr-3 border-r flex flex-col justify-between min-h-0" style={{ borderColor: `#${tokens.line}` }}>
            <div>
              <div className="text-xs font-extrabold tracking-widest uppercase mb-1" style={{ color: `#${tokens.accent}` }}>EDITORIAL NOTE</div>
              <div className="text-sm font-bold leading-relaxed pb-2 border-b" style={{ color: `#${tokens.ink}`, borderColor: `#${tokens.accent}`, ...titleFontStyle }}>
                “<InlineEditableText fieldKey="leadSentence" value={String(ov.leadSentence || ov.keyInvestmentPoint || '')} placeholder="핵심 리드 문장 입력" onCommit={handleFieldCommit} />”
              </div>
            </div>
            <div className="space-y-1.5">
              {points.map((pt, idx) => (
                <div key={pt.key} className="text-xs sm:text-sm font-semibold line-clamp-2" style={{ color: `#${tokens.body}` }}>
                  <span className="font-extrabold mr-1.5" style={{ color: `#${tokens.accent}`, ...titleFontStyle }}>{['I.', 'II.', 'III.'][idx]}</span>
                  <InlineEditableText fieldKey={pt.key} value={String(pt.text)} placeholder={`${pt.title} 입력`} onCommit={handleFieldCommit} />
                </div>
              ))}
            </div>
          </div>
          <div className="col-span-7 grid grid-cols-2 gap-2 content-start">
            {kpis.map((k, idx) => (
              <div key={k.key} className="p-2.5 border flex flex-col justify-between" style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}>
                <span className="text-xs font-bold" style={{ color: `#${tokens.mute}` }}>{k.label}</span>
                <span className="text-base font-black mt-1 truncate" style={{ color: idx === 0 ? `#${tokens.accent}` : `#${tokens.ink}` }}>
                  <InlineEditableText fieldKey={k.key} value={String(k.value)} onCommit={handleFieldCommit} />
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (editorialEdition === 'sovereign_dark_prestige') {
      return (
        <div className="flex-1 flex flex-col justify-between gap-2 min-h-0" data-theme-lock="dark">
          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-5 p-3 rounded-xl border flex flex-col justify-between" style={{ backgroundColor: '#16213A', borderColor: `#${tokens.accent}` }}>
              <span className="text-xs font-extrabold uppercase tracking-wider" style={{ color: `#${tokens.accent}` }}>{kpis[0].label}</span>
              <div className="text-lg sm:text-xl font-black text-white mt-1 truncate">
                <InlineEditableText fieldKey={kpis[0].key} value={String(kpis[0].value)} onCommit={handleFieldCommit} />
              </div>
            </div>
            <div className="col-span-7 grid grid-cols-3 gap-2">
              {kpis.slice(1).map(k => (
                <div key={k.key} className="p-2.5 rounded-xl border flex flex-col justify-between" style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}>
                  <span className="text-xs font-bold" style={{ color: `#${tokens.mute}` }}>{k.label}</span>
                  <div className="text-sm sm:text-base font-black text-white mt-1 truncate">
                    <InlineEditableText fieldKey={k.key} value={String(k.value)} onCommit={handleFieldCommit} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-1.5 flex-1 flex flex-col justify-center min-h-0">
            {points.map(pt => (
              <div key={pt.key} className="px-3 py-1.5 rounded-lg border flex items-center gap-2.5" style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}>
                <span className="px-1.5 py-0.5 rounded text-xs font-mono font-black border shrink-0" style={{ backgroundColor: '#262012', borderColor: `#${tokens.accent}`, color: `#${tokens.accent}` }}>{pt.num}</span>
                <div className="text-sm font-bold text-slate-100 leading-snug line-clamp-2 flex-1">
                  <InlineEditableText fieldKey={pt.key} value={String(pt.text)} placeholder={`${pt.title} 입력`} onCommit={handleFieldCommit} />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (editorialEdition === 'deal_sheet_compact') {
      return (
        <div className="flex-1 flex flex-col justify-between gap-2 min-h-0">
          <div className="grid grid-cols-4 gap-1.5">
            {kpis.map((k, idx) => (
              <div key={k.key} className="px-2.5 py-1.5 border flex flex-col justify-between" style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}>
                <span className="text-xs font-extrabold" style={{ color: `#${tokens.mute}` }}>{k.label}</span>
                <span className="text-sm sm:text-base font-black truncate" style={{ color: idx === 0 ? `#${tokens.accent}` : `#${tokens.ink}` }}>
                  <InlineEditableText fieldKey={k.key} value={String(k.value)} onCommit={handleFieldCommit} />
                </span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-12 gap-2 flex-1 min-h-0">
            <div className="col-span-7 space-y-1.5 flex flex-col justify-center">
              {points.map(pt => (
                <div key={pt.key} className="flex items-stretch border bg-white" style={{ borderColor: `#${tokens.line}` }}>
                  <span className="w-7 flex items-center justify-center text-xs font-mono font-black text-white shrink-0" style={{ backgroundColor: `#${tokens.ink}` }}>{pt.num}</span>
                  <div className="px-2.5 py-1.5 text-xs sm:text-sm font-bold leading-snug line-clamp-2 flex-1" style={{ color: `#${tokens.ink}` }}>
                    <InlineEditableText fieldKey={pt.key} value={String(pt.text)} placeholder={`${pt.title} 입력`} onCommit={handleFieldCommit} />
                  </div>
                </div>
              ))}
            </div>
            <div className="col-span-5 border p-2.5 flex flex-col justify-between" style={{ backgroundColor: surfaceBgHex, borderColor: `#${tokens.line}` }}>
              <div className="text-xs font-extrabold uppercase tracking-wider pb-1 border-b" style={{ color: `#${tokens.ink}`, borderColor: `#${tokens.ink}` }}>IC 심의 체크 원장</div>
              <div className="space-y-1 text-xs">
                {kpis.map(k => (
                  <div key={`ic-${k.key}`} className="flex items-center justify-between py-0.5 border-b" style={{ borderColor: `#${tokens.line2}` }}>
                    <span className="font-semibold" style={{ color: `#${tokens.mute}` }}>{k.label}</span>
                    <span className="font-extrabold" style={{ color: `#${tokens.ink}` }}>{String(k.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      );
    }

    const kpiGridEl = (
      <div className="grid grid-cols-4 gap-2">
        {kpis.map(k => (
          <div
            key={k.key}
            className="p-2.5 rounded-xl border flex flex-col justify-between"
            style={{
              backgroundColor: k.highlight ? `#${tokens.ink}` : `#${tokens.tint}`,
              borderColor: k.highlight ? `#${tokens.ink2}` : `#${tokens.line}`,
              color: k.highlight ? '#FFFFFF' : `#${tokens.ink}`,
            }}
          >
            <span
              className="text-sm font-bold uppercase tracking-wider"
              style={{ color: k.highlight ? `#${tokens.accentL}` : `#${tokens.slate}` }}
            >
              {k.label}
            </span>
            <div className="text-sm sm:text-base font-black mt-0.5 truncate">
              <InlineEditableText
                fieldKey={k.key}
                value={String(k.value)}
                onCommit={handleFieldCommit}
              />
            </div>
          </div>
        ))}
      </div>
    );

    return (
      <div className="flex-1 flex flex-col justify-between gap-2 min-h-0">
        {/* Lead Sentence Banner */}
        <div
          className="px-3.5 py-2 rounded-xl border-l-4 text-sm font-extrabold leading-snug"
          style={{
            backgroundColor: `#${tokens.accentT}`,
            borderColor: `#${tokens.accent}`,
            color: `#${tokens.ink}`,
          }}
        >
          <InlineEditableText
            fieldKey="leadSentence"
            value={String(ov.leadSentence || ov.keyInvestmentPoint || '')}
            placeholder="핵심 투자 리드 문장을 입력하세요"
            onCommit={handleFieldCommit}
          />
        </div>

        {isExecutiveLayout ? (
          <>
            {/* Executive 3-Column Horizontal Pillar Grid */}
            <div className="grid grid-cols-3 gap-2.5 flex-1 min-h-0">
              {points.map(pt => (
                <div
                  key={pt.key}
                  className="p-3 rounded-xl border bg-white flex flex-col justify-between min-h-0"
                  style={{ borderColor: `#${tokens.line}`, borderTop: `3px solid #${tokens.accent}` }}
                >
                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <span
                        className="w-5 h-5 rounded-full text-sm font-black flex items-center justify-center shrink-0 text-white"
                        style={{ backgroundColor: `#${tokens.accent}`, color: '#FFFFFF' }}
                      >
                        {pt.num}
                      </span>
                      <span className="text-sm font-extrabold truncate" style={{ color: `#${tokens.ink}` }}>
                        {pt.title}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-[#0F172A] leading-snug line-clamp-3">
                      <InlineEditableText
                        fieldKey={pt.key}
                        value={String(pt.text)}
                        placeholder={`${pt.title} 내용을 입력하세요`}
                        onCommit={handleFieldCommit}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {/* Bottom 4 KPI Strip */}
            {kpiGridEl}
          </>
        ) : (
          <>
            {/* 4 KPI Stat Cards */}
            {kpiGridEl}

            {/* 3 Investment Highlight Pillars */}
            <div className="space-y-1.5 flex-1 flex flex-col justify-center min-h-0">
              {points.map(pt => (
                <div
                  key={pt.key}
                  className="px-3 py-1.5 rounded-xl border flex items-center gap-2.5 bg-white"
                  style={{ borderColor: `#${tokens.line}` }}
                >
                  <span
                    className="w-5 h-5 rounded-full text-sm font-black flex items-center justify-center shrink-0 text-white"
                    style={{ backgroundColor: `#${tokens.accent}`, color: '#FFFFFF' }}
                  >
                    {pt.num}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-[#0F172A] leading-snug line-clamp-2">
                      <InlineEditableText
                        fieldKey={pt.key}
                        value={String(pt.text)}
                        placeholder={`${pt.title} 내용을 입력하세요`}
                        onCommit={handleFieldCommit}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  };

  // ── 03 OVERVIEW SLIDE ──
  const renderOverviewSlide = () => {
    const isWideSpec = slide.layoutType === 'A04_WIDE_SPEC';
    const specRows = [
      { key: 'address', label: '소재지', val: ov.address },
      { key: 'landArea', label: '대지면적', val: ov.landArea },
      { key: 'archArea', label: '건축면적', val: ov.archArea || '-' },
      { key: 'grossArea', label: '연면적', val: ov.grossArea },
      { key: 'floors', label: '건축규모', val: ov.floors },
      { key: 'zoning', label: '용도지역', val: ov.zoning },
      { key: 'bcrFar', label: '건폐율 / 용적률', val: ov.bcrFar },
      { key: 'completionYear', label: '사용승인연도', val: ov.completionYear },
      { key: 'parkingElevator', label: '주차 / 승강기', val: ov.parkingElevator },
      { key: 'mainUse', label: '주용도 / 주구조', val: [ov.mainUse, ov.structureType].filter(Boolean).join(' · ') },
    ];

    const rawCtxPhotos: any[] =
      Array.isArray(ov.photos) && ov.photos.length > 0
        ? ov.photos
        : Array.isArray(buildingContext?.photos_v2) && buildingContext.photos_v2.length > 0
        ? buildingContext.photos_v2
        : Array.isArray(buildingContext?.photos)
        ? buildingContext.photos
        : [];
    const activeCtxPhotos = rawCtxPhotos.filter((p: any) => p && p.included !== false && p.excluded !== true);
    const pickedHeroOrExt =
      activeCtxPhotos.find((p: any) => typeof p === 'object' && (p.isHero || p.role === 'cover')) ||
      activeCtxPhotos.find((p: any) => typeof p === 'object' && (p.role === 'exterior' || p.category === 'exterior')) ||
      activeCtxPhotos[0];
    const firstPhoto = typeof pickedHeroOrExt === 'string' ? pickedHeroOrExt : pickedHeroOrExt?.url;

    if (isWideSpec) {
      return (
        <div className="flex-1 flex flex-col justify-between gap-2.5 min-h-0">
          {/* Top Full-Width 2-Column Spec Table */}
          <div className="rounded-xl border overflow-hidden" style={{ borderColor: `#${tokens.line}` }}>
            <div
              className="px-3 py-1.5 text-sm font-extrabold text-white flex items-center justify-between"
              style={{ backgroundColor: `#${tokens.ink}` }}
            >
              <span>
                {hasVerifiedLedger
                  ? '건축물대장 · 토지이용계획확인서 상세 제원 (와이드 비교형)'
                  : '물건 개요 · 기본 제원 (중개사 제공)'}
              </span>
              <span className="text-sm opacity-90">{hasVerifiedLedger ? '✓ 공부확인' : '공적장부 확인 전'}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 bg-white">
              {specRows.map((r, i) => (
                <div
                  key={r.key}
                  className="grid grid-cols-12 px-3 py-1 text-sm items-center border-b"
                  style={{
                    backgroundColor: Math.floor(i / 2) % 2 === 1 ? `#${tokens.tint}` : '#FFFFFF',
                    borderColor: `#${tokens.line2}`,
                  }}
                >
                  <span className="col-span-4 font-bold" style={{ color: `#${tokens.slate}` }}>
                    {r.label}
                  </span>
                  <span className="col-span-8 font-extrabold text-[#0F172A] truncate">
                    <InlineEditableText
                      fieldKey={r.key}
                      value={String(r.val || '-')}
                      onCommit={handleFieldCommit}
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom 12-Col Row: Exterior Photo (4) + Checkpoints (5) + Price Box (3) */}
          <div className="grid grid-cols-12 gap-3 flex-1 min-h-0">
            <div
              className="col-span-4 rounded-xl border overflow-hidden relative flex items-center justify-center"
              style={{ backgroundColor: `#${tokens.tint}`, borderColor: `#${tokens.line}` }}
            >
              {typeof firstPhoto === 'string' && firstPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={firstPhoto} alt="건물 외관" className="w-full h-full object-cover" />
              ) : (
                <div className="text-center p-2">
                  <div className="text-lg">🏢</div>
                  <div className="text-sm font-bold" style={{ color: `#${tokens.ink}` }}>
                    {ov.buildingName || buildingContext?.buildingName || '본건 외관 대표 이미지'}
                  </div>
                </div>
              )}
            </div>

            <div
              className="col-span-5 p-2.5 rounded-xl border flex flex-col justify-center"
              style={{
                backgroundColor: `#${tokens.accentT}`,
                borderColor: `#${tokens.accentL}`,
              }}
            >
              <div className="text-sm font-extrabold mb-0.5" style={{ color: `#${tokens.ink}` }}>
                ✦ 자산 핵심 체크포인트
              </div>
              <div className="text-sm font-medium text-[#1E293B] whitespace-pre-line leading-snug line-clamp-3">
                <InlineEditableText
                  fieldKey="rightCallout"
                  value={String(ov.rightCallout || '')}
                  multiline
                  onCommit={handleFieldCommit}
                />
              </div>
            </div>

            <div
              className="col-span-3 p-2.5 rounded-xl flex flex-col justify-between text-sm"
              style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
            >
              <div>
                <span className="text-sm font-bold" style={{ color: `#${tokens.accentL}` }}>매매 희망가</span>
                <div className="text-sm font-black truncate">
                  <InlineEditableText fieldKey="askingPrice" value={String(ov.askingPrice || '상담')} onCommit={handleFieldCommit} />
                </div>
              </div>
              <div>
                <span className="text-sm font-bold" style={{ color: `#${tokens.accentL}` }}>토지 평당가</span>
                <div className="text-sm font-black truncate">
                  <InlineEditableText fieldKey="landUnitPrice" value={String(ov.landUnitPrice || '-')} onCommit={handleFieldCommit} />
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 grid grid-cols-12 gap-4 min-h-0">
        {/* Left 7 cols: 9-row Spec Table + Price Bar */}
        <div className="col-span-7 flex flex-col justify-between min-h-0">
          <div className="rounded-xl border overflow-hidden" style={{ borderColor: `#${tokens.line}` }}>
            <div
              className="px-3 py-1.5 text-sm font-extrabold text-white flex items-center justify-between"
              style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
            >
              <span>
                {hasVerifiedLedger
                  ? '건축물대장 · 토지이용계획확인서 제원'
                  : '물건 개요 · 기본 제원 (중개사 제공)'}
              </span>
              <span className="text-sm opacity-90">{hasVerifiedLedger ? '✓ 공부확인' : '공적장부 확인 전'}</span>
            </div>
            <div className="divide-y" style={{ borderColor: `#${tokens.line2}` }}>
              {specRows.map((r, i) => (
                <div
                  key={r.key}
                  className="grid grid-cols-12 px-3 py-1 text-sm items-center"
                  style={{ backgroundColor: i % 2 === 1 ? `#${tokens.tint}` : '#FFFFFF' }}
                >
                  <span className="col-span-4 font-bold" style={{ color: `#${tokens.slate}` }}>
                    {r.label}
                  </span>
                  <span className="col-span-8 font-extrabold text-[#0F172A] truncate">
                    <InlineEditableText
                      fieldKey={r.key}
                      value={String(r.val || '-')}
                      onCommit={handleFieldCommit}
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom Price Box */}
          <div
            className="mt-2 px-3.5 py-2 rounded-xl flex items-center justify-between text-sm"
            style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
          >
            <div>
              <span className="text-sm font-bold" style={{ color: `#${tokens.accentL}` }}>매매 희망가</span>
              <div className="text-sm font-black">
                <InlineEditableText fieldKey="askingPrice" value={String(ov.askingPrice || '상담')} onCommit={handleFieldCommit} />
              </div>
            </div>
            <div className="text-right">
              <span className="text-sm font-bold" style={{ color: `#${tokens.accentL}` }}>토지 평당가</span>
              <div className="text-sm font-black">
                <InlineEditableText fieldKey="landUnitPrice" value={String(ov.landUnitPrice || '-')} onCommit={handleFieldCommit} />
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 cols: Exterior Photo / Callout Box */}
        <div className="col-span-5 flex flex-col gap-2.5 min-h-0">
          <div
            className="h-36 rounded-xl border overflow-hidden relative flex items-center justify-center"
            style={{ backgroundColor: `#${tokens.tint}`, borderColor: `#${tokens.line}` }}
          >
            {typeof firstPhoto === 'string' && firstPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={firstPhoto} alt="건물 외관" className="w-full h-full object-cover" />
            ) : (
              <div className="text-center p-3">
                <div className="text-xl mb-1">🏢</div>
                <div className="text-sm font-bold" style={{ color: `#${tokens.ink}` }}>
                  {ov.buildingName || buildingContext?.buildingName || '본건 외관 대표 이미지'}
                </div>
              </div>
            )}
          </div>

          <div
            className="flex-1 p-3 rounded-xl border flex flex-col justify-between"
            style={{
              backgroundColor: `#${tokens.accentT}`,
              borderColor: `#${tokens.accentL}`,
            }}
          >
            <div>
              <div className="text-sm font-extrabold mb-1" style={{ color: `#${tokens.ink}` }}>
                ✦ 자산 핵심 체크포인트
              </div>
              <div className="text-sm font-medium text-[#1E293B] whitespace-pre-line leading-relaxed line-clamp-5">
                <InlineEditableText
                  fieldKey="rightCallout"
                  value={String(ov.rightCallout || '')}
                  multiline
                  onCommit={handleFieldCommit}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ── 04 LOCATION SLIDE ──
  const renderLocationSlide = () => {
    const isTransitFocus = slide.layoutType === 'A06_TRANSIT_FOCUS';
    const locRows = [
      { key: 'address', label: '소재지', val: ov.address },
      { key: 'transitInfo', label: '대중교통 · 역세권', val: ov.transitInfo },
      { key: 'roadInfo', label: '접면도로 · 진입성', val: ov.roadInfo },
      { key: 'areaInfo', label: '배후 상권 · 권역', val: ov.areaInfo },
    ];

    const mapPanelEl = (
      <div
        className={`${isTransitFocus ? 'col-span-5' : 'col-span-6'} rounded-xl border overflow-hidden relative flex flex-col justify-between p-4`}
        style={{ backgroundColor: `#${tokens.tint}`, borderColor: `#${tokens.line}` }}
      >
        {ov.mapImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ov.mapImageUrl} alt="위치도" className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <>
            {/* Stylized Vector Map Radar */}
            <svg className="absolute inset-0 w-full h-full opacity-35" viewBox="0 0 400 300">
              <circle cx="200" cy="150" r="45" fill="none" stroke={`#${tokens.accent}`} strokeWidth="1.5" strokeDasharray="4 4" />
              <circle cx="200" cy="150" r="95" fill="none" stroke={`#${tokens.ink}`} strokeWidth="1" strokeDasharray="4 4" />
              <line x1="0" y1="150" x2="400" y2="150" stroke={`#${tokens.line}`} strokeWidth="2" />
              <line x1="200" y1="0" x2="200" y2="300" stroke={`#${tokens.line}`} strokeWidth="2" />
              <line x1="40" y1="30" x2="360" y2="270" stroke={`#${tokens.line}`} strokeWidth="6" />
            </svg>
            <div className="relative z-10 flex items-center justify-between">
              <span
                className="px-2 py-0.5 rounded text-sm font-extrabold text-white"
                style={{ backgroundColor: `#${tokens.ink}` }}
              >
                반경 500m 입지·교통 분석도
              </span>
              <span className="text-sm font-bold text-[#475569]">© 카카오맵 · 국토부 공간정보</span>
            </div>
            <div className="relative z-10 my-auto mx-auto text-center">
              <div
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-black text-white shadow-md"
                style={{ backgroundColor: `#${tokens.accent}` }}
              >
                <span>📍 본건 위치</span>
              </div>
              <div className="mt-2 text-sm font-extrabold text-[#0F172A] bg-white/90 px-2.5 py-1 rounded-md border border-[#CBD5E1]">
                {ov.transitInfo || '역세권 핵심 입지'}
              </div>
            </div>
            <div className="relative z-10 text-sm font-bold text-[#334155] bg-white/85 px-2.5 py-1 rounded border border-[#E2E8F0]">
              소재지: {ov.address || '-'}
            </div>
          </>
        )}
      </div>
    );

    const summaryPanelEl = (
      <div className={`${isTransitFocus ? 'col-span-7' : 'col-span-6'} flex flex-col justify-between gap-2.5 min-h-0`}>
        {isTransitFocus && (
          <div
            className="px-3 py-1.5 rounded-xl flex items-center justify-between text-sm font-black text-white"
            style={{ backgroundColor: `#${tokens.accent}` }}
          >
            <span>🚇 역세권 · 대중교통 핵심 요충지</span>
            <span className="text-sm bg-white/20 px-2 py-0.5 rounded">
              {ov.transitInfo || '역세권 도보권'}
            </span>
          </div>
        )}
        <div className="rounded-xl border overflow-hidden" style={{ borderColor: `#${tokens.line}` }}>
          <div
            className="px-3 py-1.5 text-sm font-extrabold text-white"
            style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
          >
            교통 · 도로 · 상권 여건 요약
          </div>
          <div className="divide-y" style={{ borderColor: `#${tokens.line2}` }}>
            {locRows.map((r, i) => (
              <div
                key={r.key}
                className="grid grid-cols-12 px-3 py-2 text-sm items-center"
                style={{ backgroundColor: i % 2 === 1 ? `#${tokens.tint}` : '#FFFFFF' }}
              >
                <span className="col-span-4 font-bold" style={{ color: `#${tokens.slate}` }}>
                  {r.label}
                </span>
                <span className="col-span-8 font-extrabold text-[#0F172A]">
                  <InlineEditableText
                    fieldKey={r.key}
                    value={String(r.val || '-')}
                    onCommit={handleFieldCommit}
                  />
                </span>
              </div>
            ))}
          </div>
        </div>

        <div
          className="flex-1 p-3.5 rounded-xl border flex flex-col justify-center"
          style={{
            backgroundColor: `#${tokens.accentT}`,
            borderColor: `#${tokens.accent}`,
          }}
        >
          <div className="text-sm font-extrabold mb-1" style={{ color: `#${tokens.ink}` }}>
            🚇 입지 및 상권 종합 의견
          </div>
          <div className="text-sm font-medium text-[#1E293B] leading-relaxed">
            <InlineEditableText
              fieldKey="locationCallout"
              value={String(ov.locationCallout || '')}
              multiline
              onCommit={handleFieldCommit}
            />
          </div>
        </div>
      </div>
    );

    return (
      <div className="flex-1 grid grid-cols-12 gap-4 min-h-0">
        {isTransitFocus ? (
          <>
            {summaryPanelEl}
            {mapPanelEl}
          </>
        ) : (
          <>
            {mapPanelEl}
            {summaryPanelEl}
          </>
        )}
      </div>
    );
  };

  // ── 05 LAND & ZONING SLIDE ──
  const renderLandSlide = () => {
    const isCadastralFocus = slide.layoutType === 'A06_LAND_CADASTRAL';
    const rawCad = isBlindPreview
      ? ''
      : (ov.cadastralMapImage ||
          ov.cadastralMapUrl ||
          enrichment?.cadastralMapImage ||
          enrichment?.cadastralMapUrl);
    const cadastralSrc = typeof rawCad === 'object' && rawCad !== null ? (rawCad as any).base64 : rawCad;
    const hasCadastralImg =
      typeof cadastralSrc === 'string' &&
      failedCadSrc !== cadastralSrc &&
      (cadastralSrc.startsWith('data:image') || cadastralSrc.startsWith('http') || cadastralSrc.startsWith('/'));
    const landRows = [
      { key: 'landArea', label: '대지면적', val: ov.landArea },
      ...(ov.parcelListSummary && !isBlindPreview
        ? [{ key: 'parcelListSummary', label: '구성 필지', val: ov.parcelListSummary }]
        : []),
      { key: 'landCategory', label: '지목', val: ov.landCategory || '대' },
      { key: 'zoningInfo', label: '용도지역·지구', val: ov.zoningInfo },
      { key: 'bcrFar', label: '건폐율 / 용적률', val: ov.bcrFar },
      { key: 'officialLandPrice', label: '개별공시지가', val: ov.officialLandPrice },
    ];

    return (
      <div className="flex-1 grid grid-cols-12 gap-4 min-h-0">
        {/* Left Cadastral Map (5 cols default, 7 cols when cadastral focus) */}
        <div
          className={`${isCadastralFocus ? 'col-span-7' : 'col-span-5'} rounded-xl border overflow-hidden relative flex flex-col justify-between p-3`}
          style={{ backgroundColor: `#${tokens.tint}`, borderColor: `#${tokens.line}` }}
        >
          {hasCadastralImg ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cadastralSrc}
              alt="지적도"
              onError={() => setFailedCadSrc(cadastralSrc)}
              className="w-full h-full object-cover rounded-lg"
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-3">
              <svg className="w-28 h-24 mb-2" viewBox="0 0 120 100">
                <polygon
                  points="25,20 95,15 105,75 20,85"
                  fill={`#${tokens.accent}22`}
                  stroke={`#${tokens.accent}`}
                  strokeWidth="2.5"
                />
                <line x1="5" y1="88" x2="115" y2="78" stroke={`#${tokens.ink}`} strokeWidth="3" />
              </svg>
              <div className="text-sm font-extrabold text-[#0F172A]">
                {isBlindPreview
                  ? '동 단위 비식별 위치 안내 (필지선 비공개)'
                  : hasCadastralImg || hasVerifiedLedger
                    ? 'V-World 연속지적도 · 필지 경계'
                    : '공적장부 조회 전 · 중개사 제공 정보 기준'}
              </div>
              <div className="text-sm font-medium text-[#475569] mt-0.5">
                {ov.landArea || '단일/다필지 대지 제원'}
              </div>
            </div>
          )}
          <div className="text-sm font-bold text-[#475569] text-right">
            {!isBlindPreview && hasVerifiedLedger
              ? '출처: 토지이음 · 국토교통부 V-World'
              : '출처: 중개사 제공 · 공적장부 확인 전'}
          </div>
        </div>

        {/* Right Land Use Plan Official Format (7 cols default, 5 cols when cadastral focus) */}
        <div className={`${isCadastralFocus ? 'col-span-5' : 'col-span-7'} flex flex-col justify-between gap-2.5 min-h-0`}>
          <div className="rounded-xl border overflow-hidden" style={{ borderColor: `#${tokens.line}` }}>
            <div
              className="px-3 py-1.5 text-sm font-extrabold text-white flex justify-between"
              style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
            >
              <span className="text-white">토지이용계획확인원 핵심 제원</span>
              <span className="text-white">{hasVerifiedLedger ? '✓ 공부확인' : '공적장부 확인 전'}</span>
            </div>
            <div className="divide-y" style={{ borderColor: `#${tokens.line2}` }}>
              {landRows.map((r, i) => (
                <div
                  key={r.key}
                  className="grid grid-cols-12 px-3 py-1.5 text-sm items-center"
                  style={{ backgroundColor: i % 2 === 1 ? `#${tokens.tint}` : '#FFFFFF' }}
                >
                  <span className="col-span-4 font-bold" style={{ color: `#${tokens.slate}` }}>
                    {r.label}
                  </span>
                  <span className="col-span-8 font-extrabold text-[#0F172A] truncate">
                    <InlineEditableText fieldKey={r.key} value={String(r.val || '-')} onCommit={handleFieldCommit} />
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="p-2.5 rounded-xl border bg-white" style={{ borderColor: `#${tokens.line}` }}>
              <div className="text-sm font-extrabold mb-0.5" style={{ color: `#${tokens.ink}` }}>
                국토의 계획 및 이용에 관한 법률
              </div>
              <div className="text-sm font-medium text-[#1E293B] line-clamp-2">
                <InlineEditableText fieldKey="nationalLaw" value={String(ov.nationalLaw || '-')} onCommit={handleFieldCommit} />
              </div>
            </div>
            <div className="p-2.5 rounded-xl border bg-white" style={{ borderColor: `#${tokens.line}` }}>
              <div className="text-sm font-extrabold mb-0.5" style={{ color: `#${tokens.ink}` }}>
                다른 법령 등에 따른 지역·지구
              </div>
              <div className="text-sm font-medium text-[#1E293B] line-clamp-2">
                <InlineEditableText fieldKey="otherLaws" value={String(ov.otherLaws || '-')} onCommit={handleFieldCommit} />
              </div>
            </div>
          </div>

          {String(ov.landCallout || '').trim() ? (
            <div
              className="p-2.5 rounded-xl border text-sm"
              style={{ backgroundColor: `#${tokens.accentT}`, borderColor: `#${tokens.accent}` }}
            >
              <span className="font-extrabold mr-1.5" style={{ color: `#${tokens.ink}` }}>📋 공법 검토 의견:</span>
              <InlineEditableText fieldKey="landCallout" value={String(ov.landCallout || '')} onCommit={handleFieldCommit} />
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  // ── 06 RENT ROLL & STACKING PLAN SLIDE ──
  const renderRentRollSlide = () => {
    const isTableFocus = slide.layoutType === 'A24_TABLE_FOCUS';
    const rawLeases: any[] = Array.isArray(ov.tenantData) && ov.tenantData.length > 0
      ? ov.tenantData
      : (Array.isArray(buildingContext?.floor_leases) ? buildingContext.floor_leases : []);

    const parsedLeases = rawLeases.map((r: any, idx: number) => {
      const split = splitFloorAndUnit(String(r?.floor ?? `${idx + 1}F`), r?.unit_label ?? r?.unit_number ?? r?.unit);
      const rawStatusLower = String(r?.status || '').trim().toLowerCase();
      const rawLeaseState = String(r?.lease_state ?? r?.leaseState ?? '').trim();
      const isUnconfirmed = rawStatusLower === 'unconfirmed' || rawLeaseState === '미확인';
      const isVac =
        !isUnconfirmed &&
        Boolean(
          r?.is_vacant ||
            rawStatusLower === 'vacant' ||
            rawLeaseState === '공실' ||
            String(r?.tenant_name || r?.tenant || '').trim() === '공실',
        );
      const isJeonse = !isUnconfirmed && !isVac && (rawStatusLower === 'jeonse' || rawLeaseState === '전세');
      const isOwner = !isUnconfirmed && !isVac && (rawStatusLower === 'owner' || rawLeaseState === '자가사용');
      const rawPy = Number(String(r?.area_pyeong ?? r?.areaPy ?? r?.areaPyeong ?? '').replace(/,/g, ''));
      const rawSqm = Number(String(r?.area_sqm ?? r?.areaSqm ?? r?.leasable_area_sqm ?? r?.area ?? '').replace(/,/g, ''));
      const areaPy = Number.isFinite(rawPy) && rawPy > 0
        ? rawPy
        : Number.isFinite(rawSqm) && rawSqm > 0
        ? sqmToPyeong(rawSqm)
        : null;
      const tenant = isUnconfirmed
        ? '미확인'
        : isVac
          ? '공실'
          : isOwner
            ? '자가사용'
            : isBlindPreview
              ? maskImTenantDisplay(r, resolvedDiscPolicy, '임대중')
              : String(r?.tenant_name || r?.tenant || r?.tenant_type || r?.use || '임대중').trim();
      const depVal = Number(r?.deposit_manwon ?? r?.depositManwon ?? r?.deposit ?? NaN);
      const rentVal = Number(r?.rent_manwon ?? r?.monthly_rent_manwon ?? r?.monthlyRentManwon ?? r?.monthlyRent ?? NaN);
      return {
        ...r,
        floorKey: split.floorKey,
        floorLabel: split.floorLabel,
        floorOrder: split.order,
        unitLabel: split.unitLabel,
        isUnconfirmed,
        isVac,
        isJeonse,
        isOwner,
        areaPy,
        tenant,
        depDisplay: isUnconfirmed && !(Number.isFinite(depVal) && depVal > 0)
          ? '미확인'
          : isVac || isOwner
            ? '-'
            : Number.isFinite(depVal) && depVal > 0
              ? `${depVal.toLocaleString()}만`
              : '-',
        rentDisplay: isUnconfirmed
          ? '미확인'
          : isJeonse
            ? '전세'
            : isVac || isOwner
              ? '-'
              : Number.isFinite(rentVal) && rentVal > 0
                ? `${rentVal.toLocaleString()}만`
                : '-',
      };
    });

    // Floor-grouped stacking plan (top floor first)
    const floorGroupMap = new Map<string, { floorLabel: string; floorOrder: number; tenants: string[]; vacantCount: number; unitCount: number }>();
    for (const row of parsedLeases) {
      const g = floorGroupMap.get(row.floorKey) || {
        floorLabel: row.floorLabel,
        floorOrder: row.floorOrder,
        tenants: [] as string[],
        vacantCount: 0,
        unitCount: 0,
      };
      g.unitCount += 1;
      if (row.isVac) g.vacantCount += 1;
      else if (row.tenant && !g.tenants.includes(String(row.tenant))) g.tenants.push(String(row.tenant));
      floorGroupMap.set(row.floorKey, g);
    }
    const stackingFloors = Array.from(floorGroupMap.values())
      .sort((a, b) => b.floorOrder - a.floorOrder)
      .slice(0, 7);

    const isMultiRentRollPage = parsedLeases.length > 6;
    const displayLeases = isMultiRentRollPage && rentRollPreviewPage === 1
      ? parsedLeases.slice(6, 14)
      : parsedLeases.slice(0, 6);
    const hasUnitColumn = parsedLeases.some(r => Boolean(r.unitLabel));

    return (
      <div className="flex-1 flex flex-col justify-between gap-2 min-h-0">
        {isMultiRentRollPage && (
          <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-sm">
            <span className="font-bold text-[#1E3A8A]">
              📋 총 {parsedLeases.length}개 호실 — 1/2면 · 2/2면 미리보기 전환
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRentRollPreviewPage(0)}
                className={`min-h-[44px] px-2.5 py-1 rounded text-sm font-extrabold cursor-pointer ${
                  rentRollPreviewPage === 0 ? 'bg-[#1D4ED8] text-white' : 'bg-white text-[#334155]'
                }`}
              >
                1/2면 (1~6호실)
              </button>
              <button
                type="button"
                onClick={() => setRentRollPreviewPage(1)}
                className={`min-h-[44px] px-2.5 py-1 rounded text-sm font-extrabold cursor-pointer ${
                  rentRollPreviewPage === 1 ? 'bg-[#1D4ED8] text-white' : 'bg-white text-[#334155]'
                }`}
              >
                2/2면 (7~{Math.min(14, parsedLeases.length)}호실)
              </button>
            </div>
          </div>
        )}

        {/* Top Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { key: 'depositTotal', label: '총 보증금 합계', val: ov.depositTotal || '-' },
            {
              key: 'monthlyRentTotal',
              label: '월 임대료 합계',
              val: ov.monthlyRentTotal || '-',
              sub: typeof ov.mgmtFeeTotal === 'string' && ov.mgmtFeeTotal.trim() ? ov.mgmtFeeTotal.trim() : '',
            },
            {
              key: 'occupancyRate',
              label: '임대 가동률 · 공실현황',
              val: ov.occupancyRate || ov.vacancySignal || '확인 중',
            },
          ].map(m => (
            <div
              key={m.key}
              className="px-3.5 py-2 rounded-xl border flex flex-col justify-center"
              style={{ backgroundColor: `#${tokens.tint}`, borderColor: `#${tokens.line}` }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold" style={{ color: `#${tokens.slate}` }}>{m.label}</span>
                <span className="text-sm font-black text-[#0F172A]">
                  <InlineEditableText fieldKey={m.key} value={String(m.val)} onCommit={handleFieldCommit} />
                </span>
              </div>
              {m.sub ? (
                <div className="text-sm font-semibold text-[#475569] text-right mt-0.5">
                  {m.sub}
                </div>
              ) : null}
            </div>
          ))}
        </div>

        {/* Center: Left Stacking Plan (4 cols unless table focus) + Right Rent Roll Table (8 or 12 cols) */}
        <div className="grid grid-cols-12 gap-3 flex-1 min-h-0">
          {!isTableFocus && (
            /* Left Floor-Grouped Stacking Plan */
            <div
              className="col-span-4 rounded-xl border overflow-hidden flex flex-col"
              style={{ borderColor: `#${tokens.line}`, backgroundColor: `#${tokens.tint}` }}
            >
              <div
                data-theme-lock="dark"
                className="px-2.5 py-1.5 text-sm font-extrabold text-white flex items-center justify-between"
                style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
              >
                <span style={{ color: '#FFFFFF' }}>층별 임대 구성</span>
                <span style={{ color: '#E2E8F0' }}>{floorGroupMap.size}개 층</span>
              </div>
              {stackingFloors.length > 0 ? (
                <div className="p-2 space-y-1 flex-1 flex flex-col justify-center">
                  {stackingFloors.map(fl => {
                    const allVacant = fl.vacantCount === fl.unitCount;
                    const firstTenant = fl.tenants[0] || (allVacant ? '공실' : '임차 중');
                    const shortFirst = firstTenant.length > 7 ? `${firstTenant.slice(0, 7)}…` : firstTenant;
                    const summaryLabel =
                      fl.unitCount > 1
                        ? `${shortFirst}(외${fl.unitCount - 1})`
                        : firstTenant;
                    return (
                      <div
                        key={fl.floorLabel}
                        className="px-2 py-1 rounded border flex items-center justify-between text-sm"
                        style={{
                          backgroundColor: allVacant ? `#${tokens.redL}` : '#FFFFFF',
                          borderColor: allVacant ? `#${tokens.red}` : `#${tokens.line}`,
                        }}
                      >
                        <span className="font-mono font-extrabold text-[#0F172A] w-8">{fl.floorLabel}</span>
                        <span
                          className="font-bold truncate flex-1 text-right"
                          style={{ color: allVacant ? `#${tokens.red}` : '#0F172A' }}
                        >
                          {summaryLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 text-center text-sm text-[#475569] my-auto">층별 스태킹 자동 생성</div>
              )}
            </div>
          )}

          {/* Right Rent Roll Table */}
          <div
            className={`${isTableFocus ? 'col-span-12' : 'col-span-8'} rounded-xl border overflow-hidden flex flex-col`}
            style={{ borderColor: `#${tokens.line}` }}
          >
            <div
              data-theme-lock="dark"
              className="grid grid-cols-12 px-3 py-1.5 text-sm font-extrabold text-white items-center"
              style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
            >
              <span className={`${hasUnitColumn ? 'col-span-1' : 'col-span-2'} text-white`}>층</span>
              {hasUnitColumn && <span className="col-span-2 text-white">호수</span>}
              <span className={`${hasUnitColumn ? 'col-span-3' : 'col-span-4'} text-white`}>
                {isBlindPreview ? '업종 (상호 비공개)' : '임차인 · 업종'}
              </span>
              <span className="col-span-2 text-right text-white">면적</span>
              <span className="col-span-2 text-right text-white">보증금</span>
              <span className="col-span-2 text-right text-white">월임대료</span>
            </div>
            {displayLeases.length > 0 ? (
              <div className="divide-y flex-1" style={{ borderColor: `#${tokens.line2}` }}>
                {displayLeases.map((r: any, idx: number) => {
                  const rowNoteSummary = [
                    String(r?.note || r?.remarks || r?.memo || '').trim(),
                    String(r?.expiryDate || r?.expiry_date || r?.lease_end || '').trim()
                      ? `만기 ${String(r?.expiryDate || r?.expiry_date || r?.lease_end).trim()}`
                      : '',
                  ]
                    .filter((s) => s && s !== '-')
                    .join(' · ');
                  return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 px-3 py-1 text-sm items-center"
                    style={{
                      backgroundColor: r.isVac ? `#${tokens.redL}` : idx % 2 === 1 ? `#${tokens.tint}` : '#FFFFFF',
                    }}
                  >
                    <span className={`${hasUnitColumn ? 'col-span-1' : 'col-span-2'} font-extrabold text-[#0F172A]`}>
                      {r.floorLabel}
                    </span>
                    {hasUnitColumn && (
                      <span className="col-span-2 font-mono font-bold text-[#334155] truncate">
                        {r.unitLabel || '-'}
                      </span>
                    )}
                    <div className={`${hasUnitColumn ? 'col-span-3' : 'col-span-4'} min-w-0`}>
                      <span
                        className="block font-bold truncate"
                        style={{ color: r.isVac ? `#${tokens.red}` : r.isUnconfirmed ? '#64748B' : '#0F172A' }}
                      >
                        {r.isUnconfirmed ? '미확인' : r.isVac ? '공실' : r.tenant}
                      </span>
                      {rowNoteSummary ? (
                        <span className="block text-sm font-medium text-[#92400E] truncate" title={rowNoteSummary}>
                          {rowNoteSummary}
                        </span>
                      ) : null}
                    </div>
                    <span className="col-span-2 text-right font-mono text-[#334155]">
                      {r.areaPy != null
                        ? isBlindPreview
                          ? formatCanonicalBlindAreaBand(r.areaPy * 3.305785)
                          : `${r.areaPy.toFixed(1)}평`
                        : '-'}
                    </span>
                    <span className="col-span-2 text-right font-mono font-bold text-[#0F172A]">
                      {r.depDisplay}
                    </span>
                    <span className="col-span-2 text-right font-mono font-extrabold text-[#0F172A]">
                      {r.rentDisplay}
                    </span>
                  </div>
                  );
                })}
                {isMultiRentRollPage && (
                  <div className="px-3 py-1 text-sm font-bold text-[#1E3A8A] bg-[#EFF6FF] flex items-center justify-between">
                    <span>
                      {rentRollPreviewPage === 0
                        ? `외 ${parsedLeases.length - 6}개 호실`
                        : `2/2면 상세 호실 (${parsedLeases.length}개 중 7~${Math.min(14, parsedLeases.length)}번)`}
                    </span>
                    {parsedLeases.length > 12 && (
                      <span>📄 총 {parsedLeases.length}개 호실 — PPTX 다운로드 시 2면 분할</span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 text-center text-sm font-medium text-[#475569] my-auto">
                층별 상세 임대차 내역은 우측 편집 패널 또는 임대 현황 탭에서 연동됩니다.
              </div>
            )}
          </div>
        </div>

        {/* Bottom Turnaround / Value-Add Strategy Banner (hidden when both strategy & notes are empty — Claude T2-14 R8) */}
        {(String(ov.turnaroundStrategy || '').trim() || String(ov.rentrollNotes || '').trim()) ? (
          <div
            className="px-3.5 py-2 rounded-xl border"
            style={{ backgroundColor: `#${tokens.accentT}`, borderColor: `#${tokens.accent}` }}
          >
            <div className="text-sm font-extrabold" style={{ color: `#${tokens.ink}` }}>
              <InlineEditableText
                fieldKey="stabilizedYieldTitle"
                value={String(ov.stabilizedYieldTitle || '매입 후 임대차 재구성(Value-Add) 전략')}
                onCommit={handleFieldCommit}
              />
            </div>
            <div className="text-sm font-medium text-[#1E293B] truncate mt-0.5">
              <InlineEditableText
                fieldKey="turnaroundStrategy"
                value={String(ov.turnaroundStrategy || ov.rentrollNotes || '')}
                onCommit={handleFieldCommit}
              />
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  // ── 07 YIELD FORMULA & 10-YR LAND PRICE SLIDE ──
  const renderYieldSlide = () => {
    const isDualYield = slide.layoutType === 'A23_DUAL_YIELD';
    const rawBaseNum = parseFloat(String(ov.capRateBase || '').replace(/[^0-9.-]/g, ''));
    const rawStabNum = parseFloat(String(ov.capRateStabilized || '').replace(/[^0-9.-]/g, ''));
    const yieldSpread =
      Number.isFinite(rawStabNum) && Number.isFinite(rawBaseNum) ? rawStabNum - rawBaseNum : 0;

    const roneSeries = (enrichment?.regionalLandPriceRates || ov.regionalLandPriceRates) as
      | {
          regionName?: string;
          points?: Array<{ year: string | number; ratePct: number }>;
          last5GeometricMeanPct?: number;
          last5CumulativePct?: number;
        }
      | undefined;
    const ronePoints = Array.isArray(roneSeries?.points) ? roneSeries.points.slice(-5) : [];
    const hasRoneSeries = ronePoints.length >= 2;

    const rawHistory: Array<{ year: number; pricePerSqm: number }> = Array.isArray(
      enrichment?.landPriceHistory?.history
    )
      ? enrichment.landPriceHistory.history.slice(-10)
      : [];
    const hasRealLandHistory = rawHistory.length >= 2;

    const maxRoneAbs = hasRoneSeries
      ? Math.max(0.5, ...ronePoints.map(p => Math.abs(Number(p.ratePct) || 0)))
      : 1;
    const maxHistPrice = hasRealLandHistory
      ? Math.max(...rawHistory.map(h => Number(h.pricePerSqm) || 0), 1)
      : 1;
    const chartBars = hasRoneSeries
      ? ronePoints.map(pt => {
          const val = Number(pt.ratePct) || 0;
          return {
            yearLabel: String(pt.year),
            pct: Math.max(18, Math.round((Math.abs(val) / maxRoneAbs) * 100)),
            tooltip: `${pt.year}년: ${val >= 0 ? '+' : ''}${val.toFixed(2)}%`,
          };
        })
      : hasRealLandHistory
      ? rawHistory.map(h => ({
          yearLabel: String(h.year),
          pct: Math.max(18, Math.round(((Number(h.pricePerSqm) || 0) / maxHistPrice) * 100)),
          tooltip: `${h.year}년: ${Number(h.pricePerSqm || 0).toLocaleString()}원/㎡`,
        }))
      : [];
    const hasChartData = hasRoneSeries || hasRealLandHistory;
    const landChartYearRange = hasRoneSeries
      ? ` (${ronePoints[0].year}~${ronePoints[ronePoints.length - 1].year})`
      : hasRealLandHistory
      ? ` (${rawHistory[0].year}~${rawHistory[rawHistory.length - 1].year})`
      : '';

    return (
      <div className="flex-1 grid grid-cols-12 gap-4 min-h-0">
        {/* Left 7 cols: Yield Formula Cards */}
        <div className="col-span-7 flex flex-col justify-between gap-2">
          {isDualYield && (
            <div
              className="px-3 py-1.5 rounded-xl flex items-center justify-between text-sm font-extrabold text-white"
              style={{ backgroundColor: `#${tokens.accent}` }}
            >
              <span>
                🚀 임대차 재구성 시 기대 수익률 상승폭: {yieldSpread >= 0 ? '+' : ''}
                {yieldSpread.toFixed(2)}%p
              </span>
              <span className="text-sm bg-white/20 px-2 py-0.5 rounded">Value-Add 시나리오</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className="p-3.5 rounded-xl border text-white"
              style={{ backgroundColor: `#${tokens.ink}`, borderColor: `#${tokens.ink2}`, color: '#FFFFFF' }}
            >
              <div className="text-sm font-bold uppercase" style={{ color: `#${tokens.accentL}` }}>
                실투자 수익률
              </div>
              <div className="text-2xl font-black mt-1" style={{ color: '#FFFFFF' }}>
                <InlineEditableText fieldKey="capRateBase" value={String(ov.capRateBase || '-')} onCommit={handleFieldCommit} />
              </div>
              {ov.rentFreeEffectiveYield ? (
                <div className="text-sm font-bold mt-1" style={{ color: '#FDE68A' }}>
                  {String(ov.rentFreeYieldLabel || '렌트프리 반영 시')} {String(ov.rentFreeEffectiveYield)}
                  {ov.rentFreeSteadyStateYield ? ` · 2년차부터 ${String(ov.rentFreeSteadyStateYield)}` : ''}
                </div>
              ) : null}
              <div className="text-sm mt-1" style={{ color: '#E2E8F0' }}>연 임대료 ÷ (매매가 − 보증금)</div>
            </div>

            <div
              className="p-3.5 rounded-xl border"
              style={{ backgroundColor: `#${tokens.accentT}`, borderColor: `#${tokens.accent}` }}
            >
              <div className="text-sm font-extrabold uppercase" style={{ color: `#${tokens.accentD}` }}>
                안정화 기대수익률 (전환 시)
              </div>
              <div className="text-2xl font-black mt-1" style={{ color: `#${tokens.ink}` }}>
                <InlineEditableText
                  fieldKey="capRateStabilized"
                  value={String(ov.capRateStabilized || '산정 불가(공실 임대료 미입력)')}
                  onCommit={handleFieldCommit}
                />
              </div>
              <div className="text-sm font-bold text-[#334155] mt-1 whitespace-normal break-keep leading-snug">
                <InlineEditableText fieldKey="stabilizedAssumption" value={String(ov.stabilizedAssumption || '')} onCommit={handleFieldCommit} />
              </div>
            </div>
          </div>

          <div className="rounded-xl border overflow-hidden" style={{ borderColor: `#${tokens.line}` }}>
            {[
              { key: 'askingPrice', label: '매매 희망가 (A)', val: ov.askingPrice },
              { key: 'totalDeposit', label: '총 임대보증금 (B)', val: ov.totalDeposit },
              { key: 'annualRent', label: '연간 임대수익 (C = 월세×12)', val: ov.annualRent },
              { key: 'pricePerPyeong', label: '토지 평당 단가', val: ov.pricePerPyeong },
            ].map((r, i) => (
              <div
                key={r.key}
                className="grid grid-cols-12 px-3 py-1.5 text-sm items-center border-b last:border-b-0"
                style={{
                  backgroundColor: i % 2 === 1 ? `#${tokens.tint}` : '#FFFFFF',
                  borderColor: `#${tokens.line2}`,
                }}
              >
                <span className="col-span-5 font-bold" style={{ color: `#${tokens.slate}` }}>{r.label}</span>
                <span className="col-span-7 font-extrabold text-[#0F172A] text-right">
                  <InlineEditableText fieldKey={r.key} value={String(r.val || '-')} onCommit={handleFieldCommit} />
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Right 5 cols: 5-Year R-ONE Annual Land Price Change / Land Trend Chart */}
        <div
          className="col-span-5 rounded-xl border p-3.5 flex flex-col justify-between"
          style={{ backgroundColor: `#${tokens.tint}`, borderColor: `#${tokens.line}` }}
        >
          <div>
            <div className="text-sm font-extrabold text-[#0F172A]">
              📈 {hasRoneSeries
                ? `${roneSeries?.regionName || '권역'} 한국부동산원 연간 지가변동률${landChartYearRange}`
                : hasRealLandHistory
                ? `최근 ${rawHistory.length}개년 지가 추이${landChartYearRange}`
                : '한국부동산원 연간 지가변동률 (최근 5개년)'}
            </div>
            <div className="text-sm font-bold text-[#475569]">
              {hasRoneSeries
                ? `한국부동산원 R-ONE 최근 ${ronePoints.length}개년 지가변동률 (%)`
                : hasRealLandHistory
                ? `최근 ${rawHistory.length}개년 공시지가 열람 기준`
                : '한국부동산원 R-ONE 권역 지가변동률 추이'}
            </div>
          </div>
          {hasChartData ? (
            <div className="h-32 flex items-end justify-between gap-1.5 px-2 pt-4">
              {chartBars.map((bar, i) => {
                const isLast = i === chartBars.length - 1;
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1 h-full justify-end" title={bar.tooltip}>
                    <div
                      className="w-full rounded-t transition-all"
                      style={{
                        height: `${bar.pct}%`,
                        backgroundColor: isLast ? `#${tokens.accent}` : `#${tokens.ink}`,
                        opacity: isLast ? 1 : 0.35 + i * 0.06,
                      }}
                    />
                    <span className="text-sm font-mono font-bold text-[#475569]">
                      {bar.yearLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-32 my-2 rounded-lg border border-dashed border-[#CBD5E1] bg-white/80 px-3 flex items-center justify-center text-center">
              <span className="text-sm font-bold text-[#475569] leading-snug">
                권역 지가변동률 자료 준비 중
              </span>
            </div>
          )}
          <div className="text-sm font-medium text-[#1E293B] bg-white p-2 rounded-lg border border-[#CBD5E1]">
            <InlineEditableText fieldKey="yieldNotes" value={String(ov.yieldNotes || '')} onCommit={handleFieldCommit} />
          </div>
        </div>
      </div>
    );
  };

  // ── 08 MARKET COMPARABLES SLIDE ──
  const renderCompsSlide = () => {
    const rawComps: any[] =
      Array.isArray(ov.comparables) && ov.comparables.length > 0
        ? ov.comparables
        : Array.isArray(ov.compsRows) && ov.compsRows.length > 0
        ? ov.compsRows
        : Array.isArray(buildingContext?.manual_comps) && buildingContext.manual_comps.length > 0
        ? buildingContext.manual_comps
        : Array.isArray(buildingContext?.broker_extras?.market_comps)
        ? buildingContext.broker_extras.market_comps
        : [];

    return (
      <div className="flex-1 flex flex-col justify-between gap-3 min-h-0">
        <div className="flex items-center justify-between px-3.5 py-2 rounded-xl border" style={{ backgroundColor: `#${tokens.tint}`, borderColor: `#${tokens.line}` }}>
          <span className="text-sm font-extrabold text-[#0F172A]">
            <InlineEditableText fieldKey="compsTitle" value={String(ov.compsTitle || '인근 유사 매매 실거래 비교 사례')} onCommit={handleFieldCommit} />
          </span>
          <span className="text-sm font-black" style={{ color: `#${tokens.accentD}` }}>
            본건 토지평당가:{' '}
            <InlineEditableText fieldKey="targetLandPricePerPy" value={String(ov.targetLandPricePerPy || '-')} onCommit={handleFieldCommit} />
          </span>
        </div>

        <div className="rounded-xl border overflow-hidden flex-1" style={{ borderColor: `#${tokens.line}` }}>
            <div
              className="grid grid-cols-12 px-3 py-1.5 text-sm font-extrabold text-white"
              style={{ backgroundColor: `#${tokens.ink}`, color: '#FFFFFF' }}
            >
              <span className="col-span-4 text-white">비교사례 소재지 · 건물명</span>
              <span className="col-span-2 text-center text-white">거래시점</span>
              <span className="col-span-2 text-right text-white">거래금액</span>
              <span className="col-span-2 text-right text-white">대지(평)</span>
              <span className="col-span-2 text-right text-white">토지평당가</span>
            </div>
          {rawComps.length > 0 ? (
            <div className="divide-y" style={{ borderColor: `#${tokens.line2}` }}>
              {rawComps.slice(0, 5).map((c: any, idx: number) => {
                const landPy = c.land_area_pyeong ?? c.land_pyeong;
                const unitPrice = c.land_price_per_pyeong_manwon ?? c.land_unit_manwon;
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 px-3 py-1.5 text-sm items-center"
                    style={{ backgroundColor: idx % 2 === 1 ? `#${tokens.tint}` : '#FFFFFF' }}
                  >
                    <span className="col-span-4 font-bold text-[#0F172A] truncate">
                      {c.location || c.name || c.address || `인근 비교사례 #${idx + 1}`}
                    </span>
                    <span className="col-span-2 text-center font-mono text-[#475569]">
                      {c.as_of || c.trade_date || c.date || '-'}
                    </span>
                    <span className="col-span-2 text-right font-mono font-bold text-[#0F172A]">
                      {c.price_eok ? `${c.price_eok}억` : (c.price || '-')}
                    </span>
                    <span className="col-span-2 text-right font-mono text-[#334155]">
                      {landPy ? `${landPy}평` : '-'}
                    </span>
                    <span className="col-span-2 text-right font-mono font-extrabold" style={{ color: `#${tokens.ink}` }}>
                      {unitPrice ? `${Number(String(unitPrice).replace(/,/g, '')).toLocaleString()}만/평` : '-'}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-6 text-center text-sm font-medium text-[#475569]">
              우측 패널에서 인근 비교 사례를 추가하거나 시세 비교 코멘트를 입력할 수 있습니다.
            </div>
          )}
        </div>

        <div
          className="px-3.5 py-2 rounded-xl border text-sm font-medium text-[#1E293B]"
          style={{ backgroundColor: `#${tokens.accentT}`, borderColor: `#${tokens.accent}` }}
        >
          <span className="font-extrabold mr-1.5" style={{ color: `#${tokens.ink}` }}>📊 시세 비교 시사점:</span>
          <InlineEditableText fieldKey="compsNotes" value={String(ov.compsNotes || '')} onCommit={handleFieldCommit} />
        </div>
      </div>
    );
  };

  // ── 09 GALLERY SLIDE ──
  const renderGallerySlide = () => {
    const effectiveGalleryLayout =
      slide.layoutType === 'A14_HERO_3' ? 'hero_3' : String(ov.galleryLayout || 'grid_4');
    const rawPhotos: any[] = Array.isArray(ov.photos) && ov.photos.length > 0
      ? ov.photos
      : Array.isArray(buildingContext?.photos_v2) && buildingContext.photos_v2.length > 0
      ? buildingContext.photos_v2
      : Array.isArray(buildingContext?.photos)
      ? buildingContext.photos
      : [];

    const activePhotos = rawPhotos
      .map((p: any, i: number) =>
        typeof p === 'string'
          ? { url: p, caption: `현장 실사 #${i + 1}`, included: true }
          : {
              ...p,
              url: p?.url || '',
              caption: p?.caption || `현장 실사 #${i + 1}`,
              included: p?.included !== false && p?.excluded !== true,
            }
      )
      .filter(p => p.included && p.url)
      .sort((a: any, b: any) => {
        const rank = (p: any) => (p.isHero || p.role === 'cover') ? 0 : p.role === 'exterior' ? 1 : 2;
        return rank(a) - rank(b);
      })
      .slice(0, 12);

    const isTwoPage = activePhotos.length > 6;
    const firstPageCount = isTwoPage ? Math.ceil(activePhotos.length / 2) : activePhotos.length;
    const page1Photos = activePhotos.slice(0, firstPageCount);
    const page2Photos = activePhotos.slice(firstPageCount);
    const currentBatch = isTwoPage && galleryPreviewPage === 1 ? page2Photos : page1Photos;

    const placeholders = [
      '전면 외관 및 가시성',
      '주출입구 및 1층 근생',
      '기준층 내부 공간',
      '접면도로 및 주변 여건',
      '주차시설 및 설비',
      '옥상 및 주변 스카이라인',
    ];

    const renderPhotoSlot = (idx: number, extraClassName = '') => {
      const item = currentBatch[idx];
      const isHero = Boolean(item?.isHero || item?.role === 'cover' || (effectiveGalleryLayout === 'hero_3' && idx === 0));
      const isExt = !isHero && item?.role === 'exterior';
      const globalIdx = isTwoPage && galleryPreviewPage === 1 ? firstPageCount + idx : idx;
      return (
        <div
          key={idx}
          className={`rounded-xl border overflow-hidden relative flex flex-col justify-end bg-[#F8FAFC] ${extraClassName}`}
          style={{ borderColor: `#${tokens.line}` }}
        >
          {item?.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.url} alt={item.caption} className="absolute inset-0 w-full h-full object-cover" />
          ) : (
            <div className="my-auto mx-auto text-center p-2">
              <div className="text-lg">📷</div>
              <div className="text-sm font-bold text-[#475569]">{placeholders[idx] || `현장 실사 #${idx + 1}`}</div>
            </div>
          )}
          {(isHero || isExt) && (
            <span
              className={`absolute top-2 left-2 z-10 px-1.5 py-0.5 rounded text-sm font-extrabold text-white ${
                isHero ? 'bg-[#D97706]' : 'bg-[#1D4ED8]'
              }`}
            >
              {isHero ? '★ 대표사진' : '외관'}
            </span>
          )}
          <div
            className="relative z-10 px-2.5 py-1 text-sm font-bold text-white flex items-center justify-between"
            style={{ backgroundColor: `#${tokens.ink}DD` }}
          >
            <span className="truncate">{item?.caption || placeholders[idx] || `현장 실사 #${idx + 1}`}</span>
            <span className="text-sm opacity-75">{String(globalIdx + 1).padStart(2, '0')}</span>
          </div>
        </div>
      );
    };

    const slotCount = Math.max(4, Math.min(6, currentBatch.length || 4));
    const gridColsClass = slotCount >= 5 ? 'grid-cols-3 grid-rows-2' : 'grid-cols-2 grid-rows-2';

    return (
      <div className="flex-1 flex flex-col gap-2 min-h-0">
        {isTwoPage && (
          <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-sm">
            <span className="font-bold text-[#1E3A8A]">
              📸 총 {activePhotos.length}장 — 갤러리 2면(1/2, 2/2) 자동 확장 미리보기
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setGalleryPreviewPage(0)}
                className={`min-h-[44px] px-2.5 py-1 rounded text-sm font-extrabold cursor-pointer ${
                  galleryPreviewPage === 0 ? 'bg-[#1D4ED8] text-white' : 'bg-white text-[#334155]'
                }`}
              >
                1/2면 ({page1Photos.length}장)
              </button>
              <button
                type="button"
                onClick={() => setGalleryPreviewPage(1)}
                className={`min-h-[44px] px-2.5 py-1 rounded text-sm font-extrabold cursor-pointer ${
                  galleryPreviewPage === 1 ? 'bg-[#1D4ED8] text-white' : 'bg-white text-[#334155]'
                }`}
              >
                2/2면 ({page2Photos.length}장)
              </button>
            </div>
          </div>
        )}
        {activePhotos.length === 0 ? (
          <div className="flex-1 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] flex flex-col items-center justify-center text-center p-6 gap-2">
            <div className="text-2xl" aria-hidden="true">📷</div>
            <p className="text-base font-bold text-[#334155]">등록된 현장 사진이 없습니다</p>
            <p className="text-sm font-medium text-[#64748B]">사진 추가 시 갤러리가 자동 배치됩니다.</p>
          </div>
        ) : effectiveGalleryLayout === 'hero_3' ? (
          <div className="flex-1 grid grid-cols-12 grid-rows-3 gap-3 min-h-0">
            {renderPhotoSlot(0, 'col-span-7 row-span-3')}
            {renderPhotoSlot(1, 'col-span-5 row-span-1')}
            {renderPhotoSlot(2, 'col-span-5 row-span-1')}
            {renderPhotoSlot(3, 'col-span-5 row-span-1')}
          </div>
        ) : effectiveGalleryLayout === 'split_2' ? (
          <div className="flex-1 grid grid-cols-2 grid-rows-1 gap-3 min-h-0">
            {renderPhotoSlot(0)}
            {renderPhotoSlot(1)}
          </div>
        ) : (
          <div className={`flex-1 grid ${gridColsClass} gap-3 min-h-0`}>
            {Array.from({ length: slotCount }).map((_, idx) => renderPhotoSlot(idx))}
          </div>
        )}
      </div>
    );
  };

  // ── 10 CLOSING SLIDE ──
  const renderClosingSlide = () => {
    const steps = [
      { num: '01', title: '매수의향 및 자료 검토', desc: '담당 컨설턴트 상담 및 핵심 제원 확인' },
      { num: '02', title: '현장 실사 · 상세 실사', desc: '내외부 컨디션 및 임대차 계약 원본 대조' },
      { num: '03', title: '매수의향서(LOI) 및 본계약', desc: '매매 조건 협의 및 에스크로·소유권 이전' },
    ];

    return (
      <div
        className="w-full h-full flex flex-col justify-between p-6 sm:p-8 select-none"
        style={{ backgroundColor: `#${tokens.darkCard}`, color: `#${tokens.darkBody}` }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: `#${tokens.darkBorder}` }}>
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono text-sm font-extrabold" style={{ color: `#${tokens.accentL}` }}>
              {String(slideNo).padStart(2, '0')}
            </span>
            <h3 className="text-lg font-black text-white">
              <InlineEditableText fieldKey="__slide_title__" value={slide.title || '문의 및 유의사항'} onCommit={handleFieldCommit} />
            </h3>
          </div>
          {pageNumText && (
            <span className="font-mono text-sm font-semibold" style={{ color: `#${tokens.darkMute}` }}>
              {pageNumText}
            </span>
          )}
        </div>

        {/* 3-Step Acquisition Process */}
        <div className="grid grid-cols-3 gap-2.5 my-2">
          {steps.map(s => (
            <div
              key={s.num}
              className="p-2.5 rounded-lg flex items-center gap-2.5"
              style={{ backgroundColor: `#${tokens.darkBlock}`, border: `1px solid #${tokens.darkBorder}` }}
            >
              <span
                className="w-6 h-6 rounded-md text-sm font-black flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: `#${tokens.accent}` }}
              >
                {s.num}
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">{s.title}</div>
                <div className="text-sm truncate" style={{ color: `#${tokens.darkMute}` }}>{s.desc}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Contact Card + Provenance & Legal Disclaimer */}
        <div className="grid grid-cols-12 gap-4 items-stretch">
          <div
            className="col-span-6 p-3.5 rounded-lg flex flex-col justify-between"
            style={{ backgroundColor: `#${tokens.darkBlock}`, border: `1px solid #${tokens.accent}` }}
          >
            <div>
              <div className="text-sm font-extrabold uppercase tracking-wider" style={{ color: `#${tokens.accentL}` }}>
                ADVISORY CONTACT
              </div>
              <div className="text-sm font-black text-white mt-1">
                <InlineEditableText
                  fieldKey="brokerCompany"
                  value={String(headerFooterConfig.companyName || ov.brokerCompany || tokens.companyName)}
                  onCommit={handleFieldCommit}
                />
              </div>
              <div className="text-sm font-semibold mt-1.5 space-y-0.5" style={{ color: `#${tokens.darkBody}` }}>
                {(ov.representativeName || !ov.brokerName) && (
                  <div>
                    대표자: <InlineEditableText fieldKey="representativeName" value={String(ov.representativeName || '')} placeholder="대표자 성명 입력" onCommit={handleFieldCommit} />
                  </div>
                )}
                {(!ov.representativeName || !ov.brokerName || String(ov.brokerName).trim() !== String(ov.representativeName).trim()) && (
                  <div>
                    담당자: <InlineEditableText fieldKey="brokerName" value={String(ov.brokerName || '')} placeholder="담당자 성명 입력" onCommit={handleFieldCommit} />
                  </div>
                )}
                <div>
                  연락처: <InlineEditableText fieldKey="brokerPhone" value={String(ov.brokerPhone || '')} placeholder="연락처 입력" onCommit={handleFieldCommit} />
                </div>
                <div>
                  등록번호: <InlineEditableText fieldKey="brokerRegNo" value={String(ov.brokerRegNo || '')} placeholder="등록번호 입력" onCommit={handleFieldCommit} />
                </div>
                <div>
                  소재지: <InlineEditableText fieldKey="officeAddress" value={String(ov.officeAddress || '')} placeholder="사무소 소재지 입력" onCommit={handleFieldCommit} />
                </div>
              </div>
            </div>
            <div className="text-sm font-medium pt-2 border-t mt-2" style={{ borderColor: `#${tokens.darkBorder}`, color: `#${tokens.accentL}` }}>
              <InlineEditableText fieldKey="closingLine" value={String(ov.closingLine || '')} onCommit={handleFieldCommit} />
            </div>
          </div>

          <div
            className="col-span-6 p-3.5 rounded-lg flex flex-col justify-between"
            style={{ backgroundColor: `#${tokens.darkBlock}`, border: `1px solid #${tokens.darkBorder}` }}
          >
            <div>
              <div className="text-sm font-extrabold text-white mb-1">데이터 출처 표기 및 법적 면책 고지</div>
              <div className="text-sm leading-relaxed" style={{ color: `#${tokens.darkMute}` }}>
                <InlineEditableText
                  fieldKey="disclaimer"
                  value={String(ov.disclaimer || headerFooterConfig.footerDisclaimer)}
                  multiline
                  onCommit={handleFieldCommit}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-2">
              {['✓ 공부확인', '★ 전문가검증', '● 중개인입력', '◇ 시나리오추정'].map(b => (
                <span
                  key={b}
                  className="px-2 py-0.5 rounded text-sm font-bold text-white"
                  style={{ backgroundColor: `#${tokens.ink}` }}
                >
                  {b}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full flex flex-col items-center gap-3">
      {/* Top Canvas Helper Bar */}
      <div className="w-full max-w-4xl flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            data-active-pill="true"
            className="px-2.5 py-1 rounded-lg text-sm font-extrabold bg-[#1D4ED8] text-white whitespace-nowrap shrink-0"
          >
            SLIDE {String(slideNo).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}
          </span>
          <span
            data-testid="active-editorial-edition-badge"
            className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-[#F1F5F9] text-[#0F172A] border border-[#CBD5E1] whitespace-nowrap shrink-0"
          >
            {edSpec.label}
          </span>
          {isBlindPreview && (
            <span
              data-testid="studio-blind-preview-badge"
              className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-amber-50 text-amber-900 border border-amber-300 whitespace-nowrap shrink-0"
            >
              비공개 적용 미리보기
            </span>
          )}
        </div>
        {onInlineChange && (
          <span className="order-3 w-full sm:order-none sm:w-auto sm:flex-1 text-sm font-bold text-[#334155] leading-snug break-keep">
            슬라이드 안의 글자나 숫자를 직접 눌러 바로 고칠 수 있습니다.
          </span>
        )}
        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="min-h-[44px] px-3 py-1.5 rounded-lg text-sm font-bold bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isFullscreen ? '✕ 전체화면 닫기' : '크게 보기'}
          </button>
        )}
      </div>

      {/* 16:9 Fixed-Coordinate (1280×720) Scaled Slide Stage — Zero Reflow Across Viewports */}
      <div
        ref={stageContainerRef}
        className="w-full max-w-4xl aspect-[16/9] rounded-xl shadow-xl overflow-hidden border border-[#CBD5E1] relative"
      >
        <div
          data-testid="studio-slide-canvas"
          data-theme-lock={isDarkSlide ? 'dark' : 'light'}
          data-canvas-scale={canvasScale.toFixed(4)}
          className="relative flex flex-col transition-colors duration-150"
          style={{
            width: '1280px',
            height: '720px',
            transform: `scale(${canvasScale})`,
            transformOrigin: 'top left',
            backgroundColor: isDarkSlide ? `#${tokens.darkCard}` : `#${tokens.bg}`,
            ...(!isDarkSlide ? frameBorderStyle : {}),
          }}
        >
        {slide.hidden && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] z-20 flex flex-col items-center justify-center text-white p-6 text-center">
            <span className="px-4 py-1.5 rounded-full bg-[#B91C1C] text-white text-sm font-black mb-2">
              🚫 현재 다운로드 제외 (숨김 상태)
            </span>
            <p className="text-sm text-white/90">
              좌측 슬라이드 목록에서 [포함] 버튼을 누르면 PPTX 다운로드에 다시 포함됩니다.
            </p>
          </div>
        )}

        {dataKey === 'cover' ? (
          renderCoverSlide()
        ) : dataKey === 'closing' ? (
          renderClosingSlide()
        ) : (
          /* Standard Body Slide Frame (02 ~ 09) — Edition-Aware Header & Footer */
          <div
            className="w-full h-full flex flex-col justify-between p-5 sm:p-6"
            style={{ color: `#${tokens.ink}` }}
          >
            {/* Edition-Aware Slide Header */}
            <div
              className="flex items-center justify-between pb-2 mb-2.5 border-b"
              style={{
                borderColor:
                  editorialEdition === 'heritage_comfort' || editorialEdition === 'swiss_minimal_modern'
                    ? `#${tokens.ink}`
                    : `#${tokens.line}`,
              }}
            >
              <div className="min-w-0">
                {editorialEdition === 'heritage_comfort' ? (
                  <div className="text-xs font-extrabold mb-0.5" style={{ color: `#${tokens.accent}` }}>
                    제{Math.max(1, slideNo - 1)}장 · {slide.title || '핵심 정보'}
                  </div>
                ) : editorialEdition === 'editorial_monograph' ? (
                  <div className="text-[11px] font-mono font-extrabold tracking-widest uppercase mb-0.5" style={{ color: `#${tokens.accent}` }}>
                    SECTION {String(Math.max(1, slideNo - 1)).padStart(2, '0')} · PROPERTY MONOGRAPH
                  </div>
                ) : editorialEdition === 'swiss_minimal_modern' ? (
                  <div className="text-[11px] font-mono font-bold tracking-widest uppercase mb-0.5" style={{ color: `#${tokens.mute}` }}>
                    {String(Math.max(1, slideNo - 1)).padStart(2, '0')} — {slide.kicker || 'ARCHITECTURAL BRIEF'}
                  </div>
                ) : null}
                <div className="flex items-baseline gap-2.5 min-w-0">
                  {editorialEdition !== 'heritage_comfort' &&
                    editorialEdition !== 'editorial_monograph' &&
                    editorialEdition !== 'swiss_minimal_modern' && (
                      <span
                        className="font-mono text-sm font-black tracking-wider shrink-0"
                        style={{ color: `#${tokens.accent}` }}
                      >
                        {String(slideNo).padStart(2, '0')}
                      </span>
                    )}
                  <h3
                    className="text-base sm:text-lg font-black tracking-tight truncate"
                    style={{ color: `#${tokens.ink}`, ...titleFontStyle }}
                  >
                    <InlineEditableText
                      fieldKey="__slide_title__"
                      value={slide.title || '슬라이드 제목'}
                      onCommit={handleFieldCommit}
                    />
                  </h3>
                </div>
              </div>

              {editorialEdition === 'deal_sheet_compact' ? (
                <span
                  className="px-2.5 py-1 text-xs font-extrabold border shrink-0"
                  style={{
                    backgroundColor: surfaceBgHex,
                    borderColor: `#${tokens.line}`,
                    borderLeft: `3px solid #${tokens.ink}`,
                    color: `#${tokens.ink}`,
                  }}
                >
                  IC DEAL TICKET · {buildingContext?.buildingName || ssot.title || '본건'}
                </span>
              ) : (
                <span
                  className="text-sm font-medium truncate max-w-[38%] shrink-0"
                  style={{ color: `#${tokens.mute}` }}
                >
                  {buildingContext?.buildingName || ssot.title || ''}
                </span>
              )}
            </div>

            {/* Slide Body Content by dataKey */}
            {dataKey === 'highlights' || dataKey === 'summary'
              ? renderHighlightsSlide()
              : dataKey === 'overview' || dataKey === 'building'
              ? renderOverviewSlide()
              : dataKey === 'location'
              ? renderLocationSlide()
              : dataKey === 'land'
              ? renderLandSlide()
              : dataKey === 'rentroll' || dataKey === 'rentRoll'
              ? renderRentRollSlide()
              : dataKey === 'yield' || dataKey === 'yieldFormula'
              ? renderYieldSlide()
              : dataKey === 'comps' || dataKey === 'brokerComps'
              ? renderCompsSlide()
              : dataKey === 'gallery'
              ? renderGallerySlide()
              : renderOverviewSlide()}

            {/* Minimal Apple-Style Slide Footer */}
            <div
              className="pt-2 mt-2.5 border-t flex items-center justify-between text-sm"
              style={{ borderColor: `#${tokens.line2}`, color: `#${tokens.mute}` }}
            >
              <span className="font-semibold truncate max-w-[70%]">
                {headerFooterConfig.companyName || tokens.companyName}
              </span>
              {pageNumText && (
                <span className="font-mono font-bold shrink-0" style={{ color: `#${tokens.mute}` }}>
                  {pageNumText}
                </span>
              )}
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Bottom Slide Navigation Controls */}
      {(onPrevSlide || onNextSlide) && (
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onPrevSlide}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-bold bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs cursor-pointer"
          >
            ◀ 이전 슬라이드
          </button>
          <span className="text-sm font-extrabold text-[#334155]">
            {slideNo} / {totalSlides} 면
          </span>
          <button
            type="button"
            onClick={onNextSlide}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-bold bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs cursor-pointer"
          >
            다음 슬라이드 ▶
          </button>
        </div>
      )}
    </div>
  );
}
