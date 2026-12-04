import "../config/app.config.js";
import { VIETNAM_ADMINISTRATIVE_2025 } from "../../frontend/assets/data/vietnam-administrative-2025.js";
import { isWardShipperPhone, createWardShipperPhone } from "../utils/ward-shipper-phones.js";

const ACCOUNT_DOMAIN = "accounts.nlstore.invalid";
const BATCH_SIZE = 100;
const applyChanges = process.argv.includes("--apply");

if (applyChanges && process.env.SHIPPER_PHONE_RANDOMIZE_CONFIRM !== "YES") {
  console.error("Phone updates are disabled. Set SHIPPER_PHONE_RANDOMIZE_CONFIRM=YES after reviewing the --plan output.");
  process.exit(1);
}

const provinces = VIETNAM_ADMINISTRATIVE_2025;
const accounts = provinces.flatMap((province) => province.wards.map((ward) => ({
  provinceCode: String(province.code), provinceName: province.name,
  wardCode: String(ward.code), wardName: ward.name,
  email: `shipper-ward-${ward.code}@${ACCOUNT_DOMAIN}`,
  serviceArea: `${ward.name}, ${province.name}`
})));
const expectedByEmail = new Map(accounts.map((account) => [account.email, account]));
if (accounts.length !== 3321 || expectedByEmail.size !== 3321) throw new Error("The official catalog must contain 3,321 unique ward accounts.");

const { databaseConfig } = await import("../config/database.config.js");
const { databaseClient, closeDatabasePool } = await import("../utils/database.util.js");

try {
  assertProductionTarget(databaseConfig);
  const pool = databaseClient.getPool();
  const [[databaseRow]] = await pool.execute("SELECT DATABASE() AS current_database");
  if (databaseRow?.current_database !== "n_l_shop") throw new Error("The connected database is not n_l_shop.");
  await assertSchema(pool);

  const currentAccounts = await readAccounts(pool, accounts);
  if (currentAccounts.size !== expectedByEmail.size) throw new Error(`Expected ${expectedByEmail.size} generated shipper accounts, found ${currentAccounts.size}.`);

  const preservedPhones = new Set();
  const pending = [];
  for (const account of accounts) {
    const row = currentAccounts.get(account.email);
    if (!row || row.role !== "SHIPPER" || row.status !== "active" || row.deleted_at !== null) {
      throw new Error(`Generated shipper account validation failed for ward ${account.wardCode}.`);
    }
    if (row.service_area !== account.serviceArea
      || String(row.region_code || "") !== account.wardCode
      || String(row.province_code || "") !== account.provinceCode) {
      throw new Error(`Service-area validation failed for ward ${account.wardCode}.`);
    }

    const phone = String(row.phone || "");
    if (isWardShipperPhone(phone)) {
      if (preservedPhones.has(phone)) throw new Error("Duplicate generated shipper phone numbers were found.");
      preservedPhones.add(phone);
    } else if (!phone || /^000\d{7}$/.test(phone)) {
      pending.push({ id: Number(row.id), email: account.email, oldPhone: row.phone || null });
    } else {
      throw new Error(`Account for ward ${account.wardCode} has a custom phone number; refusing to overwrite it.`);
    }
  }

  const usedPhones = await loadAllPhoneNumbers(pool);
  const reserved = new Set(usedPhones);
  for (const phone of preservedPhones) reserved.add(phone);
  for (const account of pending) account.phone = createWardShipperPhone(reserved);

  const prefixCounts = countPrefixes([...preservedPhones, ...pending.map((account) => account.phone)]);
  console.log(JSON.stringify({
    mode: applyChanges ? "apply" : "plan",
    accountsChecked: accounts.length,
    numbersToUpdate: pending.length,
    alreadyCompliant: accounts.length - pending.length,
    prefixCounts
  }, null, 2));

  if (applyChanges) {
    let updated = 0;
    for (let start = 0; start < pending.length; start += BATCH_SIZE) {
      const batch = pending.slice(start, start + BATCH_SIZE);
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const cases = batch.map(() => "WHEN ? THEN ?").join(" ");
        const conditions = batch.map(() => "(id = ? AND email = ? AND phone <=> ?)").join(" OR ");
        const [result] = await connection.execute(
          `UPDATE users SET phone = CASE id ${cases} ELSE phone END, updated_at = CURRENT_TIMESTAMP
            WHERE role = 'SHIPPER' AND deleted_at IS NULL AND (${conditions})`,
          [
            ...batch.flatMap((account) => [account.id, account.phone]),
            ...batch.flatMap((account) => [account.id, account.email, account.oldPhone])
          ]
        );
        if (Number(result.affectedRows) !== batch.length) throw new Error(`Concurrent account changes detected in batch ${Math.floor(start / BATCH_SIZE) + 1}; rolling back this batch.`);
        await connection.commit();
        updated += batch.length;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      if ((start + batch.length) % 500 === 0 || start + batch.length === pending.length) {
        console.log(`Updated ${updated} of ${pending.length} shipper phone numbers.`);
      }
    }

    const verified = await readAccounts(pool, accounts);
    const phones = accounts.map((account) => verified.get(account.email)?.phone || "");
    if (verified.size !== accounts.length || phones.some((phone) => !isWardShipperPhone(phone)) || new Set(phones).size !== phones.length) {
      throw new Error("Final shipper phone verification failed.");
    }
    const phoneCounts = countPhoneOccurrences(await loadAllPhoneNumbers(pool));
    if (phones.some((phone) => phoneCounts.get(phone) !== 1)) throw new Error("A generated shipper phone number conflicts with another account.");
    console.log(`Completed. Updated ${updated} phone numbers; names, passwords, vehicles, and assignments were not changed.`);
  }
} finally {
  await closeDatabasePool();
}

function assertProductionTarget(config) {
  const host = String(config.host || "").toLowerCase();
  const isTiDB = String(config.source || "").toLowerCase().includes("tidb") || host.endsWith("tidbcloud.com");
  if (config.database !== "n_l_shop" || !isTiDB || !config.ssl || host === "localhost" || host === "127.0.0.1") {
    throw new Error("The phone update script only writes to the verified TLS-enabled TiDB n_l_shop database.");
  }
}

async function assertSchema(pool) {
  const [columns] = await pool.execute(
    "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'shipper_profiles', 'shipper_service_areas')"
  );
  const available = new Set(columns.map((column) => `${column.TABLE_NAME}.${column.COLUMN_NAME}`));
  const required = [
    "users.id", "users.email", "users.phone", "users.role", "users.status", "users.updated_at", "users.deleted_at",
    "shipper_profiles.user_id", "shipper_profiles.service_area",
    "shipper_service_areas.shipper_id", "shipper_service_areas.region_level",
    "shipper_service_areas.region_code", "shipper_service_areas.province_code"
  ];
  for (const column of required) if (!available.has(column)) throw new Error(`Required column ${column} is missing.`);
}

async function readAccounts(pool, wardAccounts) {
  const rowsByEmail = new Map();
  for (let start = 0; start < wardAccounts.length; start += 300) {
    const batch = wardAccounts.slice(start, start + 300);
    const placeholders = batch.map(() => "?").join(",");
    const [rows] = await pool.execute(
      `SELECT u.id, u.email, u.phone, u.role, u.status, u.deleted_at, sp.service_area,
              area.region_code, area.province_code
         FROM users u
         LEFT JOIN shipper_profiles sp ON sp.user_id = u.id
         LEFT JOIN shipper_service_areas area ON area.shipper_id = u.id AND area.region_level = 'ward'
        WHERE u.email IN (${placeholders})`,
      batch.map((account) => account.email)
    );
    for (const row of rows) {
      if (rowsByEmail.has(row.email)) throw new Error(`Duplicate ward coverage records found for account ${row.email}.`);
      rowsByEmail.set(row.email, row);
    }
  }
  return rowsByEmail;
}

async function loadAllPhoneNumbers(pool) {
  const [rows] = await pool.execute("SELECT phone FROM users WHERE phone IS NOT NULL");
  return rows.map((row) => String(row.phone));
}

function countPrefixes(phones) {
  return phones.reduce((counts, phone) => {
    const prefix = phone.slice(0, 2);
    counts[prefix] = (counts[prefix] || 0) + 1;
    return counts;
  }, {});
}

function countPhoneOccurrences(phones) {
  return phones.reduce((counts, phone) => {
    counts.set(phone, (counts.get(phone) || 0) + 1);
    return counts;
  }, new Map());
}
