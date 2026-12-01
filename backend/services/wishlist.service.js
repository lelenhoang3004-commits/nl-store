/**
 * Wishlist service.
 * It contains business rules and validation for wishlist actions.
 */
import { WishlistRepository } from "../repositories/wishlist.repository.js";
import { ProductRepository } from "../repositories/product.repository.js";
import { ProductVariantRepository } from "../repositories/product-variant.repository.js";
import { BaseService } from "./base.service.js";
import { AppError } from "../utils/app-error.util.js";

export class WishlistService extends BaseService {
  constructor(repository = new WishlistRepository(), productRepository = new ProductRepository(), variantRepository = new ProductVariantRepository()) {
    super(repository);
    this.productRepository = productRepository;
    this.variantRepository = variantRepository;
  }

  async getWishlist(userId) {
    const records = await this.repository.findItemsByUserId(userId);
    const products = records.map((item) => typeof item?.toJSON === "function" ? item.toJSON() : item);
    const variantCounts = products.length
      ? await this.variantRepository.countByProductIds(products.map((product) => product.id), { customerOnly: true })
      : new Map();
    const items = products.map((product) => {
      const variantCount = Number(variantCounts.get(Number(product.id)) || 0);
      return { ...product, variantCount, hasVariants: variantCount > 0 };
    });
    const total = items.length;
    return { items, total };
  }

  async addProduct(userId, productId) {
    const product = await this.productRepository.findById(productId);
    if (!product) {
      throw new AppError("Product was not found.", 404, "PRODUCT_NOT_FOUND");
    }

    await this.repository.insert(userId, productId);
    return this.getWishlist(userId);
  }

  async removeProduct(userId, productId) {
    await this.repository.deleteByUserAndProduct(userId, productId);
    return this.getWishlist(userId);
  }

  async getProductIds(userId) {
    const rows = await this.repository.findProductIdsByUserId(userId);
    return rows.map((row) => Number(row.productId));
  }
}
