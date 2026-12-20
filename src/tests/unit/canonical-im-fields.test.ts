import { describe, expect, it } from "vitest";
import {
  extractCanonicalImFields,
  pickCanonicalCoverPhoto,
  resolveCanonicalCoords,
  resolveCanonicalPhotos,
  resolveCanonicalPnuAndParcels,
  resolveCanonicalRentRoll,
} from "@/lib/im-lite/canonical-im-fields";

describe("canonical-im-fields SSOT normalizer (Rule 101)", () => {
  it("resolves Korean WGS84 coords from nested ssot_summary, body, layers, or flat fields while rejecting 0/0", () => {
    expect(resolveCanonicalCoords({ lat: 0, lng: 0 }, { ssot_summary: { coordinates: { lat: 37.55597, lng: 126.93033 } } })).toEqual({
      lat: 37.55597,
      lng: 126.93033,
    });
    expect(resolveCanonicalCoords({ layers: { asset_identity: { coordinates: { lat: 37.3079, lng: 127.1103 } } } })).toEqual({
      lat: 37.3079,
      lng: 127.1103,
    });
    expect(resolveCanonicalCoords({ lat: 10, lng: 10 })).toBeUndefined();
  });

  it("extracts 19-digit pnu, deduplicated pnus, and parcels across heterogeneous shapes", () => {
    const res = resolveCanonicalPnuAndParcels(
      { pnu: "11440-12100-10189-0006" },
      { parcels: [{ pnu: "1144012100101890006" }, { pnu: "1144012100101890007" }] }
    );
    expect(res.pnu).toBe("1144012100101890006");
    expect(res.pnus).toEqual(["1144012100101890006", "1144012100101890007"]);
    expect(res.parcels).toHaveLength(2);
  });

  it("preserves explicit cover selection and strips raw upload filename captions", () => {
    const photos = resolveCanonicalPhotos({
      photos_v2: [
        { url: "https://example.com/a.jpg", caption: "다운로드", category: "exterior" },
        { url: "https://example.com/b.jpg", caption: "전면 외관(대표)", category: "exterior", isHero: true },
        { url: "blob:http://localhost/should-drop", caption: "임시" },
        { url: "https://example.com/c.jpg", caption: "IMG_9115.jpeg", excluded: true },
      ],
    });
    expect(photos).toHaveLength(2);
    expect(photos?.[0].caption).toBeUndefined();
    expect(photos?.[1].caption).toBe("전면 외관(대표)");
    expect(pickCanonicalCoverPhoto(photos)?.url).toBe("https://example.com/b.jpg");
  });

  it("preserves all 6 rent-roll statuses, snake_case amounts, rentFreeMonths, parentContractId, and missing input states", () => {
    const rows = resolveCanonicalRentRoll([
      {
        floor_leases: [
          {
            id: "r1",
            floor: "B1",
            unit_label: "B101호",
            tenant_name: "그랑핸드(B1-B2 통합)",
            tenant_type: "휴게음식점",
            deposit_manwon: 11000,
            rent_manwon: 772,
            mgmt_fee_manwon: 50,
            rent_free_months: 2,
            status: "occupied",
          },
          {
            id: "r2",
            floor: "B2",
            unit_label: "B201호",
            tenant_name: "그랑핸드",
            parent_contract_id: "r1",
            status: "merged_contract",
          },
          {
            id: "r3",
            floor: "2F",
            status: "unconfirmed",
          },
          {
            id: "r4",
            floor: "3F",
            lease_state: "무상임대",
          },
          {
            id: "r5",
            floor: "4F",
            status: "occupied",
          },
        ],
      },
    ]);

    expect(rows).toHaveLength(5);
    expect(rows?.[0].depositManwon).toBe(11000);
    expect(rows?.[0].monthlyRentManwon).toBe(772);
    expect(rows?.[0].maintenanceManwon).toBe(50);
    expect(rows?.[0].rentFreeMonths).toBe(2);
    expect(rows?.[1].status).toBe("merged_contract");
    expect(rows?.[1].parentContractId).toBe("r1");
    expect(rows?.[2].status).toBe("unconfirmed");
    expect(rows?.[3].status).toBe("free");
    expect(rows?.[4].status).toBe("occupied");
    expect(rows?.[4].depositInputState).toBe("missing");
    expect(rows?.[4].monthlyRentInputState).toBe("missing");
  });

  it("extractCanonicalImFields returns unified 5-field projection in one call", () => {
    const out = extractCanonicalImFields({
      body: {
        ssot_summary: { pnu: "4146311800113230002", coordinates: { lat: 37.3079, lng: 127.1103 } },
        photos_v2: [{ url: "https://example.com/1.jpg", caption: "웰빙프라자 전면 외관", isCover: true }],
        rent_roll: [{ floor: "1F", deposit_manwon: 5000, rent_manwon: 350, status: "occupied" }],
      },
    });
    expect(out.lat).toBe(37.3079);
    expect(out.lng).toBe(127.1103);
    expect(out.pnu).toBe("4146311800113230002");
    expect(out.coverPhoto?.url).toBe("https://example.com/1.jpg");
    expect(out.rentRoll?.[0].monthlyRentManwon).toBe(350);
  });
});
