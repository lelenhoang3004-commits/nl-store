import test from "node:test";
import assert from "node:assert/strict";
import { normalizeChartRows, normalizeMeasurements, recommendSize } from "../utils/size-assistant.util.js";

test("matches an actual body measurement chart to an in-stock variant of the selected color", () => {
  const chart = {
    gender: "female", measurementType: "body", rows: [
      { size: "S", body: { chest: { min: 78, max: 84 }, waist: { min: 60, max: 66 } } },
      { size: "M", body: { chest: { min: 85, max: 92 }, waist: { min: 67, max: 74 } } }
    ]
  };
  const result = recommendSize({
    chart,
    profile: { gender: "female", fitPreference: "regular", measurements: { chest: 88, waist: 70 } },
    variants: [
      { id: 1, size: "M", color: "Đen", stock: 3, status: "active" },
      { id: 2, size: "M", color: "Trắng", stock: 5, status: "active" }
    ],
    color: "Đen"
  });
  assert.equal(result.status, "recommended");
  assert.equal(result.recommendation.size, "M");
  assert.deepEqual(result.recommendation.variants.map((item) => item.id), [1]);
  assert.match(result.reason, /vòng ngực, vòng eo/);
});

test("does not suggest a different size when the only matching size is unavailable", () => {
  const result = recommendSize({
    chart: { gender: "unisex", measurementType: "body", rows: [{ size: "L", body: { chest: { min: 96, max: 104 } } }] },
    profile: { gender: "unisex", measurements: { chest: 100 } },
    variants: [{ id: 5, size: "L", color: "Navy", stock: 0, status: "active" }]
  });
  assert.equal(result.status, "out_of_stock");
  assert.equal(result.recommendation, null);
  assert.match(result.reason, /không còn hàng/);
});

test("respects an in-stock profile fit preference when two size ranges both match", () => {
  const chart = { gender: "unisex", measurementType: "body", rows: [
    { size: "S", body: { chest: { min: 84, max: 96 } } },
    { size: "M", body: { chest: { min: 90, max: 102 } } }
  ] };
  const variants = [
    { id: 1, size: "S", stock: 2, status: "active" },
    { id: 2, size: "M", stock: 2, status: "active" }
  ];
  const slim = recommendSize({ chart, variants, profile: { fitPreference: "slim", measurements: { chest: 93 } } });
  const relaxed = recommendSize({ chart, variants, profile: { fitPreference: "relaxed", measurements: { chest: 93 } } });
  assert.equal(slim.recommendation.size, "S");
  assert.equal(relaxed.recommendation.size, "M");
});

test("warns when measurements fall outside every size range without inventing a recommendation", () => {
  const result = recommendSize({
    chart: { gender: "unisex", measurementType: "body", rows: [
      { size: "M", body: { chest: { min: 86, max: 94 } } },
      { size: "L", body: { chest: { min: 95, max: 104 } } }
    ] },
    profile: { measurements: { chest: 110 } },
    variants: [{ id: 1, size: "L", stock: 5, status: "active" }]
  });
  assert.equal(result.status, "no_fit");
  assert.equal(result.recommendation, null);
  assert.equal(result.fitWarnings[0].direction, "may_be_tight");
  assert.match(result.fitWarnings[0].message, /có thể chật/);
});

test("garment charts only recommend when an explicit body-fit range is configured", () => {
  const result = recommendSize({
    chart: { gender: "unisex", measurementType: "garment", rows: [{ size: "M", garment: { chest: 96 } }] },
    profile: { measurements: { chest: 90 } },
    variants: [{ id: 1, size: "M", stock: 1, status: "active" }]
  });
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.recommendation, null);
  assert.match(result.reason, /bổ sung khoảng số đo cơ thể/);
});

test("rejects invalid ranges and unrealistic profile measurements", () => {
  assert.throws(() => normalizeChartRows([{ size: "M", body: { chest: { min: 100, max: 80 } } }], "body"), /không hợp lệ/);
  assert.throws(() => normalizeMeasurements({ height: 900 }), /không hợp lệ/);
});
