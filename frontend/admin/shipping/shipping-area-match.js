const ADDRESS_FIELDS = [
  ["ward", ["wardName", "ward_name", "ward"]],
  ["district", ["districtName", "district_name", "district"]],
  ["province", ["provinceName", "province_name", "province", "city"]]
];

export function rankShippersByArea(shippers, shippingAddress) {
  const address = parseAddress(shippingAddress);
  const regions = getAddressRegions(address);

  return (shippers || []).map((shipper, index) => {
    const configuredAreas = Array.isArray(shipper.serviceAreas) ? shipper.serviceAreas : [];
    const bestMatch = configuredAreas.length
      ? matchConfiguredAreas(configuredAreas, address)
      : matchLegacyAreas(shipper.serviceArea || shipper.service_area || "", regions);

    return { shipper, index, ...(bestMatch || { score: 0, matchedArea: "", matchedLocation: "" }) };
  }).sort((a, b) => b.score - a.score || a.index - b.index);
}

function matchConfiguredAreas(areas, address) {
  const provinceCode = String(address.provinceCode || address.province_code || "").trim();
  const wardCode = String(address.wardCode || address.ward_code || "").trim();
  let bestMatch = null;
  for (const area of areas) {
    const level = area.regionLevel || area.region_level;
    const code = String(area.regionCode || area.region_code || "").trim();
    const matchesWard = level === "ward" && wardCode && code === wardCode;
    const matchesProvince = level === "province" && provinceCode && code === provinceCode;
    if (!matchesWard && !matchesProvince) continue;
    const score = matchesWard ? 420 : 220;
    if (!bestMatch || score > bestMatch.score) {
      const wardName = address.wardName || address.ward_name || "";
      const provinceName = address.provinceName || address.province_name || address.city || "";
      bestMatch = {
        score,
        matchedArea: `${area.regionName || area.region_name}${level === "province" ? " (toàn tỉnh/thành)" : ` · ${area.provinceName || area.province_name}`}`,
        matchedLocation: matchesWard ? [wardName, provinceName].filter(Boolean).join(", ") || area.regionName : provinceName || area.provinceName || area.province_name
      };
    }
  }
  if (bestMatch) return bestMatch;
  if (!provinceCode && !wardCode) {
    const names = areas.map((area) => area.regionName || area.region_name).filter(Boolean).join(";");
    return matchLegacyAreas(names, getAddressRegions(address));
  }
  return null;
}

function matchLegacyAreas(value, regions) {
  const serviceAreas = splitAreas(value);
  let bestMatch = null;
  for (const region of regions) {
    for (const serviceArea of serviceAreas) {
      const match = compareAreas(serviceArea, region.value);
      if (!match) continue;
      const score = region.priority * 100 + (match === "exact" ? 20 : 10);
      if (!bestMatch || score > bestMatch.score) bestMatch = { score, matchedArea: serviceArea, matchedLocation: region.value };
    }
  }
  return bestMatch;
}

function parseAddress(value) {
  if (typeof value !== "string") return value && typeof value === "object" ? value : {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getAddressRegions(address) {
  const regions = [];
  for (const [level, fields] of ADDRESS_FIELDS) {
    const priority = level === "ward" ? 3 : level === "district" ? 2 : 1;
    for (const field of fields) {
      const value = address[field];
      const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
      if (text) regions.push({ value: text, priority });
    }
  }
  return regions;
}

function splitAreas(value) {
  return String(value).split(/[,;\n|]+/).map((area) => area.trim()).filter(Boolean);
}

function compareAreas(serviceArea, location) {
  const serviceVariants = regionVariants(serviceArea);
  const locationVariants = regionVariants(location);
  if (serviceVariants.some((left) => locationVariants.some((right) => left === right))) return "exact";

  return serviceVariants.some((left) => locationVariants.some((right) => containsWholeRegion(left, right)))
    ? "partial"
    : "";
}

function regionVariants(value) {
  const normalized = normalizeRegion(value);
  if (!normalized) return [];

  const variants = [normalized];
  const withoutPrefix = normalized.replace(/^(?:(?:thanh pho|tinh|quan|huyen|thi xa|thi tran|phuong|xa|tp|tx|q|p|h)\s+)+/, "").trim();
  if (withoutPrefix && withoutPrefix !== normalized && withoutPrefix.split(" ").length > 1) variants.push(withoutPrefix);
  return variants;
}

function normalizeRegion(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/\btp\./g, "tp ")
    .replace(/\btx\./g, "tx ")
    .replace(/\bq\./g, "q ")
    .replace(/\bp\./g, "p ")
    .replace(/\bh\./g, "h ")
    .replace(/\btphcm\b/g, "ho chi minh")
    .replace(/\bhcmc?\b/g, "ho chi minh")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function containsWholeRegion(left, right) {
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  if (shorter.length < 5 || shorter.split(" ").length < 2) return false;
  return longer.startsWith(`${shorter} `) || longer.endsWith(` ${shorter}`) || longer.includes(` ${shorter} `);
}
