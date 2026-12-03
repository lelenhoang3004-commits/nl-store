import { ProductReviewService } from "../services/product-review.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class ProductReviewController {
  constructor(service = new ProductReviewService()) { this.service = service; }
  listProduct = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.listProduct(req.params.productId, req.query) }));
  recent = asyncHandler(async (req, res) => res.json({ success: true, data: { reviews: await this.service.listRecent(req.query.limit) } }));
  eligibility = asyncHandler(async (req, res) => res.json({ success: true, data: { item: await this.service.eligibility(req.params.orderDetailId, req.user.id) } }));
  eligibleForProduct = asyncHandler(async (req, res) => res.json({ success: true, data: { items: await this.service.eligibleForProduct(req.params.productId, req.user.id) } }));
  create = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: { review: await this.service.create(req.user.id, req.body, req.files || []) } }));
  update = asyncHandler(async (req, res) => res.json({ success: true, data: { review: await this.service.update(req.user.id, req.params.reviewId, req.body, req.files || []) } }));
  remove = asyncHandler(async (req, res) => res.json({ success: true, data: { review: await this.service.delete(req.user.id, req.params.reviewId) } }));
  adminList = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.adminList(req.query) }));
  adminStats = asyncHandler(async (req, res) => res.json({ success: true, data: { stats: await this.service.adminStats() } }));
  reply = asyncHandler(async (req, res) => res.json({ success: true, data: { review: await this.service.reply(req.params.reviewId, req.body) } }));
  moderate = asyncHandler(async (req, res) => res.json({ success: true, data: { review: await this.service.moderate(req.params.reviewId, req.body.status) } }));
}
