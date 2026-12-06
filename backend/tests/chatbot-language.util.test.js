import test from "node:test";
import assert from "node:assert/strict";
import { detectProductGroups, extractShoppingContext, parseBodyMeasurements } from "../utils/chatbot-language.util.js";

test("understands accented and unaccented Vietnamese clothing aliases as separate product groups", () => {
  const accented = detectProductGroups("Tôi muốn mua áo thun, quần jeans và đồng hồ").map((group) => group.key);
  const unaccented = detectProductGroups("toi muon mua ao phong, quan bo va watch").map((group) => group.key);
  assert.deepEqual(accented, ["tshirt", "jeans", "watch"]);
  assert.deepEqual(unaccented, ["tshirt", "jeans", "watch"]);
});

test("normalizes supported height formats and weight locally", () => {
  for (const height of ["cao 1m61", "cao 1m 61", "cao 161cm", "cao 1.61m", "161cm"]) {
    assert.deepEqual(parseBodyMeasurements(`Tôi ${height}, nặng 49kg`), { height: 161, weight: 49 });
  }
  assert.deepEqual(parseBodyMeasurements("toi cao 161cm nang 49kg"), { height: 161, weight: 49 });
});

test("parses and normalizes wrist, hat and necklace sizing measurements locally", () => {
  assert.deepEqual(parseBodyMeasurements("Chu vi cổ tay 160mm, vòng đầu 56cm, dây chuyền dài 45cm"), {
    height: null, weight: null, wristCircumference: { value: 160, unit: "mm" }, headCircumference: 56, chainLength: 45
  });
});

test("carries product groups and previous product cards into follow-up requests", () => {
  const history = [
    { role: "user", text: "Tìm áo thun, quần jeans và đồng hồ cho nam" },
    { role: "assistant", text: "Đã tìm thấy sản phẩm", productIds: [11, 12, 13], productPrices: [120000, 299000, 599000] }
  ];
  const cheaper = extractShoppingContext("Có sản phẩm nào rẻ hơn không?", history);
  assert.deepEqual(cheaper.groups.map((group) => group.key), ["tshirt", "jeans", "watch"]);
  assert.equal(cheaper.priceMax, 119999);
  assert.equal(cheaper.gender, "male");

  const tryOn = extractShoppingContext("Thử phối tất cả món vừa đề xuất", history);
  assert.deepEqual(tryOn.previousProductIds, [11, 12, 13]);
  assert.equal(tryOn.outfitRequest, true);
});

test("a follow-up color change uses the newly requested category", () => {
  const context = extractShoppingContext("Đổi sang áo màu trắng", [
    { role: "user", text: "Tôi muốn mua áo thun, quần jeans và đồng hồ" }
  ]);
  assert.deepEqual(context.groups.map((group) => group.key), ["top"]);
  assert.equal(context.color, "trang");
});
