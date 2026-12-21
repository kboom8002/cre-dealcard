"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, Home, RefreshCw } from "lucide-react";
import {
  generateErrorReferenceCode,
  reportClientOrServerError,
} from "@/lib/observability/error-reporter";

export default function TrendsWorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const refCode = generateErrorReferenceCode(error);

  useEffect(() => {
    void reportClientOrServerError(error, {
      boundary: "broker-w-trends",
      digest: error?.digest,
    });
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center min-h-[420px] p-6 text-center bg-[#F4F6FA] text-slate-900">
      <div className="w-16 h-16 bg-rose-100 rounded-full flex items-center justify-center mb-6">
        <AlertCircle className="w-8 h-8 text-rose-600" aria-hidden="true" />
      </div>
      <h2 className="text-2xl font-bold text-slate-900 mb-2">
        시장동향 화면을 불러오는 중 문제가 발생했습니다
      </h2>
      <p className="text-slate-700 text-base max-w-md mb-3 leading-relaxed">
        일시적인 연결 오류입니다. 홈이나 다른 업무 공간은 정상적으로 이용하실 수 있습니다.
      </p>
      <p className="text-sm font-mono text-slate-600 mb-8">오류 참조코드: {refCode}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          data-solid-button="true"
          onClick={() => reset()}
          className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#214FD0] text-white font-bold hover:bg-[#153DA9] cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          다시 시도
        </button>
        <Link
          href="/broker"
          className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-xl border border-slate-300 bg-white text-slate-900 font-bold hover:bg-slate-50"
        >
          <Home className="w-4 h-4" aria-hidden="true" />
          홈으로
        </Link>
      </div>
    </div>
  );
}
