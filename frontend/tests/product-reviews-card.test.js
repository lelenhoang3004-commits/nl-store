import test from "node:test";
import assert from "node:assert/strict";
import { formatRating } from "../assets/js/rating-format.js";
import { createProductCard, normalizeProductCardData } from "../customer/components/product-card/product-card.js";

test("a product with no actual ratings shows a compact default score and says there are no actual votes", () => {
  const item = normalizeProductCardData({ id: 21, name: "Review test", rating_average: null, rating_count: 0 });
  assert.equal(item.rating, null);
  assert.equal(item.ratingCount, 0);
  const card = createProductCard({ id: 21, name: "Review test", rating_average: null, rating_count: 0 });
  assert.match(card, /5 ·/);
  assert.doesNotMatch(card, /5\.00/);
  assert.doesNotMatch(card, /mặc định/);
  assert.match(card, /chưa có lượt chấm sao thực tế/);
  assert.doesNotMatch(card, /4\.80|4\.8/);
});

test("a product card shows actual aggregate values when reviews exist", () => {
  const card = createProductCard({ id: 22, name: "Reviewed item", rating_average: "4.5", rating_count: 2 });
  assert.match(card, /4\.5 · 2 lượt/);
  assert.doesNotMatch(card, /4\.50/);
  assert.match(card, /2/);
});

test("rating formatting trims trailing zeroes without reducing useful precision", () => {
  assert.equal(formatRating(4.5), "4.5");
  assert.equal(formatRating(4.55), "4.55");
  assert.equal(formatRating(5), "5");
});
