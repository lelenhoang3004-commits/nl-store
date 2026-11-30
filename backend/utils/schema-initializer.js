import { CartRepository } from "../repositories/cart.repository.js";
import { NewsletterRepository } from "../repositories/newsletter.repository.js";
import { NotificationRepository } from "../repositories/notification.repository.js";
import { ProductVariantRepository } from "../repositories/product-variant.repository.js";
import { WishlistRepository } from "../repositories/wishlist.repository.js";
import { logger } from "./logger.util.js";

const schemaRepositories = [
  ["cart", CartRepository],
  ["product variants", ProductVariantRepository],
  ["notifications", NotificationRepository],
  ["newsletter", NewsletterRepository],
  ["wishlist", WishlistRepository]
];

let initializationPromise = null;

export function initializeDatabaseSchemas() {
  if (!initializationPromise) {
    initializationPromise = initializeInOrder();
  }
  return initializationPromise;
}

async function initializeInOrder() {
  for (const [name, Repository] of schemaRepositories) {
    const repository = new Repository();
    await repository.ensureSchema();
    logger.info(`Database schema ready: ${name}.`);
  }
}
