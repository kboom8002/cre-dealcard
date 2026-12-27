'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldCheck, ArrowRight } from 'lucide-react';

export interface PoweredByBadgeProps {
  variant?: 'full' | 'subtle';
  context?: 'dealcard' | 'magazine' | 'im';
  buildingId?: string;
  brokerId?: string;
  /** 공적장부 교차검증 매물 또는 공공 DB 통계가 실제 포함된 호수인지 여부 (무매물 호수 과장 방지) */
  hasVerifiedLedger?: boolean;
  className?: string;
}

export function PoweredByBadge({
  variant = 'full',
  context = 'dealcard',
  buildingId,
  brokerId,
  hasVerifiedLedger = false,
  className = '',
}: PoweredByBadgeProps) {
  const pathname = usePathname();

  const isMagazineReader =
    context === 'magazine' ||
    (typeof pathname === 'string' && pathname.startsWith('/magazine'));

  if (isMagazineReader) {
    return (
      <div className={`flex items-center justify-center py-2 ${className}`}>
        <span className="inline-flex min-h-12 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-slate-700">
          <span>크리딜로 만든 부동산뉴스</span>
        </span>
      </div>
    );
  }

  const queryParams = new URLSearchParams();
  if (context) queryParams.set('ctx', context);
  if (buildingId) queryParams.set('ref', buildingId);
  if (brokerId) queryParams.set('broker', brokerId);

  const href = `/powered-by?${queryParams.toString()}`;

  if (variant === 'subtle') {
    return (
      <div className={`flex items-center justify-center py-2 ${className}`}>
        <Link
          href={href}
          className="inline-flex min-h-12 items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900 transition-colors group"
        >
          <span>크리딜(CREDEAL)로 만든 매물 자료</span>
        </Link>
      </div>
    );
  }

  return (
    <div className={`w-full max-w-[440px] mx-auto pt-4 pb-2 px-3 ${className}`}>
      <Link
        href={href}
        className="block bg-white hover:bg-slate-50 border border-slate-200 hover:border-blue-400 rounded-xl p-3.5 shadow-sm transition-all group"
      >
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-bold text-slate-700">
                  크리딜(<span className="text-slate-900 font-extrabold">CREDEAL</span>)로 만든 매물 자료
                </span>
              </div>
              <p className="text-sm text-slate-600 truncate mt-1">
                공인중개사 업무 제작 도구 크리딜 알아보기
              </p>
            </div>
          </div>
          <div className="w-7 h-7 rounded-full bg-slate-100 group-hover:bg-blue-50 flex items-center justify-center shrink-0 transition-colors">
            <ArrowRight className="w-4 h-4 text-slate-600 group-hover:text-blue-700" />
          </div>
        </div>
      </Link>
    </div>
  );
}
