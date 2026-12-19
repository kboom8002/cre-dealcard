import React from "react";
import { BrokerSeniorLayout } from "@/components/layout/BrokerSeniorLayout";
import { ClientTelemetryProbe } from "@/components/telemetry/ClientTelemetryProbe";

export default function BrokerGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <BrokerSeniorLayout>
      <ClientTelemetryProbe />
      {children}
    </BrokerSeniorLayout>
  );
}
