import React from 'react';
import { AdvisorSignatureCard } from '@/components/legal/AdvisorSignatureCard';

export interface TrustLineProps {
  brokerName: string;
  brokerPhone?: string | null;
  brokerSlug?: string | null;
  brokerAvatarUrl?: string | null;
  specialty?: string | null;
  officeName?: string | null;
  officeAddress?: string | null;
  officeRegNumber?: string | null;
  representativeName?: string | null;
  responseGuaranteeHours?: number | null;
  closedDeals?: number | null;
  isLicensed?: boolean;
}

function TrustLineBase({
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
}: TrustLineProps) {
  return (
    <AdvisorSignatureCard
      containerTestId="public-dealcard-trustline"
      statutoryTestId="broker-statutory-disclosure"
      eyebrowLabel="중개사무소 법정 표시사항 · 전담 자문"
      brokerName={brokerName}
      brokerPhone={brokerPhone}
      brokerAvatarUrl={brokerAvatarUrl}
      specialty={specialty}
      officeName={officeName}
      officeAddress={officeAddress}
      officeRegNumber={officeRegNumber}
      representativeName={representativeName}
      responseGuaranteeHours={responseGuaranteeHours}
      closedDeals={closedDeals}
      isLicensed={isLicensed}
    />
  );
}

export const TrustLine = React.memo(TrustLineBase);
