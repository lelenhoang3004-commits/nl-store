import { CustomerAddressRepository } from "../repositories/customer-address.repository.js";
import { AppError } from "../utils/app-error.util.js";

const ADDRESS_LABELS = new Set(["home", "office", "other"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export class CustomerAddressService {
  constructor(repository = new CustomerAddressRepository()) {
    this.repository = repository;
  }

  async list(userId) {
    return { addresses: await this.repository.listByUserId(userId) };
  }

  async create(userId, payload) {
    return { address: await this.repository.createForUser(userId, normalizeAddressInput(payload)) };
  }

  async update(userId, addressId, payload) {
    return { address: await this.repository.updateForUser(userId, addressId, normalizeAddressInput(payload)) };
  }

  async setDefault(userId, addressId) {
    return { address: await this.repository.setDefaultForUser(userId, addressId) };
  }

  async delete(userId, addressId) {
    return this.repository.deleteForUser(userId, addressId);
  }

  async ensureDefaultFromRegistration(user, shippingAddress) {
    const address = normalizeAddressInput({
      ...shippingAddress,
      recipientName: user.fullName,
      phone: user.phone,
      email: user.email,
      label: "home",
      isDefault: true
    }, { strict: false });
    if (!address) return null;
    return this.repository.ensureDefaultForUser(user.id, address);
  }

  async ensureDefaultFromCheckout(userId, payload) {
    const shippingAddress = payload.shippingAddress || {};
    const address = normalizeAddressInput({
      recipientName: shippingAddress.receiver_name || shippingAddress.recipientName || payload.customerName,
      phone: shippingAddress.receiver_phone || shippingAddress.phone || payload.customerPhone,
      email: shippingAddress.email || payload.customerEmail,
      label: "home",
      detailAddress: shippingAddress.detail_address || shippingAddress.detailAddress || shippingAddress.line1,
      provinceCode: shippingAddress.province_code || shippingAddress.provinceCode,
      provinceName: shippingAddress.province_name || shippingAddress.provinceName || shippingAddress.province,
      wardCode: shippingAddress.ward_code || shippingAddress.wardCode,
      wardName: shippingAddress.ward_name || shippingAddress.wardName || shippingAddress.ward,
      country: shippingAddress.country || "Vietnam",
      isDefault: true
    }, { strict: false });
    if (!address) return null;
    return this.repository.ensureDefaultForUser(userId, address);
  }
}

export function normalizeAddressInput(payload = {}, { strict = true } = {}) {
  const normalized = {
    recipientName: clean(payload.recipientName || payload.receiverName || payload.receiver_name),
    phone: clean(payload.phone || payload.receiverPhone || payload.receiver_phone).replace(/[\s().-]/g, ""),
    email: clean(payload.email).toLowerCase(),
    label: clean(payload.label || payload.type || "home").toLowerCase(),
    detailAddress: clean(payload.detailAddress || payload.detail_address || payload.line1),
    provinceCode: clean(payload.provinceCode || payload.province_code),
    provinceName: clean(payload.provinceName || payload.province_name || payload.province),
    wardCode: clean(payload.wardCode || payload.ward_code),
    wardName: clean(payload.wardName || payload.ward_name || payload.ward),
    country: clean(payload.country) || "Vietnam",
    isDefault: payload.isDefault === undefined && payload.is_default === undefined
      ? undefined
      : Boolean(payload.isDefault ?? payload.is_default)
  };

  if (!isCompleteAddress(normalized)) {
    if (!strict) return null;
    throw new AppError("Complete shipping details are required.", 422, "CUSTOMER_ADDRESS_INCOMPLETE");
  }
  if (!ADDRESS_LABELS.has(normalized.label)) {
    throw new AppError("Address type must be home, office, or other.", 422, "CUSTOMER_ADDRESS_LABEL_INVALID");
  }
  if (!EMAIL_PATTERN.test(normalized.email)) {
    if (!strict) return null;
    throw new AppError("A valid email address is required.", 422, "CUSTOMER_ADDRESS_EMAIL_INVALID");
  }
  if (!/^(0\d{9,10}|\+84[35789]\d{8})$/.test(normalized.phone)) {
    if (!strict) return null;
    throw new AppError("A valid Vietnamese phone number is required.", 422, "CUSTOMER_ADDRESS_PHONE_INVALID");
  }
  return normalized;
}

export function isCompleteAddress(address = {}) {
  return Boolean(
    clean(address.recipientName || address.fullName)
    && clean(address.phone)
    && clean(address.email)
    && clean(address.detailAddress || address.detail_address || address.line1)
    && clean(address.provinceCode || address.province_code)
    && clean(address.provinceName || address.province_name || address.province)
    && clean(address.wardCode || address.ward_code)
    && clean(address.wardName || address.ward_name || address.ward)
  );
}

function clean(value) {
  return String(value ?? "").trim();
}
