import { randomInt } from "node:crypto";

const MOTORCYCLE_SERIES_LETTERS = "ABCDEFGHKLMNPSTUVXYZ";

// Registration prefixes follow the national post-2025 plate-code list.
// 94 is also allowed for the Cần Thơ delivery area as a nearby Cà Mau code,
// as requested for the synthetic ward-level fleet.
const PLATE_CODES_BY_PROVINCE = Object.freeze({
  "an giang": ["68", "67"],
  "bac ninh": ["99", "98"],
  "ca mau": ["69", "94"],
  "can tho": ["65", "83", "95", "94"],
  "cao bang": ["11"],
  "da nang": ["43", "92"],
  "dak lak": ["47", "78"],
  "dien bien": ["27"],
  "dong nai": ["60", "39", "93"],
  "dong thap": ["66", "63"],
  "gia lai": ["81", "77"],
  "ha tinh": ["38"],
  "hai phong": ["15", "16", "34"],
  "ha noi": ["29", "30", "31", "32", "33", "40"],
  "ho chi minh": ["41", "50", "51", "52", "53", "54", "55", "56", "57", "58", "59", "61", "72"],
  "hung yen": ["89", "17"],
  "khanh hoa": ["79", "85"],
  "lai chau": ["25"],
  "lam dong": ["49", "48", "86"],
  "lang son": ["12"],
  "lao cai": ["24", "21"],
  "nghe an": ["37"],
  "ninh binh": ["35", "18", "90"],
  "phu tho": ["19", "28", "88"],
  "quang ngai": ["76", "82"],
  "quang ninh": ["14"],
  "quang tri": ["74", "73"],
  "son la": ["26"],
  "tay ninh": ["70", "62"],
  "thai nguyen": ["20", "97"],
  "thanh hoa": ["36"],
  "tuyen quang": ["22", "23"],
  "vinh long": ["64", "71", "84"],
  "hue": ["75"]
});

export function getWardShipperPlateCodes(provinceName) {
  const normalized = normalizeProvinceName(provinceName);
  const codes = PLATE_CODES_BY_PROVINCE[normalized];
  if (!codes) throw new Error(`No vehicle plate codes are configured for province: ${provinceName}`);
  return codes;
}

export function createWardShipperLicensePlate(provinceName, usedPlates = new Set()) {
  const codes = getWardShipperPlateCodes(provinceName);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const code = codes[randomInt(codes.length)];
    const series = `${MOTORCYCLE_SERIES_LETTERS[randomInt(MOTORCYCLE_SERIES_LETTERS.length)]}${MOTORCYCLE_SERIES_LETTERS[randomInt(MOTORCYCLE_SERIES_LETTERS.length)]}`;
    const number = String(randomInt(1, 100000)).padStart(5, "0");
    const plate = `${code}-${series} ${number.slice(0, 3)}.${number.slice(3)}`;
    if (!usedPlates.has(plate)) {
      usedPlates.add(plate);
      return plate;
    }
  }
  throw new Error("Could not allocate a unique motorcycle plate.");
}

export function isWardShipperLicensePlate(plate, provinceName) {
  const match = /^(\d{2})-([ABCDEFGHKLMNPSTUVXYZ]{2}) (\d{3})\.(\d{2})$/.exec(String(plate || "").trim().toUpperCase());
  return Boolean(match && getWardShipperPlateCodes(provinceName).includes(match[1])
    && Number(`${match[3]}${match[4]}`) > 0);
}

function normalizeProvinceName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/^(tinh|thanh pho)\s+/, "")
    .trim();
}
