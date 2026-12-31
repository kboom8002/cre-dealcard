import { describe, expect, it } from "vitest";
import {
  buildCustomClientIdentityKey,
  buildDefaultThreadDraft,
  buildInboxQueryParams,
  cancelApprovalGrace,
  filterThreadsByEditionContext,
  matchesThreadQueryAlias,
  startApprovalGrace,
  tickApprovalGrace,
} from "@/app/(broker)/broker/w/inbox/_lib/inbox-state-and-filter-helpers";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";

describe("inbox-state-and-filter-helpers (pure extraction)", () => {
  it("drives the 10-second approval grace state machine cleanly", () => {
    const g0 = startApprovalGrace("t-1");
    expect(g0).toEqual({ threadId: "t-1", secondsLeft: 10 });
    expect(tickApprovalGrace(g0, "t-1")).toEqual({ threadId: "t-1", secondsLeft: 9 });
    expect(tickApprovalGrace(g0, "other")).toEqual(g0);
    expect(cancelApprovalGrace()).toBeNull();
  });

  it("normalizes client identity keys and matches thread query aliases", () => {
    expect(
      buildCustomClientIdentityKey({
        id: "cli-99",
        clientName: " 김철수 ",
        clientPhone: "010-1234-5678",
      }),
    ).toBe("김철수::p:01012345678");
    const thread = {
      id: "custom_abc",
      crmClientId: "abc",
      events: [],
    } as unknown as InboxThreadItem;
    expect(matchesThreadQueryAlias(thread, "cli-abc")).toBe(true);
    expect(matchesThreadQueryAlias(thread, "xyz")).toBe(false);
  });

  it("builds query params and edition-filtered threads without mutation", () => {
    const qs = buildInboxQueryParams({
      filter: "views",
      buildingId: "b-1",
      buildingLabel: "청림",
      intent: "inquiries",
      hotOnly: true,
    });
    expect(qs.get("filter")).toBe("viewing");
    expect(qs.get("hot")).toBe("1");
    expect(qs.get("intent")).toBe("inquiries");

    const threads = [
      {
        id: "1",
        events: [{ sourceEventType: "magazine_view", editionId: "ed-1", description: "주간" }],
      },
      { id: "2", events: [] },
    ] as unknown as InboxThreadItem[];
    expect(filterThreadsByEditionContext(threads, { id: "ed-1" }).map((t) => t.id)).toEqual(["1"]);
  });

  it("builds safe default draft for anonymous viewers", () => {
    const draft = buildDefaultThreadDraft({
      id: "v1",
      clientName: "익명 열람객",
      buildingId: "",
      buildingTitle: "마포구 매물",
      clientEmail: "",
      events: [],
    } as unknown as InboxThreadItem);
    expect(draft.kakaoBrief.startsWith("고객님,")).toBe(true);
    expect(draft.outboundAssetKind).toBe("magazine");
  });
});
