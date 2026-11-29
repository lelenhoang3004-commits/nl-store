/**
 * MySQL-compatible database configuration for local MySQL/MariaDB and TiDB Cloud.
 * This file only normalizes database environment variables; no connection is opened and no SQL is executed here.
 */
import { readFileSync } from "node:fs";

const databaseUrl = process.env.TIDB_DATABASE_URL
  || process.env.TIDB_URL
  || process.env.MYSQL_URL
  || process.env.DATABASE_URL
  || process.env.MYSQL_PUBLIC_URL
  || "";
const urlConfig = parseMysqlUrl(databaseUrl);
const configuredHost = process.env.TIDB_HOST || process.env.DB_HOST || urlConfig.host || "127.0.0.1";
const sslDefault = process.env.NODE_ENV === "production"
  || !["localhost", "127.0.0.1", "::1"].includes(configuredHost.toLowerCase());
const sslEnabled = parseBoolean(
  process.env.TIDB_ENABLE_SSL ?? process.env.DB_SSL_ENABLED,
  sslDefault
);
const caPath = process.env.TIDB_CA_PATH || process.env.DB_SSL_CA_PATH || "";

const ssl = sslEnabled
  ? {
      minVersion: "TLSv1.2",
      rejectUnauthorized: true,
      ...(caPath ? { ca: readCaCertificate(caPath) } : {})
    }
  : false;

export const databaseConfig = Object.freeze({
  host: configuredHost,
  port: Number(process.env.TIDB_PORT || process.env.DB_PORT || urlConfig.port || (process.env.TIDB_HOST ? 4000 : 3306)),
  user: process.env.TIDB_USER || process.env.DB_USER || urlConfig.user || "root",
  password: process.env.TIDB_PASSWORD ?? process.env.DB_PASSWORD ?? urlConfig.password ?? "",
  database: process.env.TIDB_DATABASE || process.env.DB_NAME || urlConfig.database || "n_l_shop",
  ssl,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  maxIdle: Number(process.env.DB_MAX_IDLE || 10),
  idleTimeout: Number(process.env.DB_IDLE_TIMEOUT || 60000),
  queueLimit: 0,
  connectTimeout: Number(process.env.DB_CONNECT_TIMEOUT || 10000),
  acquireTimeout: Number(process.env.DB_ACQUIRE_TIMEOUT || 10000),
  healthCheckTimeout: Number(process.env.DB_HEALTH_CHECK_TIMEOUT || 3000),
  reconnectDelay: Number(process.env.DB_RECONNECT_DELAY || 2000),
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  charset: "utf8mb4",
  timezone: "Z",
  source: getDatabaseSource(urlConfig.source)
});

function readCaCertificate(path) {
  if (!path) return undefined;

  try {
    return readFileSync(path);
  } catch {
    throw new Error("Could not read the TiDB TLS CA certificate. Check TIDB_CA_PATH on the hosting service.");
  }
}

function getDatabaseSource(urlSource) {
  if (process.env.TIDB_HOST || process.env.TIDB_DATABASE) return "TIDB_*";
  if (process.env.DB_HOST || process.env.DB_NAME) return "DB_*";
  return urlSource || "default";
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === "") return fallback;
  return String(value).toLowerCase() === "true";
}

function parseMysqlUrl(value) {
  if (!value) return {};

  try {
    const url = new URL(value);
    if (!["mysql:", "mysql2:"].includes(url.protocol)) return {};

    return {
      host: url.hostname,
      port: url.port ? Number(url.port) : (process.env.TIDB_DATABASE_URL || process.env.TIDB_URL ? 4000 : 3306),
      user: decodeURIComponent(url.username || ""),
      password: decodeURIComponent(url.password || ""),
      database: decodeURIComponent(url.pathname.replace(/^\//, "")),
      source: process.env.TIDB_DATABASE_URL ? "TIDB_DATABASE_URL"
        : process.env.TIDB_URL ? "TIDB_URL"
          : process.env.MYSQL_URL ? "MYSQL_URL"
            : process.env.DATABASE_URL ? "DATABASE_URL" : "MYSQL_PUBLIC_URL"
    };
  } catch {
    return {};
  }
}
