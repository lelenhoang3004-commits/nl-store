import { databaseClient } from "../utils/database.util.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { AppError } from "../utils/app-error.util.js";
const pool = () => databaseClient.getPool();

export class FlashSaleService {
  async listProductVariants(productIdValue) {
    const productId = positive(productIdValue, 0);
    if (!productId) throw invalid("Mã sản phẩm không hợp lệ.");
    const [[product]] = await pool().execute("SELECT id FROM products WHERE id=? AND deleted_at IS NULL", [productId]);
    if (!product) throw new AppError("Không tìm thấy sản phẩm.", 404, "PRODUCT_NOT_FOUND");
    const [rows] = await pool().execute("SELECT id,sku,color,size FROM product_variants WHERE product_id=? AND deleted_at IS NULL AND status='active' ORDER BY color,size,id", [productId]);
    return rows.map((row) => ({ id: Number(row.id), sku: row.sku, color: row.color || null, size: row.size || null }));
  }

  async listPublic() {
    const [rows] = await pool().execute(`SELECT c.id, c.name, c.discount_type AS discountType, c.discount_value AS discountValue,
      c.starts_at AS startsAt, c.ends_at AS endsAt, c.quantity_limit AS quantityLimit, c.sold_quantity AS soldQuantity,
      r.id AS ruleId, r.product_id AS productId, r.variant_id AS variantId, r.category_id AS categoryId, r.brand_name AS brandName,
      r.quantity_limit AS ruleQuantityLimit, r.sold_quantity AS ruleSoldQuantity, p.name AS productName, p.thumbnail_url AS imageUrl
      FROM flash_sale_campaigns c JOIN flash_sale_rules r ON r.campaign_id = c.id LEFT JOIN products p ON p.id = r.product_id
      WHERE c.status = 'active' AND c.starts_at <= NOW() AND c.ends_at > NOW()
      AND (c.quantity_limit IS NULL OR c.sold_quantity < c.quantity_limit)
      AND (r.quantity_limit IS NULL OR r.sold_quantity < r.quantity_limit)
      ORDER BY c.ends_at ASC, c.id DESC`);
    const campaigns = new Map();
    for (const row of rows) {
      const key = Number(row.id);
      if (!campaigns.has(key)) campaigns.set(key, { id: key, name: row.name, discountType: row.discountType, discountValue: Number(row.discountValue), startsAt: row.startsAt, endsAt: row.endsAt, quantityLimit: row.quantityLimit == null ? null : Number(row.quantityLimit), soldQuantity: Number(row.soldQuantity), rules: [] });
      campaigns.get(key).rules.push({ id: Number(row.ruleId), productId: row.productId == null ? null : Number(row.productId), variantId: row.variantId == null ? null : Number(row.variantId), categoryId: row.categoryId == null ? null : Number(row.categoryId), brandName: row.brandName, quantityLimit: row.ruleQuantityLimit == null ? null : Number(row.ruleQuantityLimit), soldQuantity: Number(row.ruleSoldQuantity), productName: row.productName, imageUrl: row.imageUrl });
    }
    return [...campaigns.values()];
  }

  async listPublicProducts(campaignIdValue, query = {}) {
    const campaignId = positive(campaignIdValue, 0);
    if (!campaignId) throw invalid("Mã chương trình không hợp lệ.");
    const page = positive(query.page, 1), limit = Math.min(48, positive(query.limit, 24));
    const [[campaign]] = await pool().execute(`SELECT id,name,discount_type AS discountType,discount_value AS discountValue,
      starts_at AS startsAt,ends_at AS endsAt,quantity_limit AS quantityLimit,sold_quantity AS soldQuantity
      FROM flash_sale_campaigns WHERE id=? AND status='active' AND starts_at<=NOW() AND ends_at>NOW()
      AND (quantity_limit IS NULL OR sold_quantity<quantity_limit)`, [campaignId]);
    if (!campaign) throw new AppError("Không tìm thấy chương trình đang diễn ra.", 404, "FLASH_SALE_NOT_FOUND");
    const base = `FROM flash_sale_rules r JOIN flash_sale_campaigns c ON c.id=r.campaign_id
      JOIN products p ON p.deleted_at IS NULL AND p.status='active'
      LEFT JOIN categories cat ON cat.id=p.category_id AND cat.deleted_at IS NULL
      LEFT JOIN product_variants pv ON pv.product_id=p.id AND pv.deleted_at IS NULL AND pv.status='active'
      WHERE c.id=? AND c.status='active' AND c.starts_at<=NOW() AND c.ends_at>NOW()
      AND (c.quantity_limit IS NULL OR c.sold_quantity<c.quantity_limit)
      AND (r.quantity_limit IS NULL OR r.sold_quantity<r.quantity_limit)
      AND ((r.product_id=p.id AND (r.variant_id IS NULL OR r.variant_id=pv.id))
        OR r.category_id=p.category_id OR (r.brand_name IS NOT NULL AND LOWER(r.brand_name)=LOWER(p.brand)))`;
    const [[count]] = await pool().execute(`SELECT COUNT(DISTINCT p.id) AS total ${base}`, [campaignId]);
    const [rows] = await pool().execute(`SELECT DISTINCT p.id,p.name,p.sku,p.brand,p.category_id AS categoryId,cat.name AS categoryName,
      p.price,p.sale_price AS salePrice,p.stock,p.sold,p.thumbnail_url AS thumbnailUrl,NULL AS ratingAverage,0 AS ratingCount,
      p.created_at AS createdAt,(SELECT COUNT(*) FROM product_variants pv2 WHERE pv2.product_id=p.id AND pv2.deleted_at IS NULL AND pv2.status='active') AS variantCount
      ${base} ORDER BY p.sold DESC,p.created_at DESC,p.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, [campaignId]);
    return { campaign: campaignJson(campaign), items: rows.map((row) => ({ ...row, id: Number(row.id), categoryId: row.categoryId == null ? null : Number(row.categoryId), price: Number(row.price || 0), salePrice: row.salePrice == null ? null : Number(row.salePrice), stock: Number(row.stock || 0), sold: Number(row.sold || 0), ratingAverage: null, ratingCount: 0, variantCount: Number(row.variantCount || 0) })), pagination: { page, limit, totalItems: Number(count.total || 0), totalPages: Math.ceil(Number(count.total || 0) / limit) } };
  }

  async listAdmin(query = {}) {
    const page = positive(query.page, 1), limit = Math.min(100, positive(query.limit, 20));
    const status = ["draft", "active", "inactive", "archived"].includes(query.status) ? query.status : null;
    const where = status ? "WHERE c.status = ?" : ""; const params = status ? [status] : [];
    const [counts] = await pool().execute(`SELECT COUNT(*) AS total FROM flash_sale_campaigns c ${where}`, params);
    const [rows] = await pool().execute(`SELECT c.*, (SELECT COUNT(*) FROM flash_sale_rules r WHERE r.campaign_id = c.id) AS ruleCount FROM flash_sale_campaigns c ${where} ORDER BY c.created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    return { items: rows.map(campaignJson), pagination: { page, limit, totalItems: Number(counts[0]?.total || 0), totalPages: Math.ceil(Number(counts[0]?.total || 0) / limit) } };
  }

  async getAdmin(id) {
    const [campaignRows] = await pool().execute("SELECT * FROM flash_sale_campaigns WHERE id=?", [id]);
    if (!campaignRows[0]) throw notFound();
    const [rules] = await pool().execute("SELECT id, product_id AS productId, variant_id AS variantId, category_id AS categoryId, brand_name AS brandName, quantity_limit AS quantityLimit, sold_quantity AS soldQuantity FROM flash_sale_rules WHERE campaign_id=? ORDER BY id", [id]);
    return { ...campaignJson(campaignRows[0]), rules: rules.map((r) => ({ ...r, id: Number(r.id), productId: numOrNull(r.productId), variantId: numOrNull(r.variantId), categoryId: numOrNull(r.categoryId), quantityLimit: numOrNull(r.quantityLimit), soldQuantity: Number(r.soldQuantity) })) };
  }

  async save(payload = {}, actor = {}, id = null) {
    const data = normalizeCampaign(payload);
    return databaseClient.withTransaction(async (connection) => {
      if (id) {
        const [[current]] = await connection.execute("SELECT id FROM flash_sale_campaigns WHERE id=? FOR UPDATE", [id]);
        if (!current) throw notFound();
        const [[reserved]] = await connection.execute("SELECT COUNT(*) AS count FROM flash_sale_reservations WHERE campaign_id=?", [id]);
        if (Number(reserved?.count || 0) > 0) throw new AppError("Chương trình đã có đơn giữ ưu đãi. Hãy chỉ đổi trạng thái; không thay đổi quy tắc hoặc thời gian.", 409, "PROMOTION_HAS_RESERVATIONS");
        await connection.execute("UPDATE flash_sale_campaigns SET name=?,status=?,discount_type=?,discount_value=?,starts_at=?,ends_at=?,quantity_limit=?,sold_quantity=0,updated_at=CURRENT_TIMESTAMP WHERE id=?", [...campaignValues(data), id]);
        await connection.execute("DELETE FROM flash_sale_rules WHERE campaign_id=?", [id]);
      } else {
        const [result] = await connection.execute("INSERT INTO flash_sale_campaigns (name,status,discount_type,discount_value,starts_at,ends_at,quantity_limit,created_by) VALUES (?,?,?,?,?,?,?,?)", [...campaignValues(data), actor?.id || null]);
        id = result.insertId;
      }
      for (const rule of data.rules) {
        if (rule.variantId) {
          const [[variant]] = await connection.execute("SELECT id FROM product_variants WHERE id=? AND product_id=? AND deleted_at IS NULL AND status='active' FOR UPDATE", [rule.variantId, rule.productId]);
          if (!variant) throw invalid("SKU không thuộc sản phẩm đã chọn hoặc đã ngừng hoạt động.");
        }
        await connection.execute("INSERT INTO flash_sale_rules (campaign_id,product_id,variant_id,category_id,brand_name,quantity_limit) VALUES (?,?,?,?,?,?)", [id, rule.productId, rule.variantId, rule.categoryId, rule.brandName, rule.quantityLimit]);
      }
      await auditLogRepository.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "promotion", action: "promotion.change", entityType: "flash_sale", entityId: id, entityLabel: data.name, summary: "Đã lưu chương trình Flash Sale.", changes: { status: data.status, ruleCount: data.rules.length, discountType: data.discountType } }, connection);
      return this.getAdminWithConnection(id, connection);
    });
  }

  async getAdminWithConnection(id, connection) {
    const [[campaign]] = await connection.execute("SELECT * FROM flash_sale_campaigns WHERE id=?", [id]);
    const [rules] = await connection.execute("SELECT id,product_id AS productId,variant_id AS variantId,category_id AS categoryId,brand_name AS brandName,quantity_limit AS quantityLimit,sold_quantity AS soldQuantity FROM flash_sale_rules WHERE campaign_id=?", [id]);
    return { ...campaignJson(campaign), rules: rules.map((r) => ({ id: Number(r.id), productId: numOrNull(r.productId), variantId: numOrNull(r.variantId), categoryId: numOrNull(r.categoryId), brandName: r.brandName, quantityLimit: numOrNull(r.quantityLimit), soldQuantity: Number(r.soldQuantity) })) };
  }

  async updateStatus(id, status, actor = {}) {
    if (!["active", "inactive", "archived", "draft"].includes(status)) throw invalid("Trạng thái khuyến mãi không hợp lệ.");
    return databaseClient.withTransaction(async (connection) => {
      const [[current]] = await connection.execute("SELECT name,status FROM flash_sale_campaigns WHERE id=? FOR UPDATE", [id]);
      if (!current) throw notFound();
      await connection.execute("UPDATE flash_sale_campaigns SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [status, id]);
      await auditLogRepository.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "promotion", action: "promotion.change", entityType: "flash_sale", entityId: id, entityLabel: current.name, summary: "Đã thay đổi trạng thái Flash Sale.", changes: { status: `${current.status} -> ${status}` } }, connection);
      return { id: Number(id), status };
    });
  }

  async applyPrices(items, connection) {
    const reserved = [];
    for (const item of items) {
      const product = item._product; const variant = item._variant;
      const basePrice = variant ? Number(variant.salePrice ?? variant.price ?? product.salePrice ?? product.price) : Number(product.salePrice ?? product.price);
      const productId = Number(item.productId); const variantId = item.variantId == null ? null : Number(item.variantId); const quantity = Number(item.quantity || 0);
      if (!Number.isFinite(basePrice) || basePrice < 0 || quantity < 1) throw invalid("Giá hoặc số lượng sản phẩm không hợp lệ.");
      let finalPrice = basePrice;
      if (basePrice > 0) {
        const brand = product.brand || null, categoryId = Number(product.categoryId ?? product.category_id ?? 0) || null;
        const [candidates] = await connection.execute(`SELECT c.id AS campaignId,c.discount_type AS discountType,c.discount_value AS discountValue,
          c.quantity_limit AS campaignLimit,c.sold_quantity AS campaignSold,r.id AS ruleId,r.quantity_limit AS ruleLimit,r.sold_quantity AS ruleSold,
          CASE WHEN r.variant_id = ? THEN 1 WHEN r.product_id = ? THEN 2 WHEN r.category_id = ? THEN 3 ELSE 4 END AS specificity
          FROM flash_sale_rules r JOIN flash_sale_campaigns c ON c.id=r.campaign_id
          WHERE c.status='active' AND c.starts_at<=NOW() AND c.ends_at>NOW()
          AND ((r.product_id=? AND r.variant_id=?) OR (r.product_id=? AND r.variant_id IS NULL)
            OR (r.category_id IS NOT NULL AND r.category_id=?) OR (r.brand_name IS NOT NULL AND LOWER(r.brand_name)=LOWER(?)))
          ORDER BY specificity ASC,c.discount_value DESC,c.id ASC FOR UPDATE`, [variantId || 0, productId, categoryId || 0, productId, variantId || 0, productId, categoryId || 0, brand || ""]);
        let selected = null;
        for (const row of candidates) {
          const campaignLimit = row.campaignLimit == null ? Infinity : Number(row.campaignLimit);
          const ruleLimit = row.ruleLimit == null ? Infinity : Number(row.ruleLimit);
          if (Number(row.campaignSold) + quantity > campaignLimit || Number(row.ruleSold) + quantity > ruleLimit) continue;
          const amount = row.discountType === "percentage" ? basePrice * Number(row.discountValue) / 100 : Number(row.discountValue);
          const discounted = Math.max(0, Math.min(basePrice, Math.round(basePrice - amount)));
          if (discounted < finalPrice) selected = { row, price: discounted };
        }
        if (selected) {
          const { row } = selected;
          const [campaignResult] = await connection.execute("UPDATE flash_sale_campaigns SET sold_quantity=sold_quantity+? WHERE id=? AND (quantity_limit IS NULL OR sold_quantity+?<=quantity_limit)", [quantity, row.campaignId, quantity]);
          const [ruleResult] = await connection.execute("UPDATE flash_sale_rules SET sold_quantity=sold_quantity+? WHERE id=? AND (quantity_limit IS NULL OR sold_quantity+?<=quantity_limit)", [quantity, row.ruleId, quantity]);
          if (campaignResult.affectedRows && ruleResult.affectedRows) {
            finalPrice = selected.price; item._flashSale = { campaignId: Number(row.campaignId), ruleId: Number(row.ruleId) };
            reserved.push({ campaignId: Number(row.campaignId), ruleId: Number(row.ruleId), productId, variantId, quantity });
          } else throw new AppError("Số lượng ưu đãi vừa thay đổi. Vui lòng tải lại giỏ hàng.", 409, "FLASH_SALE_QUANTITY_CHANGED");
        }
      }
      item.unitPrice = finalPrice; item.totalPrice = finalPrice * quantity;
    }
    return reserved;
  }

  async attachReservations(orderId, reservations, connection) {
    for (const entry of mergeReservations(reservations)) await connection.execute(`INSERT INTO flash_sale_reservations (order_id,campaign_id,rule_id,product_id,variant_key,quantity,status) VALUES (?,?,?,?,?,?,'reserved')`, [orderId, entry.campaignId, entry.ruleId, entry.productId, entry.variantId || 0, entry.quantity]);
  }

  async releaseOrderReservations(orderId, connection) {
    const [rows] = await connection.execute("SELECT id,campaign_id AS campaignId,rule_id AS ruleId,quantity FROM flash_sale_reservations WHERE order_id=? AND status='reserved' FOR UPDATE", [orderId]);
    for (const row of rows) {
      await connection.execute("UPDATE flash_sale_reservations SET status='released',released_at=CURRENT_TIMESTAMP WHERE id=? AND status='reserved'", [row.id]);
      await connection.execute("UPDATE flash_sale_campaigns SET sold_quantity=GREATEST(0,sold_quantity-?) WHERE id=?", [row.quantity, row.campaignId]);
      await connection.execute("UPDATE flash_sale_rules SET sold_quantity=GREATEST(0,sold_quantity-?) WHERE id=?", [row.quantity, row.ruleId]);
    }
  }

  async captureOrderReservations(orderId, connection) { await connection.execute("UPDATE flash_sale_reservations SET status='captured' WHERE order_id=? AND status='reserved'", [orderId]); }
}

function normalizeCampaign(input) {
  const name = String(input.name || "").trim().slice(0, 180), status = String(input.status || "draft"), discountType = String(input.discountType || "");
  const discountValue = Number(input.discountValue), startsAt = parseDate(input.startsAt), endsAt = parseDate(input.endsAt);
  const quantityLimit = input.quantityLimit === "" || input.quantityLimit == null ? null : Number(input.quantityLimit);
  if (!name || !["draft","active","inactive","archived"].includes(status) || !["percentage","fixed_amount"].includes(discountType) || !Number.isFinite(discountValue) || discountValue <= 0 || (discountType === "percentage" && discountValue > 90) || !startsAt || !endsAt || startsAt >= endsAt || (quantityLimit != null && (!Number.isInteger(quantityLimit) || quantityLimit < 1))) throw invalid("Thông tin chương trình, thời gian hoặc mức giảm chưa hợp lệ.");
  const rules = Array.isArray(input.rules) ? input.rules.map((r) => {
    const productId = nullablePositive(r.productId), variantId = nullablePositive(r.variantId), categoryId = nullablePositive(r.categoryId), brandName = String(r.brandName || "").trim().slice(0, 180) || null;
    const selectors = [productId != null || variantId != null, categoryId != null, brandName != null].filter(Boolean).length;
    if (selectors !== 1 || (variantId != null && productId == null)) throw invalid("Mỗi điều kiện Flash Sale phải chọn đúng một sản phẩm, danh mục hoặc thương hiệu.");
    const quantityLimit = nullablePositive(r.quantityLimit);
    if (r.quantityLimit != null && r.quantityLimit !== "" && quantityLimit == null) throw invalid("Số lượng giới hạn của điều kiện phải là số nguyên dương.");
    return { productId, variantId, categoryId, brandName, quantityLimit };
  }) : [];
  if (!rules.length) throw invalid("Hãy thêm ít nhất một điều kiện áp dụng.");
  return { name, status, discountType, discountValue, startsAt, endsAt, quantityLimit, rules };
}
function campaignValues(x) { return [x.name,x.status,x.discountType,x.discountValue,x.startsAt,x.endsAt,x.quantityLimit]; }
function campaignJson(row) { return { id: Number(row.id), name: row.name, status: row.status, discountType: row.discount_type || row.discountType, discountValue: Number(row.discount_value ?? row.discountValue), startsAt: row.starts_at || row.startsAt, endsAt: row.ends_at || row.endsAt, quantityLimit: numOrNull(row.quantity_limit ?? row.quantityLimit), soldQuantity: Number((row.sold_quantity ?? row.soldQuantity) || 0), ruleCount: Number(row.ruleCount || 0) }; }
function mergeReservations(entries = []) { const map = new Map(); for (const x of entries) { const key = [x.campaignId,x.ruleId,x.productId,x.variantId || 0].join(":"); const existing = map.get(key); if (existing) existing.quantity += x.quantity; else map.set(key,{...x}); } return [...map.values()]; }
function parseDate(value) { const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0,19).replace("T"," "); }
function positive(value, fallback) { const n=Number.parseInt(value,10); return n>0?n:fallback; }
function nullablePositive(value) { if (value == null || value === "") return null; const n=Number(value); return Number.isInteger(n)&&n>0?n:null; }
function numOrNull(value) { return value == null ? null : Number(value); }
function invalid(message) { return new AppError(message,422,"INVALID_FLASH_SALE"); }
function notFound() { return new AppError("Không tìm thấy chương trình Flash Sale.",404,"FLASH_SALE_NOT_FOUND"); }
