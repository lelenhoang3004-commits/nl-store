function normalizeAdministrativeName(value, prefixes) {
  const normalized = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  return normalized.replace(new RegExp(`^(?:${prefixes.join("|")})\\s+`), "").trim();
}

export function resolveAdministrativeAddress(provinces, address = {}) {
  const provinceCode = String(address.provinceCode || address.province_code || "").trim();
  const provinceName = address.provinceName || address.province_name || address.province || address.city;
  let province = provinces.find((item) => String(item.code) === provinceCode);

  if (!province && provinceName) {
    const provinceKey = normalizeAdministrativeName(provinceName, ["tinh", "thanh pho", "tp"]);
    const matches = provinces.filter((item) => normalizeAdministrativeName(item.name, ["tinh", "thanh pho", "tp"]) === provinceKey);
    if (matches.length === 1) [province] = matches;
  }

  if (!province) return null;

  const wardCode = String(address.wardCode || address.ward_code || "").trim();
  const wardName = address.wardName || address.ward_name || address.ward;
  let ward = province.wards.find((item) => String(item.code) === wardCode);

  if (!ward && wardName) {
    const wardKey = normalizeAdministrativeName(wardName, ["phuong", "xa", "thi tran", "dac khu"]);
    const matches = province.wards.filter((item) => normalizeAdministrativeName(item.name, ["phuong", "xa", "thi tran", "dac khu"]) === wardKey);
    if (matches.length === 1) [ward] = matches;
  }

  return ward ? { province, ward } : null;
}
