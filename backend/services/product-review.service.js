import { ProductReviewRepository } from "../repositories/product-review.repository.js";
import { UploadService } from "./upload.service.js";
import { databaseClient } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";

export class ProductReviewService {
  constructor(repository = new ProductReviewRepository(), uploadService = new UploadService()) { this.repository = repository; this.uploadService = uploadService; }
  listProduct(id, query) { return this.repository.listProduct(id, query); }
  listRecent(limit) { return this.repository.listRecent(limit); }
  adminList(query) { return this.repository.adminList(query); }
  adminStats() { return this.repository.adminStats(); }
  async eligibility(detailId, customerId) {
    const item = await this.repository.eligibility(detailId, customerId);
    if (!item) throw new AppError("Không tìm thấy dòng sản phẩm trong đơn hàng của bạn.", 404, "REVIEW_ORDER_ITEM_NOT_FOUND");
    return item;
  }
  eligibleForProduct(productId, customerId) { return this.repository.eligibleForProduct(productId, customerId); }
  async create(customerId, payload, files = []) {
    const normalized = normalizeReview(payload);
    const eligible = await this.repository.eligibility(normalized.orderDetailId, customerId);
    if (!eligible) throw new AppError("Không tìm thấy dòng sản phẩm trong đơn hàng của bạn.", 404, "REVIEW_ORDER_ITEM_NOT_FOUND");
    if (eligible.eligible !== true) throw new AppError(eligible.reviewId ? "Bạn đã đánh giá sản phẩm này." : "Chỉ có thể đánh giá sau khi đơn hàng đã hoàn tất.", 409, "REVIEW_NOT_ELIGIBLE");
    const uploaded = await this.uploadFiles(files);
    try {
      await databaseClient.withTransaction(async (connection) => {
        const reviewId = await this.repository.create(customerId, normalized.orderDetailId, normalized, connection);
        if (!reviewId) throw new AppError("Đơn hàng chưa đủ điều kiện đánh giá.", 409, "REVIEW_NOT_ELIGIBLE");
        await this.repository.insertMedia(reviewId, uploaded, connection);
      });
    } catch (error) { await this.deleteUploaded(uploaded); if (error?.code === "ER_DUP_ENTRY") throw new AppError("Dòng sản phẩm này đã có đánh giá.", 409, "REVIEW_ALREADY_EXISTS"); throw error; }
    return this.repository.eligibility(normalized.orderDetailId, customerId);
  }
  async update(customerId, reviewId, payload, files = []) {
    const normalized = normalizeReview(payload, false);
    const owned = await this.repository.getOwn(reviewId, customerId);
    if (!owned) throw new AppError("Không tìm thấy đánh giá của bạn.", 404, "REVIEW_NOT_FOUND");
    const uploaded = files.length ? await this.uploadFiles(files) : null;
    const oldMedia = uploaded ? await this.repository.media(reviewId) : [];
    try {
      await databaseClient.withTransaction(async (connection) => {
        const updated = await this.repository.updateOwn(reviewId, customerId, normalized, connection);
        if (!updated) throw new AppError("Không tìm thấy đánh giá của bạn.", 404, "REVIEW_NOT_FOUND");
        if (uploaded) await this.repository.replaceMedia(reviewId, uploaded, connection);
      });
    } catch (error) { if (uploaded) await this.deleteUploaded(uploaded); throw error; }
    if (uploaded) await this.deleteUploaded(oldMedia);
    return { id: Number(reviewId), updated: true };
  }
  async delete(customerId, reviewId) {
    const owned = await this.repository.getOwn(reviewId, customerId);
    if (!owned) throw new AppError("Không tìm thấy đánh giá của bạn.", 404, "REVIEW_NOT_FOUND");
    const media = await this.repository.media(reviewId);
    await databaseClient.withTransaction(async (connection) => this.repository.deleteOwn(reviewId, customerId, connection));
    await this.deleteUploaded(media);
    return { id: Number(reviewId), deleted: true };
  }
  async uploadFiles(files) {
    validateReviewFiles(files);
    const uploads = [];
    try { for (const file of files) uploads.push(await this.uploadService.createReviewMediaPayload(file, classifyMedia(file))); return uploads; }
    catch (error) { await this.deleteUploaded(uploads); throw error; }
  }
  async deleteUploaded(media = []) { for (const item of media) { const objectKey = item.objectKey || item.object_key; if (objectKey) { try { await this.uploadService.deleteReviewMedia(objectKey); } catch { /* orphan cleanup can be retried from storage inventory */ } } } }
  async reply(id, payload) { const reply = String(payload.reply ?? "").trim(); if (reply.length > 2000) throw new AppError("Phản hồi tối đa 2000 ký tự.", 422, "REVIEW_REPLY_TOO_LONG"); if (!await this.repository.adminReply(id, reply || null)) throw new AppError("Không tìm thấy đánh giá.", 404, "REVIEW_NOT_FOUND"); return { id: Number(id), storeReply: reply || null }; }
  async moderate(id, status) { if (!["published", "hidden"].includes(status)) throw new AppError("Trạng thái kiểm duyệt không hợp lệ.", 422, "INVALID_REVIEW_STATUS"); if (!await this.repository.adminModerate(id, status)) throw new AppError("Không tìm thấy đánh giá.", 404, "REVIEW_NOT_FOUND"); return { id: Number(id), status }; }
}

function normalizeReview(payload, includeOrderDetailId = true) {
  const rating = Number(payload.rating);
  const comment = String(payload.comment ?? "").trim();
  const orderDetailId = Number(payload.orderDetailId ?? payload.order_detail_id);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new AppError("Điểm đánh giá phải từ 1 đến 5 sao.", 422, "INVALID_REVIEW_RATING");
  if (comment.length > 3000) throw new AppError("Nội dung đánh giá tối đa 3000 ký tự.", 422, "REVIEW_COMMENT_TOO_LONG");
  if (includeOrderDetailId && (!Number.isSafeInteger(orderDetailId) || orderDetailId < 1)) throw new AppError("Dòng sản phẩm đơn hàng không hợp lệ.", 422, "INVALID_ORDER_DETAIL_ID");
  return { rating, comment: comment || null, orderDetailId };
}

function validateReviewFiles(files) {
  if (!files.length) return;
  const images = files.filter((file) => classifyMedia(file) === "image");
  const videos = files.filter((file) => classifyMedia(file) === "video");
  if (images.length > 5 || videos.length > 1 || files.length > 6) throw new AppError("Mỗi đánh giá tối đa 5 ảnh và 1 video.", 422, "REVIEW_MEDIA_LIMIT");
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
