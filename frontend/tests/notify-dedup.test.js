import assert from "node:assert/strict";
import test from "node:test";
import { notifyError } from "../assets/js/notify.js";

class FakeElement {
  constructor() {
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this.attributes = {};
    this.classes = new Set();
    this.classList = {
      add: (value) => this.classes.add(value),
      remove: (value) => this.classes.delete(value),
      contains: (value) => this.classes.has(value)
    };
  }
  set className(value) { this.classes = new Set(String(value).split(/\s+/).filter(Boolean)); }
  setAttribute(name, value) { this.attributes[name] = value; }
  querySelector() { return null; }
  querySelectorAll(selector) { return selector === ".toast" ? this.children : []; }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  remove() { this.parentElement?.children.splice(this.parentElement.children.indexOf(this), 1); }
}

test("identical active error notifications render only one toast", () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const body = new FakeElement();
  const container = new FakeElement();
  container.dataset.toastContainer = "";
  body.appendChild(container);
  globalThis.document = {
    body,
    querySelectorAll(selector) { return selector === "[data-toast-container]" ? [container] : []; },
    createElement() { return new FakeElement(); }
  };
  globalThis.window = {
    setTimeout() { return 1; },
    clearTimeout() {}
  };
  globalThis.requestAnimationFrame = (callback) => callback();

  try {
    notifyError("Không thể tải sản phẩm.");
    notifyError("Không thể tải sản phẩm.");
    assert.equal(container.children.length, 1);
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
    delete globalThis.requestAnimationFrame;
  }
});
