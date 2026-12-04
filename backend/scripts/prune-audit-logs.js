import { databaseClient } from "../utils/database.util.js";

const RETENTION_DAYS = 730;
const BATCH_SIZE = 5000;
const apply = process.argv.includes("--apply");

try {
  const pool = databaseClient.getPool();
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS count FROM audit_logs WHERE created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ${RETENTION_DAYS} DAY)`
  );
  const eligible = Number(rows[0]?.count || 0);
  if (!apply) {
    console.log(`${eligible} audit log records are older than ${RETENTION_DAYS} days. Dry run only; pass --apply to prune in batches.`);
  } else {
    let deleted = 0;
    while (true) {
      const [result] = await pool.execute(
        `DELETE FROM audit_logs WHERE created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ${RETENTION_DAYS} DAY) ORDER BY created_at ASC LIMIT ${BATCH_SIZE}`
      );
      deleted += Number(result.affectedRows || 0);
      if (Number(result.affectedRows || 0) < BATCH_SIZE) break;
    }
    console.log(`Pruned ${deleted} audit log records older than ${RETENTION_DAYS} days.`);
  }
} catch (error) {
  console.error(`Audit log retention job failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await databaseClient.closePool();
}
