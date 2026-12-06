import { ChatbotRepository } from "../repositories/chatbot.repository.js";
import { SizeAssistantRepository } from "../repositories/size-assistant.repository.js";
import { ProductVariantRepository } from "../repositories/product-variant.repository.js";
import { AUTH_ROLES } from "../config/auth.config.js";
import { extractShoppingContext, normalizeChatText, parseBodyMeasurements } from "../utils/chatbot-language.util.js";
import { recommendSize } from "../utils/size-assistant.util.js";

const DEFAULT_SUGGESTIONS = ["Tìm sản phẩm", "Sản phẩm mới", "Sản phẩm bán chạy", "Voucher hiện có", "Kiểm tra đơn hàng", "Phí vận chuyển", "Thanh toán", "Đổi trả"];
const FALLBACK_REPLY = "Mình chưa hiểu thật chính xác ý bạn. Bạn có thể hỏi về sản phẩm, voucher, đơn hàng, thanh toán, vận chuyển, đổi trả, bảo hành, tài khoản hoặc liên hệ hỗ trợ nhé.";
const TEMPORARY_ERROR_REPLY = "Xin lỗi, hệ thống đang tạm thời gặp sự cố. Bạn vui lòng thử lại sau ít phút.";

const FAQ = Object.freeze({
  greeting: { reply: "Xin chào, mình là trợ lý N&L Store. Mình có thể giúp bạn tìm sản phẩm, xem voucher, hướng dẫn đặt hàng, thanh toán, vận chuyển và chính sách đổi trả.", suggestions: ["Tìm sản phẩm", "Sản phẩm mới", "Voucher hiện có", "Tư vấn size"] },
  thanks: { reply: "Rất vui được hỗ trợ bạn. Nếu cần thêm thông tin về sản phẩm, đơn hàng hoặc voucher, bạn cứ nhắn mình nhé.", suggestions: ["Sản phẩm bán chạy", "Voucher hiện có", "Liên hệ hỗ trợ"] },
  goodbye: { reply: "Cảm ơn bạn đã ghé N&L Store. Chúc bạn mua sắm vui vẻ và tìm được món thật ưng ý nhé.", suggestions: ["Sản phẩm mới", "Voucher hiện có", "Liên hệ hỗ trợ"] },
  login: { reply: "Bạn bấm Đăng nhập ở header, nhập email và mật khẩu hoặc dùng phương thức đăng nhập đang được hỗ trợ. Nếu quên mật khẩu, hãy chọn Quên mật khẩu để nhận hướng dẫn đặt lại.", suggestions: ["Đăng ký tài khoản", "Quên mật khẩu", "Kiểm tra đơn hàng"] },
  register: { reply: "Bạn vào mục Đăng ký, nhập thông tin tài khoản rồi xác nhận. Sau khi đăng ký, bạn có thể đăng nhập để đặt hàng, lưu yêu thích và theo dõi đơn.", suggestions: ["Đăng nhập", "Hướng dẫn đặt hàng", "Tìm sản phẩm"] },
  account_help: { reply: "Bạn có thể cập nhật hồ sơ, địa chỉ và thông tin cá nhân trong mục Hồ sơ sau khi đăng nhập. Với đổi mật khẩu hoặc quên mật khẩu, hãy dùng chức năng bảo mật tương ứng trên trang tài khoản.", suggestions: ["Đăng nhập", "Quên mật khẩu", "Kiểm tra đơn hàng"] },
  ordering: { reply: "Bạn chọn sản phẩm, bấm Thêm vào giỏ hoặc Mua ngay, đăng nhập, nhập địa chỉ nhận hàng rồi xác nhận thanh toán. Chatbot chỉ hướng dẫn và tra cứu, không tự tạo đơn hàng giúp bạn.", suggestions: ["Phí vận chuyển", "Thanh toán", "Voucher hiện có"] },
  shipping_fee: { reply: "Phí vận chuyển được tính ở bước thanh toán theo địa chỉ nhận hàng và phương thức giao hàng. Bạn có thể thêm sản phẩm vào giỏ rồi mở trang thanh toán để xem phí chính xác.", suggestions: ["Thời gian giao hàng", "Khu vực giao hàng", "Theo dõi vận đơn"] },
  delivery_time: { reply: "Thời gian giao hàng phụ thuộc địa chỉ nhận hàng và đơn vị vận chuyển. Sau khi đơn được xác nhận và bàn giao, bạn có thể theo dõi trạng thái trong mục Đơn hàng.", suggestions: ["Kiểm tra đơn hàng", "Phí vận chuyển", "Theo dõi vận đơn"] },
  shipping_area: { reply: "N&L Store xử lý giao hàng theo khu vực được hỗ trợ ở bước thanh toán. Nếu địa chỉ chưa hiển thị phí hoặc phương thức giao phù hợp, bạn hãy liên hệ hỗ trợ để được kiểm tra thêm.", suggestions: ["Phí vận chuyển", "Thời gian giao hàng", "Liên hệ hỗ trợ"] },
  tracking: { reply: "Bạn có thể theo dõi trạng thái đơn trong mục Đơn hàng. Khi có mã vận đơn hoặc trạng thái giao hàng mới, hệ thống sẽ cập nhật tại trang chi tiết đơn nếu dữ liệu vận chuyển đã sẵn sàng.", suggestions: ["Kiểm tra đơn hàng", "Thời gian giao hàng", "Liên hệ hỗ trợ"] },
  return_policy: { reply: "N&L Store hỗ trợ đổi trả theo điều kiện của shop: sản phẩm còn nguyên tình trạng, đầy đủ thông tin đơn hàng và nằm trong thời gian hỗ trợ. Với từng sản phẩm cụ thể, bạn nên liên hệ nhân viên để được xác nhận chính xác.", suggestions: ["Điều kiện đổi trả", "Liên hệ hỗ trợ", "Bảo hành"] },
  warranty: { reply: "Chính sách bảo hành phụ thuộc từng nhóm sản phẩm. Bạn hãy cung cấp mã đơn hoặc tên sản phẩm cho nhân viên N&L Store để được kiểm tra điều kiện bảo hành cụ thể.", suggestions: ["Liên hệ hỗ trợ", "Đổi trả", "Kiểm tra đơn hàng"] },
  payment: { reply: "Các phương thức thanh toán sẽ hiển thị ở bước thanh toán, thường gồm thanh toán khi nhận hàng và các cổng trực tuyến nếu đang được bật. Bạn có thể chọn phương thức phù hợp trước khi xác nhận đơn.", suggestions: ["Thanh toán khi nhận hàng", "MoMo", "Chuyển khoản", "Thanh toán thất bại"] },
  payment_failed: { reply: "Nếu thanh toán thất bại, bạn hãy kiểm tra số dư, kết nối mạng và trạng thái giao dịch. Nếu đơn chưa được ghi nhận thanh toán, bạn có thể thử lại hoặc chọn phương thức khác ở bước thanh toán.", suggestions: ["Thanh toán", "Kiểm tra đơn hàng", "Liên hệ hỗ trợ"] },
  cod: { reply: "Nếu phương thức thanh toán khi nhận hàng đang được bật cho đơn của bạn, bạn có thể chọn tại bước thanh toán và trả tiền khi nhận hàng.", suggestions: ["Thanh toán", "Phí vận chuyển", "Hướng dẫn đặt hàng"] },
  bank_transfer: { reply: "Với chuyển khoản, bạn hãy làm theo thông tin thanh toán hiển thị ở bước checkout. Sau khi chuyển, trạng thái đơn sẽ được cập nhật theo quy trình xác nhận của shop.", suggestions: ["Thanh toán", "Kiểm tra đơn hàng", "Liên hệ hỗ trợ"] },
  momo: { reply: "Nếu MoMo đang được bật trong hệ thống, bạn có thể chọn MoMo ở bước thanh toán và làm theo hướng dẫn trên màn hình. Nếu giao dịch lỗi, hãy thử lại hoặc chọn phương thức khác.", suggestions: ["Thanh toán thất bại", "Thanh toán", "Liên hệ hỗ trợ"] },
  contact: { reply: "Bạn có thể liên hệ N&L Store qua các kênh hỗ trợ hiển thị trên website. Nếu cần xử lý đơn hàng, hãy chuẩn bị mã đơn để nhân viên kiểm tra nhanh hơn.", suggestions: ["Kiểm tra đơn hàng", "Đổi trả", "Bảo hành"] },
  working_hours: { reply: "Thời gian hỗ trợ cụ thể sẽ theo thông tin cửa hàng hiển thị trên website. Nếu ngoài giờ, bạn vẫn có thể để lại yêu cầu và shop sẽ phản hồi khi có nhân viên trực.", suggestions: ["Liên hệ hỗ trợ", "Kiểm tra đơn hàng", "Tìm sản phẩm"] },
  size: { reply: "Để tư vấn size chính xác hơn, bạn cho mình chiều cao, cân nặng, loại sản phẩm muốn mua và nếu có thì thêm số đo vai, ngực, eo hoặc hông nhé.", suggestions: ["Tìm áo size M", "Tìm quần jeans", "Liên hệ hỗ trợ"] },
  voucher_condition: { reply: "Điều kiện voucher thường gồm đơn tối thiểu, thời hạn áp dụng, số lượng còn lại và nhóm sản phẩm hợp lệ. Nếu hệ thống có voucher khả dụng, mình sẽ hiển thị mã và mức giảm để bạn kiểm tra thêm ở giỏ hàng.", suggestions: ["Voucher hiện có", "Đơn tối thiểu", "Sản phẩm bán chạy"] }
});

const INTENT_KEYWORDS = Object.freeze({
  greeting: ["xin chao", "chao", "hello", "alo", "ban oi"],
  thanks: ["cam on", "thanks", "thank you", "tot qua"],
  goodbye: ["tam biet", "bye", "hen gap", "chao shop"],
  login: ["dang nhap", "login", "quen mat khau", "mat khau"],
  register: ["dang ky", "tao tai khoan", "register"],
  account_help: ["tai khoan", "ho so", "cap nhat ho so", "doi mat khau", "thong tin ca nhan"],
  ordering: ["dat hang", "mua hang", "huong dan mua", "them vao gio", "mua ngay"],
  shipping_fee: ["phi van chuyen", "tien ship", "phi ship", "shipping fee"],
  delivery_time: ["thoi gian giao", "bao lau", "may ngay", "khi nao nhan", "giao hang mat bao lau"],
  shipping_area: ["khu vuc giao", "giao o dau", "co giao", "toan quoc"],
  tracking: ["van don", "ma van don", "theo doi", "tracking", "dang giao"],
  return_policy: ["doi tra", "tra hang", "doi hang", "hoan tra", "dieu kien doi tra"],
  warranty: ["bao hanh", "warranty"],
  payment_failed: ["thanh toan that bai", "loi thanh toan", "giao dich loi", "khong thanh toan duoc"],
  cod: ["cod", "thanh toan khi nhan", "nhan hang tra tien"],
  bank_transfer: ["chuyen khoan", "bank", "ngan hang"],
  momo: ["momo", "vi momo"],
  payment: ["thanh toan", "payment", "phuong thuc thanh toan", "vnpay"],
  contact: ["lien he", "hotline", "email", "dia chi", "ho tro", "nhan vien"],
  working_hours: ["gio lam", "mo cua", "dong cua", "may gio"],
  size: ["size", "kich thuoc", "cao", "can nang", "1m", "kg", "so do"],
  voucher_condition: ["dieu kien voucher", "don toi thieu", "han voucher", "con han", "phan tram giam", "ap dung voucher"],
  vouchers: ["voucher", "ma giam", "giam gia", "khuyen mai", "coupon", "uu dai", "sale"],
  orders: ["don hang", "order", "kiem tra don", "trang thai don", "xem don", "dang xu ly", "hoan thanh", "da huy"],
  best_sellers: ["ban chay", "hot", "pho bien", "mua nhieu"],
  new_products: ["san pham moi", "hang moi", "moi ve", "new arrival", "new products"],
  products: ["san pham", "tim", "ao nam", "ao nu", "ao khoac", "ao len", "quan jeans", "chan vay", "tui xach", "dong ho", "kinh mat", "trang suc", "mu non", "phu kien", "ao", "quan", "vay", "dam", "tui", "giay", "gia", "ton kho", "con hang", "het hang"]
});

export class ChatbotService {
  constructor(repository = new ChatbotRepository(), { sizeAssistantRepository, variantRepository } = {}) {
    this.repository = repository;
    const databaseBacked = repository instanceof ChatbotRepository;
    this.sizeAssistantRepository = sizeAssistantRepository || (databaseBacked ? new SizeAssistantRepository() : null);
    this.variantRepository = variantRepository || (databaseBacked ? new ProductVariantRepository() : null);
  }

  async replyToMessage({ message, user, history = [] }) {
    const cleanMessage = normalizeMessage(message);
    if (!cleanMessage) return this.createResponse("Bạn vui lòng nhập nội dung cần hỗ trợ nhé.", [], defaultSuggestions());

    const normalized = normalizeVietnamese(cleanMessage);
    const shoppingContext = extractShoppingContext(cleanMessage, history);
    const intent = detectIntent(normalized);

    if (intent === "unsafe_order_request") return this.createResponse("Mình không thể hiển thị đơn hàng của tài khoản khác. Bạn chỉ có thể xem đơn hàng của chính tài khoản đang đăng nhập.", [], ["Kiểm tra đơn hàng", "Liên hệ hỗ trợ"]);
    if (intent === "orders") return this.handleOrders(user);
    if (intent === "vouchers") return this.handleVouchers();
    if (intent === "best_sellers") return this.handleProductList("best_sellers", cleanMessage);
    if (intent === "new_products") return this.handleProductList("new_products", cleanMessage);
    if (intent === "products" || shoppingContext.asksProducts || shoppingContext.groups.length || shoppingContext.previousProductIds.length) {
      return this.handleProductList("products", cleanMessage, history, shoppingContext);
    }
    if (FAQ[intent]) return this.createResponse(FAQ[intent].reply, [], FAQ[intent].suggestions);

    return this.createResponse(FALLBACK_REPLY, [], suggestNearQuestions(normalized));
  }

  async handleProductList(intent, message, history = [], context = extractShoppingContext(message, history)) {
    const criteria = extractProductCriteria(message, context);
    let products = [];
    let missingProductGroups = [];
    try {
      if (intent === "best_sellers") products = await this.repository.getBestSellingProducts(5);
      else if (intent === "new_products") products = await this.repository.getNewProducts(5);
      else if (context.previousProductIds.length && context.outfitRequest && this.repository.getActiveProductsByIds) {
        products = await this.repository.getActiveProductsByIds(context.previousProductIds);
      }
      else if (criteria.keywordGroups.length) {
        const perGroupLimit = Math.max(1, Math.floor(5 / Math.min(criteria.keywordGroups.length, 5)));
        const groupResults = await Promise.all(criteria.keywordGroups.slice(0, 5).map(async (keywordGroup, index) => ({
          group: context.groups[index],
          products: (await this.repository.searchProducts({ ...criteria, keywordGroups: [keywordGroup], limit: perGroupLimit }))
            .filter((product) => matchesRequestedProductGroup(product, context.groups[index]))
        })));
        missingProductGroups = groupResults.filter((entry) => !entry.products.length).map((entry) => entry.group?.label).filter(Boolean);
        products = [...new Map(groupResults.flatMap((entry) => entry.products).map((product) => [Number(product.id), product])).values()].slice(0, 5);
      }
      else if (criteria.hasCriteria) products = await this.repository.searchProducts(criteria);
      else products = await this.repository.getActiveProductSamples(5);
    } catch {
      return { ...this.createResponse(TEMPORARY_ERROR_REPLY, [], defaultSuggestions()), searchOutcome: "temporarily_unavailable" };
    }

    if (products.length && this.variantRepository?.findByProductIds) {
      try {
        const variantsByProduct = await this.variantRepository.findByProductIds(products.map((product) => product.id));
        products = products.map((product) => {
          const allVariants = variantsByProduct.get(Number(product.id)) || [];
          const variants = allVariants.filter((variant) => variant.status === "active").map((variant) => ({
            id: variant.id,
            sku: variant.sku,
            size: variant.size,
            color: variant.color,
            colorCode: variant.colorCode,
            imageUrl: variant.imageUrl,
            price: Number(variant.price || product.price || 0),
            salePrice: Number(variant.salePrice || product.salePrice || 0) || null,
            finalPrice: Number(variant.salePrice || variant.price || product.finalPrice || product.price || 0),
            stock: Math.max(0, Number(variant.stock || 0)),
            status: variant.status
          }));
          const matching = variants.filter((variant) => variantMatches(variant, context));
          const hasVariantFilters = Boolean(context.color || context.size);
          return {
            ...product,
            variants: hasVariantFilters ? matching : variants,
            hasVariants: allVariants.length > 0,
            stock: allVariants.length
              ? (hasVariantFilters ? matching : variants).reduce((sum, variant) => sum + variant.stock, 0)
              : Number(product.stock || 0),
            variantLookupCompleted: true
          };
        });
        if (context.color || context.size) {
          products = products.filter((product) => {
            if (product.hasVariants) return product.variants?.length > 0;
            const attributes = product.productAttributes || {};
            const color = normalizeVietnamese(attributes.color || attributes.mau || "");
            const size = normalizeVietnamese(attributes.size || attributes.kich_thuoc || "");
            return (!context.color || color.includes(context.color)) && (!context.size || size === context.size);
          });
        }
      } catch {
        return { ...this.createResponse(TEMPORARY_ERROR_REPLY, [], defaultSuggestions()), searchOutcome: "temporarily_unavailable" };
      }
    }

    if (!products.length) {
      const empty = this.createResponse("Mình chưa tìm thấy sản phẩm phù hợp trong catalog hiện tại. Bạn có thể thử tên khác hoặc xem toàn bộ sản phẩm nhé.", [], ["Áo thun", "Quần jeans", "Phụ kiện", "Sản phẩm mới"]);
      return { ...empty, searchOutcome: "no_matches", missingProductGroups: context.groups.map((group) => group.label) };
    }

    const replies = {
      best_sellers: "Đây là một số sản phẩm bán chạy của N&L Store.",
      new_products: "Đây là một số sản phẩm mới của N&L Store.",
      products: context.outfitRequest && context.previousProductIds.length
        ? "Mình đã lấy lại các món còn đang được bán trong gợi ý trước để bạn thử phối."
        : criteria.hasCriteria ? `Mình tìm thấy ${products.length} sản phẩm phù hợp với nhu cầu của bạn.` : "Đây là một số sản phẩm nổi bật N&L Store đang bán."
    };
    const result = this.createResponse(replies[intent] || replies.products, products, ["Voucher hiện có", "Tư vấn size", "Phí vận chuyển", "Sản phẩm bán chạy"]);
    result.searchOutcome = "matched";
    result.missingProductGroups = missingProductGroups;
    result.mixMatchUrl = context.outfitRequest ? buildMixMatchUrl(products) : null;
    if (context.asksSize) result.sizeAdvice = await this.getLocalSizeAdvice(products, context);
    return result;
  }

  async getLocalSizeAdvice(products, context) {
    const conversation = context.normalizedConversation || "";
    const measurements = parseBodyMeasurements(conversation);
    const candidates = products.slice(0, 5);
    if (!candidates.length) return { status: "not_applicable", message: "Mình chưa có sản phẩm cụ thể để đối chiếu. Số đo vẫn được giữ trong phiên này và không gửi sang Gemini." };
    if (!this.sizeAssistantRepository) return { status: "unavailable", message: "Chưa thể tra bảng size đã xác minh lúc này. Mình vẫn hiển thị sản phẩm phù hợp; bạn có thể mở chi tiết sản phẩm để xem bảng size." };
    const results = [];
    for (const product of candidates) {
      try {
        const chart = await this.sizeAssistantRepository.findChartForProduct(product.id, context.gender || "unisex");
        if (!chart) {
          results.push({ productId: product.id, productName: product.name, status: "unavailable", message: "Sản phẩm chưa có bảng size được cửa hàng xác minh." });
          continue;
        }
        const variants = await this.sizeAssistantRepository.listProductVariants(product.id);
        const chartMeasurements = { ...measurements, ...parseChartBodyMeasurements(conversation, chart.fields || []) };
        const recommendation = recommendSize({
          profile: { gender: context.gender || "unisex", fitPreference: "regular", measurements: chartMeasurements },
          chart, variants, color: context.color
        });
        results.push({ productId: product.id, productName: product.name, ...recommendation,
          measurementsProvided: Object.keys(chartMeasurements).length > 0 });
      } catch {
        results.push({ productId: product.id, productName: product.name, status: "unavailable", measurementsProvided: Object.keys(measurements).length > 0,
          message: "Chưa thể đối chiếu bảng size sản phẩm lúc này." });
      }
    }
    const measurementsProvided = results.some((item) => item.measurementsProvided);
    const status = results.some((item) => item.status === "recommended") ? "available"
      : measurementsProvided ? "unavailable" : "insufficient_data";
    return { status, measurementsProvided, results };
  }

  async handleVouchers() {
    let vouchers = [];
    try {
      vouchers = await this.repository.getActiveVouchers(5);
    } catch {
      return this.createResponse(TEMPORARY_ERROR_REPLY, [], ["Sản phẩm mới", "Thanh toán", "Liên hệ hỗ trợ"]);
    }
    if (!vouchers.length) return this.createResponse("Hiện mình chưa thấy voucher khả dụng trong hệ thống. Bạn có thể kiểm tra lại ở giỏ hàng hoặc theo dõi các chương trình mới của shop.", [], ["Sản phẩm mới", "Sản phẩm bán chạy", "Điều kiện voucher"]);
    return { ...this.createResponse("Đây là các voucher đang khả dụng trong hệ thống N&L Store. Bạn nhớ kiểm tra đơn tối thiểu, thời hạn và số lượng còn lại trước khi áp dụng nhé.", [], ["Điều kiện voucher", "Sản phẩm bán chạy", "Thanh toán"]), vouchers };
  }

  async handleOrders(user) {
    if (!user?.id || String(user.role || "").toUpperCase() !== AUTH_ROLES.CUSTOMER || user.sessionAudience !== "customer") return this.createResponse("Bạn vui lòng đăng nhập bằng tài khoản khách hàng để mình kiểm tra đơn hàng của chính bạn. Nếu chỉ cần hướng dẫn, bạn có thể vào mục Đơn hàng sau khi đăng nhập để xem trạng thái xử lý, đang giao, hoàn thành hoặc đã hủy.", [], ["Đăng nhập", "Hướng dẫn xem đơn hàng", "Liên hệ hỗ trợ"]);
    let orders = [];
    try {
      orders = await this.repository.getRecentOrdersByCustomer(user.id, 5);
    } catch {
      return this.createResponse(TEMPORARY_ERROR_REPLY, [], ["Kiểm tra đơn hàng", "Liên hệ hỗ trợ"]);
    }
    if (!orders.length) return this.createResponse("Tài khoản của bạn hiện chưa có đơn hàng nào gần đây.", [], ["Sản phẩm mới", "Hướng dẫn đặt hàng", "Voucher hiện có"]);
    return { ...this.createResponse(`Mình tìm thấy ${orders.length} đơn hàng gần nhất của bạn. Bạn có thể xem chi tiết đầy đủ trong mục Đơn hàng.`, [], ["Theo dõi vận đơn", "Phí vận chuyển", "Liên hệ hỗ trợ"]), orders };
  }

  createResponse(reply, products = [], suggestions = []) {
    return { success: true, reply, products: products.slice(0, 5), suggestions: suggestions.slice(0, 8), handoffAvailable: reply === FALLBACK_REPLY };
  }
}

function normalizeMessage(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 1000);
}

function normalizeVietnamese(value) {
  return normalizeChatText(normalizeMessage(value));
}

function detectIntent(normalized) {
  if (/(don hang|order|kiem tra don|trang thai don|xem don)/.test(normalized)) {
    if (/(nguoi khac|tai khoan khac|khach hang khac|user khac)/.test(normalized)) return "unsafe_order_request";
    return "orders";
  }
  const scores = Object.entries(INTENT_KEYWORDS).map(([intent, keywords]) => ({ intent, score: keywords.reduce((total, keyword) => total + (matchesKeyword(normalized, keyword) ? 1 : 0), 0) })).sort((a, b) => b.score - a.score);
  return scores[0]?.score > 0 ? scores[0].intent : "unknown";
}

function matchesKeyword(normalized, keyword) {
  const value = String(keyword || "").trim();
  if (!value) return false;
  if (value.length <= 3 && /^[a-z0-9]+$/i.test(value)) return normalized.split(/[^a-z0-9]+/).includes(value);
  return normalized.includes(value);
}

function extractProductCriteria(message, context = extractShoppingContext(message)) {
  const normalized = normalizeVietnamese(message);
  const colors = ["den", "trang", "hong", "do", "xanh", "vang", "be", "nau", "xam", "kem", "tim"];
  const sizes = ["xs", "s", "m", "l", "xl", "xxl", "2xl", "3xl", "free size", "freesize"];
  const priceMax = context.priceMax ?? extractPriceMax(normalized);
  const priceMin = context.priceMin ?? extractPriceMin(normalized);
  const keywordGroups = context.keywordGroups || [];
  const requiredKeywords = keywordGroups.length ? [] : extractFreeSearchTerms(normalized);
  const keywords = [];
  let color = context.color || colors.find((item) => {
    const explicitColor = new RegExp(`\\bmau\\s+${item}\\b`).test(normalized);
    const colorAfterProduct = new RegExp(`\\b(?:ao|quan|vay|dam|tui|giay|hoodie|ao khoac|ao len)\\s+(?:mau\\s+)?${item}\\b`).test(normalized);
    return explicitColor || colorAfterProduct;
  }) || "";
  const size = sizes.find((item) => new RegExp(`\\b${item}\\b`, "i").test(normalized)) || "";
  if (/(gia|bao nhieu|ton kho|con hang|het hang)/.test(normalized) && !keywordGroups.length) {
    const descriptiveWords = normalized.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((word) => word.length >= 3 && !["gia", "bao", "nhieu", "hang", "ton", "kho", "con", "het"].includes(word));
    if (descriptiveWords.length) keywordGroups.push(descriptiveWords.slice(0, 4));
  }
  if (colors.includes(color)) color = color === "xanh" ? "" : color;
  return { keywords: [], keywordGroups, requiredKeywords, color: "", size: "", priceMin, priceMax, limit: 5, hasCriteria: Boolean(keywordGroups.length || requiredKeywords.length || color || size || priceMin || priceMax) };
}

function buildMixMatchUrl(products = []) {
  const ids = [...new Set(products.map((product) => Number(product.id)).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 5);
  return ids.length ? `#mix-match?products=${ids.join(",")}` : null;
}

function parseChartBodyMeasurements(message, fields = []) {
  const text = normalizeChatText(message);
  const measurements = {};
  for (const field of fields) {
    if (field?.group !== "body" || !field.key || !field.label) continue;
    const normalizedLabel = normalizeChatText(field.label);
    if (normalizedLabel.length < 3) continue;
    const labelPattern = normalizedLabel.split(/\s+/).map(escapeRegExp).join("\\s+");
    const match = text.match(new RegExp(`\\b${labelPattern}(?:\\s+la)?\\s*[:：-]?\\s*(\\d{1,4}(?:[.,]\\d+)?)\\s*(cm|mm|m|in|inch|inches|kg|g)?\\b`, "i"));
    if (!match) continue;
    const number = Number(match[1].replace(",", "."));
    const defaultUnit = field.unit || (field.key === "weight" ? "kg" : "cm");
    const unit = String(match[2] || defaultUnit).toLowerCase();
    if (!Number.isFinite(number) || number <= 0) continue;
    measurements[field.key] = field.key.startsWith("custom_") || match[2] || unit !== (field.key === "weight" ? "kg" : "cm")
      ? { value: number, unit }
      : number;
  }
  return measurements;
}

function escapeRegExp(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function variantMatches(variant, context) {
  if (variant.status !== "active") return false;
  const color = normalizeVietnamese(variant.color || "");
  const size = normalizeVietnamese(variant.size || "");
  return (!context.color || color.includes(context.color)) && (!context.size || size === context.size);
}

function matchesRequestedProductGroup(product, group) {
  if (!group?.aliases?.length) return true;
  const productIdentity = normalizeVietnamese([
    product?.name,
    product?.slug,
    product?.categoryName,
    product?.categorySlug
  ].filter(Boolean).join(" "));
  return group.aliases.some((alias) => {
    const normalizedAlias = normalizeVietnamese(alias);
    return normalizedAlias && productIdentity.includes(normalizedAlias);
  });
}

function extractFreeSearchTerms(normalized) {
  const stopWords = new Set([
    "toi", "minh", "muon", "can", "tim", "mua", "cho", "shop", "nha", "voi", "giup", "ban", "co", "nao", "dang", "san", "pham", "mat", "hang", "loai", "gia", "bao", "nhieu", "duoi", "tren", "da", "con", "ton", "kho", "mau", "size", "kich", "thuoc", "re", "hon", "thich", "xem", "phu", "hop", "gi", "khong", "nhung", "hien", "nay", "tat", "ca", "hay", "moi", "nhat", "nhe", "khach", "website"
  ]);
  return normalized
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:cm|kg|mm|m|k|trieu|tr|nghin|ngan|dong|vnd)?\b/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !stopWords.has(word))
    .slice(0, 6);
}

function extractPriceMax(normalized) {
  return parsePriceMatch(normalized.match(/(?:duoi|nho hon|toi da|<=?)\s*([\d.,]+)\s*(k|nghin|trieu|000)?/));
}

function extractPriceMin(normalized) {
  return parsePriceMatch(normalized.match(/(?:tren|lon hon|tu)\s*([\d.,]+)\s*(k|nghin|trieu|000)?/));
}

function parsePriceMatch(match) {
  if (!match) return null;
  const base = Number(String(match[1]).replace(/[.,]/g, ""));
  if (!Number.isFinite(base) || base <= 0) return null;
  const unit = match[2] || "";
  if (unit === "trieu") return base * 1000000;
  if (unit === "k" || unit === "nghin") return base * 1000;
  return base < 10000 ? base * 1000 : base;
}

function suggestNearQuestions(normalized) {
  if (/(sale|coupon|ma|voucher)/.test(normalized)) return ["Voucher hiện có", "Điều kiện voucher", "Sản phẩm bán chạy"];
  if (/(ship|giao|van chuyen)/.test(normalized)) return ["Phí vận chuyển", "Thời gian giao hàng", "Theo dõi vận đơn"];
  if (/(ao|quan|tui|vay|dam|giay|dong ho|phu kien)/.test(normalized)) return ["Tìm sản phẩm", "Sản phẩm mới", "Sản phẩm bán chạy"];
  if (/(tai khoan|mat khau|dang nhap)/.test(normalized)) return ["Đăng nhập", "Quên mật khẩu", "Đăng ký tài khoản"];
  return defaultSuggestions();
}

function defaultSuggestions() {
  return DEFAULT_SUGGESTIONS;
}
