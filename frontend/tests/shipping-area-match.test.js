import test from "node:test";
import assert from "node:assert/strict";
import { rankShippersByArea } from "../admin/shipping/shipping-area-match.js";

test("ranks a shipper whose district matches the order even when accents differ", () => {
  const ranked = rankShippersByArea([
    { id: 1, fullName: "Other", serviceArea: "Thủ Đức" },
    { id: 2, fullName: "Match", serviceArea: "Quận Go Vap" }
  ], { districtName: "Gò Vấp", provinceName: "Thành phố Hồ Chí Minh" });

  assert.equal(ranked[0].shipper.id, 2);
  assert.equal(ranked[0].matchedLocation, "Gò Vấp");
});

test("prefers a ward match over a district or province match", () => {
  const ranked = rankShippersByArea([
    { id: 1, serviceArea: "Thành phố Hồ Chí Minh" },
    { id: 2, serviceArea: "Gò Vấp" },
    { id: 3, serviceArea: "Phường 10" }
  ], { wardName: "Phường 10", districtName: "Gò Vấp", provinceName: "Thành phố Hồ Chí Minh" });

  assert.deepEqual(ranked.map((item) => item.shipper.id), [3, 2, 1]);
});

test("matches one region from a comma-separated shipper service area", () => {
  const ranked = rankShippersByArea([
    { id: 1, serviceArea: "Tân Bình; Gò Vấp; Bình Thạnh" }
  ], { district_name: "Gò Vấp" });

  assert.ok(ranked[0].score > 0);
  assert.equal(ranked[0].matchedArea, "Gò Vấp");
});

test("handles uppercase Vietnamese characters and common Ho Chi Minh City abbreviations", () => {
  const ranked = rankShippersByArea([
    { id: 1, serviceArea: "Đông Anh" },
    { id: 2, serviceArea: "TP.HCM" }
  ], { districtName: "đông anh", provinceName: "Thành phố Hồ Chí Minh" });

  assert.deepEqual(ranked.map((item) => item.shipper.id), [1, 2]);
  assert.ok(ranked.every((item) => item.score > 0));
});

test("does not confuse different numeric districts and wards", () => {
  const ranked = rankShippersByArea([
    { id: 1, serviceArea: "Quận 10" },
    { id: 2, serviceArea: "Phường 10" }
  ], { wardName: "Phường 10", districtName: "Quận 1" });

  assert.equal(ranked.find((item) => item.shipper.id === 1).score, 0);
  assert.equal(ranked[0].shipper.id, 2);
});

test("matches structured ward coverage by its official code and does not broaden it to another ward", () => {
  const ranked = rankShippersByArea([
    { id: 1, serviceArea: "Hồ Chí Minh", serviceAreas: [{ regionLevel: "ward", regionCode: "26732", provinceCode: "79", regionName: "Phường 1", provinceName: "Thành phố Hồ Chí Minh" }] },
    { id: 2, serviceAreas: [{ regionLevel: "ward", regionCode: "26733", provinceCode: "79", regionName: "Phường 2", provinceName: "Thành phố Hồ Chí Minh" }] }
  ], { provinceCode: "79", wardCode: "26732", provinceName: "Thành phố Hồ Chí Minh", wardName: "Phường 1" });

  assert.equal(ranked[0].shipper.id, 1);
  assert.equal(ranked[0].score, 420);
  assert.equal(ranked[1].score, 0);
});

test("matches a province-wide coverage using the province code", () => {
  const ranked = rankShippersByArea([
    { id: 1, serviceAreas: [{ regionLevel: "province", regionCode: "79", provinceCode: "79", regionName: "Thành phố Hồ Chí Minh", provinceName: "Thành phố Hồ Chí Minh" }] }
  ], { provinceCode: "79", wardCode: "26732", provinceName: "Thành phố Hồ Chí Minh", wardName: "Phường 1" });

  assert.equal(ranked[0].score, 220);
  assert.match(ranked[0].matchedArea, /toàn tỉnh\/thành/);
});

test("uses saved region names for legacy orders that do not contain administrative codes", () => {
  const ranked = rankShippersByArea([
    { id: 1, serviceAreas: [{ regionLevel: "ward", regionCode: "26732", provinceCode: "79", regionName: "Phường 1", provinceName: "Thành phố Hồ Chí Minh" }] }
  ], { wardName: "Phường 1", provinceName: "Thành phố Hồ Chí Minh" });

  assert.ok(ranked[0].score > 0);
  assert.equal(ranked[0].matchedLocation, "Phường 1");
});
