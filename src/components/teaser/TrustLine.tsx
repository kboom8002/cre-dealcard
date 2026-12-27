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
  compact?: boolean;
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
  compact = false,
}: TrustLineProps) {
  return (
    <AdvisorSignatureCard
      containerTestId="public-dealcard-trustline"
      statutoryTestId="broker-statutory-disclosure"
      eyebrowLabel="담당 공인중개사 · 사무소 정보"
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
      compact={compact}
    />
  );
}

export const TrustLine = React.memo(TrustLineBase);
