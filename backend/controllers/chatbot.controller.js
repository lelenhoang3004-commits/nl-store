import { BaseController } from "./base.controller.js";
import { geminiChatbotService } from "../services/gemini-chatbot.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class ChatbotController extends BaseController {
  constructor(service = geminiChatbotService) {
    super();
    this.service = service;
  }

  message = asyncHandler(async (request, response) => {
    const result = await this.service.replyToMessage({
      message: request.body.message,
      conversationId: request.body.conversationId,
      history: request.body.history,
      user: request.user
    });

    return this.sendSuccess(response, result, "Chatbot reply generated.");
  });

  stylistRecommend = asyncHandler(async (request, response) => {
    const result = await this.service.recommendOutfit(request.body?.preferences || {});
    return this.sendSuccess(response, result, "Stylist outfit recommendation generated.");
  });

  stream = asyncHandler(async (request, response) => {
    const abortController = new AbortController();
    response.on("close", () => {
      if (!response.writableEnded) abortController.abort();
    });
    response.status(200);
    response.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    response.flushHeaders?.();

    const emit = (event, payload) => {
      if (!response.writableEnded && !response.destroyed) {
        response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
        response.flush?.();
      }
    };

    try {
      const result = await this.service.replyToMessage({
        message: request.body.message,
        conversationId: request.body.conversationId,
        history: request.body.history,
        user: request.user,
        signal: abortController.signal,
        onDelta: (text) => emit("delta", { text }),
        onReplace: (text) => emit("replace", { text })
      });
      emit("final", {
        products: result.products || [],
        orders: result.orders || [],
        vouchers: result.vouchers || [],
        sizeAdvice: result.sizeAdvice || null,
        mixMatchUrl: result.mixMatchUrl || null,
        searchOutcome: result.searchOutcome || null,
        missingProductGroups: result.missingProductGroups || [],
        suggestions: result.suggestions || [],
        handoffAvailable: Boolean(result.handoffAvailable),
        aiUsed: Boolean(result.aiUsed),
        model: result.model || null
      });
      response.end();
    } catch (error) {
      if (abortController.signal.aborted || response.destroyed) return;
      emit("replace", { text: "Mình đang gặp trục trặc kết nối. Bạn thử lại sau ít phút nhé." });
      emit("final", { products: [], orders: [], vouchers: [], suggestions: [], handoffAvailable: true, aiUsed: false, model: null });
      response.end();
    }
  });

  adminStatus = asyncHandler(async (_request, response) => this.sendSuccess(response, await this.service.getStatus(), "Đã tải cấu hình N&L AI Assistant."));

  adminConnectionCheck = asyncHandler(async (_request, response) => this.sendSuccess(response, await this.service.checkConnection(), "Đã kiểm tra kết nối Gemini."));

  adminUpdateConfig = asyncHandler(async (request, response) => {
    const result = await this.service.updateRuntimeConfig(request.body || {}, request.user);
    return this.sendSuccess(response, result, "Đã lưu cấu hình N&L AI Assistant vào nhật ký TiDB; cấu hình vẫn được giữ sau khi backend khởi động lại.");
  });
}
