import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { ChatbotController } from "../controllers/chatbot.controller.js";

function makeResponse() {
  const response = new EventEmitter();
  response.headers = {};
  response.frames = [];
  response.writableEnded = false;
  response.destroyed = false;
  response.status = (code) => { response.statusCode = code; return response; };
  response.set = (headers) => { Object.assign(response.headers, headers); return response; };
  response.flushHeaders = () => { response.headersFlushed = true; };
  response.write = (frame) => { response.frames.push(frame); return true; };
  response.flush = () => {};
  response.end = () => { response.writableEnded = true; };
  return response;
}

test("chatbot stream sends text deltas and structured product cards as SSE", async () => {
  const service = {
    replyToMessage: async ({ onDelta, onReplace, signal }) => {
      assert.equal(signal.aborted, false);
      onDelta("Áo thun ");
      onDelta("xanh");
      assert.equal(typeof onReplace, "function");
      return {
        reply: "Áo thun xanh", products: [{ id: 7 }], orders: [], vouchers: [],
        sizeAdvice: { status: "unavailable" }, mixMatchUrl: "#mix-match?products=7",
        searchOutcome: "matched", missingProductGroups: ["đồng hồ"],
        suggestions: ["Tư vấn size"], handoffAvailable: false, aiUsed: true, model: "gemini-3.5-flash-lite"
      };
    }
  };
  const controller = new ChatbotController(service);
  const response = makeResponse();
  await controller.stream({ body: { message: "Tìm áo xanh", history: [] }, user: null }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["Content-Type"], "text/event-stream; charset=utf-8");
  assert.equal(response.headersFlushed, true);
  assert.match(response.frames[0], /event: delta/);
  assert.match(response.frames[1], /event: delta/);
  assert.match(response.frames[2], /event: final/);
  assert.match(response.frames[2], /"products":\[\{"id":7\}\]/);
  assert.match(response.frames[2], /"searchOutcome":"matched"/);
  assert.match(response.frames[2], /"mixMatchUrl":"#mix-match\?products=7"/);
  assert.match(response.frames[2], /"missingProductGroups":\["đồng hồ"\]/);
  assert.equal(response.writableEnded, true);
});

test("stream controller sends a safe fallback if chatbot processing fails", async () => {
  const controller = new ChatbotController({ replyToMessage: async () => { throw new Error("private provider detail"); } });
  const response = makeResponse();
  await controller.stream({ body: { message: "Chào shop" }, user: null }, response);

  assert.equal(response.writableEnded, true);
  assert.match(response.frames.join(""), /Mình đang gặp trục trặc kết nối/);
  assert.doesNotMatch(response.frames.join(""), /private provider detail/);
});
