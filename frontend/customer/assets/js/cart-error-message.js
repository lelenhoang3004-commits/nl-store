const CART_ERROR_MESSAGES = Object.freeze({
  PRODUCT_OUT_OF_STOCK: "Sản phẩm đã hết hàng.",
  CART_STOCK_EXCEEDED: "Số lượng vượt quá tồn kho hiện có.",
  CART_SIZE_REQUIRED: "Vui lòng chọn kích thước sản phẩm.",
  CART_COLOR_REQUIRED: "Vui lòng chọn màu sản phẩm.",
  CART_VARIANT_REQUIRED: "Vui lòng chọn đầy đủ phiên bản sản phẩm.",
  PRODUCT_NOT_AVAILABLE: "Sản phẩm hiện không khả dụng.",
  INVALID_CART_QUANTITY: "Số lượng phải là số nguyên từ 1 đến 99.",
  CART_QUANTITY_TOO_LARGE: "Mỗi sản phẩm chỉ được thêm tối đa 99 chiếc.",
  INVALID_CART_VARIANT: "Phiên bản sản phẩm không hợp lệ. Hãy tải lại trang rồi thử lại.",
  INVALID_CART_SELECTED_IMAGE: "Ảnh sản phẩm không hợp lệ. Hãy tải lại trang rồi thử lại."
});

export function getCartErrorMessage(error) {
  if (error?.status === 401) return "Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.";

  const code = String(error?.code || "");
  if (CART_ERROR_MESSAGES[code]) return CART_ERROR_MESSAGES[code];

  if (code === "VALIDATION_ERROR" || error?.status === 422) {
    const details = Array.isArray(error?.details) ? error.details : [];
    const first = details[0];
    if (first?.code && CART_ERROR_MESSAGES[first.code]) return CART_ERROR_MESSAGES[first.code];
    if (first?.field === "productId" || first?.field === "product_id") {
      return "Thông tin sản phẩm không hợp lệ. Hãy tải lại trang rồi thử lại.";
    }
    if (first?.field === "quantity") return CART_ERROR_MESSAGES.INVALID_CART_QUANTITY;
    if (first?.field === "variantId" || first?.field === "variant_id") return CART_ERROR_MESSAGES.INVALID_CART_VARIANT;
    if (first?.field === "selected_image_url") return CART_ERROR_MESSAGES.INVALID_CART_SELECTED_IMAGE;
    return "Thông tin sản phẩm chưa hợp lệ. Hãy tải lại trang rồi thử lại.";
  }

  return error?.message || "Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.";
}
