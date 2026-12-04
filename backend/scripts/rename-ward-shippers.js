import "../config/app.config.js";
import { VIETNAM_ADMINISTRATIVE_2025 } from "../../frontend/assets/data/vietnam-administrative-2025.js";
import { createWardShipperNameMap } from "../utils/ward-shipper-names.js";

const accountDomain = "accounts.nlstore.invalid";
const batchSize = 100;
const applyChanges = process.argv.includes("--apply");

if (applyChanges && process.env.WARD_SHIPPER_RENAME_CONFIRM !== "YES") {
  console.error("Name updates are disabled. Set WARD_SHIPPER_RENAME_CONFIRM=YES after reviewing the --plan output.");
  process.exit(1);
}

const wards = VIETNAM_ADMINISTRATIVE_2025.flatMap((province) => province.wards.map((ward) => ({
  provinceCode: String(province.code), provinceName: province.name,
  wardCode: String(ward.code), wardName: ward.name,
  email: `shipper-ward-${ward.code}@${accountDomain}`,
  serviceArea: `${ward.name}, ${province.name}`
})));
if (wards.length !== 3321 || new Set(wards.map((ward) => ward.wardCode)).size !== 3321) {
  throw new Error("The official catalog must contain exactly 3,321 unique wards.");
}
const shipperNameByWard = createWardShipperNameMap(wards.map((ward) => ({ code: ward.wardCode, name: ward.wardName })));
const accounts = wards.map((ward) => ({ ...ward, fullName: shipperNameByWard.get(ward.wardCode) }));

const { databaseConfig } = await import("../config/database.config.js");
const { databaseClient, closeDatabasePool } = await import("../utils/database.util.js");

try {
  assertProductionTarget(databaseConfig);
  const pool = databaseClient.getPool();
  const [[databaseRow]] = await pool.execute("SELECT DATABASE() AS current_database");
  if (databaseRow?.current_database !== "n_l_shop") throw new Error("The connected database is not n_l_shop.");
  await assertSchema(pool);

  const existing = await readAccounts(pool, accounts);
  const updates = [];
  for (const account of accounts) {
    const row = existing.get(account.email);
    if (!row) throw new Error(`Generated shipper account is missing for ward ${account.wardCode}.`);
    if (row.role !== "SHIPPER" || row.deleted_at !== null) throw new Error(`Account ${account.email} is not an active, non-deleted shipper record.`);
    if (row.service_area !== account.serviceArea || String(row.region_code) !== account.wardCode || String(row.province_code) !== account.provinceCode) {
      throw new Error(`Account ${account.email} has unexpected service-area data; refusing to rename accounts.`);
    }

    const oldName = `N&L Shipper - ${account.wardName}`;
    if (row.full_name === oldName) updates.push({ id: Number(row.id), email: account.email, oldName, fullName: account.fullName });
    else if (row.full_name !== account.fullName) throw new Error(`Account ${account.email} has a custom name; refusing to overwrite it.`);
  }

  console.log(JSON.stringify({
    mode: applyChanges ? "apply" : "plan",
    accountsChecked: accounts.length,
    namesToUpdate: updates.length,
    alreadyUpdated: accounts.length - updates.length,
    examples: updates.slice(0, 12).map(({ email, fullName }) => ({ email, fullName }))
  }, null, 2));

  if (applyChanges) {
    let renamed = 0;
    for (let start = 0; start < updates.length; start += batchSize) {
      const batch = updates.slice(start, start + batchSize);
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        for (const update of batch) {
          const [result] = await connection.execute(
            "UPDATE users SET full_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND email = ? AND full_name = ? AND role = 'SHIPPER'",
            [update.fullName, update.id, update.email, update.oldName]
          );
          if (Number(result.affectedRows) !== 1) throw new Error(`Account ${update.email} changed after preflight; this batch has been rolled back.`);
        }
        await connection.commit();
        renamed += batch.length;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      console.log(`Renamed ${renamed} of ${updates.length} generated shipper accounts.`);
    }
    console.log(`Completed. Updated ${renamed} shipper display names; passwords, roles, phones, vehicles, and assignments were not changed.`);
  }
} finally {
  await closeDatabasePool();
}

function assertProductionTarget(config) {
  const host = String(config.host || "").toLowerCase();
  const isTiDB = String(config.source || "").toLowerCase().includes("tidb") || host.endsWith("tidbcloud.com");
  if (config.database !== "n_l_shop" || !isTiDB || !config.ssl || host === "localhost" || host === "127.0.0.1") {
    throw new Error("The rename script only writes to the verified TLS-enabled TiDB n_l_shop database.");
  }
}

async function assertSchema(pool) {
  const [columns] = await pool.execute(
    "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'shipper_profiles', 'shipper_service_areas')"
  );
  const available = new Set(columns.map((column) => `${column.TABLE_NAME}.${column.COLUMN_NAME}`));
  const required = [
    "users.id", "users.email", "users.full_name", "users.role", "users.updated_at", "users.deleted_at",
    "shipper_profiles.user_id", "shipper_profiles.service_area",
    "shipper_service_areas.shipper_id", "shipper_service_areas.region_level",
    "shipper_service_areas.region_code", "shipper_service_areas.province_code"
  ];
  for (const column of required) if (!available.has(column)) throw new Error(`Required column ${column} is missing.`);
}

async function readAccounts(pool, accountRows) {
  const results = new Map();
  for (let start = 0; start < accountRows.length; start += 300) {
    const batch = accountRows.slice(start, start + 300);
    const placeholders = batch.map(() => "?").join(",");
    const [rows] = await pool.execute(
      `SELECT u.id, u.email, u.full_name, u.role, u.deleted_at, sp.service_area,
              area.region_code, area.province_code
         FROM users u
         LEFT JOIN shipper_profiles sp ON sp.user_id = u.id
         LEFT JOIN shipper_service_areas area ON area.shipper_id = u.id AND area.region_level = 'ward'
        WHERE u.email IN (${placeholders})`,
      batch.map((account) => account.email)
    );
    for (const row of rows) {
      if (results.has(row.email)) throw new Error(`Duplicate shipper area rows found for ${row.email}.`);
      results.set(row.email, row);
    }
  }
  return results;
}
