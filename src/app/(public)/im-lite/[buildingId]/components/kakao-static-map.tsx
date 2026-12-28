"use client";

import React from "react";
import {
  formatImPublicTitle,
  maskImAddressToDong,
} from "@/domain/building/mobile-im/disclosure-policy";

interface KakaoStaticMapProps {
  lat: number;
  lng: number;
  name: string;
  mapUrl?: string;
  addressQuery?: string;
  isBlind?: boolean;
}

function stripAddressParenthetical(addr?: string): string {
  if (!addr) return "";
  return addr
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+외\s+\d+\s*필지\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function KakaoStaticMap({
  lat,
  lng,
  name,
  mapUrl,
  addressQuery,
  isBlind,
}: KakaoStaticMapProps) {
  const cleanAddrQuery = stripAddressParenthetical(addressQuery);
  const effectiveBlind =
    isBlind ?? /\*\*\*|비공개|블라인드|일대/.test(`${name} ${addressQuery || ""}`);
  const blindPolicy = { hideAddressDetail: true, hideBuildingName: true, hideTenantNames: true };
  const safeBlindAreaQuery = formatImPublicTitle(
    maskImAddressToDong(cleanAddrQuery || name, blindPolicy),
    blindPolicy,
  )
    .replace(/\s*(?:빌딩|건물|상가|매물|제안서|근린생활시설|업무시설)\s*$/g, "")
    .replace(/\s*\*+\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim() || "서울";
  const areaSearchQuery = effectiveBlind
    ? safeBlindAreaQuery
    : cleanAddrQuery || name.replace(/\s*\*+\s*/g, " ").trim() || "서울";
  const kakaoLabel = effectiveBlind ? safeBlindAreaQuery : cleanAddrQuery || name;
  const kakaoMapLink = effectiveBlind
    ? `https://map.kakao.com/link/search/${encodeURIComponent(areaSearchQuery)}`
    : `https://map.kakao.com/link/map/${encodeURIComponent(kakaoLabel)},${lat},${lng}`;
  const naverMapLink = effectiveBlind
    ? `https://map.naver.com/p/search/${encodeURIComponent(areaSearchQuery)}`
    : cleanAddrQuery
    ? `https://map.naver.com/p/search/${encodeURIComponent(cleanAddrQuery)}`
    : `https://map.naver.com/p/search/${lat},${lng}`;
  
  const effectiveMapUrl = mapUrl || (lat && lng ? `/api/public/map/static?lat=${lat}&lng=${lng}&w=768&h=384` : undefined);

  return (
    <div className="relative w-full h-full bg-neutral-800 overflow-hidden group">
      {/* 맵 배경 이미지 (서버에서 생성된 카카오 정적 지도) */}
      <div className="absolute inset-0 pointer-events-none">
        {effectiveMapUrl ? (
          <img
            src={effectiveMapUrl}
            alt={`${name} 위치 지도`}
            className="w-full h-full object-cover opacity-90 transition-opacity duration-300 group-hover:opacity-100"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-neutral-800 text-neutral-500">
            <svg className="w-8 h-8 mb-2 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="text-sm">지도를 불러올 수 없습니다</span>
          </div>
        )}
      </div>

      {/* 지도 바로가기 오버레이 (절제된 화이트 아웃라인 + 미니 브랜드 배지) */}
      <div className="absolute bottom-0 inset-x-0 z-20 p-2 bg-gradient-to-t from-slate-950/70 via-slate-950/25 to-transparent flex flex-col min-[420px]:flex-row [[data-font-scale=xlarge]_&]:flex-col gap-1.5">
        <a
          href={kakaoMapLink}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 min-w-0 min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-2 bg-white/95 hover:bg-white border border-slate-300 text-[#0F172A] text-sm leading-none font-bold rounded-xl transition-all shadow-sm active:scale-95 whitespace-nowrap"
        >
          <span className="inline-flex h-4.5 w-4.5 items-center justify-center rounded bg-[#FEE500] text-[#3C1E1E] shrink-0">
            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 5.82 2 10.5c0 2.95 1.95 5.55 4.88 7.04-.15.57-.78 2.96-.81 3.13 0 0-.02.12.06.17.08.04.17.01.17.01.22-.03 2.58-1.71 3.66-2.43.64.09 1.33.14 2.04.14 5.52 0 10-3.82 10-8.56C22 5.82 17.52 2 12 2z" />
            </svg>
          </span>
          <span>{effectiveBlind ? "카카오맵 보기" : "카카오맵 길찾기"}</span>
        </a>
        <a
          href={naverMapLink}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 min-w-0 min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-2.5 bg-white/95 hover:bg-white border border-slate-300 text-[#0F172A] text-sm leading-none font-bold rounded-xl transition-all shadow-sm active:scale-95 whitespace-nowrap"
        >
          <span className="inline-flex h-4.5 w-4.5 items-center justify-center rounded bg-[#03C75A] text-white shrink-0" aria-hidden="true">
            <svg className="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor">
              <path d="M3 2h3.1l3.8 6.4V2H13v12H9.9L6.1 7.6V14H3V2z" />
            </svg>
          </span>
          <span>{effectiveBlind ? "네이버지도 보기" : "네이버 지도"}</span>
        </a>
      </div>
    </div>
  );
}
