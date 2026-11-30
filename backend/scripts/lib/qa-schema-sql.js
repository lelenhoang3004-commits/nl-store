const SAFE_QA_DATABASE = /^[A-Za-z0-9_-]{1,64}$/;
const REPAIR_TARGET = /^\s*USE\s+`n_l_shop`\s*;/gim;
const FORBIDDEN_STATEMENTS = /^(?:DROP|DELETE|TRUNCATE|INSERT|REPLACE|UPDATE)\b/i;

export function prepareQaRepairSql(sql, databaseName) {
  const database = String(databaseName || "");
  if (!SAFE_QA_DATABASE.test(database) || !/[_-]qa$/i.test(database) || database.toLowerCase() === "n_l_shop") {
    throw new Error("Refusing to prepare schema SQL for a non-QA database name.");
  }

  const matches = [...String(sql).matchAll(REPAIR_TARGET)];
  if (matches.length !== 1) {
    throw new Error("Reviewed schema repair must contain exactly one n_l_shop target statement.");
  }

  const targetSql = String(sql).replace(REPAIR_TARGET, `USE \`${database}\`;`);
  const statements = splitSqlStatements(targetSql);
  if (!statements.length) throw new Error("Reviewed QA schema repair is empty.");

  for (const statement of statements) {
    const normalized = statement.replace(/\bON\s+UPDATE\s+(?:CURRENT_TIMESTAMP(?:\(\))?|CASCADE|RESTRICT|SET\s+NULL|NO\s+ACTION)\b/ig, "");
    const firstKeyword = normalized.match(/^\s*([A-Za-z]+)/)?.[1]?.toUpperCase();
    if (!new Set(["USE", "SELECT", "CREATE", "ALTER", "SET", "PREPARE", "EXECUTE", "DEALLOCATE"]).has(firstKeyword)) {
      throw new Error("Reviewed QA schema contains an unapproved statement type.");
    }
    if (FORBIDDEN_STATEMENTS.test(normalized)
        || /\bDROP\b|\bTRUNCATE\s+TABLE\b|\bDELETE\s+FROM\b|\bINSERT\s+INTO\b|\bREPLACE\s+INTO\b|\bUPDATE\s+[A-Za-z`]/i.test(normalized)) {
      throw new Error("Reviewed QA schema contains a destructive or data-writing statement.");
    }
  }

  return Object.freeze({
    sql: targetSql,
    statements: Object.freeze(statements),
    expectedTables: Object.freeze([...targetSql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`([^`]+)`/gi)].map((match) => match[1]))
  });
}

export function splitSqlStatements(sql) {
  const statements = [];
  let statement = "";
  let quote = "";
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];

    if (lineComment) {
      if (character === "\n") {
        lineComment = false;
        statement += "\n";
      }
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      statement += character;
      if (character === "\\") {
        statement += next || "";
        index += 1;
      } else if (character === quote && next === quote) {
        statement += next;
        index += 1;
      } else if (character === quote) {
        quote = "";
      }
      continue;
    }

    if (character === "-" && next === "-" && (index + 2 >= sql.length || /\s/.test(sql[index + 2]))) {
      lineComment = true;
      index += 1;
    } else if (character === "#") {
      lineComment = true;
    } else if (character === "/" && next === "*") {
      blockComment = true;
      index += 1;
    } else if (character === "'" || character === "\"" || character === "`") {
      quote = character;
      statement += character;
    } else if (character === ";") {
      if (statement.trim()) statements.push(statement.trim());
      statement = "";
    } else {
      statement += character;
    }
  }

  if (quote || blockComment) throw new Error("QA schema SQL contains an unterminated quote or block comment.");
  if (statement.trim()) statements.push(statement.trim());
  return statements;
}
