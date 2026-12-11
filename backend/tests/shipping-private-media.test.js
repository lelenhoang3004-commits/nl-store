import assert from "node:assert/strict";
import test from "node:test";
import { ShippingService } from "../services/shipping.service.js";

test("failed shipment proof persistence deletes only the newly uploaded private object", async () => {
  const deleted = [];
  const repository = {
    getShipperShipment: async () => ({ status: "in_transit", shipper_id: 17 })
  };
  const uploadService = {
    createShippingMediaPayload: async () => ({
      url: "private-media://private/shipping/17/11111111-1111-4111-8111-111111111111.webp",
      objectKey: "private/shipping/17/11111111-1111-4111-8111-111111111111.webp"
    }),
    deletePrivateMedia: async (key, category) => { deleted.push({ key, category }); }
  };
  const service = new ShippingService(repository, {}, {}, {}, async () => { throw new Error("simulated transaction rollback"); }, uploadService);

  await assert.rejects(service.uploadProof(3, { buffer: Buffer.from("synthetic") }, { id: 17 }), /simulated transaction rollback/);
  assert.deepEqual(deleted, [{
    key: "private/shipping/17/11111111-1111-4111-8111-111111111111.webp",
    category: "shipping"
  }]);
});

test("an unassigned shipper cannot upload delivery proof or cause a private object write", async () => {
  let uploadCalled = false;
  const repository = { getShipperShipment: async () => null };
  const uploadService = {
    createShippingMediaPayload: async () => { uploadCalled = true; throw new Error("must not upload"); }
  };
  const service = new ShippingService(repository, {}, {}, {}, async () => {}, uploadService);

  await assert.rejects(
    service.uploadProof(3, { buffer: Buffer.from("synthetic") }, { id: 18, role: "SHIPPER" }),
    (error) => error.code === "SHIPMENT_NOT_FOUND"
  );
  assert.equal(uploadCalled, false);
});
