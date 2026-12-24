import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { BrokerHomeInstantShell } from "./_components/BrokerHomeInstantShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "중개사 홈 | 크리딜" },
  description: "중개인 전용 4대 업무 허브 — 딜카드, 기본 IM, 뉴스레터, 고객 소통함을 한눈에.",
};

function buildHomeShellData(
  userId: string,
  profile?: { displayName?: string; role?: string },
): AggregatedBrokerHomeData {
  return {
    userId,
    profile: {
      displayName: profile?.displayName || "중개사",
      photoUrl: null,
      role: profile?.role || "broker",
    },
    resumeItem: null,
    health: {
      dealsOk: true,
      imOk: true,
      magazineOk: true,
      inboxOk: true,
      fetchedAt: new Date().toISOString(),
    },
    doors: {
      magazine: {
        id: "magazine",
        title: "부동산뉴스",
        subtitle: "매일·매주·매달 고객에게 보낼 뉴스를 써요",
        href: "/broker/w/newsletter",
        icon: "📰",
        badge: { count: 0, label: "", href: "/broker/w/newsletter?tab=list" },
        shortcutNumber: 1,
      },
      dealcards: {
        id: "dealcards",
        title: "딜카드",
        subtitle: "매물을 적고, 주소를 가린 카드로 보내요",
        href: "/broker/w/dealcards",
        icon: "📄",
        badge: { count: 0, label: "", href: "/broker/w/dealcards" },
        shortcutNumber: 2,
      },
      im: {
        id: "im",
        title: "제안서(IM)",
        subtitle: "임대료와 수익률을 담은 제안서를 만들어요",
        href: "/broker/w/im",
        icon: "📊",
        badge: { count: 0, label: "", href: "/broker/w/im" },
        shortcutNumber: 3,
      },
      inbox: {
        id: "inbox",
        title: "고객 소통",
        subtitle: "누가 자료를 봤는지, 요청이 왔는지 확인해요",
        href: "/broker/w/inbox",
        icon: "💬",
        badge: { count: 0, label: "", href: "/broker/w/inbox" },
        shortcutNumber: 4,
      },
    },
  };
}

/**
 * Broker Home 4-Door Hub (WP-P2-04 & WP-P2-05 & v3 p.2 Instant Shell)
 * 서버에서 텍스트·메뉴 골격만 즉시 반환(<300ms)하고,
 * 집계 숫자·최근 작업은 sessionStorage SWR(0ms) + /api/broker/home-summary 비동기로 후속 주입.
 */
export default async function BrokerPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?redirectTo=%2Fbroker");
  }

  const shellData = buildHomeShellData(user.id);

  return (
    <main className="min-h-screen bg-[#E9EEF5] text-[#0F172A] py-4 sm:py-6">
      <BrokerHomeInstantShell shellData={shellData} />
    </main>
  );
}
