import React, { Suspense } from "react";
import { TrendsWorkspaceClient } from "./_components/TrendsWorkspaceClient";
import TrendsWorkspaceLoading from "./loading";

export const dynamic = "force-dynamic";

export default async function BrokerTrendsPage(props: {
  searchParams?: Promise<{ region?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  const initialRegion = sp?.region?.trim() || "gbd";

  return (
    <Suspense fallback={<TrendsWorkspaceLoading />}>
      <TrendsWorkspaceClient initialRegionKey={initialRegion} />
    </Suspense>
  );
}
