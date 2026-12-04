import "../config/app.config.js";
import { randomInt } from "node:crypto";
import { mkdir, writeFile, chmod } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { VIETNAM_ADMINISTRATIVE_2025 } from "../../frontend/assets/data/vietnam-administrative-2025.js";
import { createWardShipperPhone, isWardShipperPhone } from "../utils/ward-shipper-phones.js";
import { createWardShipperLicensePlate, isWardShipperLicensePlate } from "../utils/ward-shipper-license-plates.js";

const VEHICLE_MODELS = Object.freeze([
  "Honda Wave Alpha", "Honda Wave RSX", "Honda Blade 110", "Honda Future 125", "Honda Super Dream", "Honda Super Cub C125",
  "Yamaha Sirius", "Yamaha Jupiter Finn", "Yamaha Taurus", "Yamaha PG-1", "Suzuki Viva", "Suzuki Smash", "Suzuki Revo",
  "SYM Elegant 110", "SYM Galaxy 50", "SYM Angela 50", "Honda Vision", "Honda Lead", "Honda Air Blade", "Honda Vario 125",
  "Honda Vario 160", "Honda SH Mode", "Honda SH125i / SH160i", "Honda SH350i", "Honda PCX", "Honda Beat", "Honda Genio",
  "Honda Scoopy", "Honda ADV 160", "Yamaha Grande", "Yamaha Janus", "Yamaha NVX 155", "Yamaha Latte", "Yamaha FreeGo",
  "Yamaha Nouvo", "Yamaha Mio M3", "Vespa Primavera", "Vespa Sprint", "Vespa GTS", "Piaggio Liberty", "Piaggio Medley",
  "SYM Attila", "SYM Shark", "SYM Elite 50", "Kymco Like 50", "Kymco Candy Hermosa 50"
]);
const ACCOUNT_DOMAIN = "accounts.nlstore.invalid";
const BATCH_SIZE = 100;
const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const privateDirectory = resolve(projectRoot, ".private");
const fleetCsvPath = resolve(privateDirectory, "shipper-ward-fleet.csv");

if (!process.argv.includes("--apply") || process.env.SHIPPER_WARD_FLEET_CONFIRM !== "YES") {
  console.error("Fleet data update is disabled. Run with --apply and SHIPPER_WARD_FLEET_CONFIRM=YES after reviewing the target database.");
  process.exit(1);
}

const provinces = validateCatalog(VIETNAM_ADMINISTRATIVE_2025);
const expected = new Map(provinces.flatMap((province) => province.wards.map((ward) => [
  `shipper-ward-${ward.code}@${ACCOUNT_DOMAIN}`,
  { provinceCode: String(province.code), provinceName: province.name, wardCode: String(ward.code), wardName: ward.name }
])));

const { databaseConfig } = await import("../config/database.config.js");
const { databaseClient, closeDatabasePool } = await import("../utils/database.util.js");

try {
  assertProductionTarget(databaseConfig);
  const pool = databaseClient.getPool();
  const [[databaseRow]] = await pool.execute("SELECT DATABASE() AS current_database");
  if (databaseRow?.current_database !== "n_l_shop") throw new Error("The connected database is not n_l_shop.");
  await assertSchema(pool);

  const accounts = await loadAccounts(pool);
  if (accounts.length !== expected.size) throw new Error(`Expected ${expected.size} ward accounts, found ${accounts.length}.`);
  const seenRegions = new Set();
  for (const account of accounts) {
    const area = expected.get(account.email);
    if (!area || account.role !== "SHIPPER" || account.status !== "active"
      || String(account.wardCode || "") !== area.wardCode
      || String(account.provinceCode || "") !== area.provinceCode) {
      throw new Error("A generated account does not match the official ward catalog.");
    }
    account.provinceName = area.provinceName;
    if (seenRegions.has(area.wardCode)) throw new Error("More than one generated account covers the same ward.");
    seenRegions.add(area.wardCode);
    const blankCount = [account.phone, account.vehicleType, account.vehiclePlate].filter((value) => !value).length;
    if (blankCount !== 0 && blankCount !== 3) throw new Error("A generated account has partially filled fleet details. Refusing to overwrite mixed data.");
  }

  const pending = accounts.filter((account) => !account.phone && !account.vehicleType && !account.vehiclePlate);
  const occupiedPhones = await loadReservedPhones(pool);
  const usedPhones = new Set(occupiedPhones);
  const usedPlates = new Set([
    ...accounts.map((account) => account.vehiclePlate).filter(Boolean),
    ...await loadReservedPlates(pool)
  ]);
  for (const account of pending) {
    account.phone = createWardShipperPhone(usedPhones);
    account.vehicleType = VEHICLE_MODELS[randomInt(VEHICLE_MODELS.length)];
    account.vehiclePlate = createWardShipperLicensePlate(account.provinceName, usedPlates);
  }

  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    const batch = pending.slice(start, start + BATCH_SIZE);
    if (!batch.length) continue;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const userRows = await updatePhones(connection, batch);
      const profileRows = await updateVehicles(connection, batch);
      if (userRows !== batch.length || profileRows !== batch.length) throw new Error(`Concurrent account edits detected in batch ${Math.floor(start / BATCH_SIZE) + 1}; rolling back this batch.`);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if ((start + batch.length) % 500 === 0 || start + batch.length === pending.length) {
      console.log(`Updated ${Math.min(start + batch.length, pending.length)} of ${pending.length} accounts.`);
    }
  }

  const verified = await loadAccounts(pool);
  for (const account of verified) account.provinceName = expected.get(account.email)?.provinceName || "";
  if (verified.length !== expected.size || new Set(verified.map((account) => account.phone)).size !== expected.size
    || new Set(verified.map((account) => account.vehiclePlate)).size !== expected.size
    || verified.some((account) => !isWardShipperPhone(account.phone)
    || !VEHICLE_MODELS.includes(account.vehicleType)
    || !isWardShipperLicensePlate(account.vehiclePlate, account.provinceName))) {
    throw new Error("Fleet data verification failed.");
  }
  await mkdir(privateDirectory, { recursive: true });
  await writePrivateFile(fleetCsvPath, toCsv(verified));
  console.log(JSON.stringify({
    updated: pending.length,
    totalVerified: verified.length,
    uniqueShipperPhones: new Set(verified.map((account) => account.phone)).size,
    uniqueLicensePlates: new Set(verified.map((account) => account.vehiclePlate)).size,
    generatedShipperPhonesHiddenFromCustomers: true,
    fleetFile: fleetCsvPath
  }, null, 2));
} finally {
  await closeDatabasePool();
}

function validateCatalog(catalog) {
  if (!Array.isArray(catalog) || catalog.length !== 34) throw new Error("The administrative catalog must contain all 34 provinces/cities.");
  const wards = catalog.flatMap((province) => province.wards || []);
  if (wards.length !== 3321 || new Set(wards.map((ward) => String(ward.code))).size !== 3321) throw new Error("The administrative catalog must contain 3,321 unique ward codes.");
  return catalog;
}

function assertProductionTarget(config) {
  const host = String(config.host || "").toLowerCase();
  const isTiDB = String(config.source || "").toLowerCase().includes("tidb") || host.endsWith("tidbcloud.com");
  if (config.database !== "n_l_shop" || !isTiDB || !config.ssl || host === "localhost" || host === "127.0.0.1") {
    throw new Error("The fleet update script only writes to the verified TLS-enabled TiDB n_l_shop database.");
  }
}

async function assertSchema(pool) {
  const [columns] = await pool.execute("SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'shipper_profiles', 'shipper_service_areas')");
  const found = new Set(columns.map((column) => `${column.TABLE_NAME}.${column.COLUMN_NAME}`));
  const required = [
    "users.id", "users.email", "users.phone", "users.role", "users.status",
    "shipper_profiles.user_id", "shipper_profiles.vehicle_type", "shipper_profiles.vehicle_plate",
    "shipper_service_areas.shipper_id", "shipper_service_areas.region_level", "shipper_service_areas.region_code", "shipper_service_areas.province_code"
  ];
  for (const column of required) if (!found.has(column)) throw new Error(`Required column ${column} is missing.`);
}

async function loadAccounts(executor) {
  const [rows] = await executor.execute(
    `SELECT u.id, u.email, u.role, u.status, u.phone, sp.vehicle_type, sp.vehicle_plate,
      area.region_code AS ward_code, area.province_code
     FROM users u
     JOIN shipper_profiles sp ON sp.user_id = u.id
     LEFT JOIN shipper_service_areas area ON area.shipper_id = u.id AND area.region_level = 'ward'
     WHERE u.email LIKE ? AND u.deleted_at IS NULL
     ORDER BY u.email ASC`,
    [`shipper-ward-%@${ACCOUNT_DOMAIN}`]
  );
  return rows.map((row) => ({
    id: Number(row.id), email: row.email, role: row.role, status: row.status, phone: row.phone || "",
    vehicleType: row.vehicle_type || "", vehiclePlate: row.vehicle_plate || "",
    wardCode: row.ward_code ? String(row.ward_code) : "", provinceCode: row.province_code ? String(row.province_code) : ""
  }));
}

async function loadReservedPhones(pool) {
  const [rows] = await pool.execute("SELECT phone FROM users WHERE phone IS NOT NULL");
  return rows.map((row) => String(row.phone));
}

async function loadReservedPlates(pool) {
  const [rows] = await pool.execute(
    `SELECT sp.vehicle_plate
     FROM shipper_profiles sp JOIN users u ON u.id = sp.user_id
     WHERE sp.vehicle_plate IS NOT NULL AND u.deleted_at IS NULL AND u.email NOT LIKE ?`,
    [`shipper-ward-%@${ACCOUNT_DOMAIN}`]
  );
  return rows.map((row) => String(row.vehicle_plate));
}

async function updatePhones(connection, accounts) {
  const pairs = accounts.map((account) => `WHEN ${Number(account.id)} THEN ?`).join(" ");
  const ids = accounts.map((account) => Number(account.id));
  const [result] = await connection.execute(
    `UPDATE users SET phone = CASE id ${pairs} ELSE phone END WHERE id IN (${ids.join(",")}) AND phone IS NULL`,
    accounts.map((account) => account.phone)
  );
  return Number(result.affectedRows || 0);
}

async function updateVehicles(connection, accounts) {
  const types = accounts.map((account) => `WHEN ${Number(account.id)} THEN ?`).join(" ");
  const plates = accounts.map((account) => `WHEN ${Number(account.id)} THEN ?`).join(" ");
  const ids = accounts.map((account) => Number(account.id));
  const [result] = await connection.execute(
    `UPDATE shipper_profiles
     SET vehicle_type = CASE user_id ${types} ELSE vehicle_type END,
         vehicle_plate = CASE user_id ${plates} ELSE vehicle_plate END
     WHERE user_id IN (${ids.join(",")}) AND vehicle_type IS NULL AND vehicle_plate IS NULL`,
    [...accounts.map((account) => account.vehicleType), ...accounts.map((account) => account.vehiclePlate)]
  );
  return Number(result.affectedRows || 0);
}

async function writePrivateFile(path, contents) {
  await writeFile(path, contents, { encoding: "utf8", mode: 0o600 });
  await chmod(path, 0o600).catch(() => {});
}

function toCsv(accounts) {
  const rows = [["email", "phone", "vehicle_model", "vehicle_plate", "ward_code", "province_code"]];
  for (const account of accounts) rows.push([account.email, account.phone, account.vehicleType, account.vehiclePlate, account.wardCode, account.provinceCode]);
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }
