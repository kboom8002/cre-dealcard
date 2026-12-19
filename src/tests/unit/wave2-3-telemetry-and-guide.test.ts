import { describe, expect, it } from "vitest";
import { sanitizeTelemetryRoute, scrubTelemetryText } from "@/lib/telemetry/pii-scrub";
import { TESTGUIDE_DEALS } from "@/lib/testguide/testguide-data";

describe("Wave 2-3: Non-PII Telemetry & Tester Guide SSOT Integrity", () => {
  it("scrubs emails, Korean phones, UUIDs, bld-* IDs, and truncates long messages", () => {
    const dirty =
      "Error for yaky99@nate.com / 010-2933-5482 on 58cfceeb-9206-4ed3-830b-9eca043ece1b and bld-fresh-123456";
    const clean = scrubTelemetryText(dirty);
    expect(clean).not.toContain("yaky99@nate.com");
    expect(clean).not.toContain("010-2933-5482");
    expect(clean).not.toContain("58cfceeb-9206-4ed3-830b-9eca043ece1b");
    expect(clean).not.toContain("bld-fresh-123456");
    expect(clean).toContain("[email]");
    expect(clean).toContain("[phone]");
    expect(clean).toContain("[id]");
    expect(clean).toContain("[bld]");
    expect(scrubTelemetryText("a".repeat(300), 200).length).toBe(200);
  });

  it("strips query params and hashes from telemetry route", () => {
    expect(sanitizeTelemetryRoute("/broker/w/dealcards?buildingId=bld-12345&tab=editor#top")).toBe(
      "/broker/w/dealcards",
    );
  });

  it("verifies primary testguide deal (#1 동교동 THE.PARK) CSV rent sum matches summary readout and contains zero synthetic 155-77", () => {
    const deal1 = TESTGUIDE_DEALS[0];
    expect(deal1.jibunAddress).not.toContain("155-77");
    expect(deal1.brokerMemoText).not.toContain("155-77");

    // Parse CSV monthly rent column (index 7)
    const lines = deal1.csvContent.split("\n").slice(1).filter(Boolean);
    const csvRentSum = lines.reduce((acc, line) => {
      const cols = line.split(",");
      return acc + Number(cols[7] || 0);
    }, 0);
    const summaryNum = Number(deal1.rentSummary.totalMonthlyRentManwon.replace(/[^0-9.]/g, ""));
    expect(csvRentSum).toBe(summaryNum);
  });
});
