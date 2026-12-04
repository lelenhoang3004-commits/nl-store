import { BaseRepository } from "./base.repository.js";

export class BrandRepository extends BaseRepository {
  async listAdmin({ search = "", status = "all", page = 1, limit = 20 } = {}) {
    const conditions = [];
    const params = [];
    if (search) { conditions.push("(b.name LIKE ? OR b.slug LIKE ? OR b.origin LIKE ?)"); params.push(...Array(3).fill(`%${search}%`)); }
    if (["active", "inactive"].includes(status)) { conditions.push("b.status = ?"); params.push(status); }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const pool = this.client.getPool();
    const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM brands b ${where}`, params);
    const offset = (page - 1) * limit;
    const [rows] = await pool.execute(
      `SELECT b.id, b.name, b.slug, b.logo_url AS logoUrl, b.description, b.origin, b.website,
        b.status, b.is_featured AS isFeatured, b.sort_order AS sortOrder, b.created_at AS createdAt,
        (SELECT COUNT(*) FROM products p WHERE p.deleted_at IS NULL AND LOWER(TRIM(p.brand)) = LOWER(b.name)) AS productCount,
        (SELECT COALESCE(SUM(p.sold),0) FROM products p WHERE p.deleted_at IS NULL AND LOWER(TRIM(p.brand)) = LOWER(b.name)) AS unitsSold,
        (SELECT COALESCE(SUM(od.total_price),0) FROM order_details od JOIN orders o ON o.id = od.order_id
          JOIN products p ON p.id = od.product_id WHERE LOWER(TRIM(p.brand)) = LOWER(b.name)
          AND p.deleted_at IS NULL AND o.deleted_at IS NULL AND o.status = 'completed' AND o.payment_status = 'paid') AS revenue
       FROM brands b ${where} ORDER BY b.sort_order ASC, b.name ASC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    return { items: rows.map(normalizeBrand), totalItems: Number(countRows[0]?.total || 0), page, limit };
  }

  async listPublic(limit = 100) {
    const [rows] = await this.client.getPool().execute(
      `SELECT b.id, b.name, b.slug, b.logo_url AS logoUrl, b.description, b.origin, b.website, b.is_featured AS isFeatured,
        (SELECT COUNT(*) FROM products p WHERE p.deleted_at IS NULL AND p.status = 'active' AND LOWER(TRIM(p.brand)) = LOWER(b.name)) AS productCount
       FROM brands b WHERE b.status = 'active' ORDER BY b.is_featured DESC, b.sort_order ASC, b.name ASC LIMIT ${Math.min(Math.max(Number(limit) || 100, 1), 200)}`
    );
    return rows.map(normalizeBrand);
  }

  async findBySlug(slug, connection = null, lock = false) {
    const [rows] = await (connection || this.client.getPool()).execute(
      `SELECT id, name, slug, logo_url AS logoUrl, description, origin, website, status,
        is_featured AS isFeatured, sort_order AS sortOrder FROM brands WHERE slug = ? LIMIT 1${lock ? " FOR UPDATE" : ""}`,
      [slug]
    );
    return rows[0] ? normalizeBrand(rows[0]) : null;
  }

  async findByName(name, connection = null, lock = false) {
    const [rows] = await (connection || this.client.getPool()).execute(
      `SELECT id, name, slug, logo_url AS logoUrl, description, origin, website, status,
        is_featured AS isFeatured, sort_order AS sortOrder FROM brands WHERE LOWER(name) = LOWER(?) LIMIT 1${lock ? " FOR UPDATE" : ""}`,
      [name]
    );
    return rows[0] ? normalizeBrand(rows[0]) : null;
  }

  async findById(id, connection = null, lock = false) {
    const [rows] = await (connection || this.client.getPool()).execute(
      `SELECT id, name, slug, logo_url AS logoUrl, description, origin, website, status,
        is_featured AS isFeatured, sort_order AS sortOrder FROM brands WHERE id = ? LIMIT 1${lock ? " FOR UPDATE" : ""}`, [id]
    );
    return rows[0] ? normalizeBrand(rows[0]) : null;
  }

  async create(payload, actorId, connection) {
    const [result] = await connection.execute(
      `INSERT INTO brands (name, slug, logo_url, description, origin, website, status, is_featured, sort_order, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [payload.name, payload.slug, payload.logoUrl, payload.description, payload.origin, payload.website, payload.status, payload.isFeatured ? 1 : 0, payload.sortOrder, actorId || null]
    );
    return this.findById(result.insertId, connection);
  }

  async update(id, payload, connection) {
    await connection.execute(
      `UPDATE brands SET name = ?, slug = ?, logo_url = ?, description = ?, origin = ?, website = ?,
        status = ?, is_featured = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [payload.name, payload.slug, payload.logoUrl, payload.description, payload.origin, payload.website, payload.status, payload.isFeatured ? 1 : 0, payload.sortOrder, id]
    );
    return this.findById(id, connection);
  }

  async updateStatus(id, status, connection) {
    await connection.execute("UPDATE brands SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, id]);
    return this.findById(id, connection);
  }
}

function normalizeBrand(row) {
  return { ...row, id: Number(row.id), isFeatured: Boolean(row.isFeatured), sortOrder: Number(row.sortOrder || 0),
    productCount: Number(row.productCount || 0), unitsSold: Number(row.unitsSold || 0), revenue: Number(row.revenue || 0) };
}
