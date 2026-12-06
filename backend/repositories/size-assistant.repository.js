import { BaseRepository } from "./base.repository.js";
import { parseChartPayload } from "../utils/size-assistant.util.js";

export class SizeAssistantRepository extends BaseRepository {
  async listProfiles(userId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT id, profile_name, gender, fit_preference, measurements, created_at, updated_at
       FROM customer_size_profiles WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC`, [userId]
    );
    return rows.map((row) => ({ ...row, measurements: parseJson(row.measurements) }));
  }

  async findProfile(userId, profileId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT id, user_id, profile_name, gender, fit_preference, measurements, created_at, updated_at
       FROM customer_size_profiles WHERE user_id = ? AND id = ? AND deleted_at IS NULL LIMIT 1`, [userId, profileId]
    );
    return rows[0] ? { ...rows[0], measurements: parseJson(rows[0].measurements) } : null;
  }

  async createProfile(userId, data) {
    const [result] = await this.client.getPool().execute(
      `INSERT INTO customer_size_profiles (user_id, profile_name, gender, fit_preference, measurements) VALUES (?, ?, ?, ?, ?)`,
      [userId, data.profileName, data.gender, data.fitPreference, JSON.stringify(data.measurements)]
    );
    return this.findProfile(userId, result.insertId);
  }

  async updateProfile(userId, profileId, data) {
    const [result] = await this.client.getPool().execute(
      `UPDATE customer_size_profiles SET profile_name = ?, gender = ?, fit_preference = ?, measurements = ?, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND id = ? AND deleted_at IS NULL`,
      [data.profileName, data.gender, data.fitPreference, JSON.stringify(data.measurements), userId, profileId]
    );
    return result.affectedRows ? this.findProfile(userId, profileId) : null;
  }

  async deleteProfile(userId, profileId) {
    const [result] = await this.client.getPool().execute(
      `UPDATE customer_size_profiles SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND id = ? AND deleted_at IS NULL`, [userId, profileId]
    );
    return result.affectedRows > 0;
  }

  async findPublishedProductContext(productId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT p.id, p.category_id, p.brand FROM products p WHERE p.id = ? AND p.status = 'active' AND p.deleted_at IS NULL LIMIT 1`, [productId]
    );
    return rows[0] || null;
  }

  async scopeExists(scopeType, scopeValue) {
    const pool = this.client.getPool();
    const sql = scopeType === "product"
      ? "SELECT id FROM products WHERE id = ? AND deleted_at IS NULL LIMIT 1"
      : scopeType === "category"
        ? "SELECT id FROM categories WHERE id = ? AND deleted_at IS NULL LIMIT 1"
        : "SELECT id FROM products WHERE brand IS NOT NULL AND LOWER(TRIM(brand)) = LOWER(TRIM(?)) AND deleted_at IS NULL LIMIT 1";
    const [rows] = await pool.execute(sql, [scopeValue]);
    return rows.length > 0;
  }

  async findChartForProduct(productId, gender = "unisex") {
    const [rows] = await this.client.getPool().execute(
      `SELECT c.id, c.scope_type AS scopeType, c.scope_value AS scopeValue, c.gender, c.title,
              c.measurement_type AS measurementType, c.unit, c.rows_json AS chartRows, c.updated_at AS updatedAt
       FROM products p
       JOIN product_size_charts c ON c.deleted_at IS NULL AND c.status = 'active' AND c.gender IN (?, 'unisex')
        AND ((c.scope_type = 'product' AND CAST(c.scope_value AS UNSIGNED) = p.id)
          OR (c.scope_type = 'category' AND CAST(c.scope_value AS UNSIGNED) = p.category_id)
          OR (c.scope_type = 'brand' AND LOWER(TRIM(c.scope_value)) COLLATE utf8mb4_general_ci = LOWER(TRIM(p.brand)) COLLATE utf8mb4_general_ci))
       WHERE p.id = ? AND p.status = 'active' AND p.deleted_at IS NULL
       ORDER BY CASE c.scope_type WHEN 'product' THEN 1 WHEN 'category' THEN 2 ELSE 3 END,
                CASE WHEN c.gender = ? THEN 0 ELSE 1 END, c.updated_at DESC, c.id DESC LIMIT 1`, [gender, productId, gender]
    );
    return rows[0] ? normalizeChartRecord(rows[0]) : null;
  }

  async listProductVariants(productId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT id, size, color, stock, status FROM product_variants
       WHERE product_id = ? AND deleted_at IS NULL AND size IS NOT NULL AND TRIM(size) <> ''`, [productId]
    );
    return rows;
  }

  async listCharts({ search = "", status = "", limit = 100 } = {}) {
    const clauses = ["c.deleted_at IS NULL"];
    const params = [];
    if (status && ["active", "inactive"].includes(status)) { clauses.push("c.status = ?"); params.push(status); }
    if (search) {
      const term = `%${String(search).slice(0, 100)}%`;
      clauses.push("(c.title LIKE ? OR c.scope_value LIKE ? OR p.name LIKE ? OR cat.name LIKE ?)");
      params.push(term, term, term, term);
    }
    const pool = this.client.getPool();
    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM product_size_charts c
       LEFT JOIN products p ON c.scope_type = 'product' AND p.id = CAST(c.scope_value AS UNSIGNED)
       LEFT JOIN categories cat ON c.scope_type = 'category' AND cat.id = CAST(c.scope_value AS UNSIGNED)
       WHERE ${clauses.join(" AND ")}`, params
    );
    const [rows] = await pool.execute(
      `SELECT c.id, c.scope_type AS scopeType, c.scope_value AS scopeValue, c.gender, c.title,
              c.measurement_type AS measurementType, c.unit, c.rows_json AS chartRows, c.status,
              c.created_at AS createdAt, c.updated_at AS updatedAt,
              p.name AS productName, cat.name AS categoryName
       FROM product_size_charts c
       LEFT JOIN products p ON c.scope_type = 'product' AND p.id = CAST(c.scope_value AS UNSIGNED)
       LEFT JOIN categories cat ON c.scope_type = 'category' AND cat.id = CAST(c.scope_value AS UNSIGNED)
       WHERE ${clauses.join(" AND ")} ORDER BY c.updated_at DESC, c.id DESC LIMIT ${Math.floor(limit)}`, params
    );
    return { items: rows.map(normalizeChartRecord), total: Number(countRows[0]?.total || 0) };
  }

  async findChart(id) {
    const [rows] = await this.client.getPool().execute(
      `SELECT id, scope_type AS scopeType, scope_value AS scopeValue, gender, title,
              measurement_type AS measurementType, unit, rows_json AS chartRows, status
       FROM product_size_charts WHERE id = ? AND deleted_at IS NULL LIMIT 1`, [id]
    );
    return rows[0] ? normalizeChartRecord(rows[0]) : null;
  }

  async findActiveChartForScope(scopeType, scopeValue, gender, excludeId = null) {
    const [rows] = await this.client.getPool().execute(
      `SELECT id FROM product_size_charts WHERE scope_type = ? AND scope_value = ? AND gender = ?
       AND status = 'active' AND deleted_at IS NULL AND (? IS NULL OR id <> ?) LIMIT 1`,
      [scopeType, scopeValue, gender, excludeId, excludeId]
    );
    return rows[0] || null;
  }

  async createChart(data, actorId) {
    const [result] = await this.client.getPool().execute(
      `INSERT INTO product_size_charts
       (scope_type, scope_value, gender, title, measurement_type, unit, rows_json, status, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.scopeType, data.scopeValue, data.gender, data.title, data.measurementType, data.unit,
        JSON.stringify(serializeChartRows(data)), data.status, actorId, actorId]
    );
    return this.findChart(result.insertId);
  }

  async updateChart(id, data, actorId) {
    await this.client.getPool().execute(
      `UPDATE product_size_charts SET scope_type = ?, scope_value = ?, gender = ?, title = ?,
       measurement_type = ?, unit = ?, rows_json = ?, status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND deleted_at IS NULL`,
      [data.scopeType, data.scopeValue, data.gender, data.title, data.measurementType, data.unit,
        JSON.stringify(serializeChartRows(data)), data.status, actorId, id]
    );
    return this.findChart(id);
  }

  async setChartStatus(id, status, actorId) {
    const [result] = await this.client.getPool().execute(
      `UPDATE product_size_charts SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND deleted_at IS NULL`, [status, actorId, id]
    );
    return result.affectedRows ? this.findChart(id) : null;
  }

  async getCoverageStats() {
    const [[chartCounts]] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS totalCharts, SUM(status = 'active') AS activeCharts
       FROM product_size_charts WHERE deleted_at IS NULL`
    );
    const [[productCounts]] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS totalProducts,
       SUM(NOT EXISTS (SELECT 1 FROM product_size_charts c WHERE c.status = 'active' AND c.deleted_at IS NULL
         AND ((c.scope_type = 'product' AND CAST(c.scope_value AS UNSIGNED) = p.id)
           OR (c.scope_type = 'category' AND CAST(c.scope_value AS UNSIGNED) = p.category_id)
           OR (c.scope_type = 'brand' AND LOWER(TRIM(c.scope_value)) COLLATE utf8mb4_general_ci = LOWER(TRIM(p.brand)) COLLATE utf8mb4_general_ci)))) AS productsWithoutChart
       FROM products p WHERE p.status = 'active' AND p.deleted_at IS NULL`
    );
    return {
      totalCharts: Number(chartCounts?.totalCharts || 0),
      activeCharts: Number(chartCounts?.activeCharts || 0),
      totalProducts: Number(productCounts?.totalProducts || 0),
      productsWithoutChart: Number(productCounts?.productsWithoutChart || 0)
    };
  }
}

function normalizeChartRecord(row) {
  const payload = parseChartPayload(row.chartRows ?? row.rows);
  return { ...row, fields: payload.fields, rows: payload.rows };
}

function serializeChartRows(data) {
  return { version: 2, fields: data.fields || [], rows: data.rows || [] };
}

function parseJson(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") return {};
  try { return JSON.parse(value); } catch { return {}; }
}
