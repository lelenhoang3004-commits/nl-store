import { BaseService } from "./base.service.js";
import { invalidateCachedPublicJson } from "../../customer/assets/js/public-catalog-cache.js";

async function mutateCategory(request) {
  const result = await request;
  invalidateCachedPublicJson("/categories");
  invalidateCachedPublicJson("/products");
  return result;
}

// Category API service used by admin category screens.
class CategoryService extends BaseService {
  constructor() {
    super("/admin/categories");
  }

  getAll(params = {}, options = {}) {
    return this.list(params, options);
  }

  create(payload, options = {}) {
    return mutateCategory(super.create(payload, options));
  }

  patch(id, payload, options = {}) {
    return mutateCategory(this.client.patch(this.path(id), payload, options));
  }

  update(id, payload, options = {}) {
    return mutateCategory(super.update(id, payload, options));
  }

  remove(id, options = {}) {
    return mutateCategory(super.remove(id, options));
  }

  uploadImage(id, file, options = {}) {
    const formData = new FormData();
    formData.append("image", file);
    return mutateCategory(this.upload(`${id}/image`, formData, options));
  }

  exportFile(params = {}, options = {}) {
    return this.download("export", params, options);
  }
}

export const categoryService = new CategoryService();
export { CategoryService };
