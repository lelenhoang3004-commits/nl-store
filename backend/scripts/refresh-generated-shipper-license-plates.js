import "../config/app.config.js";
import { mkdir, writeFile, chmod } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { VIETNAM_ADMINISTRATIVE_2025 } from "../../frontend/assets/data/vietnam-administrative-2025.js";
import { createWardShipperLicensePlate, getWardShipperPlateCodes, isWardShipperLicensePlate } from "../utils/ward-shipper-license-plates.js";

const ACCOUNT_DOMAIN = "accounts.nlstore.invalid";
const EXPECTED_ACCOUNT_COUNT = 3321;
const BATCH_SIZE = 100;
const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const privateDirectory = resolve(projectRoot, ".private");
const applyRequested = process.argv.includes("--apply");

if (applyRequested && process.env.SHIPPER_PLATE_REFRESH_CONFIRM !== "YES") {
  console.error("Plate updates are disabled. Set SHIPPER_PLATE_REFRESH_CONFIRM=YES after reviewing the dry-run summary.");
  process.exit(1);
}

const provinces = validateCatalog(VIETNAM_ADMINISTRATIVE_2025);
const expected = new Map(provinces.flatMap((province) => province.wards.map((ward) => [
  `shipper-ward-${ward.code}@${ACCOUNT_DOMAIN}`,
  { provinceCode: String(province.code), provinceName: province.name, wardCode: String(ward.code) }
])));
if (expected.size !== EXPECTED_ACCOUNT_COUNT) throw new Error("Ward catalog does not match the provisioned shipper fleet.");

const { databaseConfig } = await import("../config/database.config.js");
const { databaseClient, closeDatabasePool } = await import("../utils/database.util.js");

try {
  assertProductionTarget(databaseConfig);
  const pool = databaseClient.getPool();
  const [[databaseRow]] = await pool.execute("SELECT DATABASE() AS current_database");
  if (databaseRow?.current_database !== "n_l_shop") throw new Error("The connected database is not n_l_shop.");
  await assertSchema(pool);

  const accounts = await loadAccounts(pool);
  if (accounts.length !== EXPECTED_ACCOUNT_COUNT) {
    throw new Error(`Expected ${EXPECTED_ACCOUNT_COUNT} generated ward shippers, found ${accounts.length}.`);
  }

  const seenWards = new Set();
  for (const account of accounts) {
    const area = expected.get(account.email);
    if (!area || account.role !== "SHIPPER" || account.status !== "active"
      || account.wardCode !== area.wardCode || account.provinceCode !== area.provinceCode) {
      throw new Error("A generated account does not match the official ward catalog. No plates were changed.");
    }
    if (seenWards.has(account.wardCode)) throw new Error("A ward has more than one generated account. No plates were changed.");
    seenWards.add(account.wardCode);
    account.provinceName = area.provinceName;

    const demoPlate = new RegExp(`^DEMO-${escapeRegExp(area.provinceCode)}-[A-F0-9]{6}$`).test(account.vehiclePlate);
    const previousFormatPlate = isPreviousFormatPlate(account.vehiclePlate, area.provinceName);
    if (!demoPlate && !previousFormatPlate && !isWardShipperLicensePlate(account.vehiclePlate, area.provinceName)) {
      throw new Error(`Unexpected plate value for ${account.email}. No plates were changed.`);
    }
  }
  if (new Set(accounts.map((account) => account.vehiclePlate)).size !== accounts.length) {
    throw new Error("Generated shipper plate values are not unique. No plates were changed.");
  }

  const reserved = await loadReservedPlates(pool);
  const usedPlates = new Set(reserved);
  for (const account of accounts) {
    if (isWardShipperLicensePlate(account.vehiclePlate, account.provinceName)) usedPlates.add(account.vehiclePlate);
  }

  const pending = accounts.filter((account) => account.vehiclePlate.startsWith("DEMO-")
    || isPreviousFormatPlate(account.vehiclePlate, account.provinceName));
  for (const account of pending) {
    account.previousPlate = account.vehiclePlate;
    account.vehiclePlate = createWardShipperLicensePlate(account.provinceName, usedPlates);
  }

  const provinceCounts = summarizeByProvince(accounts);
  const output = {
    mode: applyRequested ? "apply" : "dry-run",
    generatedShippersVerified: accounts.length,
    platesToRefresh: pending.length,
    provinceCounts,
    canThoExamples: accounts.filter((account) => account.provinceName === "Thành phố Cần Thơ").slice(0, 5)
      .map(({ provinceName, vehicleType, vehiclePlate }) => ({ provinceName, vehicleType, vehiclePlate }))
  };

  if (!applyRequested) {
    console.log(JSON.stringify(output, null, 2));
  } else if (pending.length === 0) {
    console.log(JSON.stringify({ ...output, result: "All generated shipper plates already use the configured regional format." }, null, 2));
  } else {
    const backupPath = resolve(privateDirectory, `shipper-plate-refresh-${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}.csv`);
    await mkdir(privateDirectory, { recursive: true });
    await writePrivateFile(backupPath, toCsv(pending));
    await updatePlates(pool, pending);
    console.log(JSON.stringify({ ...output, result: "updated", backupFile: backupPath }, null, 2));
  }
} finally {
  await closeDatabasePool();
}

function validateCatalog(catalog) {
  if (!Array.isArray(catalog) || catalog.length !== 34) throw new Error("The administrative catalog must contain all 34 provinces/cities.");
  const wards = catalog.flatMap((province) => province.wards || []);
  if (wards.length !== EXPECTED_ACCOUNT_COUNT || new Set(wards.map((ward) => String(ward.code))).size !== EXPECTED_ACCOUNT_COUNT) {
    throw new Error("The administrative catalog must contain 3,321 unique ward codes.");
  }
  return catalog;
}

function assertProductionTarget(config) {
  const host = String(config.host || "").toLowerCase();
  const isTiDB = String(config.source || "").toLowerCase().includes("tidb") || host.endsWith("tidbcloud.com");
  if (config.database !== "n_l_shop" || !isTiDB || !config.ssl || host === "localhost" || host === "127.0.0.1") {
    throw new Error("The plate refresh script only connects to the verified TLS-enabled TiDB n_l_shop database.");
  }
}

async function assertSchema(pool) {
  const [tables] = await pool.execute(
    "SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'shipper_profiles', 'shipper_service_areas')"
  );
  const [columns] = await pool.execute(
    "SELECT TABLE_NAME, COLUMN_NAME, CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'shipper_profiles', 'shipper_service_areas')"
  );
  const engines = new Map(tables.map((table) => [table.TABLE_NAME, String(table.ENGINE || "").toLowerCase()]));
  for (const table of ["users", "shipper_profiles", "shipper_service_areas"]) {
    if (engines.get(table) !== "innodb") throw new Error(`Required transactional table ${table} is missing.`);
  }
  const found = new Map(columns.map((column) => [`${column.TABLE_NAME}.${column.COLUMN_NAME}`, column]));
  for (const name of [
    "users.id", "users.email", "users.role", "users.status", "users.deleted_at",
    "shipper_profiles.user_id", "shipper_profiles.vehicle_type", "shipper_profiles.vehicle_plate",
    "shipper_service_areas.shipper_id", "shipper_service_areas.region_level", "shipper_service_areas.region_code", "shipper_service_areas.province_code"
  ]) {
    if (!found.has(name)) throw new Error(`Required column ${name} is missing.`);
  }
  if (Number(found.get("shipper_profiles.vehicle_plate")?.CHARACTER_MAXIMUM_LENGTH || 0) < 12) {
    throw new Error("The vehicle_plate column cannot store the configured motorcycle plate format.");
  }
}

async function loadAccounts(executor) {
  const [rows] = await executor.execute(
    `SELECT u.id, u.email, u.role, u.status, sp.vehicle_type, sp.vehicle_plate,
      area.region_code AS ward_code, area.province_code
     FROM users u
     JOIN shipper_profiles sp ON sp.user_id = u.id
     LEFT JOIN shipper_service_areas area ON area.shipper_id = u.id AND area.region_level = 'ward'
     WHERE u.email LIKE ? AND u.deleted_at IS NULL
     ORDER BY u.email ASC`,
    [`shipper-ward-%@${ACCOUNT_DOMAIN}`]
  );
  return rows.map((row) => ({
    id: Number(row.id), email: row.email, role: row.role, status: row.status,
    vehicleType: row.vehicle_type || "", vehiclePlate: row.vehicle_plate || "",
    wardCode: row.ward_code ? String(row.ward_code) : "",
    provinceCode: row.province_code ? String(row.province_code) : ""
  }));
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

async function updatePlates(pool, accounts) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (let start = 0; start < accounts.length; start += BATCH_SIZE) {
      const batch = accounts.slice(start, start + BATCH_SIZE);
      const cases = batch.map((account) => `WHEN ${Number(account.id)} THEN ?`).join(" ");
      const conditions = batch.map(() => "(user_id = ? AND vehicle_plate = ?)").join(" OR ");
      const values = [
        ...batch.map((account) => account.vehiclePlate),
        ...batch.flatMap((account) => [account.id, account.previousPlate])
      ];
      const [result] = await connection.execute(
        `UPDATE shipper_profiles SET vehicle_plate = CASE user_id ${cases} ELSE vehicle_plate END WHERE ${conditions}`,
        values
      );
      if (Number(result.affectedRows || 0) !== batch.length) {
        throw new Error("A shipper profile changed during the update. The transaction was rolled back.");
      }
    }

    const ids = accounts.map((account) => account.id);
    const [rows] = await connection.execute(
      `SELECT user_id, vehicle_plate FROM shipper_profiles WHERE user_id IN (${ids.map(() => "?").join(",")})`, ids
    );
    const byId = new Map(rows.map((row) => [Number(row.user_id), String(row.vehicle_plate || "")]));
    const plates = accounts.map((account) => byId.get(account.id) || "");
    if (rows.length !== accounts.length || new Set(plates).size !== accounts.length
      || accounts.some((account) => !isWardShipperLicensePlate(byId.get(account.id), account.provinceName))) {
      throw new Error("Updated plates did not pass final verification. The transaction was rolled back.");
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function summarizeByProvince(accounts) {
  const counts = new Map();
  for (const account of accounts) counts.set(account.provinceName, (counts.get(account.provinceName) || 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b, "vi")).map(([province, count]) => ({ province, count }));
}

async function writePrivateFile(path, contents) {
  await writeFile(path, contents, { encoding: "utf8", mode: 0o600 });
  await chmod(path, 0o600).catch(() => {});
}

function toCsv(accounts) {
  const rows = [["account_email", "province", "previous_plate", "new_plate"]];
  for (const account of accounts) rows.push([account.email, account.provinceName, account.previousPlate, account.vehiclePlate]);
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }
function escapeRegExp(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function isPreviousFormatPlate(plate, provinceName) {
  const match = /^(\d{2})-[ABCDEFGHKLMNPSTUVXYZ]{2} \d{3}\.\d{2}$/.exec(String(plate || "").trim().toUpperCase());
  return Boolean(match && getWardShipperPlateCodes(provinceName).includes(match[1]));
}
