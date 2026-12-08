'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, RefreshCw, Home } from 'lucide-react';
import {
  generateErrorReferenceCode,
  reportClientOrServerError,
} from '@/lib/observability/error-reporter';

export default function SearchRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const refCode = generateErrorReferenceCode(error);

  useEffect(() => {
    void reportClientOrServerError(error, {
      boundary: 'public-search',
      digest: error?.digest,
    });
  }, [error]);

  return (
    <div
      data-testid="public-search-error-boundary"
      className="flex min-h-[60vh] items-center justify-center p-6 bg-slate-50"
    >
      <div className="max-w-md w-full text-center space-y-6 bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
        <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-900">검색 결과를 불러오지 못했습니다</h2>
          <p className="text-slate-600 text-base mt-2 leading-relaxed">
            일시적인 통신 또는 화면 오류가 발생했습니다. 다시 시도하거나 초기 검색 화면으로 이동해 주세요.
          </p>
          <p className="text-sm font-mono text-slate-600 mt-3">
            오류 참조코드: {refCode}
          </p>
        </div>
        <div className="flex flex-wrap gap-3 justify-center pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl font-semibold text-sm hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            다시 시도하기
          </button>
          <Link
            href="/search"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 px-5 py-2.5 bg-slate-100 text-slate-800 border border-slate-300 rounded-xl font-medium text-sm hover:bg-slate-200 transition-colors"
          >
            검색 초기화
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 px-5 py-2.5 bg-white text-slate-700 border border-slate-300 rounded-xl font-medium text-sm hover:bg-slate-100 transition-colors"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            홈으로
          </Link>
        </div>
      </div>
    </div>
  );
}
