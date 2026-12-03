import { databaseClient } from "../utils/database.util.js";

const execute = (sql, params = [], connection = null) => (connection || databaseClient.getPool()).execute(sql, params);

export class ProductReviewRepository {
  async listProduct(productId, query = {}) {
    const page = boundedInt(query.page, 1, 100000, 1);
    const limit = boundedInt(query.limit, 1, 50, 10);
    const conditions = ["r.product_id = ?", "r.status = 'published'"];
    const params = [productId];
    const stars = Number(query.stars);
    if (Number.isInteger(stars) && stars >= 1 && stars <= 5) { conditions.push("r.rating = ?"); params.push(stars); }
    if (query.media === "image") conditions.push("EXISTS (SELECT 1 FROM product_review_media m WHERE m.review_id = r.id AND m.media_type = 'image')");
    if (query.media === "video") conditions.push("EXISTS (SELECT 1 FROM product_review_media m WHERE m.review_id = r.id AND m.media_type = 'video')");
    const where = conditions.join(" AND ");
    const [[summaryRows], [distributionRows], [countRows], [reviewRows]] = await Promise.all([
      execute("SELECT COUNT(*) AS review_count, AVG(rating) AS rating_average FROM product_reviews WHERE product_id = ? AND status = 'published'", [productId]),
      execute("SELECT rating, COUNT(*) AS total FROM product_reviews WHERE product_id = ? AND status = 'published' GROUP BY rating", [productId]),
      execute(`SELECT COUNT(*) AS total FROM product_reviews r WHERE ${where}`, params),
      execute(`SELECT r.id, r.order_detail_id, r.rating, r.comment, r.status, r.store_reply, r.store_reply_at, r.created_at, r.updated_at,
          u.full_name AS customer_name, u.avatar_url,
          od.size, od.color
        FROM product_reviews r JOIN users u ON u.id = r.customer_id
        JOIN order_details od ON od.id = r.order_detail_id
        WHERE ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params)
    ]);
    const ids = reviewRows.map((row) => row.id);
    const mediaByReview = new Map(ids.map((id) => [String(id), []]));
    if (ids.length) {
      const [mediaRows] = await execute(`SELECT id, review_id, media_type, url, mime_type, size_bytes, sort_order FROM product_review_media WHERE review_id IN (${ids.map(() => "?").join(",")}) ORDER BY sort_order, id`, ids);
      for (const media of mediaRows) mediaByReview.get(String(media.review_id))?.push(mapMedia(media));
    }
    const distribution = Object.fromEntries([1, 2, 3, 4, 5].map((star) => [star, Number(distributionRows.find((row) => Number(row.rating) === star)?.total || 0)]));
    const reviewCount = Number(summaryRows[0]?.review_count || 0);
    return {
      summary: { ratingAverage: reviewCount ? Number(Number(summaryRows[0].rating_average).toFixed(2)) : null, reviewCount, distribution },
      reviews: reviewRows.map((row) => ({
        id: Number(row.id), orderDetailId: Number(row.order_detail_id), rating: Number(row.rating), comment: row.comment || "",
        customerName: row.customer_name || "Khách hàng", avatarUrl: row.avatar_url || null,
        size: row.size || null, color: row.color || null, createdAt: row.created_at, updatedAt: row.updated_at,
        storeReply: row.store_reply || null, storeReplyAt: row.store_reply_at || null, media: mediaByReview.get(String(row.id)) || []
      })),
      pagination: { page, limit, total: Number(countRows[0]?.total || 0), pages: Math.ceil(Number(countRows[0]?.total || 0) / limit) }
    };
  }

  async listRecent(limit = 8) {
    const safeLimit = boundedInt(limit, 1, 24, 8);
    const [rows] = await execute(`SELECT r.id, r.product_id, p.name AS product_name, r.rating, r.comment, r.created_at, u.full_name AS customer_name
      FROM product_reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.customer_id
      WHERE r.status = 'published' AND r.comment IS NOT NULL AND r.comment <> '' ORDER BY r.created_at DESC LIMIT ${safeLimit}`);
    return rows.map((row) => ({ id: Number(row.id), productId: Number(row.product_id), productName: row.product_name, rating: Number(row.rating), comment: row.comment, createdAt: row.created_at, customerName: row.customer_name || "Khách hàng" }));
  }

  async eligibility(orderDetailId, customerId) {
    const [rows] = await execute(`SELECT od.id AS order_detail_id, od.order_id, od.product_id, od.product_name, od.product_image_url, od.size, od.color,
        o.status AS order_status, r.id AS review_id, r.rating, r.comment
      FROM order_details od JOIN orders o ON o.id = od.order_id
      LEFT JOIN product_reviews r ON r.order_detail_id = od.id
      WHERE od.id = ? AND o.customer_id = ? AND o.deleted_at IS NULL LIMIT 1`, [orderDetailId, customerId]);
    const item = rows[0];
    if (!item) return null;
    return { orderDetailId: Number(item.order_detail_id), orderId: Number(item.order_id), productId: Number(item.product_id), productName: item.product_name, productImageUrl: item.product_image_url, size: item.size || null, color: item.color || null, eligible: item.order_status === "completed" && !item.review_id, reviewId: item.review_id ? Number(item.review_id) : null, rating: item.rating ? Number(item.rating) : null, comment: item.comment || null };
  }

  async eligibleForProduct(productId, customerId) {
    const [rows] = await execute(`SELECT od.id AS order_detail_id, od.order_id, od.product_id, od.product_name, od.size, od.color,
        r.id AS review_id, r.rating, r.comment
      FROM order_details od JOIN orders o ON o.id = od.order_id
      LEFT JOIN product_reviews r ON r.order_detail_id = od.id
      WHERE od.product_id = ? AND o.customer_id = ? AND o.status = 'completed' AND o.deleted_at IS NULL
      ORDER BY o.updated_at DESC, od.id DESC`, [productId, customerId]);
    return rows.map((row) => ({ orderDetailId: Number(row.order_detail_id), orderId: Number(row.order_id), productId: Number(row.product_id), productName: row.product_name, size: row.size || null, color: row.color || null, eligible: !row.review_id, reviewId: row.review_id ? Number(row.review_id) : null, rating: row.rating ? Number(row.rating) : null, comment: row.comment || null }));
  }

  async create(customerId, detailId, payload, connection) {
    const [result] = await execute(`INSERT INTO product_reviews (order_detail_id, order_id, customer_id, product_id, rating, comment)
      SELECT od.id, od.order_id, o.customer_id, od.product_id, ?, ? FROM order_details od JOIN orders o ON o.id = od.order_id
      WHERE od.id = ? AND o.customer_id = ? AND o.status = 'completed' AND o.deleted_at IS NULL`, [payload.rating, payload.comment, detailId, customerId], connection);
    if (!result.affectedRows) return null;
    return Number(result.insertId);
  }

  async updateOwn(reviewId, customerId, payload, connection) {
    const [result] = await execute("UPDATE product_reviews SET rating = ?, comment = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND customer_id = ?", [payload.rating, payload.comment, reviewId, customerId], connection);
    if (result.affectedRows > 0) return true;
    const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? AND customer_id = ? LIMIT 1", [reviewId, customerId], connection);
    return rows.length > 0;
  }

  async getOwn(reviewId, customerId) {
    const [rows] = await execute("SELECT id, customer_id FROM product_reviews WHERE id = ? AND customer_id = ? LIMIT 1", [reviewId, customerId]);
    return rows[0] || null;
  }

  async media(reviewId, connection = null) {
    const [rows] = await execute("SELECT id, media_type, url, object_key, mime_type, size_bytes, sort_order FROM product_review_media WHERE review_id = ? ORDER BY sort_order, id", [reviewId], connection);
    return rows;
  }

  async replaceMedia(reviewId, media, connection) {
    await execute("DELETE FROM product_review_media WHERE review_id = ?", [reviewId], connection);
    for (const [index, item] of media.entries()) {
      await execute("INSERT INTO product_review_media (review_id, media_type, url, object_key, mime_type, size_bytes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)", [reviewId, item.mediaType, item.url, item.objectKey, item.mimeType, item.sizeBytes, index], connection);
    }
  }

  async insertMedia(reviewId, media, connection) {
    for (const [index, item] of media.entries()) {
      await execute("INSERT INTO product_review_media (review_id, media_type, url, object_key, mime_type, size_bytes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)", [reviewId, item.mediaType, item.url, item.objectKey, item.mimeType, item.sizeBytes, index], connection);
    }
  }

  async deleteOwn(reviewId, customerId, connection) {
    const [result] = await execute("DELETE FROM product_reviews WHERE id = ? AND customer_id = ?", [reviewId, customerId], connection);
    return result.affectedRows > 0;
  }

  async adminList(query = {}) {
    const page = boundedInt(query.page, 1, 100000, 1); const limit = boundedInt(query.limit, 1, 100, 20);
    const whereParts = ["1 = 1"]; const params = [];
    if (query.productId && /^\d+$/.test(String(query.productId))) { whereParts.push("r.product_id = ?"); params.push(Number(query.productId)); }
    if (query.rating && /^[1-5]$/.test(String(query.rating))) { whereParts.push("r.rating = ?"); params.push(Number(query.rating)); }
    if (["published", "hidden"].includes(query.status)) { whereParts.push("r.status = ?"); params.push(query.status); }
    if (query.search) { whereParts.push("(p.name LIKE ? OR u.full_name LIKE ? OR r.comment LIKE ?)"); params.push(...Array(3).fill(`%${String(query.search).slice(0, 100)}%`)); }
    const where = whereParts.join(" AND ");
    const [[counts], [rows]] = await Promise.all([
      execute(`SELECT COUNT(*) AS total FROM product_reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.customer_id WHERE ${where}`, params),
      execute(`SELECT r.id, r.product_id, p.name AS product_name, r.order_id, r.order_detail_id, r.rating, r.comment, r.status, r.store_reply, r.created_at, r.store_reply_at, u.full_name AS customer_name, u.avatar_url, od.size, od.color
        FROM product_reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.customer_id JOIN order_details od ON od.id=r.order_detail_id WHERE ${where}
        ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params)
    ]);
    const ids = rows.map((row) => row.id);
    if (ids.length) {
      const [media] = await execute(`SELECT id, review_id, media_type, url, mime_type, size_bytes FROM product_review_media WHERE review_id IN (${ids.map(() => "?").join(",")}) ORDER BY sort_order`, ids);
      const grouped = new Map(); for (const item of media) { const list = grouped.get(Number(item.review_id)) || []; list.push(mapMedia(item)); grouped.set(Number(item.review_id), list); }
      for (const row of rows) row.media = grouped.get(Number(row.id)) || [];
    }
    return { reviews: rows.map((row) => ({ id: Number(row.id), productId: Number(row.product_id), productName: row.product_name, orderId: Number(row.order_id), orderDetailId: Number(row.order_detail_id), rating: Number(row.rating), comment: row.comment || "", status: row.status, storeReply: row.store_reply || null, createdAt: row.created_at, storeReplyAt: row.store_reply_at, customerName: row.customer_name, avatarUrl: row.avatar_url, size: row.size || null, color: row.color || null, media: row.media || [] })), pagination: { page, limit, total: Number(counts[0]?.total || 0), pages: Math.ceil(Number(counts[0]?.total || 0) / limit) } };
  }

  async adminStats() {
    const [[totals], [stars]] = await Promise.all([
      execute("SELECT COUNT(*) AS total, SUM(status='published') AS published, SUM(status='hidden') AS hidden, AVG(CASE WHEN status='published' THEN rating END) AS average FROM product_reviews"),
      execute("SELECT rating, COUNT(*) AS total FROM product_reviews WHERE status='published' GROUP BY rating")
    ]);
    return { total: Number(totals[0]?.total || 0), published: Number(totals[0]?.published || 0), hidden: Number(totals[0]?.hidden || 0), ratingAverage: totals[0]?.average === null ? null : Number(Number(totals[0].average).toFixed(2)), distribution: Object.fromEntries([1,2,3,4,5].map((star) => [star, Number(stars.find((row) => Number(row.rating) === star)?.total || 0)])) };
  }

  async adminReply(reviewId, reply) {
    const [result] = await execute("UPDATE product_reviews SET store_reply = ?, store_reply_at = CURRENT_TIMESTAMP WHERE id = ?", [reply, reviewId]);
    if (result.affectedRows > 0) return true;
    const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? LIMIT 1", [reviewId]);
    return rows.length > 0;
  }

  async adminModerate(reviewId, status) {
    const [result] = await execute("UPDATE product_reviews SET status = ? WHERE id = ?", [status, reviewId]);
    if (result.affectedRows > 0) return true;
    const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? LIMIT 1", [reviewId]);
    return rows.length > 0;
  }
}

const boundedInt = (value, min, max, fallback) => { const n = Number.parseInt(value, 10); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
const mapMedia = (row) => ({ id: Number(row.id), type: row.media_type, url: row.url, mimeType: row.mime_type, sizeBytes: Number(row.size_bytes) });
