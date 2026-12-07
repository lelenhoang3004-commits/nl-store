export async function hasDatabaseColumn(execute, tableName, columnName) {
  const [rows] = await execute(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?
     LIMIT 1`,
    [tableName, columnName]
  );

  return rows.length > 0;
}

export async function selectOptionalColumn(execute, { tableName, columnName, tableAlias = "" }) {
  const exists = await hasDatabaseColumn(execute, tableName, columnName);
  return exists
    ? `${tableAlias ? `${tableAlias}.` : ""}${columnName}`
    : `0 AS ${columnName}`;
}
