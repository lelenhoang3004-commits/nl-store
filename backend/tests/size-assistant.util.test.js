import test from "node:test";
import assert from "node:assert/strict";
import { normalizeChartFields, normalizeChartRows, normalizeMeasurements, recommendSize } from "../utils/size-assistant.util.js";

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

test("supports hybrid body and finished-garment charts with explicit variant mapping", () => {
  const fields = normalizeChartFields([
    { key: "chest", label: "Vòng ngực", group: "body", unit: "cm" },
    { key: "wristCircumference", label: "Chu vi cổ tay", group: "body", unit: "cm" },
    { key: "custom_arm_circumference", label: "Vòng bắp tay", group: "body", unit: "cm" },
    { key: "bodyLength", label: "Dài áo", group: "garment", unit: "cm" },
    { key: "caseDiameter", label: "Đường kính mặt", group: "garment", unit: "mm" }
  ]);
  const rows = normalizeChartRows([{
    size: "M", variantSize: "L",
    body: { chest: { min: 86, max: 94 }, wristCircumference: { min: 15.5, max: 16.5 }, custom_arm_circumference: { min: 26, max: 30 } },
    garment: { bodyLength: 68, caseDiameter: 40 }
  }], "body", fields);
  const profile = { gender: "unisex", measurements: { chest: 90, wristCircumference: { value: 160, unit: "mm" }, custom_arm_circumference: 28 } };
  const result = recommendSize({ chart: { gender: "unisex", measurementType: "body", fields, rows }, profile,
    variants: [{ id: 77, size: "L", color: "Navy", stock: 3, status: "active" }] });
  assert.equal(rows[0].garment.caseDiameter, 40);
  assert.equal(result.status, "recommended");
  assert.equal(result.recommendation.size, "M");
  assert.equal(result.recommendation.variantSize, "L");
  assert.deepEqual(result.recommendation.variants.map((variant) => variant.id), [77]);
});

test("accepts watch, hat and necklace measurements in mm and converts them to chart units", () => {
  const measurements = normalizeMeasurements({ wristCircumference: { value: 160, unit: "mm" }, headCircumference: { value: 560, unit: "mm" }, chainLength: 45 });
  const chart = { gender: "unisex", measurementType: "body", fields: [
    { key: "wristCircumference", label: "Chu vi cổ tay", group: "body", unit: "cm" },
    { key: "headCircumference", label: "Vòng đầu", group: "body", unit: "cm" },
    { key: "chainLength", label: "Chiều dài dây chuyền", group: "body", unit: "cm" }
  ], rows: [{ size: "40 mm", variantSize: "40mm", body: {
    wristCircumference: { min: 15.5, max: 16.5 }, headCircumference: { min: 54, max: 58 }, chainLength: { min: 40, max: 50 }
  }, garment: { caseDiameter: 40 } }] };
  const result = recommendSize({ chart, profile: { measurements }, variants: [{ id: 8, size: "40mm", stock: 2, status: "active" }] });
  assert.equal(result.status, "recommended");
  assert.equal(result.recommendation.variantSize, "40mm");
});

test("preserves unit-aware body-fit ranges on a garment-first hybrid chart", () => {
  const fields = [
    { key: "wristCircumference", label: "Chu vi cổ tay", group: "body", unit: "mm" },
    { key: "caseDiameter", label: "Đường kính mặt", group: "garment", unit: "mm" }
  ];
  const rows = normalizeChartRows([{ size: "40 mm", variantSize: "40mm", body: { wristCircumference: { min: 155, max: 165 } }, garment: { caseDiameter: 40 } }], "garment", fields);
  const result = recommendSize({ chart: { measurementType: "garment", fields, rows },
    profile: { measurements: { wristCircumference: { value: 160, unit: "mm" } } },
    variants: [{ id: 41, size: "40mm", stock: 1, status: "active" }] });
  assert.equal(result.status, "recommended");
  assert.equal(result.recommendation.variantSize, "40mm");
});

test("rejects incompatible standard measurement units instead of silently comparing them", () => {
  assert.throws(() => normalizeMeasurements({ weight: { value: 170, unit: "cm" } }));
  assert.throws(() => normalizeMeasurements({ wristCircumference: { value: 16, unit: "kg" } }));
});
