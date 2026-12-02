import test from "node:test";
import assert from "node:assert/strict";
import { CustomerAddressService, normalizeAddressInput } from "../services/customer-address.service.js";
import { AuthService } from "../services/auth.service.js";

const completeAddress = {
  recipientName: "Nguyen Van A",
  phone: "0901234567",
  email: "customer@example.test",
  label: "home",
  detailAddress: "12 Nguyen Hue",
  provinceCode: "79",
  provinceName: "Ho Chi Minh",
  wardCode: "26734",
  wardName: "Ben Nghe",
  country: "Vietnam"
};

test("address normalization requires complete recipient and locality details", () => {
  assert.equal(normalizeAddressInput(completeAddress).provinceCode, "79");
  assert.throws(() => normalizeAddressInput({ ...completeAddress, wardCode: "" }), (error) => error.code === "CUSTOMER_ADDRESS_INCOMPLETE");
  assert.throws(() => normalizeAddressInput({ ...completeAddress, label: "warehouse" }), (error) => error.code === "CUSTOMER_ADDRESS_LABEL_INVALID");
  assert.throws(() => normalizeAddressInput({ ...completeAddress, email: "not-an-email" }), (error) => error.code === "CUSTOMER_ADDRESS_EMAIL_INVALID");
});

test("registration saves a default address only when its complete address is valid", async () => {
  const saved = [];
  const service = new CustomerAddressService({
    async ensureDefaultForUser(userId, address) { saved.push({ userId, address }); return address; }
  });
  const user = { id: 41, fullName: "Nguyen Van A", phone: "0901234567", email: "customer@example.test" };

  await service.ensureDefaultFromRegistration(user, completeAddress);
  await service.ensureDefaultFromRegistration(user, { ...completeAddress, wardCode: "" });

  assert.equal(saved.length, 1);
  assert.equal(saved[0].userId, 41);
  assert.equal(saved[0].address.isDefault, true);
  assert.equal(saved[0].address.recipientName, user.fullName);
  assert.equal(saved[0].address.email, user.email);
});

test("account registration asks the address book to save the complete signup address", async () => {
  let savedAddress = null;
  const user = { id: 63, fullName: "Nguyen Van C", phone: "0901234567", email: "customer@example.test" };
  const service = new AuthService(
    { async findByEmail() { return null; } },
    { async createUser(payload) { assert.equal(payload.address.provinceCode, "79"); return user; } },
    { async notifyAdmin() {} },
    async () => {},
    { async ensureDefaultFromRegistration(registeredUser, shippingAddress) { savedAddress = { registeredUser, shippingAddress }; } }
  );

  await service.register({
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    address: completeAddress.detailAddress,
    shippingAddress: completeAddress,
    password: "Password-123!"
  });

  assert.equal(savedAddress.registeredUser.id, user.id);
  assert.equal(savedAddress.shippingAddress.provinceCode, completeAddress.provinceCode);
});

test("a successful checkout can seed the default with the order address snapshot", async () => {
  const saved = [];
  const service = new CustomerAddressService({
    async ensureDefaultForUser(userId, address) { saved.push({ userId, address }); return address; }
  });

  await service.ensureDefaultFromCheckout(52, {
    customerName: "Nguyen Van B",
    customerEmail: "buyer@example.test",
    customerPhone: "0912345678",
    shippingAddress: {
      receiver_name: "Nguyen Van B",
      receiver_phone: "0912345678",
      email: "buyer@example.test",
      detail_address: "24 Le Loi",
      province_code: "79",
      province_name: "Ho Chi Minh",
      ward_code: "26734",
      ward_name: "Ben Nghe",
      country: "Vietnam"
    }
  });
  await service.ensureDefaultFromCheckout(52, {
    customerName: "Nguyen Van B",
    customerEmail: "buyer@example.test",
    customerPhone: "0912345678",
    shippingAddress: { detail_address: "Only a free-form street" }
  });

  assert.equal(saved.length, 1);
  assert.equal(saved[0].userId, 52);
  assert.equal(saved[0].address.isDefault, true);
  assert.equal(saved[0].address.provinceCode, "79");
  assert.equal(saved[0].address.email, "buyer@example.test");
});

test("address operations always pass the authenticated account id to storage", async () => {
  const calls = [];
  const service = new CustomerAddressService({
    async listByUserId(userId) { calls.push(["list", userId]); return []; },
    async createForUser(userId, address) { calls.push(["create", userId, address]); return address; },
    async updateForUser(userId, id, address) { calls.push(["update", userId, id, address]); return address; },
    async setDefaultForUser(userId, id) { calls.push(["default", userId, id]); return { id }; },
    async deleteForUser(userId, id) { calls.push(["delete", userId, id]); return { id, deleted: true }; }
  });

  await service.list(8);
  await service.create(8, completeAddress);
  await service.update(8, 17, completeAddress);
  await service.setDefault(8, 17);
  await service.delete(8, 17);

  assert.deepEqual(calls.map(([action, userId]) => [action, userId]), [
    ["list", 8], ["create", 8], ["update", 8], ["default", 8], ["delete", 8]
  ]);
});
