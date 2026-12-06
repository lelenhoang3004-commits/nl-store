export function generateShipperPassword(cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.getRandomValues !== "function") throw new Error("Không thể tạo mật khẩu an toàn trên thiết bị này.");
  const bytes = new Uint8Array(24);
  cryptoApi.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}
