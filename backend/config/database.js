/**
- MySQL connection configuration.
- It creates a shared mysql2 promise pool for modules that need direct database access.
 */
import { databaseClient } from "../utils/database.util.js";
import { databaseConfig } from "./database.config.js";

// Backwards-compatible export that points at the application's single shared pool.
export const databasePool = databaseClient.getPool();

export async function testDatabaseConnection() {
  const result = await databaseClient.healthCheck();
  return result.healthy;
}

export { databaseConfig };
