/**
 * Request logger middleware.
 * It uses Morgan for production-ready HTTP access logs without logging sensitive request bodies.
 */
import morgan from "morgan";
import { logger } from "../utils/logger.util.js";
import { safeRequestPath } from "../utils/request-log.util.js";

morgan.token("safe-path", (request) => safeRequestPath(request));

export const requestLogger = morgan(':remote-addr - :remote-user [:date[clf]] ":method :safe-path HTTP/:http-version" :status :res[content-length] "-" ":user-agent"', {
  stream: {
    write(message) {
      logger.request(message.trim());
    }
  },
  skip(request) {
    return request.path === "/health";
  }
});
