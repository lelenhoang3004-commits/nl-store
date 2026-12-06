import { BaseService } from "./base.service.js";
import { invalidateCachedPublicJson } from "../../customer/assets/js/public-catalog-cache.js";

async function mutateProduct(request) {
  const result = await request;
  invalidateCachedPublicJson("/products");
  return result;
}

class ProductService extends BaseService {
  constructor() { super("/admin/products"); }
  listProducts(params = {}, options = {}) { return this.list(params, options); }
  getProductById(id, options = {}) { return this.getById(id, options); }
  createProduct(payload, options = {}) { return mutateProduct(this.create(payload, options)); }
  updateProduct(id, payload, options = {}) { return mutateProduct(this.client.patch(this.path(id), payload, options)); }
  updateStock(id, payload, options = {}) { return mutateProduct(this.client.patch(this.path(id, "stock"), payload, options)); }
  updateStatus(id, status, options = {}) { return mutateProduct(this.client.patch(this.path(id, "status"), { status }, options)); }
  deleteProduct(id, options = {}) { return mutateProduct(this.remove(id, options)); }
  getVariants(id, options = {}) { return this.client.get(this.path(id, "variants"), options); }
  getTryOnStats(options = {}) { return this.client.get(this.path("try-on-assets", "stats"), options); }
  listTryOnAssets(id, options = {}) { return this.client.get(this.path(id, "try-on-assets"), options); }
  createTryOnAsset(id, payload, options = {}) { return this.client.post(this.path(id, "try-on-assets"), payload, options); }
  updateTryOnAsset(id, assetId, payload, options = {}) { return this.client.patch(this.path(id, "try-on-assets", assetId), payload, options); }
  deleteTryOnAsset(id, assetId, options = {}) { return this.client.delete(this.path(id, "try-on-assets", assetId), options); }
  createVariant(id, payload, options = {}) { return mutateProduct(this.client.post(this.path(id, "variants"), payload, options)); }
  createVariantsBulk(id, variants, options = {}) { return mutateProduct(this.client.post(this.path(id, "variants", "bulk"), { variants }, options)); }
  updateVariant(id, variantId, payload, options = {}) { return mutateProduct(this.client.patch(this.path(id, "variants", variantId), payload, options)); }
  updateVariantStock(id, variantId, payload, options = {}) { return mutateProduct(this.client.patch(this.path(id, "variants", variantId, "stock"), payload, options)); }
  updateVariantStatus(id, variantId, status, options = {}) { return mutateProduct(this.client.patch(this.path(id, "variants", variantId, "status"), { status }, options)); }
  deleteVariant(id, variantId, options = {}) { return mutateProduct(this.client.delete(this.path(id, "variants", variantId), options)); }
  deleteAllVariants(id, options = {}) { return mutateProduct(this.client.delete(this.path(id, "variants"), options)); }
}

export const productService = new ProductService();
export { ProductService };
