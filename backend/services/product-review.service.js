import { ProductReviewRepository } from "../repositories/product-review.repository.js";
import { UploadService } from "./upload.service.js";
import { databaseClient } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";
import { AUTH_PERMISSIONS } from "../config/auth.config.js";

export class ProductReviewService {
  constructor(repository = new ProductReviewRepository(), uploadService = new UploadService()) { this.repository = repository; this.uploadService = uploadService; }
  async listProduct(id, query, viewer = null) {
    const result = await this.repository.listProduct(id, query);
    return { ...result, reviews: await this.signReviewMedia(result.reviews, viewer) };
  }
  listRecent(limit) { return this.repository.listRecent(limit); }
  async adminList(query, viewer = null) {
    const result = await this.repository.adminList(query);
    return { ...result, reviews: await this.signReviewMedia(result.reviews, viewer) };
  }
  adminStats() { return this.repository.adminStats(); }

  async eligibility(detailId, customerId) {
    const item = await this.repository.eligibility(detailId, customerId);
    if (!item) throw new AppError("Không tìm thấy dòng sản phẩm trong đơn hàng của bạn.", 404, "REVIEW_ORDER_ITEM_NOT_FOUND");
    return item;
  }

  eligibleForProduct(productId, customerId) { return this.repository.eligibleForProduct(productId, customerId); }

  async rate(customerId, payload) {
    const detailId = normalizeOrderDetailId(payload);
    const rating = normalizeRating(payload.rating);
    return this.submitLane(customerId, detailId, { rating }, "rating");
  }

  async review(customerId, payload, files = [], principal = null) {
    const detailId = normalizeOrderDetailId(payload);
    const comment = normalizeComment(payload.comment);
    if (!comment && !files.length) throw new AppError("Hãy viết nhận xét hoặc đính kèm hình ảnh, video.", 422, "EMPTY_PRODUCT_REVIEW");
    return this.submitLane(customerId, detailId, { comment }, "review", files, principal);
  }

  // Kept for existing clients while the customer site cache rolls forward.
  async create(customerId, payload, files = [], principal = null) {
    const normalized = normalizeInteraction(payload, true);
    if (normalized.rating == null && !normalized.comment && !files.length) throw new AppError("Hãy chọn sao hoặc thêm nhận xét, hình ảnh hay video.", 422, "EMPTY_PRODUCT_REVIEW");
    return this.submitCombined(customerId, normalized, files, principal);
  }

  async update(customerId, reviewId, payload, files = [], principal = null) {
    const normalized = normalizeInteraction(payload, false);
    if (normalized.rating == null && !Object.hasOwn(normalized, "comment") && !files.length) throw new AppError("Không có nội dung thay đổi.", 422, "EMPTY_PRODUCT_REVIEW");
    const owned = await this.repository.getOwn(reviewId, customerId);
    if (!owned) throw new AppError("Không tìm thấy đánh giá của bạn.", 404, "REVIEW_NOT_FOUND");
    const oldMedia = files.length ? await this.repository.media(reviewId) : [];
    const uploaded = files.length ? await this.uploadFiles(files, customerId, principal) : null;
    try {
      await databaseClient.withTransaction(async (connection) => {
        const updated = await this.repository.updateOwn(reviewId, customerId, normalized, connection);
        if (!updated) throw new AppError("Không tìm thấy đánh giá của bạn.", 404, "REVIEW_NOT_FOUND");
        if (uploaded) await this.repository.replaceMedia(reviewId, uploaded, connection);
      });
    } catch (error) { if (uploaded) await this.deleteUploaded(uploaded); throw error; }
    if (uploaded) await this.deleteUploaded(oldMedia);
    return this.repository.eligibility(owned.order_detail_id, customerId);
  }

  async updateRating(customerId, reviewId, payload) {
    const rating = normalizeRating(payload.rating);
    if (!await this.repository.getOwn(reviewId, customerId)) throw new AppError("Không tìm thấy lượt chấm sao của bạn.", 404, "REVIEW_NOT_FOUND");
    await this.repository.updateRating(reviewId, customerId, rating);
    return { id: Number(reviewId), rating };
  }

  async updateComment(customerId, reviewId, payload, files = [], principal = null) {
    const comment = normalizeComment(payload.comment);
    const owned = await this.repository.getOwn(reviewId, customerId);
    if (!owned) throw new AppError("Không tìm thấy nhận xét của bạn.", 404, "REVIEW_NOT_FOUND");
    const oldMedia = await this.repository.media(reviewId);
    const uploaded = files.length ? await this.uploadFiles(files, customerId, principal) : null;
    if (!comment && !(uploaded?.length || (!uploaded && oldMedia.length))) {
      throw new AppError("Hãy viết nhận xét hoặc đính kèm hình ảnh, video.", 422, "EMPTY_PRODUCT_REVIEW");
    }
    try {
      await databaseClient.withTransaction(async (connection) => {
        if (!await this.repository.updateComment(reviewId, customerId, comment, connection)) throw new AppError("Không tìm thấy nhận xét của bạn.", 404, "REVIEW_NOT_FOUND");
        if (uploaded) await this.repository.replaceMedia(reviewId, uploaded, connection);
      });
    } catch (error) { if (uploaded) await this.deleteUploaded(uploaded); throw error; }
    if (uploaded) await this.deleteUploaded(oldMedia);
    return { id: Number(reviewId), comment, updated: true };
  }

  async deleteComment(customerId, reviewId) {
    const owned = await this.repository.getOwn(reviewId, customerId);
    if (!owned) throw new AppError("Không tìm thấy nhận xét của bạn.", 404, "REVIEW_NOT_FOUND");
    const media = await this.repository.media(reviewId);
    await databaseClient.withTransaction(async (connection) => {
      if (!await this.repository.deleteComment(reviewId, customerId, connection)) throw new AppError("Không tìm thấy nhận xét của bạn.", 404, "REVIEW_NOT_FOUND");
    });
    await this.deleteUploaded(media);
    return { id: Number(reviewId), deleted: true, ratingPreserved: owned.rating != null };
  }

  delete(customerId, reviewId) { return this.deleteComment(customerId, reviewId); }

  async submitLane(customerId, detailId, payload, lane, files = [], principal = null) {
    const eligible = await this.eligibility(detailId, customerId);
    if (!eligible.canRate || !eligible.canReview) throw new AppError("Chỉ có thể đánh giá sau khi đơn hàng đã hoàn tất.", 409, "REVIEW_NOT_ELIGIBLE");
    let reviewId = eligible.reviewId;
    let oldMedia = lane === "review" && files.length && reviewId ? await this.repository.media(reviewId) : [];
    const uploaded = lane === "review" ? await this.uploadFiles(files, customerId, principal) : [];
    try {
      await databaseClient.withTransaction(async (connection) => {
        if (reviewId) {
          if (lane === "rating") await this.repository.updateRating(reviewId, customerId, payload.rating, connection);
          else {
            await this.repository.updateComment(reviewId, customerId, payload.comment, connection);
            if (uploaded.length) await this.repository.replaceMedia(reviewId, uploaded, connection);
          }
          return;
        }
        reviewId = await this.repository.create(customerId, detailId, { rating: payload.rating ?? null, comment: payload.comment ?? null }, connection);
        if (!reviewId) throw new AppError("Đơn hàng chưa đủ điều kiện đánh giá.", 409, "REVIEW_NOT_ELIGIBLE");
        if (uploaded.length) await this.repository.insertMedia(reviewId, uploaded, connection);
      });
    } catch (error) {
      if (error?.code !== "ER_DUP_ENTRY") { await this.deleteUploaded(uploaded); throw error; }
      try {
        const latest = await this.repository.eligibility(detailId, customerId);
        if (!latest?.reviewId) throw new AppError("Dòng sản phẩm này vừa được cập nhật. Hãy tải lại trang.", 409, "REVIEW_ALREADY_EXISTS");
        reviewId = latest.reviewId;
        if (uploaded.length && !oldMedia.length) oldMedia = await this.repository.media(reviewId);
        await databaseClient.withTransaction(async (connection) => {
          if (lane === "rating") await this.repository.updateRating(reviewId, customerId, payload.rating, connection);
          else {
            await this.repository.updateComment(reviewId, customerId, payload.comment, connection);
            if (uploaded.length) await this.repository.replaceMedia(reviewId, uploaded, connection);
          }
        });
      } catch (retryError) { await this.deleteUploaded(uploaded); throw retryError; }
    }
    if (uploaded.length) await this.deleteUploaded(oldMedia);
    return this.repository.eligibility(detailId, customerId);
  }

  async submitCombined(customerId, normalized, files, principal = null) {
    const eligible = await this.eligibility(normalized.orderDetailId, customerId);
    if (!eligible.canRate || !eligible.canReview) throw new AppError("Chỉ có thể đánh giá sau khi đơn hàng đã hoàn tất.", 409, "REVIEW_NOT_ELIGIBLE");
    const oldMedia = eligible.reviewId && files.length ? await this.repository.media(eligible.reviewId) : [];
    const uploaded = files.length ? await this.uploadFiles(files, customerId, principal) : [];
    if (eligible.reviewId) {
      try {
        await databaseClient.withTransaction(async (connection) => {
          await this.repository.updateOwn(eligible.reviewId, customerId, normalized, connection);
          if (uploaded.length) await this.repository.replaceMedia(eligible.reviewId, uploaded, connection);
        });
      } catch (error) { await this.deleteUploaded(uploaded); throw error; }
      if (uploaded.length) await this.deleteUploaded(oldMedia);
      return this.repository.eligibility(normalized.orderDetailId, customerId);
    }
    try {
      await databaseClient.withTransaction(async (connection) => {
        const id = await this.repository.create(customerId, normalized.orderDetailId, normalized, connection);
        if (!id) throw new AppError("Đơn hàng chưa đủ điều kiện đánh giá.", 409, "REVIEW_NOT_ELIGIBLE");
        if (uploaded.length) await this.repository.insertMedia(id, uploaded, connection);
      });
    } catch (error) { await this.deleteUploaded(uploaded); if (error?.code === "ER_DUP_ENTRY") throw new AppError("Dòng sản phẩm này vừa được cập nhật. Hãy tải lại trang.", 409, "REVIEW_ALREADY_EXISTS"); throw error; }
    return this.repository.eligibility(normalized.orderDetailId, customerId);
  }

  async uploadFiles(files, ownerId, principal) {
    validateReviewFiles(files);
    const uploads = [];
    try { for (const file of files) uploads.push(await this.uploadService.createReviewMediaPayload(file, classifyMedia(file), ownerId, principal)); return uploads; }
    catch (error) { await this.deleteUploaded(uploads); throw error; }
  }

  async deleteUploaded(media = []) { for (const item of media) { const objectKey = item.objectKey || item.object_key; if (objectKey) { try { await this.uploadService.deleteReviewMedia(objectKey); } catch { /* orphan cleanup can be retried from storage inventory */ } } } }
  async signReviewMedia(reviews = [], viewer = null) {
    return Promise.all(reviews.map(async (review) => {
      const role = String(viewer?.role || "").toUpperCase();
      const canView = role === "ADMIN"
        || role === "STAFF" && Array.isArray(viewer?.permissions) && viewer.permissions.includes(AUTH_PERMISSIONS.REVIEW_MANAGE)
        || role === "CUSTOMER" && Number(viewer?.id) === Number(review.customerId);
      if (!canView) return { ...review, customerId: undefined, media: [] };
      const media = await Promise.all((review.media || []).map(async (item) => {
        const key = item.objectKey || item.object_key;
        try {
          const url = key
            ? this.uploadService.createPrivateMediaUrl(key, { allowLegacy: true, principal: viewer })
            : this.uploadService.createLegacyPrivateMediaUrl(item.url, { category: "reviews", principal: viewer });
          return { ...item, url, objectKey: undefined };
        }
        catch { return null; }
      }));
      return { ...review, customerId: undefined, media: media.filter(Boolean) };
    }));
  }
  async reply(id, payload) { const reply = String(payload.reply ?? "").trim(); if (reply.length > 2000) throw new AppError("Phản hồi tối đa 2000 ký tự.", 422, "REVIEW_REPLY_TOO_LONG"); if (!await this.repository.adminReply(id, reply || null)) throw new AppError("Không tìm thấy nhận xét.", 404, "REVIEW_NOT_FOUND"); return { id: Number(id), storeReply: reply || null }; }
  async moderate(id, status, kind = "both") { if (!["published", "hidden"].includes(status)) throw new AppError("Trạng thái kiểm duyệt không hợp lệ.", 422, "INVALID_REVIEW_STATUS"); if (!["rating", "review", "both"].includes(kind)) throw new AppError("Loại nội dung kiểm duyệt không hợp lệ.", 422, "INVALID_REVIEW_KIND"); if (!await this.repository.adminModerate(id, status, kind)) throw new AppError("Không tìm thấy nội dung đánh giá.", 404, "REVIEW_NOT_FOUND"); return { id: Number(id), status, kind }; }
}

function normalizeOrderDetailId(payload) {
  const orderDetailId = Number(payload.orderDetailId ?? payload.order_detail_id);
  if (!Number.isSafeInteger(orderDetailId) || orderDetailId < 1) throw new AppError("Dòng sản phẩm đơn hàng không hợp lệ.", 422, "INVALID_ORDER_DETAIL_ID");
  return orderDetailId;
}

function normalizeRating(value) {
  const rating = Number(value);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new AppError("Điểm đánh giá phải từ 1 đến 5 sao.", 422, "INVALID_REVIEW_RATING");
  return rating;
}

function normalizeComment(value) {
  const comment = String(value ?? "").trim();
  if (comment.length > 3000) throw new AppError("Nội dung nhận xét tối đa 3000 ký tự.", 422, "REVIEW_COMMENT_TOO_LONG");
  return comment || null;
}

function normalizeInteraction(payload, includeOrderDetailId = true) {
  const normalized = {};
  if (payload.rating !== undefined && payload.rating !== null && payload.rating !== "") normalized.rating = normalizeRating(payload.rating);
  if (payload.comment !== undefined) normalized.comment = normalizeComment(payload.comment);
  if (includeOrderDetailId) normalized.orderDetailId = normalizeOrderDetailId(payload);
  return normalized;
}

function validateReviewFiles(files) {
  if (!files.length) return;
  const images = files.filter((file) => classifyMedia(file) === "image");
  const videos = files.filter((file) => classifyMedia(file) === "video");
  if (images.length > 5 || videos.length > 1 || files.length > 6) throw new AppError("Mỗi nhận xét tối đa 5 ảnh và 1 video.", 422, "REVIEW_MEDIA_LIMIT");
  for (const file of images) {
    if (file.size > 5 * 1024 * 1024) throw new AppError("Mỗi ảnh tối đa 5 MB.", 413, "REVIEW_IMAGE_TOO_LARGE");
    const buffer = file.buffer || Buffer.alloc(0); const mime = file.mimetype;
    const valid = mime === "image/jpeg" ? buffer.subarray(0, 3).toString("hex") === "ffd8ff" : mime === "image/png" ? buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" : mime === "image/webp" ? buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP" : false;
    if (!valid) throw new AppError("Ảnh tải lên không đúng định dạng.", 422, "INVALID_REVIEW_IMAGE");
  }
  for (const file of videos) {
    if (file.size > 20 * 1024 * 1024) throw new AppError("Video tối đa 20 MB.", 413, "REVIEW_VIDEO_TOO_LARGE");
    const buffer = file.buffer || Buffer.alloc(0); const mime = file.mimetype;
    const valid = mime === "video/mp4" ? buffer.toString("ascii", 4, 8) === "ftyp" : mime === "video/webm" ? buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3 : false;
    if (!valid) throw new AppError("Video tải lên không đúng định dạng MP4 hoặc WebM.", 422, "INVALID_REVIEW_VIDEO");
  }
}

function classifyMedia(file) { if (String(file.mimetype).startsWith("image/")) return "image"; if (String(file.mimetype).startsWith("video/")) return "video"; throw new AppError("Chỉ hỗ trợ ảnh JPEG, PNG, WebP và video MP4, WebM.", 422, "INVALID_REVIEW_MEDIA"); }
