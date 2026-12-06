import test from "node:test";
import assert from "node:assert/strict";
import { ChatbotRepository } from "../repositories/chatbot.repository.js";

test("catalog search treats aliases and requested product groups as OR alternatives", async () => {
  const repository = new ChatbotRepository();
  let sql = "";
  let params = [];
  repository.executeProductSelect = async (query, values) => { sql = query; params = values; return []; };

  await repository.searchProducts({
    keywordGroups: [["quần jean", "quần jeans", "quần bò"], ["đồng hồ", "watch"]],
    priceMax: 1_000_000,
    limit: 5
  });

  const whereClause = sql.split("WHERE ")[1].split("ORDER BY")[0];
  assert.match(whereClause, /\)\s+OR\s+\(/);
  assert.doesNotMatch(whereClause, /\)\s+AND\s+\(/);
  assert.ok(params.includes("%quần bò%"));
  assert.ok(params.includes("%watch%"));
  assert.equal(params.at(-1), 1_000_000);
});

test("catalog search can require all user-entered name terms while using safe parameter binding", async () => {
  const repository = new ChatbotRepository();
  let sql = "";
  let params = [];
  repository.executeProductSelect = async (query, values) => { sql = query; params = values; return []; };
  await repository.searchProducts({ requiredKeywords: ["nike", "air"] });
  const whereClause = sql.split("WHERE ")[1].split("ORDER BY")[0];
  assert.match(whereClause, /\)\s+AND\s+\(/);
  assert.ok(params.includes("%nike%"));
  assert.ok(params.includes("%air%"));
});

test("Vietnamese product-group aliases match catalog names with or without diacritics", async () => {
  const repository = new ChatbotRepository();
  let sql = "";
  let params = [];
  repository.executeProductSelect = async (query, values) => { sql = query; params = values; return []; };

  await repository.searchProducts({ keywordGroups: [["áo thun", "ao thun"]] });

  assert.match(sql, /LOWER\(COALESCE\(p\.name, ''\)\) LIKE LOWER\(\?\)/);
  assert.match(sql, /REPLACE\(/);
  assert.ok(params.includes("%áo thun%"));
  assert.ok(params.includes("%ao thun%"));
  assert.equal((sql.match(/\?/g) || []).length, params.length);
});

test("product group lookup matches product identity and excludes cross-sell text and broad tags", async () => {
  const repository = new ChatbotRepository();
  let sql = "";
  repository.executeProductSelect = async (query) => { sql = query; return []; };
  await repository.searchProducts({ keywordGroups: [["đồng hồ", "watch"]] });
  const whereClause = sql.split("WHERE ")[1].split("ORDER BY")[0];
  assert.match(whereClause, /p\.name/);
  assert.match(whereClause, /c\.name/);
  assert.doesNotMatch(whereClause, /p\.tags|p\.short_description|p\.description/);
});
