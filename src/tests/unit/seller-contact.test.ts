import { describe, expect, it } from "vitest";
import { extractSellerContactFromMemo, readSellerContactFromBody } from "@/lib/deal-card/seller-contact";

describe("extractSellerContactFromMemo", () => {
  it("소유주 호칭과 전화번호를 추출하고 하이픈 형식으로 정규화한다", () => {
    expect(extractSellerContactFromMemo("역삼동 823-24 매도인 박사장 010-0000-0101 급매", [])).toEqual({
      label: "박사장",
      phone: "010-0000-0101",
    });
    expect(extractSellerContactFromMemo("건물주 01000000101", [])).toEqual({
      label: "건물주",
      phone: "010-0000-0101",
    });
    expect(extractSellerContactFromMemo("연락 010 9999 8888", [])).toEqual({
      label: "소유주",
      phone: "010-9999-8888",
    });
  });

  it("중개사 본인 번호만 있는 메모에서는 null을 반환한다", () => {
    expect(
      extractSellerContactFromMemo("담당 중개사 010-1234-5678 / 사무실 02-555-9100", [
        "01012345678",
        "02-555-9100",
      ]),
    ).toBeNull();
  });

  it("카나리 토큰이 포함된 줄의 전화번호는 제외하고 다음 정상 줄만 추출한다", () => {
    const memo = [
      "비공개 메모 TEST-PRIVATE-999 010-1111-2222",
      "QA-CANARY-1 010-3333-4444",
      "소유주 김대표 010-5555-6666",
    ].join("\n");
    expect(extractSellerContactFromMemo(memo, [])).toEqual({
      label: "김대표",
      phone: "010-5555-6666",
    });
  });

  it("readSellerContactFromBody는 유효한 sellerContact만 반환한다", () => {
    expect(readSellerContactFromBody({ sellerContact: { label: "박사장", phone: "01000000101" } })).toEqual({
      label: "박사장",
      phone: "010-0000-0101",
    });
    expect(readSellerContactFromBody({ sellerContact: { label: "박사장", phone: "" } })).toBeNull();
    expect(readSellerContactFromBody({})).toBeNull();
  });
});
