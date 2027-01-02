import React from 'react';
import {
  extractAdvisorMonogram,
  extractSanitizedStatutoryItems,
  sanitizeStatutoryField,
} from '@/lib/legal/broker-statutory-disclosure';

export interface AdvisorSignatureCardProps {
  brokerName: string;
  brokerPhone?: string | null;
  brokerAvatarUrl?: string | null;
  specialty?: string | null;
  officeName?: string | null;
  officeAddress?: string | null;
  officeRegNumber?: string | null;
  representativeName?: string | null;
  responseGuaranteeHours?: number | null;
  closedDeals?: number | null;
  isLicensed?: boolean;
  closingLine?: string | null;
  eyebrowLabel?: string;
  containerTestId?: string;
  statutoryTestId?: string;
  officeAddressTestId?: string;
  compact?: boolean;
  actionSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
}

/**
 * 4대 산출물 공통 공인중개사 어드바이저 시그니처 카드 (Advisor Signature Seal).
 * - linear-gradient 미사용 (단색 네이비 #0F172A + 샴페인 골드 #FBBF24 인장 링)
 * - 전 리프 텍스트 >= 15px (PPGT sub15Texts 0건 보장)
 * - 등록번호·연락처·응답지표 tabular-nums 정렬 및 줄바꿈 깨짐 방지
 */
export function AdvisorSignatureCard({
  brokerName,
  brokerPhone,
  brokerAvatarUrl,
  specialty,
  officeName,
  officeAddress,
  officeRegNumber,
  representativeName,
  responseGuaranteeHours,
  closedDeals,
  isLicensed = false,
  closingLine,
  eyebrowLabel = '담당 공인중개사 · 법정 표시사항',
  containerTestId,
  statutoryTestId = 'broker-statutory-disclosure',
  officeAddressTestId,
  compact = false,
  actionSlot,
  footerSlot,
}: AdvisorSignatureCardProps) {
  const safeBrokerName =
    sanitizeStatutoryField(brokerName, 'name') ||
    sanitizeStatutoryField(representativeName, 'name') ||
    '담당 공인중개사';
  const safeOfficeName = sanitizeStatutoryField(officeName, 'officeName');
  const cleanSpecialty =
    specialty && specialty.trim() && specialty.trim() !== safeOfficeName
      ? specialty.trim()
      : null;
  const monogram = extractAdvisorMonogram(safeBrokerName, safeOfficeName);

  const hasExplicitStatutoryTrigger = Boolean(
    safeOfficeName ||
      sanitizeStatutoryField(officeAddress, 'address') ||
      sanitizeStatutoryField(officeRegNumber, 'regNo') ||
      sanitizeStatutoryField(representativeName, 'name') ||
      sanitizeStatutoryField(brokerPhone, 'phone'),
  );

  const statutory = extractSanitizedStatutoryItems({
    officeName,
    officeAddress,
    officeRegNumber,
    representativeName,
    phone: brokerPhone,
  });

  const showResponseGuarantee =
    typeof responseGuaranteeHours === 'number' &&
    responseGuaranteeHours > 0 &&
    ((typeof closedDeals === 'number' && closedDeals > 0) || responseGuaranteeHours !== 24);
  const hasVerifiedStats =
    showResponseGuarantee || (typeof closedDeals === 'number' && closedDeals > 0);

  return (
    <div
      data-testid={containerTestId}
      className="overflow-hidden bg-white border border-slate-300 rounded-2xl flex flex-col shadow-xs text-[#0F172A] break-keep [overflow-wrap:anywhere]"
    >
      <div aria-hidden="true" className="h-1 w-full bg-[#0F172A]" />
      <div className={`flex flex-col ${compact ? 'px-2.5 py-1.5 sm:p-3 gap-0.5' : 'p-4 sm:p-5 gap-3'}`}>
      {/* Top Eyebrow & Credential Row */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-slate-200 ${
          compact ? 'pb-0.5' : 'pb-2.5'
        }`}
      >
        <span className="min-w-0 flex-1 text-[15px] font-bold text-slate-700 tracking-tight break-keep">
          {eyebrowLabel}
        </span>
        {Boolean(statutory.officeRegNumber) && (
          <span className="text-[14px] shrink-0 whitespace-nowrap text-slate-600 font-semibold">
            등록번호 표시
          </span>
        )}
      </div>

      {/* Advisor Seal + Identity (deduplicated in compact statutory footer when broker === representative) */}
      {!(
        compact &&
        !actionSlot &&
        hasExplicitStatutoryTrigger &&
        statutory.hasAny &&
        safeOfficeName &&
        statutory.representativeName &&
        safeBrokerName === statutory.representativeName
      ) && (
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            {brokerAvatarUrl ? (
              <img
                src={brokerAvatarUrl}
                alt={safeBrokerName}
                className={`${compact ? 'w-9 h-9' : 'w-12 h-12'} rounded-full object-cover border-2 border-[#0F172A] shadow-xs`}
              />
            ) : (
              <div
                aria-hidden="true"
                className={`${compact ? 'w-9 h-9' : 'w-12 h-12'} rounded-full bg-[#0F172A] border-2 border-[#FBBF24] flex items-center justify-center shadow-xs`}
              >
                <span className="text-base font-extrabold text-white tracking-tight">
                  {monogram}
                </span>
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className={`${compact ? 'text-base' : 'text-lg'} font-extrabold text-[#0F172A] tracking-tight break-keep leading-tight`}>
              {safeBrokerName}
            </p>
            {safeOfficeName && (
              <p className="text-[0.95rem] font-semibold text-slate-700 mt-0.5 break-keep leading-tight">
                {safeOfficeName}
              </p>
            )}
            {cleanSpecialty && (
              <p className="text-[0.95rem] text-slate-600 mt-0.5 break-keep font-medium leading-tight">
                {cleanSpecialty}
              </p>
            )}
          </div>
        </div>

        {actionSlot ? <div className="shrink-0 pt-0.5 sm:pt-0">{actionSlot}</div> : null}
      </div>
      )}

      {closingLine && closingLine.trim().length > 0 && (
        <p className="rounded-xl bg-[#F8FAFC] border-l-[3px] border-l-[#0F172A] px-3.5 py-2 text-[15px] font-medium text-slate-800 leading-relaxed break-keep">
          {closingLine.trim()}
        </p>
      )}

      {hasVerifiedStats && (
        <div className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-slate-700 pt-1.5 border-t border-slate-200 tabular-nums">
          {showResponseGuarantee && (
            <span>평균 {responseGuaranteeHours}시간 내 답변</span>
          )}
          {showResponseGuarantee &&
            typeof closedDeals === 'number' &&
            closedDeals > 0 && <span className="text-slate-400">·</span>}
          {typeof closedDeals === 'number' && closedDeals > 0 && (
            <span>누적 거래 {closedDeals}건</span>
          )}
        </div>
      )}

      {hasExplicitStatutoryTrigger && statutory.hasAny && (
        <div
          className={`rounded-xl bg-[#F8FAFC] ${
            compact
              ? 'px-2.5 py-1 [[data-font-scale=xlarge]_&]:px-2.5 [[data-font-scale=xlarge]_&]:py-1.5'
              : 'px-3.5 py-2.5 [[data-font-scale=xlarge]_&]:px-3 [[data-font-scale=xlarge]_&]:py-2.5'
          }`}
        >
          <dl
            data-testid={statutoryTestId}
            className={`grid grid-cols-1 ${
              compact ? 'gap-y-0.5' : 'gap-y-1.5'
            } [[data-font-scale=xlarge]_&]:gap-y-1.5 text-[max(15px,0.95rem)] ${
              compact
                ? '[[data-font-scale=xlarge]_&]:text-[18.5px]'
                : '[[data-font-scale=xlarge]_&]:text-[18px]'
            } text-slate-900 tabular-nums`}
          >
            {(statutory.phone
              ? statutory.items
              : [
                  ...statutory.items,
                  {
                    key: 'phone' as const,
                    label: '연락처',
                    value: '비공개 (상담 요청 시 안내)',
                  },
                ]
            ).map((item) => {
              const isDialablePhone =
                item.key === 'phone' && /\d{2,4}[-.\s]?\d{3,4}[-.\s]?\d{4}/.test(item.value);
              const isNumericCode =
                item.key === 'office_reg_number' || isDialablePhone;
              const displayValue =
                item.key === 'office_address'
                  ? item.value.replace(/\s+(\d+(?:-\d+)?)$/, '\u00A0$1')
                  : item.value;
              const rowGridCols = !compact
                ? 'grid-cols-[4.5rem_minmax(0,1fr)] [[data-font-scale=xlarge]_&]:grid-cols-1 sm:[[data-font-scale=xlarge]_&]:grid-cols-[5.25rem_minmax(0,1fr)]'
                : item.key === 'office_address'
                  ? 'grid-cols-[4.5rem_minmax(0,1fr)] [[data-font-scale=xlarge]_&]:grid-cols-1 sm:[[data-font-scale=xlarge]_&]:grid-cols-[5.25rem_minmax(0,1fr)]'
                  : 'grid-cols-[4.5rem_minmax(0,1fr)] [[data-font-scale=xlarge]_&]:grid-cols-[4.3em_minmax(0,1fr)]';
              return (
                <div
                  key={item.key}
                  className={`grid ${rowGridCols} items-baseline gap-x-2.5 gap-y-0.5 break-keep min-w-0`}
                >
                  <dt className="font-bold text-[#374151] [[data-font-scale=xlarge]_&]:text-[15.5px] [[data-font-scale=xlarge]_&]:text-slate-600 break-keep whitespace-nowrap">
                    {item.label}
                  </dt>
                  <dd
                    data-testid={
                      item.key === 'office_address' ? officeAddressTestId : undefined
                    }
                    className={`min-w-0 font-semibold text-[#0F172A] [[data-font-scale=xlarge]_&]:leading-snug ${
                      isNumericCode
                        ? 'tabular-nums whitespace-nowrap [[data-font-scale=xlarge]_&]:whitespace-normal [overflow-wrap:anywhere]'
                        : 'break-keep [overflow-wrap:anywhere]'
                    }`}
                  >
                    {isDialablePhone ? (
                      <a
                        href={`tel:${item.value.replace(/[^0-9+]/g, '')}`}
                        className={`inline-flex min-h-[44px] ${
                          compact ? '-my-2.5' : '-my-1.5'
                        } items-center font-extrabold text-[max(15.5px,1.02rem)] [[data-font-scale=xlarge]_&]:text-[19px] text-[#0F172A] underline decoration-slate-400 underline-offset-4 hover:text-blue-800 tabular-nums whitespace-nowrap`}
                      >
                        {displayValue}
                      </a>
                    ) : (
                      displayValue
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      )}

      {footerSlot}
      </div>
    </div>
  );
}
