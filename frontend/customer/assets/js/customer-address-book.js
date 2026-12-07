import { customerApi, customerAuth } from "./customer-auth.js?v=20261207-customer-session-v1";

let cachedAccountId = null;
let cachedAddresses = null;
let pendingLoad = null;

function getAccountId() {
  const user = customerAuth.getUser();
  const id = user?.id ?? user?.userId ?? user?.user_id;
  return id == null ? null : String(id);
}

function clearForAccountChange() {
  const accountId = getAccountId();
  if (cachedAccountId !== accountId) {
    cachedAccountId = accountId;
    cachedAddresses = null;
    pendingLoad = null;
  }
  return accountId;
}

async function requestAddresses(accountId) {
  const response = await customerApi("/users/profile/addresses");
  if (getAccountId() !== accountId) return [];
  return Array.isArray(response?.data?.addresses) ? response.data.addresses.map(normalizeAddress).filter(Boolean) : [];
}

function rememberAddress(address) {
  address = normalizeAddress(address);
  const accountId = clearForAccountChange();
  if (!accountId || !address) return;
  const previous = Array.isArray(cachedAddresses) ? cachedAddresses : [];
  cachedAddresses = previous
    .filter((item) => String(item.id) !== String(address.id))
    .map((item) => address.isDefault ? { ...item, isDefault: false } : item);
  cachedAddresses.push(address);
  cachedAddresses.sort((left, right) => Number(Boolean(right.isDefault)) - Number(Boolean(left.isDefault)));
}

export const customerAddressBook = {
  async list({ refresh = false } = {}) {
    const accountId = clearForAccountChange();
    if (!accountId) return [];
    if (!refresh && Array.isArray(cachedAddresses)) return cachedAddresses;
    if (!pendingLoad) {
      const load = requestAddresses(accountId)
        .then((addresses) => {
          if (getAccountId() === accountId) cachedAddresses = addresses;
          return addresses;
        })
        .finally(() => { if (pendingLoad === load) pendingLoad = null; });
      pendingLoad = load;
    }
    return pendingLoad;
  },

  async create(payload) {
    const accountId = clearForAccountChange();
    const response = await customerApi("/users/profile/addresses", { method: "POST", body: payload });
    const address = normalizeAddress(response?.data?.address);
    if (getAccountId() === accountId) rememberAddress(address);
    return address;
  },

  async update(id, payload) {
    const accountId = clearForAccountChange();
    const response = await customerApi(`/users/profile/addresses/${encodeURIComponent(id)}`, { method: "PUT", body: payload });
    const address = normalizeAddress(response?.data?.address);
    if (getAccountId() === accountId) rememberAddress(address);
    return address;
  },

  async setDefault(id) {
    const accountId = clearForAccountChange();
    const response = await customerApi(`/users/profile/addresses/${encodeURIComponent(id)}/default`, { method: "PATCH" });
    const address = normalizeAddress(response?.data?.address);
    if (getAccountId() === accountId) rememberAddress(address);
    return address;
  },

  async remove(id) {
    const accountId = clearForAccountChange();
    const response = await customerApi(`/users/profile/addresses/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (getAccountId() === accountId && Array.isArray(cachedAddresses)) {
      cachedAddresses = cachedAddresses.filter((address) => String(address.id) !== String(id));
      if (response?.data?.defaultAddress) rememberAddress(response.data.defaultAddress);
    }
    return response?.data || null;
  },

  clear() {
    cachedAccountId = null;
    cachedAddresses = null;
    pendingLoad = null;
  }
};

window.addEventListener("fashion-customer-auth-changed", () => clearForAccountChange());

function normalizeAddress(address) {
  if (!address || typeof address !== "object" || Array.isArray(address)) return null;
  return Object.fromEntries(Object.entries(address).map(([key, value]) => [
    key,
    typeof value === "string" && /^(null|undefined)$/i.test(value.trim()) ? "" : value
  ]));
}
