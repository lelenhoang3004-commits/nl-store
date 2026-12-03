import dotenv from "dotenv";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TEST_EMAIL = "product-rating-test@local.invalid";
const TEST_NAME = "Khách hàng thử nghiệm đánh giá";
const TEST_ORDER_CODE = "TEST-RATING-ALL-PRODUCTS";
const TEST_ORDER_NOTE = "Managed test data by backend/scripts/seed-test-ratings.js";

const workspaceEnv = fileURLToPath(new URL("../../.env", import.meta.url));
dotenv.config({ path: resolve(workspaceEnv) });

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printUsage();
  process.exit(0);
}

if (!args.confirm) {
  console.error("Từ chối chạy: hãy thêm --confirm-test-data để xác nhận đây là cơ sở dữ liệu thử nghiệm.");
  printUsage();
  process.exit(1);
}

const { databaseConfig } = await import("../config/database.config.js");
assertSafeTarget(databaseConfig);
const { databaseClient } = await import("../utils/database.util.js");

try {
  if (args.remove) {
    await removeTestRatings();
  } else {
    const stars = await chooseStars(args.stars);
    const result = await createTestRatings(stars);
    console.log(`Đã tạo ${result.count} lượt chấm ${stars} sao cho sản phẩm. Mã đơn thử: ${TEST_ORDER_CODE}.`);
  }
} catch (error) {
  console.error(`Không thể xử lý dữ liệu đánh giá thử: ${error.message}`);
  process.exitCode = 1;
} finally {
  await databaseClient.closePool();
}

async function createTestRatings(stars) {
  return databaseClient.withTransaction(async (connection) => {
    const [products] = await connection.execute(`
      SELECT id, name, sku, thumbnail_url, price, sale_price
      FROM products
      WHERE deleted_at IS NULL
      ORDER BY id
    `);
    if (!products.length) throw new Error("Không tìm thấy sản phẩm chưa xóa để tạo dữ liệu thử.");

    const customerId = await ensureTestCustomer(connection);
    const orderId = await ensureTestOrder(connection, customerId);

    // Only replace details belonging to this script's reserved test order.
    await connection.execute("DELETE FROM order_details WHERE order_id = ?", [orderId]);
    const total = products.reduce((sum, product) => sum + Number(product.sale_price ?? product.price ?? 0), 0);
    await connection.execute(`
      UPDATE orders
      SET status = 'completed', payment_status = 'paid', payment_method = 'test',
          subtotal = ?, grand_total = ?, paid_amount = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND customer_id = ? AND note = ?
    `, [total, total, total, orderId, customerId, TEST_ORDER_NOTE]);

    for (const product of products) {
      const price = Number(product.sale_price ?? product.price ?? 0);
      const [detail] = await connection.execute(`
        INSERT INTO order_details
          (order_id, product_id, product_name, product_sku, product_image_url, quantity, unit_price, discount_amount, total_price)
        VALUES (?, ?, ?, ?, ?, 1, ?, 0, ?)
      `, [orderId, product.id, product.name, product.sku, product.thumbnail_url, price, price]);

      await connection.execute(`
        INSERT INTO product_reviews (order_detail_id, order_id, customer_id, product_id, rating, comment)
        VALUES (?, ?, ?, ?, ?, NULL)
      `, [detail.insertId, orderId, customerId, product.id, stars]);
    }

    return { count: products.length };
  });
}

async function ensureTestCustomer(connection) {
  const [rows] = await connection.execute("SELECT id, full_name FROM users WHERE email = ? LIMIT 1", [TEST_EMAIL]);
  if (rows.length) {
    if (rows[0].full_name !== TEST_NAME) throw new Error(`Địa chỉ ${TEST_EMAIL} đã được dùng bởi tài khoản khác.`);
    return Number(rows[0].id);
  }

  const [result] = await connection.execute(`
    INSERT INTO users (email, full_name, role, status, permissions)
    VALUES (?, ?, 'CUSTOMER', 'active', '[]')
  `, [TEST_EMAIL, TEST_NAME]);
  return Number(result.insertId);
}

async function ensureTestOrder(connection, customerId) {
  const [rows] = await connection.execute("SELECT id, customer_id, note FROM orders WHERE order_code = ? LIMIT 1", [TEST_ORDER_CODE]);
  if (rows.length) {
    const order = rows[0];
    if (Number(order.customer_id) !== customerId || order.note !== TEST_ORDER_NOTE) {
      throw new Error(`Mã đơn ${TEST_ORDER_CODE} đã tồn tại nhưng không thuộc dữ liệu test của công cụ.`);
    }
    return Number(order.id);
  }

  const [result] = await connection.execute(`
    INSERT INTO orders
      (order_code, customer_id, customer_name, customer_email, status, payment_status, payment_method,
       subtotal, grand_total, paid_amount, note)
    VALUES (?, ?, ?, ?, 'completed', 'paid', 'test', 0, 0, 0, ?)
  `, [TEST_ORDER_CODE, customerId, TEST_NAME, TEST_EMAIL, TEST_ORDER_NOTE]);
  return Number(result.insertId);
}

async function removeTestRatings() {
  await databaseClient.withTransaction(async (connection) => {
    const [orders] = await connection.execute("SELECT id, customer_id, note FROM orders WHERE order_code = ? LIMIT 1", [TEST_ORDER_CODE]);
    if (!orders.length) {
      await connection.execute("DELETE FROM users WHERE email = ? AND full_name = ?", [TEST_EMAIL, TEST_NAME]);
      console.log("Không có đơn thử để xóa.");
      return;
    }
    const order = orders[0];
    if (order.note !== TEST_ORDER_NOTE) throw new Error("Đơn cùng mã không có dấu xác nhận của công cụ; không xóa.");

    await connection.execute("DELETE FROM orders WHERE id = ? AND order_code = ? AND note = ?", [order.id, TEST_ORDER_CODE, TEST_ORDER_NOTE]);
    await connection.execute("DELETE FROM users WHERE id = ? AND email = ? AND full_name = ?", [order.customer_id, TEST_EMAIL, TEST_NAME]);
  });
  console.log("Đã xóa đơn, lượt chấm sao và tài khoản thử do công cụ tạo.");
}

async function chooseStars(value) {
  if (value != null) {
    const stars = Number(value);
    if (Number.isInteger(stars) && stars >= 1 && stars <= 5) return stars;
    throw new Error("Số sao phải là số nguyên từ 1 đến 5.");
  }

  const prompt = createInterface({ input, output });
  try {
    const answer = await prompt.question("Chọn số sao cho toàn bộ sản phẩm (1–5): ");
    const stars = Number(answer.trim());
    if (Number.isInteger(stars) && stars >= 1 && stars <= 5) return stars;
    throw new Error("Số sao phải là số nguyên từ 1 đến 5.");
  } finally {
    prompt.close();
  }
}

function assertSafeTarget(config) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Công cụ này không chạy khi NODE_ENV=production.");
  }
  const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(String(config.host).toLowerCase());
  const isNamedTestDatabase = /(?:test|testing|staging|dev|development)/i.test(String(config.database));
  if (!isLocalHost && !isNamedTestDatabase) {
    throw new Error(`Chỉ chạy trên DB local hoặc DB có tên test/dev/staging (đích hiện tại: ${config.database}).`);
  }
}

function parseArgs(values) {
  const parsed = { stars: null, confirm: false, remove: false, help: false };
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--confirm-test-data") parsed.confirm = true;
    else if (value === "--remove") parsed.remove = true;
    else if (value === "--help" || value === "-h") parsed.help = true;
    else if (value === "--stars") parsed.stars = values[++index] ?? "";
    else if (value.startsWith("--stars=")) parsed.stars = value.slice("--stars=".length);
    else throw new Error(`Tùy chọn không hợp lệ: ${value}`);
  }
  return parsed;
}

function printUsage() {
  console.log(`
Tạo một lượt chấm sao thử cho tất cả sản phẩm chưa xóa trong DB local/test.

  npm run db:seed-test-ratings -- --confirm-test-data
  npm run db:seed-test-ratings -- --confirm-test-data --stars 5
  npm run db:seed-test-ratings -- --confirm-test-data --remove

Khi bỏ --stars, chương trình hỏi chọn từ 1 đến 5 sao. Chạy lại sẽ thay lượt test trước.
`);
}
