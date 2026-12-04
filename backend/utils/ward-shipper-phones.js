import { randomInt } from "node:crypto";

const MOBILE_PREFIXES = Object.freeze([
  "032", "033", "034", "035", "036", "037", "038", "039",
  "070", "076", "077", "078", "079",
  "090", "091", "092", "093", "094", "096", "097", "098", "099"
]);

export function createWardShipperPhone(usedPhones = new Set()) {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const prefix = MOBILE_PREFIXES[randomInt(MOBILE_PREFIXES.length)];
    const subscriberNumber = String(randomInt(10_000_000)).padStart(7, "0");
    const phone = `${prefix}${subscriberNumber}`;
    if (!usedPhones.has(phone)) {
      usedPhones.add(phone);
      return phone;
    }
  }
  throw new Error("Could not allocate a unique generated shipper phone number.");
}

export function isWardShipperPhone(value) {
  const phone = String(value || "");
  return MOBILE_PREFIXES.some((prefix) => phone.startsWith(prefix)) && /^\d{10}$/.test(phone);
}
