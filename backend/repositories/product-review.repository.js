import { databaseClient } from "../utils/database.util.js";

const execute = (sql, params = [], connection = null) => (connection || databaseClient.getPool()).execute(sql, params);
const HAS_REVIEW = "(COALESCE(r.comment, '') <> '' OR EXISTS (SELECT 1 FROM product_review_media m WHERE m.review_id = r.id))";
const HAS_RATING = "r.rating BETWEEN 1 AND 5";

export class ProductReviewRepository {
  async listProduct(productId, query = {}) {
    const page = boundedInt(query.page, 1, 100000, 1);
    const limit = boundedInt(query.limit, 1, 50, 10);
    const conditions = ["r.product_id = ?", "r.review_status = 'published'", HAS_REVIEW];
    const params = [productId];
    const filter = normalizeReviewFilter(query.filter);
    const legacyStars = Number(query.stars);
    if (filter === "comment") conditions.push("COALESCE(r.comment, '') <> ''");
    if (filter === "image" || query.media === "image") conditions.push("EXISTS (SELECT 1 FROM product_review_media m WHERE m.review_id = r.id AND m.media_type = 'image')");
    if (filter === "video" || query.media === "video") conditions.push("EXISTS (SELECT 1 FROM product_review_media m WHERE m.review_id = r.id AND m.media_type = 'video')");
    if (Number.isInteger(legacyStars) && legacyStars >= 1 && legacyStars <= 5) { conditions.push("r.rating = ?"); params.push(legacyStars); }
    const where = conditions.join(" AND ");
    const [[ratingRows], [distributionRows], [reviewCountRows], [countRows], [reviewRows]] = await Promise.all([
      execute("SELECT COUNT(*) AS rating_count, AVG(rating) AS rating_average FROM product_reviews WHERE product_id = ? AND status = 'published' AND rating BETWEEN 1 AND 5", [productId]),
      execute("SELECT rating, COUNT(*) AS total FROM product_reviews WHERE product_id = ? AND status = 'published' AND rating BETWEEN 1 AND 5 GROUP BY rating", [productId]),
      execute(`SELECT COUNT(*) AS total FROM product_reviews r WHERE r.product_id = ? AND r.review_status = 'published' AND ${HAS_REVIEW}`, [productId]),
      execute(`SELECT COUNT(*) AS total FROM product_reviews r WHERE ${where}`, params),
      execute(`SELECT r.id, r.customer_id, r.order_detail_id, r.rating, r.comment, r.review_status, r.store_reply, r.store_reply_at, r.created_at, r.updated_at,
          u.full_name AS customer_name, u.avatar_url,
          od.size, od.color
        FROM product_reviews r JOIN users u ON u.id = r.customer_id
        JOIN order_details od ON od.id = r.order_detail_id
        WHERE ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params)
    ]);
    const mediaByReview = await this.loadMedia(reviewRows.map((row) => row.id));
    const distribution = Object.fromEntries([1, 2, 3, 4, 5].map((star) => [star, Number(distributionRows.find((row) => Number(row.rating) === star)?.total || 0)]));
    const ratingCount = Number(ratingRows[0]?.rating_count || 0);
    const total = Number(countRows[0]?.total || 0);
    return {
      summary: {
        ratingAverage: ratingCount ? Number(Number(ratingRows[0].rating_average).toFixed(2)) : null,
        ratingCount,
        reviewCount: Number(reviewCountRows[0]?.total || 0),
        distribution
      },
      reviews: reviewRows.map((row) => ({
        id: Number(row.id), customerId: Number(row.customer_id), orderDetailId: Number(row.order_detail_id), rating: row.rating == null ? null : Number(row.rating), comment: row.comment || "",
        customerName: row.customer_name || "Khách hàng", avatarUrl: row.avatar_url || null,
        size: row.size || null, color: row.color || null, createdAt: row.created_at, updatedAt: row.updated_at,
        storeReply: row.store_reply || null, storeReplyAt: row.store_reply_at || null, media: mediaByReview.get(String(row.id)) || []
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    };
  }

  async listRecent(limit = 8) {
    const safeLimit = boundedInt(limit, 1, 24, 8);
    const [rows] = await execute(`SELECT r.id, r.product_id, p.name AS product_name, r.rating, r.comment, r.created_at, u.full_name AS customer_name
      FROM product_reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.customer_id
      WHERE r.review_status = 'published' AND COALESCE(r.comment, '') <> '' ORDER BY r.created_at DESC LIMIT ${safeLimit}`);
    return rows.map((row) => ({ id: Number(row.id), productId: Number(row.product_id), productName: row.product_name, rating: row.rating == null ? null : Number(row.rating), comment: row.comment, createdAt: row.created_at, customerName: row.customer_name || "Khách hàng" }));
  }

  async eligibility(orderDetailId, customerId) {
    const [rows] = await execute(`SELECT od.id AS order_detail_id, od.order_id, od.product_id, od.product_name, od.product_image_url, od.size, od.color,
        o.status AS order_status, r.id AS review_id, r.rating, r.comment,
        EXISTS (SELECT 1 FROM product_review_media m WHERE m.review_id = r.id) AS has_media
      FROM order_details od JOIN orders o ON o.id = od.order_id
      LEFT JOIN product_reviews r ON r.order_detail_id = od.id
      WHERE od.id = ? AND o.customer_id = ? AND o.deleted_at IS NULL LIMIT 1`, [orderDetailId, customerId]);
    const item = rows[0];
    if (!item) return null;
    const completed = item.order_status === "completed";
    const hasReview = Boolean(String(item.comment || "").trim()) || dbBoolean(item.has_media);
    return {
      orderDetailId: Number(item.order_detail_id), orderId: Number(item.order_id), productId: Number(item.product_id),
      productName: item.product_name, productImageUrl: item.product_image_url, size: item.size || null, color: item.color || null,
      orderStatus: item.order_status, eligible: completed && !item.review_id, canRate: completed, canReview: completed,
      reviewId: item.review_id ? Number(item.review_id) : null,
      hasRating: Number(item.rating) >= 1 && Number(item.rating) <= 5, rating: Number(item.rating) >= 1 && Number(item.rating) <= 5 ? Number(item.rating) : null,
      hasReview, comment: item.comment || null
    };
  }

  async eligibleForProduct(productId, customerId) {
    const [rows] = await execute(`SELECT od.id AS order_detail_id, od.order_id, od.product_id, od.product_name, od.size, od.color,
        o.status AS order_status, r.id AS review_id, r.rating, r.comment,
        EXISTS (SELECT 1 FROM product_review_media m WHERE m.review_id = r.id) AS has_media
      FROM order_details od JOIN orders o ON o.id = od.order_id
      LEFT JOIN product_reviews r ON r.order_detail_id = od.id
      WHERE od.product_id = ? AND o.customer_id = ? AND o.status = 'completed' AND o.deleted_at IS NULL
      ORDER BY o.updated_at DESC, od.id DESC`, [productId, customerId]);
    return rows.map((row) => ({
      orderDetailId: Number(row.order_detail_id), orderId: Number(row.order_id), productId: Number(row.product_id), productName: row.product_name,
      size: row.size || null, color: row.color || null, eligible: !row.review_id, canRate: true, canReview: true,
      reviewId: row.review_id ? Number(row.review_id) : null, hasRating: Number(row.rating) >= 1 && Number(row.rating) <= 5, rating: Number(row.rating) >= 1 && Number(row.rating) <= 5 ? Number(row.rating) : null,
      hasReview: Boolean(String(row.comment || "").trim()) || dbBoolean(row.has_media), comment: row.comment || null
    }));
  }

  async create(customerId, detailId, payload, connection) {
    const [result] = await execute(`INSERT INTO product_reviews (order_detail_id, order_id, customer_id, product_id, rating, comment)
      SELECT od.id, od.order_id, o.customer_id, od.product_id, ?, ? FROM order_details od JOIN orders o ON o.id = od.order_id
      WHERE od.id = ? AND o.customer_id = ? AND o.status = 'completed' AND o.deleted_at IS NULL`, [payload.rating ?? null, payload.comment ?? null, detailId, customerId], connection);
    if (!result.affectedRows) return null;
    return Number(result.insertId);
  }

  async updateRating(reviewId, customerId, rating, connection = null) {
    const [result] = await execute("UPDATE product_reviews SET rating = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND customer_id = ?", [rating, reviewId, customerId], connection);
    if (result.affectedRows > 0) return true;
    const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? AND customer_id = ? LIMIT 1", [reviewId, customerId], connection);
    return rows.length > 0;
  }

  async updateComment(reviewId, customerId, comment, connection = null) {
    const [result] = await execute("UPDATE product_reviews SET comment = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND customer_id = ?", [comment, reviewId, customerId], connection);
    if (result.affectedRows > 0) return true;
    const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? AND customer_id = ? LIMIT 1", [reviewId, customerId], connection);
    return rows.length > 0;
  }

  async updateOwn(reviewId, customerId, payload, connection) {
    const sets = []; const params = [];
    if (Object.hasOwn(payload, "rating")) { sets.push("rating = ?"); params.push(payload.rating); }
    if (Object.hasOwn(payload, "comment")) { sets.push("comment = ?"); params.push(payload.comment); }
    if (!sets.length) return Boolean(await this.getOwn(reviewId, customerId));
    sets.push("updated_at = CURRENT_TIMESTAMP");
    const [result] = await execute(`UPDATE product_reviews SET ${sets.join(", ")} WHERE id = ? AND customer_id = ?`, [...params, reviewId, customerId], connection);
    if (result.affectedRows > 0) return true;
    const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? AND customer_id = ? LIMIT 1", [reviewId, customerId], connection);
    return rows.length > 0;
  }

  async getOwn(reviewId, customerId) {
    const [rows] = await execute("SELECT id, customer_id, order_detail_id, rating, comment FROM product_reviews WHERE id = ? AND customer_id = ? LIMIT 1", [reviewId, customerId]);
    return rows[0] || null;
  }

  async media(reviewId, connection = null) {
    const [rows] = await execute("SELECT id, media_type, url, object_key, mime_type, size_bytes, sort_order FROM product_review_media WHERE review_id = ? ORDER BY sort_order, id", [reviewId], connection);
    return rows;
  }

  async replaceMedia(reviewId, media, connection) {
    await execute("DELETE FROM product_review_media WHERE review_id = ?", [reviewId], connection);
    await this.insertMedia(reviewId, media, connection);
  }

  async insertMedia(reviewId, media, connection) {
    for (const [index, item] of media.entries()) {
      await execute("INSERT INTO product_review_media (review_id, media_type, url, object_key, mime_type, size_bytes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)", [reviewId, item.mediaType, item.url, item.objectKey, item.mimeType, item.sizeBytes, index], connection);
    }
  }

  async deleteComment(reviewId, customerId, connection) {
    const [result] = await execute(`UPDATE product_reviews SET comment = NULL, store_reply = NULL, store_reply_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND customer_id = ?`, [reviewId, customerId], connection);
    if (!result.affectedRows) {
      const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? AND customer_id = ? LIMIT 1", [reviewId, customerId], connection);
      if (!rows.length) return false;
    }
    await execute("DELETE FROM product_review_media WHERE review_id = ?", [reviewId], connection);
    await execute("DELETE FROM product_reviews WHERE id = ? AND customer_id = ? AND rating IS NULL", [reviewId, customerId], connection);
    return true;
  }

  async adminList(query = {}) {
    const page = boundedInt(query.page, 1, 100000, 1); const limit = boundedInt(query.limit, 1, 100, 20);
    const kind = ["rating", "review"].includes(query.kind) ? query.kind : "all";
    const whereParts = [kind === "rating" ? HAS_RATING : kind === "review" ? HAS_REVIEW : `(${HAS_RATING} OR ${HAS_REVIEW})`];
    const params = [];
    if (query.productId && /^\d+$/.test(String(query.productId))) { whereParts.push("r.product_id = ?"); params.push(Number(query.productId)); }
    if (query.rating && /^[1-5]$/.test(String(query.rating))) { whereParts.push("r.rating = ?"); params.push(Number(query.rating)); }
    if (["published", "hidden"].includes(query.status)) {
      if (kind === "rating") { whereParts.push("r.status = ?"); params.push(query.status); }
      else if (kind === "review") { whereParts.push("r.review_status = ?"); params.push(query.status); }
      else { whereParts.push("r.status = ? AND r.review_status = ?"); params.push(query.status, query.status); }
    }
    if (query.search) { whereParts.push("(p.name LIKE ? OR u.full_name LIKE ? OR r.comment LIKE ?)"); params.push(...Array(3).fill(`%${String(query.search).slice(0, 100)}%`)); }
    const where = whereParts.join(" AND ");
    const [[counts], [rows]] = await Promise.all([
      execute(`SELECT COUNT(*) AS total FROM product_reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.customer_id WHERE ${where}`, params),
      execute(`SELECT r.id, r.customer_id, r.product_id, p.name AS product_name, r.order_id, r.order_detail_id, r.rating, r.comment, r.status AS rating_status, r.review_status, r.store_reply, r.created_at, r.store_reply_at, u.full_name AS customer_name, u.avatar_url, od.size, od.color
        FROM product_reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.customer_id JOIN order_details od ON od.id=r.order_detail_id WHERE ${where}
        ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params)
    ]);
    const mediaByReview = await this.loadMedia(rows.map((row) => row.id));
    return {
      kind,
      reviews: rows.map((row) => ({
        id: Number(row.id), customerId: Number(row.customer_id), productId: Number(row.product_id), productName: row.product_name, orderId: Number(row.order_id), orderDetailId: Number(row.order_detail_id),
        rating: row.rating == null ? null : Number(row.rating), comment: row.comment || "", status: kind === "rating" ? row.rating_status : row.review_status,
        ratingStatus: row.rating_status, reviewStatus: row.review_status, storeReply: row.store_reply || null, createdAt: row.created_at, storeReplyAt: row.store_reply_at,
        customerName: row.customer_name, avatarUrl: row.avatar_url, size: row.size || null, color: row.color || null, media: mediaByReview.get(String(row.id)) || []
      })),
      pagination: { page, limit, total: Number(counts[0]?.total || 0), pages: Math.ceil(Number(counts[0]?.total || 0) / limit) }
    };
  }

  async adminStats() {
    const [[ratings], [ratingStars], [reviews]] = await Promise.all([
      execute("SELECT COUNT(*) AS total, SUM(status='published') AS published, SUM(status='hidden') AS hidden, AVG(CASE WHEN status='published' THEN rating END) AS average FROM product_reviews WHERE rating BETWEEN 1 AND 5"),
      execute("SELECT rating, COUNT(*) AS total FROM product_reviews WHERE status='published' AND rating BETWEEN 1 AND 5 GROUP BY rating"),
      execute(`SELECT COUNT(*) AS total, SUM(review_status='published') AS published, SUM(review_status='hidden') AS hidden FROM product_reviews r WHERE ${HAS_REVIEW}`)
    ]);
    return {
      ratings: { total: Number(ratings[0]?.total || 0), published: Number(ratings[0]?.published || 0), hidden: Number(ratings[0]?.hidden || 0), ratingAverage: ratings[0]?.average == null ? null : Number(Number(ratings[0].average).toFixed(2)), distribution: Object.fromEntries([1, 2, 3, 4, 5].map((star) => [star, Number(ratingStars.find((row) => Number(row.rating) === star)?.total || 0)])) },
      reviews: { total: Number(reviews[0]?.total || 0), published: Number(reviews[0]?.published || 0), hidden: Number(reviews[0]?.hidden || 0) }
    };
  }

  async adminReply(reviewId, reply) {
    const [rows] = await execute(`SELECT r.id FROM product_reviews r WHERE r.id = ? AND ${HAS_REVIEW} LIMIT 1`, [reviewId]);
    if (!rows.length) return false;
    await execute("UPDATE product_reviews SET store_reply = ?, store_reply_at = CURRENT_TIMESTAMP WHERE id = ?", [reply, reviewId]);
    return true;
  }

  async adminModerate(reviewId, status, kind = "both") {
    const columns = kind === "rating" ? ["status"] : kind === "review" ? ["review_status"] : ["status", "review_status"];
    const assignments = columns.map((column) => `${column} = ?`).join(", ");
    const [result] = await execute(`UPDATE product_reviews SET ${assignments} WHERE id = ?`, [...columns.map(() => status), reviewId]);
    if (result.affectedRows > 0) return true;
    const [rows] = await execute("SELECT id FROM product_reviews WHERE id = ? LIMIT 1", [reviewId]);
    return rows.length > 0;
  }

  async loadMedia(ids) {
    const map = new Map(ids.map((id) => [String(id), []]));
    if (!ids.length) return map;
    const [rows] = await execute(`SELECT id, review_id, media_type, url, object_key, mime_type, size_bytes, sort_order FROM product_review_media WHERE review_id IN (${ids.map(() => "?").join(",")}) ORDER BY sort_order, id`, ids);
    for (const media of rows) map.get(String(media.review_id))?.push(mapMedia(media));
    return map;
  }
}

function boundedInt(value, min, max, fallback) { const n = Number.parseInt(value, 10); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; }
function normalizeReviewFilter(value) { return ["comment", "image", "video"].includes(value) ? value : "all"; }
function dbBoolean(value) { return value === true || value === 1 || value === "1"; }
function mapMedia(row) { return { id: Number(row.id), type: row.media_type, url: row.url, objectKey: row.object_key || null, mimeType: row.mime_type, sizeBytes: Number(row.size_bytes) }; }
