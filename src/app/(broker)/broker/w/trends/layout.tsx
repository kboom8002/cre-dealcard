import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { absolute: "시장동향 | 크리딜" },
  description: "권역별 공공 실거래·금리·임대 동향을 검증하고 각 업무에 연결합니다.",
};

export default function TrendsWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
