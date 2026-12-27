import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { absolute: "제안서(IM) | 크리딜" },
  description: "사진·임대 현황 입력으로 모바일 웹 제안서와 발표자료를 생성합니다.",
};

export default function ImWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
