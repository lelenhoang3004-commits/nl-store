import assert from "node:assert/strict";
import test from "node:test";
import { ShippingRepository } from "../repositories/shipping.repository.js";

test("replaces structured service areas in bounded insert batches", async () => {
  const calls = [];
  const repository = new ShippingRepository({});
  const connection = { async execute(sql, params) { calls.push({ sql, params }); return [{ affectedRows: 1 }]; } };
  const areas = Array.from({ length: 751 }, (_, index) => ({
    regionLevel: "ward",
    regionCode: String(10000 + index),
    provinceCode: "79",
    regionName: `Ward ${index}`,
    provinceName: "Province"
  }));

  await repository.replaceShipperServiceAreas(45, areas, connection);

  assert.equal(calls.length, 3);
  assert.match(calls[0].sql, /^DELETE FROM shipper_service_areas/);
  assert.equal(calls[1].params.length, 500 * 6);
  assert.equal(calls[2].params.length, 251 * 6);
  assert.equal(calls[1].params[0], 45);
  assert.equal(calls[2].params.at(-1), "Province");
});

test("loads service areas for a page of shippers with one query", async () => {
  const repository = new ShippingRepository({});
  const shippers = [{ id: 10 }, { id: 20 }];
  let calls = 0;
  const executor = {
    async execute(sql, params) {
      calls += 1;
      assert.match(sql, /FROM shipper_service_areas WHERE shipper_id IN/);
      assert.deepEqual(params, [10, 20]);
      return [[{ shipper_id: 20, region_level: "province", region_code: "79", province_code: "79", region_name: "Thành phố Hồ Chí Minh", province_name: "Thành phố Hồ Chí Minh" }]];
    }
  };

  await repository.attachShipperServiceAreas(shippers, executor);

  assert.equal(calls, 1);
  assert.deepEqual(shippers[0].serviceAreas, []);
  assert.deepEqual(shippers[1].serviceAreas, [{ regionLevel: "province", regionCode: "79", provinceCode: "79", regionName: "Thành phố Hồ Chí Minh", provinceName: "Thành phố Hồ Chí Minh" }]);
});

test("filters active shippers by the order ward while including province-wide coverage", async () => {
  const calls = [];
  const repository = new ShippingRepository({ getPool: () => ({
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total: 1 }]];
      if (sql.includes("FROM shipper_service_areas WHERE shipper_id IN")) return [[]];
      return [[{ id: 321, full_name: "Shipper khu vực", email: "shipper@example.invalid", status: "active" }]];
    }
  }) });

  const result = await repository.listShippers({ page: 1, limit: 100, status: "active", wardCode: "26732", provinceCode: "79" });

  assert.equal(result.totalItems, 1);
  assert.equal(result.items[0].id, 321);
  const listQueries = calls.filter(({ sql }) => sql.startsWith("SELECT COUNT(*)") || sql.includes("FROM users u LEFT JOIN shipper_profiles sp"));
  assert.equal(listQueries.length, 2);
  for (const { sql, params } of listQueries) {
    assert.match(sql, /matched_area\.region_level = 'ward' AND matched_area\.region_code = \? AND matched_area\.province_code = \?/);
    assert.match(sql, /matched_area\.region_level = 'province' AND matched_area\.region_code = \?/);
    assert.deepEqual(params, ["26732", "79", "79"]);
    assert.match(sql, /u\.status = 'active'/);
  }
});

test("auto-assignment prioritizes the exact ward and only selects available active shippers", async () => {
  let statement = "";
  let params = [];
  const repository = new ShippingRepository({});
  const connection = {
    async execute(sql, values) {
      statement = sql;
      params = values;
      return [[{ id: 88, full_name: "Shipper khu vực", region_level: "ward", region_code: "26732", region_name: "Phường 1" }]];
    }
  };

  const shipper = await repository.findAvailableShipperForOrder({ wardCode: "26732", provinceCode: "79" }, connection);

  assert.deepEqual(shipper, { id: 88, fullName: "Shipper khu vực", regionLevel: "ward", regionCode: "26732", regionName: "Phường 1" });
  assert.deepEqual(params, ["26732", "79", "79"]);
  assert.match(statement, /u\.status = 'active'.*sp\.is_available = 1/s);
  assert.match(statement, /area\.region_level = 'ward' THEN 0 ELSE 1/);
  assert.match(statement, /LIMIT 1 FOR UPDATE$/);
});

test("customer tracking never exposes a generated ward placeholder phone number", async () => {
  const calls = [];
  const repository = new ShippingRepository({ getPool: () => ({
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("FROM shipments sh JOIN orders o")) return [[{
        shipment_id: 6, order_id: 12, shipment_status: "assigned", shipper_name: "N&L Shipper - Ward",
        shipper_phone: null, vehicle_type: "Honda Wave Alpha", vehicle_plate: "DEMO-79-A1B2C3"
      }]];
      return [[]];
    }
  }) });

  const tracking = await repository.getCustomerTracking(12, 45);

  assert.match(calls[0].sql, /CASE WHEN s\.email LIKE 'shipper-ward-%@accounts\.nlstore\.invalid' THEN NULL ELSE s\.phone END/);
  assert.equal(tracking.shipper.phone, null);
  assert.equal(tracking.shipper.vehiclePlate, "DEMO-79-A1B2C3");
});

test("legacy shipper updates that omit service areas do not erase existing coverage", async () => {
  const calls = [];
  const repository = new ShippingRepository({});
  const connection = { async execute(sql, params) { calls.push({ sql, params }); return [{ affectedRows: 1 }]; } };

  const updated = await repository.updateShipper(45, {
    fullName: "Shipper One", phone: "0900000000", status: "active", passwordHash: null,
    vehicleType: "Xe máy", vehiclePlate: null, serviceAreaProvided: false,
    serviceAreasProvided: false, serviceAreas: [], isAvailable: true
  }, connection);

  assert.equal(updated, true);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ sql }) => !sql.includes("shipper_service_areas")));
  assert.deepEqual(calls[0].params.slice(4, 7), [0, 0, 0]);
  assert.match(calls[0].sql, /auth_version = auth_version \+ IF\(\?, 1, 0\)/);
  assert.match(calls[0].sql, /refresh_token_hash = IF\(\?, NULL, refresh_token_hash\)/);
});

test("changing a shipper password increments only its auth version and revokes its refresh session", async () => {
  const calls = [];
  const repository = new ShippingRepository({});
  const connection = { async execute(sql, params) { calls.push({ sql, params }); return [{ affectedRows: 1 }]; } };

  await repository.updateShipper(45, {
    fullName: "Shipper One", phone: "0900000000", status: "active", passwordHash: "bcrypt-hash",
    vehicleType: "Xe máy", vehiclePlate: "65A-123.45", serviceAreaProvided: false,
    serviceAreasProvided: false, serviceAreas: [], isAvailable: true
  }, connection);

  assert.match(calls[0].sql, /password_hash = COALESCE\(\?, password_hash\)/);
  assert.match(calls[0].sql, /auth_version = auth_version \+ IF\(\?, 1, 0\)/);
  assert.match(calls[0].sql, /refresh_token_hash = IF\(\?, NULL, refresh_token_hash\)/);
  assert.match(calls[0].sql, /refresh_token_expires_at = IF\(\?, NULL, refresh_token_expires_at\)/);
  assert.deepEqual(calls[0].params.slice(4, 7), [1, 1, 1]);
});
