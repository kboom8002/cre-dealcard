import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getAggregatedBrokerHomeData,
  type AggregatedBrokerHomeData,
} from "@/domain/broker/home-aggregated";
import { BrokerHome4Doors } from "./_components/BrokerHome4Doors";

export const metadata: Metadata = {
  title: { absolute: "중개사 홈 | 크리딜" },
  description: "중개인 전용 4대 업무 허브 — 딜카드, 기본 IM, 뉴스레터, 고객 소통함을 한눈에.",
};

function buildHomeErrorFallback(userId: string): AggregatedBrokerHomeData {
  return {
    userId,
    profile: { displayName: "중개사", photoUrl: null, role: "broker" },
    resumeItem: null,
    health: {
      dealsOk: false,
      imOk: false,
      magazineOk: false,
      inboxOk: false,
      fetchedAt: new Date().toISOString(),
    },
    doors: {
      magazine: {
        id: "magazine",
        title: "부동산뉴스",
        subtitle: "일간·주간·월간 부동산뉴스",
        href: "/broker/w/newsletter",
        icon: "📰",
        badge: { count: 0, label: "확인 불가", href: "/broker/w/newsletter?tab=list", isError: true },
        shortcutNumber: 1,
      },
      dealcards: {
        id: "dealcards",
        title: "딜카드",
        subtitle: "매물 메모 보관 · 카톡 블라인드 카드",
        href: "/broker/w/dealcards",
        icon: "📄",
        badge: { count: 0, label: "확인 불가", href: "/broker/w/dealcards", isError: true },
        shortcutNumber: 2,
      },
      im: {
        id: "im",
        title: "제안서(IM)",
        subtitle: "임대료·수익률 포함 제안서(PDF·PPTX)",
        href: "/broker/w/im",
        icon: "📊",
        badge: { count: 0, label: "확인 불가", href: "/broker/w/im", isError: true },
        shortcutNumber: 3,
      },
      inbox: {
        id: "inbox",
        title: "고객 소통",
        subtitle: "내 자료 본 고객 · 자료 요청",
        href: "/broker/w/inbox",
        icon: "💬",
        badge: { count: 0, label: "확인 불가", href: "/broker/w/inbox", isError: true },
        shortcutNumber: 4,
      },
    },
  };
}

/**
 * Broker Home 4-Door Hub (WP-P2-04 & WP-P2-05 & WP-P2-08)
 */
export default async function BrokerPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?redirectTo=%2Fbroker");
  }

  let homeData: AggregatedBrokerHomeData;
  let fetchError: string | null = null;
  try {
    homeData = await getAggregatedBrokerHomeData(supabase, user.id);
  } catch {
    homeData = buildHomeErrorFallback(user.id);
    fetchError = "홈 데이터를 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.";
  }

  return (
    <main className="min-h-[calc(100vh-56px)] bg-transparent text-[#1D1D1F] py-1 sm:py-3">
      <BrokerHome4Doors data={homeData} fetchError={fetchError} />
    </main>
  );
}
