import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "3대 프론티어 위원회 공진화 보드 | 크리딜 QA",
  description:
    "Claude · ChatGPT · Gemini 웹앱 교차 비평 합의, Hybrid P-Score 트리아지 및 $0 면역 증류 관제 보드입니다.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function QaCouncilLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
