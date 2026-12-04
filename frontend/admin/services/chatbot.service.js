import { BaseService } from "./base.service.js";

class AdminChatbotService extends BaseService {
  constructor() {
    super("/chatbot/admin");
  }

  getStatus(options = {}) {
    return this.client.get(this.path("status"), options);
  }

  checkConnection(options = {}) {
    return this.client.post(this.path("check-connection"), {}, options);
  }

  updateConfig(payload, options = {}) {
    return this.client.patch(this.path("config"), payload, options);
  }
}

export const chatbotService = new AdminChatbotService();
