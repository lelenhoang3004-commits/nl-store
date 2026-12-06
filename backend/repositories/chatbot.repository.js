import { BaseRepository } from "./base.repository.js";
import { normalizeSqlParams } from "../utils/sql-query.util.js";

const PRODUCT_COLUMNS = `
  p.id,
  p.name,
  p.slug,
  p.sku,
  c.name AS category_name,
  c.slug AS category_slug,
  p.brand,
  p.short_description,
  p.description,
  p.price,
  p.sale_price,
  p.stock,
  p.status,
  p.thumbnail_url,
  p.tags,
  p.product_attributes
`;

const SEARCH_COLUMNS = ["p.name", "p.slug", "p.sku", "p.brand", "c.name", "c.slug"];
const VIETNAMESE_SEARCH_FOLDS = [
  ["àáạảãâầấậẩẫăằắặẳẵ", "a"],
  ["èéẹẻẽêềếệểễ", "e"],
  ["ìíịỉĩ", "i"],
  ["òóọỏõôồốộổỗơờớợởỡ", "o"],
  ["ùúụủũưừứựửữ", "u"],
  ["ỳýỵỷỹ", "y"],
  ["đ", "d"]
];

function createAccentFoldSql(column) {
  return VIETNAMESE_SEARCH_FOLDS.reduce((expression, [characters, replacement]) => {
    return Array.from(characters).reduce(
      (current, character) => `REPLACE(${current}, '${character}', '${replacement}')`,
      expression
    );
  }, `LOWER(COALESCE(${column}, ''))`);
}

function normalizeSearchTerm(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, (character) => character === "Đ" ? "D" : "d")
    .toLowerCase();
}

export class ChatbotRepository extends BaseRepository {
  async searchProducts({ keywords = [], keywordGroups = [], requiredKeywords = [], color = "", size = "", priceMin = null, priceMax = null, limit = 5 } = {}) {
    const conditions = ["p.deleted_at IS NULL", "p.status = 'active'"];
    const params = [];
    // Keep catalog matching tied to product identity. Long descriptions often mention other
    // items (for example, an outfit suggestion) and can return unrelated products.
    const searchableColumns = SEARCH_COLUMNS;

    const groups = [
      ...(Array.isArray(keywordGroups) ? keywordGroups : []),
      ...(keywords.length ? [keywords] : [])
    ].map((group) => {
      const seen = new Set();
      return (Array.isArray(group) ? group : [group])
        .map((item) => String(item || "").trim())
        .filter((item) => {
          if (!item) return false;
          const normalized = normalizeSearchTerm(item);
          if (seen.has(normalized)) return false;
          seen.add(normalized);
          return true;
        })
        .slice(0, 12);
    })
      .filter((group) => group.length).slice(0, 5);
    if (groups.length) {
      const groupConditions = groups.map((group) => `(${group.map(() => `(${searchableColumns.map((column) => `LOWER(COALESCE(${column}, '')) LIKE LOWER(?)`).concat(searchableColumns.map((column) => `${createAccentFoldSql(column)} LIKE ?`)).join(" OR ")})`).join(" OR ")})`);
      conditions.push(`(${groupConditions.join(" OR ")})`);
      groups.forEach((group) => group.forEach((keyword) => {
        searchableColumns.forEach(() => params.push(`%${keyword}%`));
        searchableColumns.forEach(() => params.push(`%${normalizeSearchTerm(keyword)}%`));
      }));
    }
    for (const term of [...new Set((Array.isArray(requiredKeywords) ? requiredKeywords : []).map((item) => String(item || "").trim()).filter(Boolean))].slice(0, 6)) {
      conditions.push(`(${searchableColumns.map((column) => `LOWER(COALESCE(${column}, '')) LIKE LOWER(?)`).concat(searchableColumns.map((column) => `${createAccentFoldSql(column)} LIKE ?`)).join(" OR ")})`);
      searchableColumns.forEach(() => params.push(`%${term}%`));
      searchableColumns.forEach(() => params.push(`%${normalizeSearchTerm(term)}%`));
    }
    for (const term of [color, size].map((item) => String(item || "").trim()).filter(Boolean).slice(0, 2)) {
      conditions.push(`(${searchableColumns.map((column) => `LOWER(COALESCE(${column}, '')) LIKE LOWER(?)`).concat(searchableColumns.map((column) => `${createAccentFoldSql(column)} LIKE ?`)).join(" OR ")})`);
      searchableColumns.forEach(() => params.push(`%${term}%`));
      searchableColumns.forEach(() => params.push(`%${normalizeSearchTerm(term)}%`));
    }

    if (Number.isFinite(Number(priceMax)) && Number(priceMax) > 0) {
      conditions.push("COALESCE(NULLIF(p.sale_price, 0), p.price) <= ?");
      params.push(Number(priceMax));
    }

    if (Number.isFinite(Number(priceMin)) && Number(priceMin) > 0) {
      conditions.push("COALESCE(NULLIF(p.sale_price, 0), p.price) >= ?");
      params.push(Number(priceMin));
    }

    const rows = await this.executeProductSelect(
      `SELECT ${PRODUCT_COLUMNS}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
      WHERE ${conditions.join(" AND ")}
      ORDER BY
        CASE WHEN p.stock > 0 THEN 0 ELSE 1 END,
        p.sold DESC,
        p.created_at DESC
      LIMIT ${Math.min(Math.max(Number(limit) || 5, 1), 5)}`,
      params
    );

    return rows.map(mapProduct);
  }

  async getActiveProductsByIds(ids = []) {
    const productIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 5);
    if (!productIds.length) return [];
    const [rows] = await this.executeProductSelect(
      `SELECT ${PRODUCT_COLUMNS}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.status = 'active' AND p.id IN (${productIds.map(() => "?").join(",")})
      ORDER BY FIELD(p.id, ${productIds.map(() => "?").join(",")})`,
      [...productIds, ...productIds]
    );
    return rows.map(mapProduct);
  }

  async getActiveProductSamples(limit = 5) {
    const rows = await this.executeProductSelect(
      `SELECT ${PRODUCT_COLUMNS}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.status = 'active'
      ORDER BY
        CASE WHEN p.stock > 0 THEN 0 ELSE 1 END,
        p.sold DESC,
        p.created_at DESC
      LIMIT ${Math.min(Math.max(Number(limit) || 5, 1), 5)}`
    );

    return rows.map(mapProduct);
  }

  async getActiveProductsForStyling(limit = 80) {
    const safeLimit = Math.min(Math.max(Number(limit) || 80, 1), 80);
    const rows = await this.executeProductSelect(
      `SELECT ${PRODUCT_COLUMNS}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.status = 'active'
      ORDER BY CASE WHEN p.stock > 0 THEN 0 ELSE 1 END, p.sold DESC, p.created_at DESC
      LIMIT ${safeLimit}`
    );

    return rows.map(mapProduct);
  }

  async getNewProducts(limit = 5) {
    const rows = await this.executeProductSelect(
      `SELECT ${PRODUCT_COLUMNS}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.status = 'active'
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ${Math.min(Math.max(Number(limit) || 5, 1), 5)}`
    );

    return rows.map(mapProduct);
  }

  async getBestSellingProducts(limit = 5) {
    const rows = await this.executeProductSelect(
      `SELECT ${PRODUCT_COLUMNS}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.status = 'active'
      ORDER BY p.sold DESC, CASE WHEN p.stock > 0 THEN 0 ELSE 1 END, p.created_at DESC
      LIMIT ${Math.min(Math.max(Number(limit) || 5, 1), 5)}`
    );

    return rows.map(mapProduct);
  }

  async getActiveVouchers(limit = 5) {
    const [rows] = await this.execute(
      `SELECT
        id,
        code,
        name,
        description,
        discount_type,
        discount_value,
        min_order_amount,
        max_discount_amount,
        quantity,
        used_quantity,
        starts_at,
        expires_at,
        status
      FROM vouchers
      WHERE status = 'active'
        AND (starts_at IS NULL OR starts_at <= CURRENT_TIMESTAMP)
        AND (expires_at IS NULL OR expires_at >= CURRENT_TIMESTAMP)
        AND (quantity IS NULL OR used_quantity < quantity)
      ORDER BY created_at DESC
      LIMIT ${Math.min(Math.max(Number(limit) || 5, 1), 5)}`
    );

    return rows.map(mapVoucher);
  }

  async getPublishedStorePolicies() {
    const [rows] = await this.execute(
      `SELECT title, body
      FROM cms_contents
      WHERE status = 'published'
        AND content_type IN ('policy_delivery', 'policy_return', 'policy_privacy')
        AND (starts_at IS NULL OR starts_at <= CURRENT_TIMESTAMP)
        AND (ends_at IS NULL OR ends_at > CURRENT_TIMESTAMP)
      ORDER BY sort_order ASC, updated_at DESC
      LIMIT 4`
    );

    return rows.map((row) => ({
      title: String(row.title || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120),
      content: String(row.body || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim().slice(0, 1800)
    }));
  }

  async getRecentOrdersByCustomer(customerId, limit = 5) {
    const [rows] = await this.execute(
      `SELECT
        id,
        order_code,
        status,
        payment_status,
        payment_method,
        grand_total,
        created_at,
        updated_at
      FROM orders
      WHERE deleted_at IS NULL AND customer_id = ?
      ORDER BY created_at DESC
      LIMIT ${Math.min(Math.max(Number(limit) || 5, 1), 5)}`,
      [customerId]
    );

    return rows.map((row) => ({
      id: row.id,
      orderCode: row.order_code,
      status: row.status,
      paymentStatus: row.payment_status,
      paymentMethod: row.payment_method,
      grandTotal: Number(row.grand_total || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }

  execute(sql, params = []) {
    return this.client.getPool().execute(sql, normalizeSqlParams(params));
  }

  async executeProductSelect(sql, params = []) {
    try {
      const [rows] = await this.execute(sql, params);
      return rows;
    } catch (error) {
      if (error?.code !== "ER_BAD_FIELD_ERROR") {
        throw error;
      }

      const legacySql = sql
        .replace("  p.tags,\n  p.product_attributes", "  NULL AS tags,\n  NULL AS product_attributes")
        .replace("  p.product_attributes", "  NULL AS product_attributes");
      const [rows] = await this.execute(legacySql, params);
      return rows;
    }
  }
}

function mapProduct(row = {}) {
  const salePrice = row.sale_price === null || row.sale_price === undefined ? null : Number(row.sale_price);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    sku: row.sku,
    categoryName: row.category_name || "Sản phẩm",
    categorySlug: row.category_slug || "",
    brand: row.brand || "",
    shortDescription: row.short_description || "",
    description: row.description || "",
    price: Number(row.price || 0),
    salePrice,
    finalPrice: salePrice && salePrice > 0 ? salePrice : Number(row.price || 0),
    stock: Number(row.stock || 0),
    status: row.status,
    thumbnailUrl: row.thumbnail_url || null,
    tags: parseJson(row.tags, []),
    productAttributes: parseJson(row.product_attributes, {})
  };
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function mapVoucher(row = {}) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description || "",
    discountType: row.discount_type,
    discountValue: Number(row.discount_value || 0),
    minOrderAmount: Number(row.min_order_amount || 0),
    maxDiscountAmount: row.max_discount_amount === null || row.max_discount_amount === undefined ? null : Number(row.max_discount_amount),
    quantity: row.quantity === null || row.quantity === undefined ? null : Number(row.quantity),
    usedQuantity: Number(row.used_quantity || 0),
    startsAt: row.starts_at || null,
    expiresAt: row.expires_at || null,
    status: row.status
  };
}
