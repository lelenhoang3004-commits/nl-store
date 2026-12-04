import "../config/app.config.js";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, unlink, chmod } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { VIETNAM_ADMINISTRATIVE_2025 } from "../../frontend/assets/data/vietnam-administrative-2025.js";
import { createWardShipperNameMap } from "../utils/ward-shipper-names.js";

const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const privateDirectory = resolve(projectRoot, ".private");
const manifestPath = resolve(privateDirectory, "ward-shipper-provision.json");
const credentialsPath = resolve(privateDirectory, "shipper-ward-credentials.csv");
const accountDomain = "accounts.nlstore.invalid";
const batchSize = 100;

if (!process.argv.includes("--provision") || process.env.SHIPPER_WARD_PROVISION_CONFIRM !== "YES") {
  console.error("Provisioning is disabled. Run with --provision and SHIPPER_WARD_PROVISION_CONFIRM=YES after reviewing the target database.");
  process.exit(1);
}

const provinces = validateCatalog(VIETNAM_ADMINISTRATIVE_2025);
const wardRows = provinces.flatMap((province) => province.wards.map((ward) => ({
  provinceCode: String(province.code),
  provinceName: province.name,
  wardCode: String(ward.code),
  wardName: ward.name,
  email: `shipper-ward-${ward.code}@${accountDomain}`,
  serviceArea: `${ward.name}, ${province.name}`
})));
const shipperNameByWard = createWardShipperNameMap(wardRows.map((ward) => ({ code: ward.wardCode, name: ward.wardName })));
const wards = wardRows.map((ward) => ({ ...ward, fullName: shipperNameByWard.get(ward.wardCode) }));

const { databaseConfig } = await import("../config/database.config.js");
const { databaseClient, closeDatabasePool } = await import("../utils/database.util.js");
const { hashPassword } = await import("../utils/password.util.js");

try {
  assertProductionTarget(databaseConfig);
  const pool = databaseClient.getPool();
  const [[databaseRow]] = await pool.execute("SELECT DATABASE() AS current_database");
  if (databaseRow?.current_database !== "n_l_shop") throw new Error("The connected database is not n_l_shop.");
  await assertSchema(pool);

  const [existingPrefixRows] = await pool.execute(
    "SELECT email FROM users WHERE email LIKE ? LIMIT 4000",
    [`shipper-ward-%@${accountDomain}`]
  );
  const existingPrefixCount = existingPrefixRows.length;
  await mkdir(privateDirectory, { recursive: true });
  let manifest = await readManifestIfPresent();
  if (manifest) validateManifest(manifest, wards);
  else {
    if (existingPrefixCount) throw new Error("Generated ward-account emails already exist but no private credential manifest is available. Refusing to guess passwords or modify existing accounts.");
    manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      accounts: wards.map((ward) => ({ ...ward, password: randomBytes(24).toString("base64url") }))
    };
    await writePrivateFile(manifestPath, JSON.stringify(manifest));
  }

  const expectedEmails = new Set(wards.map((ward) => ward.email));
  if (existingPrefixRows.some((row) => !expectedEmails.has(row.email))) throw new Error("A reserved ward-account email is outside the official catalog. Refusing to modify unrelated data.");
  if (existingPrefixCount > wards.length) throw new Error("More reserved ward-account emails exist than the approved region catalog. Refusing to continue.");
  const accounts = manifest.accounts;
  const initialState = await readExistingAccounts(pool, accounts);
  for (const email of initialState.byEmail.keys()) {
    if (!expectedEmails.has(email)) throw new Error("A reserved ward-account email is outside the official catalog. Refusing to modify unrelated data.");
  }
  for (const [index, account] of accounts.entries()) {
    const existing = initialState.byEmail.get(account.email);
    if (!existing) continue;
    if (existing.role !== "SHIPPER" || existing.fullName !== account.fullName || existing.status !== "active") {
      throw new Error(`An existing generated account does not match the approved plan at catalog row ${index + 1}.`);
    }
    if (existing.serviceArea && existing.serviceArea !== account.serviceArea) throw new Error(`A generated account has a different service area at catalog row ${index + 1}.`);
    if (existing.area && (existing.area.regionCode !== account.wardCode || existing.area.provinceCode !== account.provinceCode)) {
      throw new Error(`A generated account has conflicting structured coverage at catalog row ${index + 1}.`);
    }
  }

  const needsPasswordHash = accounts.filter((account) => !initialState.byEmail.has(account.email));
  const passwordHashes = await hashEntries(needsPasswordHash, hashPassword, 4);
  let createdUsers = 0;
  let repairedProfiles = 0;
  let addedAreas = 0;

  for (let start = 0; start < accounts.length; start += batchSize) {
    const batch = accounts.slice(start, start + batchSize);
    const state = await readExistingAccounts(pool, batch);
    const missing = batch.filter((account) => !state.byEmail.has(account.email));
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      if (missing.length) {
        const values = missing.map(() => "(?, ?, NULL, ?, 'SHIPPER', JSON_ARRAY(), 'active')").join(",");
        const params = missing.flatMap((account) => [account.email, account.fullName, passwordHashes.get(account.email)]);
        await connection.execute(
          `INSERT INTO users (email, full_name, phone, password_hash, role, permissions, status) VALUES ${values}`,
          params
        );
        createdUsers += missing.length;
      }

      const userIds = await findUserIds(connection, batch.map((account) => account.email));
      if (userIds.size !== batch.length) throw new Error(`Database verification failed in catalog batch ${Math.floor(start / batchSize) + 1}.`);
      const profileRows = [];
      const areaRows = [];
      for (const account of batch) {
        const userId = userIds.get(account.email);
        const existing = state.byEmail.get(account.email);
        if (!existing?.profileId) {
          profileRows.push([userId, account.serviceArea]);
          repairedProfiles += existing ? 1 : 0;
        } else if (!existing.serviceArea) {
          await connection.execute("UPDATE shipper_profiles SET service_area = ? WHERE user_id = ?", [account.serviceArea, userId]);
        }
        if (!existing?.area) {
          areaRows.push([userId, account.wardCode, account.provinceCode, account.wardName, account.provinceName]);
          addedAreas += 1;
        }
      }
      if (profileRows.length) {
        const values = profileRows.map(() => "(?, NULL, NULL, ?, 1)").join(",");
        await connection.execute(
          `INSERT INTO shipper_profiles (user_id, vehicle_type, vehicle_plate, service_area, is_available) VALUES ${values}`,
          profileRows.flat()
        );
      }
      if (areaRows.length) {
        const values = areaRows.map(() => "(?, 'ward', ?, ?, ?, ?)").join(",");
        await connection.execute(
          `INSERT INTO shipper_service_areas (shipper_id, region_level, region_code, province_code, region_name, province_name) VALUES ${values}`,
          areaRows.flat()
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if ((start + batch.length) % 500 === 0 || start + batch.length === accounts.length) {
      console.log(`Verified ${Math.min(start + batch.length, accounts.length)} of ${accounts.length} region accounts.`);
    }
  }

  const finalState = await readExistingAccounts(pool, accounts);
  const complete = accounts.every((account) => {
    const current = finalState.byEmail.get(account.email);
    return current?.role === "SHIPPER"
      && current.status === "active"
      && current.profileId
      && current.serviceArea === account.serviceArea
      && current.area?.regionCode === account.wardCode
      && current.area?.provinceCode === account.provinceCode;
  });
  if (!complete) throw new Error("Final account verification failed. The private credential manifest was kept to support a safe resume.");

  const [[totals]] = await pool.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'SHIPPER' AND deleted_at IS NULL"
  );
  await writePrivateFile(credentialsPath, toCsv(accounts));
  await unlink(manifestPath).catch(() => {});
  console.log(JSON.stringify({
    completed: accounts.length,
    createdUsers,
    repairedProfiles,
    addedWardCoverageRecords: addedAreas,
    totalActiveShipperAccounts: Number(totals?.total || 0),
    credentialsFile: credentialsPath
  }, null, 2));
} finally {
  await closeDatabasePool();
}

function validateCatalog(catalog) {
  if (!Array.isArray(catalog) || catalog.length !== 34) throw new Error("The administrative catalog must contain all 34 provinces/cities.");
  const wards = catalog.flatMap((province) => province.wards || []);
  const uniqueCodes = new Set(wards.map((ward) => String(ward.code)));
  if (wards.length !== 3321 || uniqueCodes.size !== 3321) throw new Error("The administrative catalog must contain 3,321 unique ward codes.");
  return catalog;
}

function assertProductionTarget(config) {
  const host = String(config.host || "").toLowerCase();
  const isTiDB = String(config.source || "").toLowerCase().includes("tidb") || host.endsWith("tidbcloud.com");
  if (config.database !== "n_l_shop" || !isTiDB || !config.ssl || host === "localhost" || host === "127.0.0.1") {
    throw new Error("The provisioning script only writes to the verified TLS-enabled TiDB n_l_shop database.");
  }
}

async function assertSchema(pool) {
  const required = {
    users: ["email", "full_name", "phone", "password_hash", "role", "permissions", "status", "deleted_at"],
    shipper_profiles: ["user_id", "vehicle_type", "vehicle_plate", "service_area", "is_available"],
    shipper_service_areas: ["shipper_id", "region_level", "region_code", "province_code", "region_name", "province_name"]
  };
  const [tableResult, columnResult] = await Promise.all([
    pool.execute("SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'shipper_profiles', 'shipper_service_areas')"),
    pool.execute("SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'shipper_profiles', 'shipper_service_areas')")
  ]);
  const [tables] = tableResult;
  const [columns] = columnResult;
  const engines = new Map(tables.map((table) => [table.TABLE_NAME, String(table.ENGINE || "").toLowerCase()]));
  const columnSet = new Set(columns.map((column) => `${column.TABLE_NAME}.${column.COLUMN_NAME}`));
  for (const [table, names] of Object.entries(required)) {
    if (engines.get(table) !== "innodb") throw new Error(`Required table ${table} is missing or is not transactional InnoDB.`);
    for (const name of names) if (!columnSet.has(`${table}.${name}`)) throw new Error(`Required column ${table}.${name} is missing.`);
  }
}

async function readManifestIfPresent() {
  try { return JSON.parse(await readFile(manifestPath, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

function validateManifest(manifest, catalog) {
  if (manifest.version !== 1 || !Array.isArray(manifest.accounts) || manifest.accounts.length !== catalog.length) throw new Error("The private provisioning manifest is incomplete or unsupported.");
  const expected = new Map(catalog.map((account) => [account.email, account]));
  for (const account of manifest.accounts) {
    const source = expected.get(account.email);
    if (!source || account.wardCode !== source.wardCode || account.provinceCode !== source.provinceCode || account.fullName !== source.fullName || !/^[A-Za-z0-9_-]{24,80}$/.test(account.password || "")) {
      throw new Error("The private provisioning manifest does not match the approved catalog.");
    }
  }
}

async function readExistingAccounts(executor, accounts) {
  const byEmail = new Map();
  for (let start = 0; start < accounts.length; start += 400) {
    const batch = accounts.slice(start, start + 400);
    const placeholders = batch.map(() => "?").join(",");
    const [users] = await executor.execute(
      `SELECT id, email, full_name, role, status FROM users WHERE email IN (${placeholders})`,
      batch.map((account) => account.email)
    );
    const ids = users.map((user) => Number(user.id));
    const idMap = new Map(users.map((user) => [String(user.id), user]));
    const profileMap = new Map();
    const areaMap = new Map();
    if (ids.length) {
      const idPlaceholders = ids.map(() => "?").join(",");
      const [profiles] = await executor.execute(
        `SELECT user_id, service_area FROM shipper_profiles WHERE user_id IN (${idPlaceholders})`, ids
      );
      for (const profile of profiles) profileMap.set(String(profile.user_id), profile);
      const [areas] = await executor.execute(
        `SELECT shipper_id, region_code, province_code, region_name, province_name FROM shipper_service_areas WHERE region_level = 'ward' AND shipper_id IN (${idPlaceholders})`, ids
      );
      for (const area of areas) {
        const key = String(area.shipper_id);
        if (areaMap.has(key)) throw new Error("A generated ward account has more than one ward coverage record.");
        areaMap.set(key, area);
      }
    }
    for (const user of users) {
      const key = String(user.id);
      const profile = profileMap.get(key);
      const area = areaMap.get(key);
      byEmail.set(user.email, {
        id: Number(user.id), fullName: user.full_name, role: user.role, status: user.status,
        profileId: profile ? Number(profile.user_id) : null,
        serviceArea: profile?.service_area || "",
        area: area ? {
          regionCode: String(area.region_code), provinceCode: String(area.province_code),
          regionName: area.region_name, provinceName: area.province_name
        } : null
      });
    }
  }
  return { byEmail };
}

async function findUserIds(executor, emails) {
  const ids = new Map();
  for (let start = 0; start < emails.length; start += 400) {
    const batch = emails.slice(start, start + 400);
    const placeholders = batch.map(() => "?").join(",");
    const [rows] = await executor.execute(`SELECT id, email FROM users WHERE email IN (${placeholders})`, batch);
    for (const row of rows) ids.set(row.email, Number(row.id));
  }
  return ids;
}

async function hashEntries(accounts, hash, concurrency) {
  const results = new Map();
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, accounts.length) }, async () => {
    while (cursor < accounts.length) {
      const account = accounts[cursor++];
      results.set(account.email, await hash(account.password));
    }
  }));
  return results;
}

async function writePrivateFile(path, contents) {
  await writeFile(path, contents, { encoding: "utf8", mode: 0o600 });
  await chmod(path, 0o600).catch(() => {});
}

function toCsv(accounts) {
  const rows = [["email", "password", "full_name", "ward", "province", "ward_code", "province_code", "account_type"]];
  for (const account of accounts) rows.push([
    account.email, account.password, account.fullName, account.wardName,
    account.provinceName, account.wardCode, account.provinceCode, "placeholder_area_account"
  ]);
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }
