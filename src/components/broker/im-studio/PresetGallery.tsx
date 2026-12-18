'use client';

import React, { useState } from 'react';
import { useTheme, type StudioPresetOption } from '@/contexts/ThemeContext';
import { deriveBrandSkin, contrastRatio } from '@/domain/building/mobile-im/pptx/brand-skin';
import {
  EDITORIAL_EDITION_IDS,
  EDITORIAL_EDITION_SPECS,
  getEditorialEditionSpec,
  type EditorialEditionId,
  type EditorialEditionSpec,
  type PptxThemeTokens,
} from '@/domain/building/mobile-im/pptx/pptx-theme';

export function getEditionEmbeddedFonts(edId?: EditorialEditionId): string[] {
  const spec = getEditorialEditionSpec(edId);
  const tp = spec.themePatch;
  return Array.from(
    new Set(
      [
        tp.titleFont || 'Pretendard',
        tp.bodyFont || 'Pretendard',
        tp.numFont || 'Inter',
      ].filter((f): f is string => Boolean(f && f.trim()))
    )
  );
}

const COVER_STYLE_OPTIONS: Array<{
  id: PptxThemeTokens['coverStyle'];
  label: string;
  desc: string;
}> = [
  { id: 'institutional_masses', label: '기관 매스형', desc: '우상단 3단 기하학 매스 + 골드 바' },
  { id: 'corporate_card', label: '코퍼레이트 카드형', desc: '깔끔한 프레임 카드 + 하단 제원 요약' },
  { id: 'split', label: '좌우 분할형', desc: '좌측 타이틀 · 우측 브랜드 컬러 패널' },
  { id: 'hero_dark', label: '풀 다크 히어로', desc: '전면 딥 다크 + 중앙 골드 프레임' },
  { id: 'obsidian_glow', label: '옵시디언 글로우', desc: '모던 다크 + 하단 액센트 포인트' },
];

const LAYOUT_STYLE_OPTIONS: Array<{
  id: PptxThemeTokens['layoutStyle'];
  label: string;
  desc: string;
}> = [
  { id: 'classic', label: '표준 클래식', desc: '상단 네이비 헤더 바 + 정통 격자 표' },
  { id: 'minimal', label: '미니멀 클린', desc: '여백 강조 + 절제된 구분선' },
  { id: 'modern', label: '모던 카드', desc: '라운드 스탯 카드 + 컬러 배지' },
  { id: 'executive', label: '이그제큐티브', desc: '상하단 골드 보더 + 권위적 타이포' },
  { id: 'dramatic', label: '다이나믹 강조', desc: '핵심 수익률·매매가 대형 숫자 강조' },
  { id: 'open_frame', label: '오픈 프레임', desc: '와이드 개방형 레이아웃' },
];

const QUICK_BRAND_COLORS = [
  { hex: 'B8860B', label: '크리딜 골드' },
  { hex: '1D4ED8', label: '로열 블루' },
  { hex: '047857', label: '에메랄드 그린' },
  { hex: '8E2B3C', label: '와인 버건디' },
  { hex: '6D28D9', label: '프레스티지 퍼플' },
  { hex: 'B45309', label: '앰버 브라운' },
  { hex: '0F766E', label: '딥 틸' },
  { hex: '334155', label: '차콜 슬레이트' },
];

function PresetMiniPreview({ preset, isSelected }: { preset: StudioPresetOption; isSelected: boolean }) {
  const t = preset.tokens;
  return (
    <div
      className={`group relative rounded-xl border-2 p-3 text-left transition-all cursor-pointer ${
        isSelected
          ? 'border-[#1D4ED8] bg-[#EFF6FF] shadow-md ring-2 ring-[#1D4ED8]/20'
          : 'border-[#CBD5E1] bg-white hover:border-[#64748B] hover:shadow-sm'
      }`}
    >
      {/* Mini 16:9 slide thumbnail */}
      <div
        className="w-full aspect-[16/9] rounded-lg overflow-hidden border border-black/10 mb-2.5 relative shadow-inner"
        style={{ backgroundColor: `#${t.darkCard}` }}
      >
        {/* Top geometric mass or split bar */}
        <div
          className="absolute right-0 top-0 h-full w-1/3 opacity-90"
          style={{ backgroundColor: `#${t.ink2}` }}
        />
        <div
          className="absolute right-2 top-2 bottom-2 w-3 rounded-sm"
          style={{ backgroundColor: `#${t.accent}` }}
        />
        {/* Kicker + Title mock */}
        <div className="p-2.5 flex flex-col justify-between h-full relative z-10">
          <div className="flex items-center gap-1">
            <span
              className="inline-block w-4 h-1 rounded-full"
              style={{ backgroundColor: `#${t.accent}` }}
            />
            <span
              className="text-sm font-bold tracking-wider uppercase"
              style={{ color: `#${t.accentL}` }}
            >
              IM STUDIO
            </span>
          </div>
          <div>
            <div
              className="h-2 w-3/5 rounded-sm mb-1"
              style={{ backgroundColor: `#${t.darkBody}` }}
            />
            <div
              className="h-1.5 w-2/5 rounded-sm opacity-75"
              style={{ backgroundColor: `#${t.darkMute}` }}
            />
          </div>
          {/* Bottom Color Swatch Bar */}
          <div className="flex items-center gap-1 pt-1">
            {[t.ink, t.accent, t.green, t.tint].map((hex, i) => (
              <span
                key={i}
                className="w-3 h-3 rounded-full border border-white/40 shadow-xs"
                style={{ backgroundColor: `#${hex}` }}
                title={`#${hex}`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Label + Badge */}
      <div className="flex items-start justify-between gap-1 mb-0.5">
        <span className="text-sm font-extrabold text-[#0F172A] break-keep leading-snug">
          {preset.label}
        </span>
        {isSelected ? (
          <span className="shrink-0 px-1.5 py-0.5 text-sm font-extrabold rounded bg-[#1D4ED8] text-white">
            적용됨
          </span>
        ) : preset.badge ? (
          <span className="shrink-0 px-1.5 py-0.5 text-sm font-bold rounded bg-[#E2E8F0] text-[#1E293B]">
            {preset.badge}
          </span>
        ) : null}
      </div>
      <p className="text-sm text-[#475569] line-clamp-2 font-medium break-keep leading-snug">
        {preset.desc}
      </p>
    </div>
  );
}

function EditionMiniWireframe({
  spec,
  isSelected,
  isRecommended,
}: {
  spec: EditorialEditionSpec;
  isSelected: boolean;
  isRecommended?: boolean;
}) {
  const tp = spec.themePatch;
  const fonts = getEditionEmbeddedFonts(spec.id);
  const bgHex = `#${tp.bg || 'FFFFFF'}`;
  const surfaceHex = `#${spec.surfaceHex || 'FFFFFF'}`;
  const inkHex = `#${tp.ink || '142238'}`;
  const accentHex = `#${tp.accent || 'B98A2E'}`;
  const lineHex = `#${tp.line || 'CBD5E1'}`;
  const muteHex = `#${tp.mute || '64748B'}`;

  return (
    <div
      className={`group relative rounded-xl border-2 p-3 text-left transition-all cursor-pointer ${
        isSelected
          ? 'border-[#1D4ED8] bg-[#EFF6FF] shadow-md ring-2 ring-[#1D4ED8]/20'
          : isRecommended
            ? 'border-[#B45309]/60 bg-[#FFFBEB]/60 hover:border-[#B45309] hover:shadow-sm'
            : 'border-[#CBD5E1] bg-white hover:border-[#64748B] hover:shadow-sm'
      }`}
    >
      {/* 16:9 True Editorial Layout Wireframe */}
      <div
        className="w-full aspect-[16/9] rounded-lg overflow-hidden border border-black/10 mb-2.5 p-2 flex flex-col justify-between relative shadow-inner"
        style={{ backgroundColor: bgHex }}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between pb-1" style={{ borderBottom: `1px solid ${lineHex}` }}>
          <div className="flex items-center gap-1">
            <span className="inline-block w-3 h-1 rounded-xs" style={{ backgroundColor: accentHex }} />
            <span
              className="text-[10px] font-extrabold tracking-tight"
              style={{
                color: inkHex,
                fontFamily:
                  tp.titleFont === '바탕' || tp.titleFont === 'Gowun Batang'
                    ? 'Georgia, serif'
                    : 'sans-serif',
              }}
            >
              {spec.id === 'heritage_comfort' ? '제1장 · 핵심 요약' : spec.englishSubLabel}
            </span>
          </div>
          {spec.id === 'deal_sheet_compact' && (
            <span
              className="px-1 py-0.5 rounded-xs text-[8px] font-bold text-white"
              style={{ backgroundColor: inkHex }}
            >
              IC RIBBON
            </span>
          )}
        </div>

        {/* Distinct Body Topology per Edition */}
        {spec.id === 'swiss_minimal_modern' ? (
          <div className="flex-1 flex flex-col justify-between pt-1.5 gap-1">
            <div className="grid grid-cols-3 gap-1.5 border-b pb-1" style={{ borderColor: lineHex }}>
              {[0, 1, 2].map(i => (
                <div key={i} className="border-t pt-0.5" style={{ borderColor: i === 0 ? accentHex : inkHex }}>
                  <div className="h-2 w-3/4 rounded-xs" style={{ backgroundColor: i === 0 ? accentHex : inkHex }} />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5 flex-1">
              {[0, 1, 2].map(i => (
                <div key={i} className="border-t pt-1 space-y-0.5" style={{ borderColor: lineHex }}>
                  <div className="h-1 w-full rounded-xs" style={{ backgroundColor: muteHex }} />
                  <div className="h-1 w-4/5 rounded-xs opacity-60" style={{ backgroundColor: muteHex }} />
                </div>
              ))}
            </div>
          </div>
        ) : spec.id === 'heritage_comfort' ? (
          <div className="flex-1 flex flex-col justify-between pt-1 gap-1">
            <div className="grid grid-cols-2 gap-1">
              {[0, 1, 2, 3].map(i => (
                <div
                  key={i}
                  className="px-1.5 py-1 border flex items-center justify-between"
                  style={{ backgroundColor: surfaceHex, borderColor: lineHex }}
                >
                  <div className="h-1.5 w-1/3 rounded-xs" style={{ backgroundColor: muteHex }} />
                  <div className="h-2 w-2/5 rounded-xs" style={{ backgroundColor: i === 0 ? accentHex : inkHex }} />
                </div>
              ))}
            </div>
            <div className="px-1.5 py-1 border flex items-center gap-1.5" style={{ backgroundColor: surfaceHex, borderColor: lineHex }}>
              <span className="w-2.5 h-2.5 inline-block shrink-0" style={{ backgroundColor: accentHex }} />
              <div className="h-1.5 w-4/5 rounded-xs" style={{ backgroundColor: inkHex }} />
            </div>
          </div>
        ) : spec.id === 'editorial_monograph' ? (
          <div className="flex-1 grid grid-cols-12 gap-1.5 pt-1">
            <div className="col-span-5 pr-1 border-r flex flex-col justify-between" style={{ borderColor: lineHex }}>
              <div className="h-2 w-full rounded-xs" style={{ backgroundColor: accentHex }} />
              <div className="space-y-1">
                <div className="h-1 w-full rounded-xs" style={{ backgroundColor: inkHex }} />
                <div className="h-1 w-5/6 rounded-xs" style={{ backgroundColor: muteHex }} />
              </div>
            </div>
            <div className="col-span-7 grid grid-cols-2 gap-1">
              {[0, 1, 2, 3].map(i => (
                <div key={i} className="p-1 border" style={{ backgroundColor: surfaceHex, borderColor: lineHex }}>
                  <div className="h-1.5 w-3/4 rounded-xs" style={{ backgroundColor: inkHex }} />
                </div>
              ))}
            </div>
          </div>
        ) : spec.id === 'sovereign_dark_prestige' ? (
          <div className="flex-1 grid grid-cols-12 gap-1 pt-1">
            <div
              className="col-span-5 rounded-md p-1.5 border flex flex-col justify-between"
              style={{ backgroundColor: '#16213A', borderColor: accentHex }}
            >
              <div className="h-1 w-1/2 rounded-xs" style={{ backgroundColor: accentHex }} />
              <div className="h-2.5 w-4/5 rounded-xs bg-white" />
            </div>
            <div className="col-span-7 grid grid-cols-2 gap-1">
              {[0, 1, 2, 3].map(i => (
                <div key={i} className="rounded-md p-1 border" style={{ backgroundColor: surfaceHex, borderColor: lineHex }}>
                  <div className="h-1.5 w-3/5 rounded-xs bg-slate-200" />
                </div>
              ))}
            </div>
          </div>
        ) : spec.id === 'deal_sheet_compact' ? (
          <div className="flex-1 flex flex-col justify-between pt-1 gap-1">
            <div className="grid grid-cols-6 gap-0.5">
              {[0, 1, 2, 3, 4, 5].map(i => (
                <div key={i} className="p-0.5 border" style={{ backgroundColor: surfaceHex, borderColor: lineHex }}>
                  <div className="h-1.5 w-full rounded-xs" style={{ backgroundColor: i === 0 ? accentHex : inkHex }} />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-12 gap-1 flex-1">
              <div className="col-span-7 border p-1 space-y-0.5 bg-white" style={{ borderColor: lineHex }}>
                <div className="h-1 w-full rounded-xs" style={{ backgroundColor: inkHex }} />
                <div className="h-1 w-4/5 rounded-xs" style={{ backgroundColor: muteHex }} />
              </div>
              <div className="col-span-5 border p-1 space-y-0.5" style={{ backgroundColor: surfaceHex, borderColor: lineHex }}>
                <div className="h-1 w-full rounded-xs" style={{ backgroundColor: accentHex }} />
                <div className="h-1 w-3/4 rounded-xs" style={{ backgroundColor: inkHex }} />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between pt-1 gap-1">
            <div className="grid grid-cols-3 gap-1">
              {[0, 1, 2].map(i => (
                <div key={i} className="p-1 rounded-sm border bg-slate-50" style={{ borderColor: lineHex }}>
                  <div className="h-1.5 w-2/3 rounded-xs" style={{ backgroundColor: i === 0 ? '#B98A2E' : '#142238' }} />
                </div>
              ))}
            </div>
            <div className="space-y-0.5">
              <div className="h-2 w-full rounded-xs border bg-white" style={{ borderColor: lineHex }} />
              <div className="h-2 w-full rounded-xs border bg-white" style={{ borderColor: lineHex }} />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-start justify-between gap-1 mb-0.5">
        <span className="text-sm font-extrabold text-[#0F172A] break-keep leading-snug">
          {spec.label}
        </span>
        {isSelected ? (
          <span className="shrink-0 px-1.5 py-0.5 text-xs font-extrabold rounded bg-[#1D4ED8] text-white">
            적용됨
          </span>
        ) : isRecommended ? (
          <span className="shrink-0 px-1.5 py-0.5 text-xs font-extrabold rounded bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/40">
            ★ 매물 추천
          </span>
        ) : (
          <span className="shrink-0 px-1.5 py-0.5 text-xs font-bold rounded bg-[#F1F5F9] text-[#334155]">
            {spec.badgeSummary.split(' · ')[0]}
          </span>
        )}
      </div>
      <p className="text-xs text-[#475569] line-clamp-2 font-medium break-keep leading-snug">
        {spec.brokerGuidance}
      </p>
      <div className="mt-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-bold text-[#334155]">
        <span>🔤 {fonts.join(' · ')} 내장</span>
      </div>
    </div>
  );
}

export function PresetGallery({
  recommendedEdition,
  postureLabel,
}: {
  recommendedEdition?: EditorialEditionId;
  postureLabel?: string;
} = {}) {
  const {
    presetId,
    editorialEdition,
    tokens,
    brandAccent,
    coverStyle,
    layoutStyle,
    presets,
    setPreset,
    setEditorialEdition,
    setBrandAccent,
    setCoverStyle,
    setLayoutStyle,
    saveCustomPreset,
  } = useTheme();

  const [customHexInput, setCustomHexInput] = useState(brandAccent || tokens.accent);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const basicPresets = presets.filter(p => p.tier === 'basic' || p.tier === 'custom');
  const proPresets = presets.filter(p => p.tier === 'pro');

  const brandResult = deriveBrandSkin(brandAccent || tokens.accent);
  const whiteContrast = contrastRatio(tokens.accent, 'FFFFFF');
  const contrastPassed = whiteContrast >= 4.5;
  const contrastBadgeLabel = contrastPassed ? 'PASS' : 'WARN';

  const handleSaveCustom = async () => {
    setSavingPreset(true);
    setSaveMessage(null);
    const ok = await saveCustomPreset(presetNameInput || '내 중개법인 기본 테마');
    setSavingPreset(false);
    setSaveMessage(ok ? '✓ 내 기본 프리셋으로 저장되었습니다.' : '프리셋 저장 중 오류가 발생했습니다.');
    if (ok) setPresetNameInput('');
    setTimeout(() => setSaveMessage(null), 3500);
  };

  const activeFonts = getEditionEmbeddedFonts(editorialEdition);
  const recommendedSpec = recommendedEdition ? EDITORIAL_EDITION_SPECS[recommendedEdition] : null;

  return (
    <div className="space-y-6 text-[#0F172A]">
      {/* 0. SOTA 6종 지면 편집 디자인 + 레이아웃 에디션 */}
      <section data-testid="studio-editorial-edition-gallery">
        <div className="mb-2.5">
          <h4 className="text-sm font-extrabold uppercase tracking-wider text-[#0F172A]">
            📐 지면 편집 디자인 · 레이아웃 에디션 (6종)
          </h4>
          <p className="text-sm text-[#475569] mt-0.5">
            매수자 성향(A4 인쇄 브리핑 · 미니멀 건축 · 다크 피칭 · 투자심의)에 맞춰 여백·서체·그리드·표 문법 전체를 전환합니다.
          </p>
        </div>
        <div
          data-testid="studio-embedded-font-banner"
          className="mb-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46] space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-extrabold">
                🔤 현재 내장 서체: {activeFonts.join(' · ')}
              </div>
              <p className="mt-0.5 font-medium text-[#047857] leading-relaxed">
                다운로드한 PPTX·PDF에 무료 서체가 자동 내장되어 다른 PC나 출력 환경에서도 글꼴이 유지됩니다.
              </p>
            </div>
          </div>
          {recommendedEdition && recommendedSpec && recommendedEdition !== editorialEdition && (
            <div className="pt-2 border-t border-[#A7F3D0] flex items-center justify-between gap-2">
              <span className="font-bold text-[#92400E] break-keep">
                ★ {postureLabel ? `이 매물(${postureLabel}) ` : '매물 유형 '}추천: {recommendedSpec.label}
              </span>
              <button
                type="button"
                data-testid="studio-apply-recommended-edition-btn"
                onClick={() => setEditorialEdition(recommendedEdition)}
                className="min-h-[36px] shrink-0 px-2.5 py-1 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-extrabold cursor-pointer"
              >
                추천 적용
              </button>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {EDITORIAL_EDITION_IDS.map((edId: EditorialEditionId) => {
            const spec = EDITORIAL_EDITION_SPECS[edId];
            const active = editorialEdition === edId;
            return (
              <button
                key={edId}
                type="button"
                data-testid={`edition-card-${edId}`}
                onClick={() => setEditorialEdition(edId)}
                aria-pressed={active}
                className="min-h-[44px] w-full text-left block cursor-pointer"
              >
                <EditionMiniWireframe
                  spec={spec}
                  isSelected={active}
                  isRecommended={recommendedEdition === edId}
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* 1. Basic IM 표준 스킨 갤러리 */}
      <section className="pt-3 border-t border-[#E2E8F0]">
        <div className="flex items-center justify-between mb-2.5">
          <div>
            <h4 className="text-sm font-extrabold uppercase tracking-wider text-[#0F172A]">
              🎨 Basic IM 표준 프리셋 ({basicPresets.length}종)
            </h4>
            <p className="text-sm text-[#475569] mt-0.5">
              클릭 즉시 우측 16:9 슬라이드 미리보기와 다운로드 PPTX에 반영됩니다.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {basicPresets.map(preset => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setPreset(preset.id)}
              aria-pressed={presetId === preset.id}
              className="min-h-[44px] w-full text-left block cursor-pointer"
            >
              <PresetMiniPreview preset={preset} isSelected={presetId === preset.id} />
            </button>
          ))}
        </div>
      </section>

      {/* 2. 프리미엄 / 기관투자형 확장 테마 */}
      <section className="pt-3 border-t border-[#E2E8F0]">
        <div className="mb-2.5">
          <h4 className="text-sm font-extrabold uppercase tracking-wider text-[#0F172A]">
            🏛️ 기관투자형 · 프리미엄 팔레트 ({proPresets.length}종)
          </h4>
          <p className="text-sm text-[#475569] mt-0.5">
            법인 매수자·기관 브리핑용 고품격 컬러 테마입니다.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {proPresets.map(preset => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setPreset(preset.id)}
              aria-pressed={presetId === preset.id}
              className="min-h-[44px] w-full text-left block cursor-pointer"
            >
              <PresetMiniPreview preset={preset} isSelected={presetId === preset.id} />
            </button>
          ))}
        </div>
      </section>

      {/* 3. 브랜드 대표색(Accent) 원클릭 커스터마이징 */}
      <section className="pt-3 border-t border-[#E2E8F0]">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-extrabold uppercase tracking-wider text-[#0F172A]">
            🖌️ 중개법인 브랜드 대표색 (자동 명도·대비 보정)
          </h4>
          <span
            className={`px-2 py-0.5 rounded text-sm font-bold ${
              contrastPassed
                ? 'bg-[#D1FAE5] text-[#065F46]'
                : 'bg-[#FEF3C7] text-[#92400E]'
            }`}
          >
            WCAG 대비 {whiteContrast.toFixed(1)}:1 {contrastBadgeLabel}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {QUICK_BRAND_COLORS.map(c => {
            const active = (brandAccent || tokens.accent).toUpperCase() === c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                onClick={() => {
                  setCustomHexInput(c.hex);
                  setBrandAccent(c.hex);
                }}
                className={`flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-bold border transition-all cursor-pointer ${
                  active
                    ? 'border-[#0F172A] bg-[#F1F5F9] text-[#0F172A] ring-2 ring-[#0F172A]/15'
                    : 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#64748B]'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                  style={{ backgroundColor: `#${c.hex}` }}
                />
                <span>{c.label}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label="브랜드 대표 색상 선택"
            value={`#${(brandResult?.brandHex || tokens.accent).slice(0, 6)}`}
            onChange={e => {
              const clean = e.target.value.replace('#', '').toUpperCase();
              setCustomHexInput(clean);
              setBrandAccent(clean);
            }}
            className="w-11 h-11 min-h-[44px] rounded-lg border border-[#CBD5E1] cursor-pointer bg-white p-0.5"
            title="브랜드 대표 색상 선택"
          />
          <input
            type="text"
            aria-label="브랜드 대표색 HEX 코드"
            value={`#${customHexInput.replace('#', '')}`}
            onChange={e => {
              const raw = e.target.value.replace('#', '').toUpperCase();
              setCustomHexInput(raw);
              if (/^[0-9A-F]{6}$/.test(raw)) {
                setBrandAccent(raw);
              }
            }}
            maxLength={7}
            className="w-28 min-h-[44px] px-2.5 py-1.5 text-sm font-mono font-bold border border-[#CBD5E1] rounded-lg bg-white text-[#0F172A]"
            placeholder="#B8860B"
          />
          {brandAccent && (
            <button
              type="button"
              onClick={() => setBrandAccent('')}
              className="min-h-[44px] px-3 py-1.5 text-sm font-bold text-[#475569] hover:text-[#0F172A] border border-[#CBD5E1] rounded-lg bg-[#F8FAFC] cursor-pointer"
            >
              프리셋 기본색 복원
            </button>
          )}
        </div>
      </section>

      {/* 4. 표지 스타일 (CoverStyle 5종) */}
      <section className="pt-3 border-t border-[#E2E8F0]">
        <h4 className="text-sm font-extrabold uppercase tracking-wider text-[#0F172A] mb-2">
          📘 표지 레이아웃 스타일 (5종)
        </h4>
        <div className="grid grid-cols-1 gap-1.5">
          {COVER_STYLE_OPTIONS.map(opt => {
            const active = coverStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCoverStyle(opt.id)}
                className={`flex min-h-[44px] items-center justify-between px-3 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A]'
                    : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                <div>
                  <div className="text-sm font-bold">{opt.label}</div>
                  <div className="text-sm text-[#475569]">{opt.desc}</div>
                </div>
                {active && (
                  <span className="text-sm font-extrabold text-[#1D4ED8]">✓ 선택됨</span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. 본문 레이아웃 스타일 (LayoutStyle 6종) */}
      <section className="pt-3 border-t border-[#E2E8F0]">
        <h4 className="text-sm font-extrabold uppercase tracking-wider text-[#0F172A] mb-2">
          📐 본문 슬라이드 프레임 스타일 (6종)
        </h4>
        <div className="grid grid-cols-2 gap-1.5">
          {LAYOUT_STYLE_OPTIONS.map(opt => {
            const active = layoutStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLayoutStyle(opt.id)}
                className={`min-h-[44px] p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A]'
                    : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">{opt.label}</span>
                  {active && <span className="text-sm font-extrabold text-[#1D4ED8]">✓</span>}
                </div>
                <div className="text-sm text-[#475569] mt-0.5 line-clamp-1">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 6. 내 기본 프리셋으로 저장 */}
      <section className="pt-3 border-t border-[#E2E8F0] bg-[#F8FAFC] p-3 rounded-xl border">
        <label htmlFor="studio-custom-preset-name" className="block text-sm font-extrabold text-[#0F172A] mb-1.5">
          💾 현재 색상·표지 조합을 내 기본 프리셋으로 저장
        </label>
        <div className="flex gap-2">
          <input
            id="studio-custom-preset-name"
            type="text"
            value={presetNameInput}
            onChange={e => setPresetNameInput(e.target.value)}
            placeholder="예: 우리 중개법인 골드 테마"
            className="flex-1 min-h-[44px] px-2.5 py-1.5 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          <button
            type="button"
            onClick={handleSaveCustom}
            disabled={savingPreset}
            className="min-h-[44px] px-3.5 py-1.5 text-sm font-bold rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white shrink-0 disabled:opacity-50 cursor-pointer"
          >
            {savingPreset ? '저장 중...' : '프리셋 저장'}
          </button>
        </div>
        {saveMessage && (
          <p className="text-sm font-bold text-[#065F46] mt-1.5">{saveMessage}</p>
        )}
      </section>
    </div>
  );
}
