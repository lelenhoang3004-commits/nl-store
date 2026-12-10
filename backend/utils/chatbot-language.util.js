const PRODUCT_GROUPS = Object.freeze([
  { key: "tshirt", label: "áo thun", aliases: ["áo thun", "ao thun", "áo phông", "ao phong", "áo phông thun", "t-shirt", "t shirt", "tshirt", "tee"] },
  { key: "shirt", label: "áo sơ mi", aliases: ["áo sơ mi", "ao so mi", "sơ mi", "so mi", "shirt", "blouse"] },
  { key: "outerwear", label: "áo khoác", aliases: ["áo khoác", "ao khoac", "khoác", "khoac", "jacket", "hoodie", "áo len", "ao len"] },
  { key: "jeans", label: "quần jeans", aliases: ["quần jeans", "quan jeans", "quần jean", "quan jean", "jeans", "jean", "quần bò", "quan bo", "quần denim", "quan denim", "denim"] },
  { key: "pants", label: "quần", aliases: ["quần dài", "quan dai", "quần tây", "quan tay", "quần", "quan", "pants", "trousers"] },
  { key: "dress", label: "váy/đầm", aliases: ["chân váy", "chan vay", "váy", "vay", "đầm", "dam", "dress", "skirt"] },
  { key: "watch", label: "đồng hồ", aliases: ["đồng hồ", "dong ho", "watch"] },
  { key: "shoes", label: "giày dép", aliases: ["giày", "giay", "dép", "dep", "sneaker", "shoes"] },
  { key: "hat", label: "mũ/nón", aliases: ["mũ", "mu", "nón", "non", "cap", "baseball cap", "hat"] },
  { key: "jewelry", label: "trang sức", aliases: ["trang sức", "trang suc", "dây chuyền", "day chuyen", "vòng tay", "vong tay", "nhẫn", "nhan", "jewelry"] },
  { key: "accessories", label: "phụ kiện", aliases: ["phụ kiện", "phu kien", "kính", "kinh", "túi", "tui", "bag", "glasses"] },
  { key: "top", label: "áo", aliases: ["áo", "ao", "top"] }
]);

const COLOR_ALIASES = Object.freeze({
  den: ["đen", "den", "black"], trang: ["trắng", "trang", "white"], hong: ["hồng", "hong", "pink"],
  do: ["đỏ", "do", "red"], xanh: ["xanh", "blue", "green"], navy: ["navy", "xanh navy"],
  vang: ["vàng", "vang", "yellow"], be: ["be", "kem", "beige", "cream"], nau: ["nâu", "nau", "brown"],
  xam: ["xám", "xam", "gray", "grey"], tim: ["tím", "tim", "purple"]
});

export function normalizeChatText(value) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d")
    .toLowerCase().replace(/[^\p{L}\p{N}.%+-]+/gu, " ").replace(/\s+/g, " ").trim();
}

export function parseBodyMeasurements(value) {
  const text = normalizeChatText(value);
  const heightPatterns = [
    /(?:chieu cao|cao)\s*(?:la\s*)?(\d{1,2})\s*m\s*(\d{1,2})\b/,
    /(?:chieu cao|cao)\s*(?:la\s*)?(\d{3})\s*cm\b/,
    /(?:chieu cao|cao)\s*(?:la\s*)?(\d(?:[.,]\d+)?)\s*m\b/,
    /\b(\d{1,2})\s*m\s*(\d{1,2})\b/,
    /\b(\d{3})\s*cm\b/
  ];
  let height = null;
  for (const pattern of heightPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    if (match[2] !== undefined) height = Number(match[1]) * 100 + Number(match[2]);
    else if (match[0].includes("cm")) height = Number(match[1]);
    else height = Number(match[1]) * 100;
    if (height < 100 || height > 250) height = null;
    if (height) break;
  }
  const weightMatch = text.match(/(?:can nang|nang)\s*(?:la\s*)?(\d{2,3}(?:[.,]\d+)?)\s*kg\b|\b(\d{2,3}(?:[.,]\d+)?)\s*kg\b/);
  const weight = weightMatch ? Number(String(weightMatch[1] || weightMatch[2]).replace(",", ".")) : null;
  const measurements = {
    height: Number.isFinite(height) ? height : null,
    weight: Number.isFinite(weight) && weight > 0 && weight <= 350 ? weight : null
  };
  const labels = {
    chest: /(?:vong nguc|nguc|vong 1)\s*(?:la\s*)?(\d{2,3}(?:[.,]\d+)?)\s*cm\b/,
    waist: /(?:vong eo|eo)\s*(?:la\s*)?(\d{2,3}(?:[.,]\d+)?)\s*cm\b/,
    hip: /(?:vong hong|hong)\s*(?:la\s*)?(\d{2,3}(?:[.,]\d+)?)\s*cm\b/,
    shoulder: /(?:rong vai|vai rong|ngang vai|vai)\s*(?:la\s*)?(\d{2,3}(?:[.,]\d+)?)\s*cm\b/,
    sleeve: /(?:dai tay|tay dai)\s*(?:la\s*)?(\d{2,3}(?:[.,]\d+)?)\s*cm\b/,
    inseam: /(?:dai chan|ong trong)\s*(?:la\s*)?(\d{2,3}(?:[.,]\d+)?)\s*cm\b/,
    footLength: /(?:chieu dai ban chan|dai ban chan|ban chan)\s*(?:la\s*)?(\d{2}(?:[.,]\d+)?)\s*cm\b/,
    wristCircumference: /(?:chu vi co tay|vong co tay|co tay)\s*(?:la\s*)?(\d{1,3}(?:[.,]\d+)?)\s*(cm|mm)\b/,
    headCircumference: /(?:chu vi vong dau|vong dau|dau)\s*(?:la\s*)?(\d{1,3}(?:[.,]\d+)?)\s*(cm|mm)\b/,
    chainLength: /(?:chieu dai day chuyen|day chuyen dai|day chuyen)\s*(?:dai|la)?\s*(\d{1,3}(?:[.,]\d+)?)\s*(cm|mm)\b/
  };
  for (const [field, pattern] of Object.entries(labels)) {
    const match = text.match(pattern);
    if (match) {
      const number = Number(String(match[1]).replace(",", "."));
      measurements[field] = match[2] === "mm" ? { value: number, unit: "mm" } : number;
    }
  }
  return measurements;
}

export function detectProductGroups(value) {
  const normalizedText = normalizeChatText(value);
  const normalized = ` ${normalizedText} `;
  const matches = PRODUCT_GROUPS.filter((group) => group.aliases.some((alias) => {
    if (group.key === "hat" && alias === "cap" && /\bcao\s+cap\b/.test(normalizedText)) return false;
    const candidate = ` ${normalizeChatText(alias)} `;
    return normalized.includes(candidate);
  }));
  const specific = matches.filter((group) => group.key !== "top");
  const filtered = (specific.length ? specific : matches).filter((group) => !(group.key === "pants" && specific.some((item) => item.key === "jeans")));
  return filtered.map(({ key, label, aliases }) => ({ key, label, aliases }));
}

export function extractShoppingContext(message, history = []) {
  const userTexts = (Array.isArray(history) ? history : [])
    .filter((entry) => entry?.role === "user")
    .map((entry) => String(entry.text || "").slice(0, 1000));
  const current = String(message || "").slice(0, 1000);
  const past = userTexts.join(" ");
  const combined = `${past} ${current}`.trim();
  const currentGroups = detectProductGroups(current);
  const correction = /\b(?:doi sang|thay|chuyen sang|chi tim|chi lay|instead|rather)\b/.test(normalizeChatText(current));
  const groups = currentGroups.length ? (correction ? currentGroups : uniqueGroups([...detectProductGroups(past), ...currentGroups])) : detectProductGroups(past);
  const normalizedCurrent = normalizeChatText(current);
  const priceMax = parseBudget(normalizedCurrent, "max");
  const priceMin = parseBudget(normalizedCurrent, "min");
  const priorPrices = (Array.isArray(history) ? history : []).flatMap((entry) => Array.isArray(entry?.productPrices) ? entry.productPrices : [])
    .map(Number).filter((price) => Number.isFinite(price) && price > 0);
  const cheaper = /\b(re hon|gia mem hon|binh dan hon|it tien hon)\b/.test(normalizedCurrent);
  const effectivePriceMax = priceMax || (cheaper && priorPrices.length ? Math.max(1, Math.min(...priorPrices) - 1) : null);
  const allColors = Object.entries(COLOR_ALIASES).flatMap(([key, aliases]) => aliases.map((alias) => ({ key, alias: normalizeChatText(alias) })));
  const colorMatch = allColors.find(({ alias }) => new RegExp(`(?:mau|doi sang|sang)\\s+${escapeRegex(alias)}\\b`).test(normalizedCurrent));
  const sizeMatch = normalizedCurrent.match(/\bsize\s*(xxl|2xl|3xl|xl|xs|s|m|l)\b|\b(xxl|2xl|3xl|xl|xs)\b/);
  const combinedNormalized = normalizeChatText(combined);
  const heightMatch = parseBodyMeasurements(combined);
  const normalizedAll = normalizeChatText(combined);
  const gender = /\b(?:nam|male|men|dan ong)\b/.test(normalizedCurrent) ? "male"
    : /\b(?:nu|female|women|phu nu)\b/.test(normalizedCurrent) ? "female"
      : /\b(?:nam|male|men|dan ong)\b/.test(normalizedAll) ? "male"
        : /\b(?:nu|female|women|phu nu)\b/.test(normalizedAll) ? "female" : null;
  const budget = /\b(?:ngan sach|duoi|toi da|budget)\b/.test(normalizedCurrent);
  const outfitRequest = /\b(?:phoi do|phoi gi|mix match|thu phoi|thu tat ca|mac thu)\b/.test(normalizedCurrent);
  const productIds = (Array.isArray(history) ? history : []).flatMap((entry) => Array.isArray(entry?.productIds) ? entry.productIds : [])
    .map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(-10);
  const usePreviousProducts = /\b(?:thu phoi|thu tat ca|tat ca mon|vua de xuat|vua goi y|mac bo nay)\b/.test(normalizedCurrent);
  return {
    groups,
    keywordGroups: groups.map((group) => group.aliases),
    color: colorMatch?.key || "",
    size: sizeMatch?.[1] || sizeMatch?.[2] || "",
    priceMin,
    priceMax: effectivePriceMax,
    hasBudget: budget || Boolean(priceMin || priceMax),
    gender,
    measurements: heightMatch,
    asksSize: /\b(?:size|kich thuoc|mac co vua|vua size|co vua khong)\b/.test(normalizedCurrent),
    asksProducts: groups.length > 0 || /\b(?:san pham|tim mua|muon mua|dang ban)\b/.test(normalizedCurrent),
    outfitRequest,
    previousProductIds: usePreviousProducts ? [...new Set(productIds)].slice(-5) : [],
    hasCriteria: Boolean(groups.length || colorMatch || sizeMatch || priceMin || effectivePriceMax),
    normalizedConversation: combinedNormalized
  };
}

export function userConversationText(history = []) {
  return (Array.isArray(history) ? history : []).filter((entry) => entry?.role === "user").map((entry) => String(entry.text || "")).join(" ");
}

function parseBudget(text, kind) {
  const patterns = kind === "max"
    ? /(?:duoi|nho hon|toi da|it hon|<=?)\s*([\d.,]+)\s*(trieu|tr|m|k|nghin|ngan|000)?/
    : /(?:tren|lon hon|tu|it nhat|>=?)\s*([\d.,]+)\s*(trieu|tr|m|k|nghin|ngan|000)?/;
  const match = text.match(patterns);
  if (!match) return null;
  const raw = String(match[1]).replace(/[.,]/g, "");
  const number = Number(raw);
  if (!Number.isFinite(number) || number <= 0) return null;
  const unit = match[2] || "";
  return number * (["trieu", "tr", "m"].includes(unit) ? 1_000_000 : ["k", "nghin", "ngan"].includes(unit) ? 1_000 : unit === "000" || number < 10_000 ? 1_000 : 1);
}

function uniqueGroups(groups) {
  const seen = new Set();
  return groups.filter((group) => !seen.has(group.key) && seen.add(group.key));
}
function escapeRegex(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
