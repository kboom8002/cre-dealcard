/**
 * OG/스토리/카드 이미지 JSX (satori 호환: 모든 다자식 div 는 display:flex).
 *
 * - 크기는 호출부(IMAGE_SIZES)가 결정한다 — 이 파일은 크기를 바꾸지 않는다(실측 회귀 보호).
 * - 이모지 사용 안 함: satori 기본 이모지 로더가 외부 CDN 을 fetch 하기 때문(오프라인/서버리스에서 깨짐).
 * - 텍스트는 `t()`(latinSafe)를 통과시켜 한글 폰트가 없을 때 □ 대신 영문/숫자만 그린다.
 * - 하단 공백(T1-20, T1-UX-5, T3-55): 본문 영역을 `flex:1` + 세로 중앙 정렬, 브리핑 카드는 남는 높이를 채운다.
 */
import React from 'react';
import { MARKET_TEMP_CONFIG } from '@/domain/magazine/types';
import { latinSafe } from '@/lib/magazine/og-fonts';
import type { ImageModel } from '@/lib/magazine/og-image-data';

export type Translate = (s: string, latinFallback?: string) => string;

export function makeTranslate(hasKorean: boolean, glyphs: ReadonlySet<number> | null = null): Translate {
  return (s, fb = '') => latinSafe(s, hasKorean, fb, glyphs);
}

export const ACCENT: Record<string, string> = {
  emerald: '#10b981',
  indigo: '#6366f1',
  rose: '#f43f5e',
  amber: '#f59e0b',
  slate: '#94a3b8',
};

export function clip(s: string, max: number): string {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  const rawSlice = chars.slice(0, max - 1).join('').trimEnd();
  const lastSpace = rawSlice.lastIndexOf(' ');
  const bounded = lastSpace >= Math.floor(max * 0.65) ? rawSlice.slice(0, lastSpace).trimEnd() : rawSlice;
  const cleanTail = bounded.replace(/[·,:：/-]+$/u, '').trimEnd();
  return `${cleanTail}…`;
}

const FONT_FAMILY = '"Noto Sans KR", "Geist", sans-serif';

function BrandMark({ size }: { size: number }) {
  return (
    <div
      style={{
        display: 'flex',
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: `${Math.round(size / 5)}px`,
        background: 'linear-gradient(135deg, #FBBF24, #D97706)',
      }}
    />
  );
}

function TempBadge({ m, t, size }: { m: ImageModel; t: Translate; size: number }) {
  if (!m.marketTemp || m.showMarketTempBadge !== true) return null;
  const cfg = MARKET_TEMP_CONFIG[m.marketTemp];
  const label = t(`시장 분위기: ${m.marketTemp}`, 'Market');
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        padding: `${Math.round(size / 2)}px ${size}px`,
        borderRadius: '30px',
        background: 'rgba(255,255,255,0.08)',
        border: `1px solid ${cfg.color}40`,
      }}
    >
      <div style={{ display: 'flex', width: '12px', height: '12px', borderRadius: '6px', background: cfg.color }} />
      <span style={{ color: cfg.color, fontSize: `${size}px`, fontWeight: 800 }}>{label}</span>
    </div>
  );
}

function Keywords({ m, t, size }: { m: ImageModel; t: Translate; size: number }) {
  const words = m.keywords.map((k) => t(k)).filter(Boolean);
  if (!words.length) return null;
  return (
    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
      {words.map((kw, i) => (
        <div
          key={i}
          style={{
            display: 'flex',
            background: 'rgba(255,255,255,0.05)',
            border: '1px solid rgba(255,255,255,0.1)',
            color: '#cbd5e1',
            padding: '8px 18px',
            borderRadius: '16px',
            fontSize: `${size}px`,
            fontWeight: 600,
          }}
        >{`#${kw}`}</div>
      ))}
    </div>
  );
}

function BrokerFooter({
  m,
  t,
  scale,
  subSizeOverride,
  nameSizeOverride,
  avatarSizeOverride,
}: {
  m: ImageModel;
  t: Translate;
  scale: number;
  subSizeOverride?: number;
  nameSizeOverride?: number;
  avatarSizeOverride?: number;
}) {
  const name = m.brokerName ? t(m.brokerName) : '';
  const company = m.company ? t(m.company) : '';
  const initial = (name || company).charAt(0) || 'C';
  const phone = m.phone ?? '';
  const avatarSize = avatarSizeOverride ?? Math.round(72 * scale);
  const nameSize = nameSizeOverride ?? Math.max(32, Math.round(34 * scale));
  const subSize = subSizeOverride ?? Math.max(22, Math.round(24 * scale));
  const validPhoto =
    typeof m.photoUrl === 'string' && /^https:\/\//i.test(m.photoUrl.trim())
      ? m.photoUrl.trim()
      : null;
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderTop: '2px solid rgba(148,163,184,0.28)',
        paddingTop: `${Math.round(22 * scale)}px`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: `${Math.round(22 * scale)}px` }}>
        {validPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={validPhoto}
            alt=""
            width={avatarSize}
            height={avatarSize}
            style={{
              width: `${avatarSize}px`,
              height: `${avatarSize}px`,
              borderRadius: '50%',
              objectFit: 'cover',
              border: '3px solid #FBBF24',
            }}
          />
        ) : (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: `${avatarSize}px`,
              height: `${avatarSize}px`,
              borderRadius: '50%',
              background: '#1E293B',
              border: '3px solid #FBBF24',
              color: '#FFFFFF',
              fontSize: `${Math.round(avatarSize * 0.44)}px`,
              fontWeight: 900,
            }}
          >
            {initial}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {name || company ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '14px' }}>
              {name ? <span style={{ fontSize: `${nameSize}px`, fontWeight: 900, color: '#ffffff' }}>{name}</span> : null}
              {company ? (
                <span style={{ fontSize: `${subSize}px`, color: '#cbd5e1', fontWeight: 700 }}>{clip(company, 22)}</span>
              ) : null}
            </div>
          ) : null}
          {phone ? (
            <span style={{ fontSize: `${subSize}px`, color: '#FBBF24', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{phone}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Stats({ m, t, size }: { m: ImageModel; t: Translate; size: number }) {
  const stats = m.stats
    .map((s) => ({ ...s, label: t(s.label), value: t(s.value) }))
    .filter((s) => s.label && s.value);
  if (!stats.length) return null;
  return (
    <div style={{ display: 'flex', gap: '16px' }}>
      {stats.map((s, i) => {
        const color = ACCENT[s.accent] ?? '#6366f1';
        return (
          <div
            key={i}
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.12)',
              borderTop: `3px solid ${color}`,
              borderRadius: '12px',
              padding: '14px 20px',
              minWidth: '140px',
            }}
          >
            <span style={{ color: '#e2e8f0', fontSize: `${Math.max(18, size - 6)}px`, fontWeight: 700, marginBottom: '6px' }}>
              {s.label}
            </span>
            <span style={{ color, fontSize: `${size}px`, fontWeight: 800 }}>{s.value}</span>
          </div>
        );
      })}
    </div>
  );
}

/** 매물 행 문구: 제목·주소가 같거나 비어 있으면 한 번만 (예: '양평동 · 양평동' 방지). */
export function dealRowText(title: string, address: string): string {
  const key = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  const parts: string[] = [];
  for (const p of [title, address]) {
    if (p && !parts.some((x) => key(x) === key(p))) parts.push(p);
  }
  return parts.join(' · ');
}

function DealList({ m, t, size }: { m: ImageModel; t: Translate; size: number }) {
  // 주소는 이미 maskAddress(동 단위) 처리됨 — 정확한 지번은 절대 그리지 않는다.
  const rows = m.deals
    .map((d) => ({ title: t(d.title), address: t(d.address) }))
    .filter((d) => d.title || d.address);
  if (!rows.length) return null;
  const dealSectionTitle =
    m.cadence === 'daily'
      ? '오늘의 추천 매물 (동 단위)'
      : m.cadence === 'monthly'
        ? '이달의 추천 매물 (동 단위)'
        : '이번 주 추천 매물 (동 단위)';
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        background: 'linear-gradient(135deg, rgba(99,102,241,0.12) 0%, rgba(139,92,246,0.06) 100%)',
        border: '1px solid rgba(99,102,241,0.25)',
        borderRadius: '24px',
        padding: '28px 34px',
      }}
    >
      <span style={{ color: '#a5b4fc', fontSize: `${size - 4}px`, fontWeight: 800 }}>{t(dealSectionTitle, 'Featured deals')}</span>
      {rows.map((d, i) => (
        <span key={i} style={{ color: '#e2e8f0', fontSize: `${size}px`, fontWeight: 600 }}>
          {clip(dealRowText(d.title, d.address), 40)}
        </span>
      ))}
    </div>
  );
}

function PageBg({ children, width, height, vertical }: { children: React.ReactNode; width: number; height: number; vertical?: boolean }) {
  return (
    <div
      style={{
        width: `${width}px`,
        height: `${height}px`,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        background: vertical
          ? 'linear-gradient(180deg, #0F172A 0%, #1E293B 50%, #090D16 100%)'
          : 'linear-gradient(135deg, #0F172A 0%, #090D16 100%)',
        fontFamily: FONT_FAMILY,
        color: '#ffffff',
      }}
    >
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          top: '0px',
          left: '0px',
          width: `${width}px`,
          height: '6px',
          background: 'linear-gradient(90deg, #FBBF24 0%, #93C5FD 100%)',
        }}
      />
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          top: '-120px',
          left: '15%',
          width: '700px',
          height: '500px',
          background: 'radial-gradient(ellipse, rgba(251,191,36,0.12), transparent 70%)',
        }}
      />
      {children}
    </div>
  );
}

/** 중립 브랜드 이미지 — 숫자·전화·가짜 지표 없음 (M2-09, T2-28b, T3-18) */
export function NeutralImage({ width, height }: { width: number; height: number }) {
  return (
    <PageBg width={width} height={height} vertical={height > width}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: '24px',
        }}
      >
        <BrandMark size={Math.round(Math.min(width, height) / 14)} />
        <span
          style={{
            fontSize: `${Math.round(Math.min(width, height) / 8)}px`,
            fontWeight: 900,
            letterSpacing: '8px',
            color: '#ffffff',
          }}
        >
          CREDEAL
        </span>
        <span
          style={{
            fontSize: `${Math.round(Math.min(width, height) / 26)}px`,
            fontWeight: 600,
            letterSpacing: '4px',
            color: '#a5b4fc',
          }}
        >
          COMMERCIAL REAL ESTATE INTELLIGENCE
        </span>
      </div>
    </PageBg>
  );
}

export function OgImage({ m, t, width, height }: { m: ImageModel; t: Translate; width: number; height: number }) {
  const headline = clip(t(m.headline, 'CRE Market Briefing'), 52);
  const headlineFontSize = headline.length > 30 ? '64px' : '74px';
  const rawCadence = m.cadence as string | undefined;
  const cadenceLabelKo =
    rawCadence === 'daily'
      ? '일간 브리핑'
      : rawCadence === 'monthly'
        ? '월간 브리핑'
        : rawCadence === 'special'
          ? '호외 브리핑'
          : '주간 브리핑';
  const cadenceBadge = t(cadenceLabelKo, 'BRIEFING');
  return (
    <PageBg width={width} height={height}>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1, padding: '42px 56px' }}>
        {/* 1. 매거진 헤더 (카카오 1/4 축소 300x157 시인성 확보: 44px/38px) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <BrandMark size={30} />
            <span style={{ color: '#F8FAFC', fontSize: '44px', fontWeight: 900, letterSpacing: '0.5px' }}>
              {t('CRE 매거진', 'CRE MAGAZINE')}
            </span>
          </div>
          {cadenceBadge ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '10px 26px',
                borderRadius: '999px',
                background: 'rgba(251,191,36,0.16)',
                border: '2px solid rgba(251,191,36,0.55)',
              }}
            >
              <span style={{ color: '#FBBF24', fontSize: '38px', fontWeight: 900 }}>
                {cadenceBadge}
              </span>
            </div>
          ) : null}
        </div>

        {/* 2. 대형 2줄 타이틀 */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            justifyContent: 'center',
            alignItems: 'flex-start',
            paddingTop: '10px',
            paddingBottom: '10px',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'flex',
              color: '#FFFFFF',
              fontSize: headlineFontSize,
              fontWeight: 900,
              lineHeight: 1.24,
              letterSpacing: '-1.5px',
              wordBreak: 'keep-all',
              overflow: 'hidden',
            }}
          >
            {headline}
          </div>
        </div>

        {/* 3. 보낸사람 (중개사 사진/이니셜 · 성명 46px · 사무소/연락처 36px) */}
        <BrokerFooter m={m} t={t} scale={1.08} nameSizeOverride={46} subSizeOverride={36} avatarSizeOverride={88} />
      </div>
    </PageBg>
  );
}

export function StoryImage({ m, t, width, height }: { m: ImageModel; t: Translate; width: number; height: number }) {
  const headline = clip(t(m.headline, 'CRE Market Briefing'), 70);
  const theme = m.themeTitle ? t(m.themeTitle) : '';
  const briefing = m.briefing ? clip(t(m.briefing), 420) : '';
  return (
    <PageBg width={width} height={height} vertical>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '80px 70px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <BrandMark size={24} />
            <span style={{ color: '#c7d2fe', fontSize: '26px', fontWeight: 800, letterSpacing: '3px' }}>
              {t('CRE 매거진', 'CRE MAGAZINE')}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.12)',
              padding: '8px 20px',
              borderRadius: '30px',
              fontSize: '24px',
              fontWeight: 700,
              color: '#e2e8f0',
            }}
          >
            {t(m.dateKorean || m.dateLabel, m.dateLabel)}
          </div>
        </div>

        {/* 본문: 남는 높이를 차지하고 세로 중앙 정렬 → 하단 공백 제거 */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', gap: '40px', paddingTop: '40px', paddingBottom: '40px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '26px' }}>
            <div style={{ display: 'flex' }}>
              <TempBadge m={m} t={t} size={24} />
            </div>
            <div style={{ display: 'flex', fontSize: '68px', fontWeight: 900, lineHeight: 1.25, letterSpacing: '-1.5px', wordBreak: 'keep-all' }}>
              {headline}
            </div>
            <Keywords m={m} t={t} size={22} />
          </div>

          {briefing ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                flexGrow: 1,
                justifyContent: 'center',
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '28px',
                padding: '44px',
                gap: '22px',
              }}
            >
              {theme ? <span style={{ fontSize: '30px', fontWeight: 800, color: '#f8fafc' }}>{clip(theme, 50)}</span> : null}
              <div style={{ display: 'flex', fontSize: '30px', lineHeight: 1.6, color: '#cbd5e1', wordBreak: 'keep-all' }}>
                {briefing}
              </div>
            </div>
          ) : null}

          <DealList m={m} t={t} size={26} />
          <Stats m={m} t={t} size={26} />
        </div>

        <BrokerFooter m={m} t={t} scale={1} />
      </div>
    </PageBg>
  );
}

export function CardImage({ m, t, width, height }: { m: ImageModel; t: Translate; width: number; height: number }) {
  const headline = clip(t(m.headline, 'CRE Market Briefing'), 60);
  const briefing = m.briefing ? clip(t(m.briefing), 240) : '';
  return (
    <PageBg width={width} height={height}>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '64px 70px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: '#c7d2fe', fontSize: '24px', fontWeight: 800, letterSpacing: '2px' }}>
            {t('CRE 매거진', 'CRE MAGAZINE')}
          </span>
          <span style={{ color: '#cbd5e1', fontSize: '24px' }}>{t(m.dateKorean || m.dateLabel, m.dateLabel)}</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', gap: '26px' }}>
          <div style={{ display: 'flex' }}>
            <TempBadge m={m} t={t} size={24} />
          </div>
          <div style={{ display: 'flex', fontSize: '64px', fontWeight: 900, lineHeight: 1.3, wordBreak: 'keep-all' }}>{headline}</div>
          {briefing ? (
            <div style={{ display: 'flex', fontSize: '28px', lineHeight: 1.6, color: '#cbd5e1', wordBreak: 'keep-all' }}>{briefing}</div>
          ) : null}
          <Keywords m={m} t={t} size={22} />
        </div>

        <BrokerFooter m={m} t={t} scale={1} />
      </div>
    </PageBg>
  );
}
