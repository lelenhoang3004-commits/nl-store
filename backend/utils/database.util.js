/**
 * MySQL database client.
 * This layer owns the connection pool lifecycle, health checks, and transaction wrapper.
 * It intentionally does not contain business CRUD methods or SQL queries.
 */
import mysql from "mysql2/promise";
import { databaseConfig } from "../config/database.config.js";
import { AppError } from "./app-error.util.js";
import { logger } from "./logger.util.js";

const BASE_REQUIRED_SCHEMA_TABLES = Object.freeze([
  "users", "categories", "products", "carts", "cart_items", "orders", "order_details", "customer_addresses",
  "order_histories", "order_transactions", "payment_methods", "payment_transactions",
  "payment_histories", "product_variants", "vouchers", "newsletter_subscribers", "phone_otps",
  "wishlist_items", "notifications", "notification_reads", "user_social_connections", "user_payment_methods",
  "password_reset_tokens", "product_reviews", "product_review_media", "inventory_movements",
  "shipper_profiles", "shipments", "shipment_events", "shipment_cod_collections", "shipper_service_areas", "audit_logs",
  "customer_size_profiles", "product_size_charts"
]);

export class DatabaseClient {
  constructor(config, poolFactory = mysql.createPool) {
    this.config = config;
    this.poolConfig = createPoolConfig(config);
    this.poolFactory = poolFactory;
    this.pool = null;
    this.closePromise = null;
  }

  getPool() {
    if (!this.pool) {
      this.pool = this.poolFactory(this.poolConfig);
      logger.info("MySQL connection pool initialized.", {
        host: this.poolConfig.host,
        port: this.poolConfig.port,
        database: this.poolConfig.database,
        source: this.config.source,
        connectionLimit: this.poolConfig.connectionLimit
      });
    }

    return this.pool;
  }

  async getConnection() {
    let pendingConnection;
    try {
      pendingConnection = this.getPool().getConnection();
      return await withTimeout(
        pendingConnection,
        this.config.acquireTimeout,
        "Timed out while acquiring a MySQL connection."
      );
    } catch (error) {
      if (pendingConnection) {
        pendingConnection.then((connection) => connection.release()).catch(() => {});
      }
      logger.error("Unable to acquire MySQL connection.", error.message);
      throw new AppError("Database connection is unavailable.", 503, "DATABASE_CONNECTION_UNAVAILABLE");
    }
  }

  async healthCheck() {
    try {
      const requiredTables = getRequiredSchemaTables();
      const [rows] = await withTimeout(
        this.getPool().execute(
          `SELECT LOWER(table_name) AS table_name FROM information_schema.tables
           WHERE table_schema = ? AND table_name IN (${requiredTables.map(() => "?").join(", ")})`,
          [this.config.database, ...requiredTables]
        ),
        this.config.healthCheckTimeout,
        "Database schema health check timed out."
      );
      const missingTables = findMissingRequiredTables(rows, requiredTables);

      if (missingTables.length) {
        return {
          healthy: false,
          message: "Database schema is incomplete.",
          missingTables
        };
      }

      const [ratingColumns] = await withTimeout(
        this.getPool().execute(
          `SELECT LOWER(column_name) AS column_name, LOWER(is_nullable) AS is_nullable FROM information_schema.columns
           WHERE table_schema = ? AND table_name = 'products' AND column_name IN ('rating_average', 'rating_count')`,
          [this.config.database]
        ),
        this.config.healthCheckTimeout,
        "Timed out while checking product review schema."
      );
      const missingColumns = findMissingProductRatingColumns(ratingColumns);
      if (missingColumns.length) {
        return {
          healthy: false,
          message: "Product review schema is incomplete.",
          missingTables: [],
          missingColumns
        };
      }

      const [reviewColumns] = await withTimeout(
        this.getPool().execute(
          `SELECT LOWER(column_name) AS column_name, LOWER(is_nullable) AS is_nullable FROM information_schema.columns
           WHERE table_schema = ? AND table_name = 'product_reviews' AND column_name IN ('rating', 'review_status')`,
          [this.config.database]
        ),
        this.config.healthCheckTimeout,
        "Timed out while checking split product rating and review schema."
      );
      const missingReviewColumns = findMissingSplitReviewColumns(reviewColumns);
      if (missingReviewColumns.length) {
        return {
          healthy: false,
          message: "Split product rating and review schema is incomplete.",
          missingTables: [],
          missingColumns: missingReviewColumns
        };
      }

      return {
        healthy: true,
        message: "MySQL connection pool is healthy."
      };
    } catch (error) {
      logger.error("MySQL health check failed.", error.message);

      return {
        healthy: false,
        message: error.message
      };
    }
  }

  async withTransaction(callback) {
    const connection = await this.getConnection();

    try {
      await connection.beginTransaction();
      const result = await callback(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      logger.error("MySQL transaction rolled back.", error.message);
      throw error;
    } finally {
      connection.release();
    }
  }

  async closePool() {
    if (this.closePromise) return this.closePromise;
    const pool = this.pool;
    if (!pool) return;
    this.pool = null;
    this.closePromise = Promise.resolve(pool.end())
      .then(() => logger.info("MySQL connection pool closed."))
      .finally(() => { this.closePromise = null; });
    return this.closePromise;
  }
}

export const databaseClient = new DatabaseClient(databaseConfig);

export async function withTransaction(callback) {
  return databaseClient.withTransaction(callback);
}

export async function checkDatabaseHealth() {
  return databaseClient.healthCheck();
}

export async function closeDatabasePool() {
  return databaseClient.closePool();
}

export function getRequiredSchemaTables(checkoutIdempotencyEnabled = process.env.CHECKOUT_IDEMPOTENCY_ENABLED === "true") {
  if (!checkoutIdempotencyEnabled) return [...BASE_REQUIRED_SCHEMA_TABLES];
  const index = BASE_REQUIRED_SCHEMA_TABLES.indexOf("payment_methods");
  const requiredTables = [...BASE_REQUIRED_SCHEMA_TABLES];
  requiredTables.splice(index, 0, "checkout_idempotency");
  return requiredTables;
}

export function findMissingRequiredTables(rows, requiredTables = getRequiredSchemaTables()) {
  const presentTables = new Set(rows.map((row) => String(row.table_name).toLowerCase()));
  return requiredTables.filter((table) => !presentTables.has(table));
}

export function findMissingProductRatingColumns(rows) {
  const columns = new Map(rows.map((row) => [
    String(row.column_name ?? row.COLUMN_NAME).toLowerCase(),
    String(row.is_nullable ?? row.IS_NULLABLE ?? "NO").toUpperCase()
  ]));
  const missing = [];
  if (!columns.has("rating_average")) missing.push("products.rating_average");
  else if (columns.get("rating_average") !== "YES") missing.push("products.rating_average (must be nullable)");
  if (!columns.has("rating_count")) missing.push("products.rating_count");
  return missing;
}

export function findMissingSplitReviewColumns(rows) {
  const columns = new Map(rows.map((row) => [
    String(row.column_name ?? row.COLUMN_NAME).toLowerCase(),
    String(row.is_nullable ?? row.IS_NULLABLE ?? "NO").toUpperCase()
  ]));
  const missing = [];
  if (!columns.has("rating")) missing.push("product_reviews.rating");
  else if (columns.get("rating") !== "YES") missing.push("product_reviews.rating (must be nullable)");
  if (!columns.has("review_status")) missing.push("product_reviews.review_status");
  return missing;
}

function withTimeout(promise, timeout, timeoutMessage) {
  let timer = null;

  const timeoutPromise = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeout);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

function createPoolConfig(config) {
  const {
    acquireTimeout,
    healthCheckTimeout,
    source,
    ...poolConfig
  } = config;

  return poolConfig;
}



