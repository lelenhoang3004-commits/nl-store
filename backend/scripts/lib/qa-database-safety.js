const QA_DATABASE_SUFFIX = /[_-]qa$/i;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function assertQaDatabaseEnvironment(databaseConfig, {
  confirmationVariable,
  environment = process.env
} = {}) {
  const host = String(databaseConfig?.host || "").trim();
  const port = String(databaseConfig?.port || "").trim();
  const database = String(databaseConfig?.database || "").trim();
  const user = String(databaseConfig?.user || "").trim();

  if (!confirmationVariable || environment[confirmationVariable] !== "YES") {
    throw new Error("QA operation requires its explicit confirmation variable to be YES.");
  }
  if (!database || database.length > 64 || !/^[A-Za-z0-9_-]+$/.test(database)
      || !QA_DATABASE_SUFFIX.test(database) || database.toLowerCase() === "n_l_shop") {
    throw new Error("QA database name is not an approved QA-only identifier.");
  }
  if (!host || LOCAL_HOSTS.has(host.toLowerCase())) {
    throw new Error("QA database host must match the dedicated remote QA endpoint.");
  }
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("QA database port is invalid.");
  }
  if (!user || user.toLowerCase() === "root") {
    throw new Error("QA operation requires a dedicated, non-root SQL user.");
  }
  if (environment.TIDB_ENABLE_SSL?.toLowerCase() !== "true"
      || !databaseConfig.ssl || databaseConfig.ssl.rejectUnauthorized !== true) {
    throw new Error("QA operation requires explicitly enabled TLS with certificate verification.");
  }

  const confirmations = [
    ["NLSTORE_QA_HOST_CONFIRMED", host],
    ["NLSTORE_QA_PORT_CONFIRMED", port],
    ["NLSTORE_QA_DATABASE_CONFIRMED", database],
    ["NLSTORE_QA_USER_CONFIRMED", user]
  ];
  for (const [name, expected] of confirmations) {
    if (!environment[name] || environment[name] !== expected) {
      throw new Error(`QA target confirmation is missing or does not match: ${name}.`);
    }
  }
  if (environment.NLSTORE_QA_ACCESS_CONFIRMED !== "SCHEMA_ONLY") {
    throw new Error("Verify the SQL user's grants in TiDB Cloud and confirm schema-only access before continuing.");
  }
  if (environment.NLSTORE_QA_CLUSTER_ISOLATED !== "YES") {
    throw new Error("Confirm the QA cluster is isolated from production before continuing.");
  }

  return Object.freeze({ host, port: Number(port), database, user });
}

export async function assertQaConnectionScope(connection, expected) {
  const [identityRows] = await connection.query(
    "SELECT DATABASE() AS database_name, CURRENT_USER() AS current_user"
  );
  const identity = identityRows[0] || {};
  if (String(identity.database_name || "").toLowerCase() !== expected.database.toLowerCase()) {
    throw new Error("Connected database does not match the confirmed QA database; no DDL was run.");
  }

  const authenticatedUser = String(identity.current_user || "").split("@")[0].replace(/^[`'\"]|[`'\"]$/g, "");
  if (authenticatedUser !== expected.user) {
    throw new Error("Connected SQL user does not match the confirmed QA user; no DDL was run.");
  }

  const [grantRows] = await connection.query("SHOW GRANTS");
  assertSchemaOnlyGrants(grantRows, expected.database);
}

export function assertSchemaOnlyGrants(grantRows, databaseName) {
  const grants = (grantRows || []).map((row) => String(Object.values(row || {})[0] || "").trim());
  if (!grants.length) throw new Error("Could not verify SQL user grants; no DDL was run.");

  for (const grant of grants) {
    if (!/^GRANT\s+/i.test(grant) || /\bWITH\s+GRANT\s+OPTION\b/i.test(grant)) {
      throw new Error("SQL grants are not limited to the QA schema; no DDL was run.");
    }

    if (/^GRANT\s+USAGE\s+ON\s+\*\.\*/i.test(grant)) continue;

    const match = grant.match(/\bON\s+(`(?:``|[^`])+`|[A-Za-z0-9_-]+)\.\*\s+TO\b/i);
    if (!match) throw new Error("SQL grants are not limited to the QA schema; no DDL was run.");

    const grantedDatabase = match[1].startsWith("`")
      ? match[1].slice(1, -1).replace(/``/g, "`")
      : match[1];
    if (grantedDatabase.toLowerCase() !== String(databaseName).toLowerCase()) {
      throw new Error("SQL user has a grant outside the confirmed QA schema; no DDL was run.");
    }
  }

  return true;
}
