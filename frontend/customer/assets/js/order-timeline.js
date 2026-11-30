const ORDER_STATUS_STEPS = Object.freeze([
  "pending",
  "confirmed",
  "processing",
  "shipping",
  "completed"
]);

function normalizeStatusCode(status) {
  const code = String(status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (code === "canceled") return "cancelled";
  if (code === "shipped") return "shipping";
  if (code === "delivered") return "completed";
  return code;
}

export function buildOrderTimeline(currentStatus, history = []) {
  const current = normalizeStatusCode(currentStatus);
  const currentIndex = ORDER_STATUS_STEPS.indexOf(current);

  if (currentIndex >= 0) {
    return ORDER_STATUS_STEPS.map((status, index) => ({
      status,
      state: index < currentIndex ? "complete" : index === currentIndex ? "active" : "upcoming"
    }));
  }

  if (current === "cancelled" || current === "refunded") {
    const reachedStatuses = [];
    for (const entry of history) {
      const status = normalizeStatusCode(entry?.status);
      if (status !== current && ORDER_STATUS_STEPS.includes(status) && !reachedStatuses.includes(status)) {
        reachedStatuses.push(status);
      }
    }

    return [
      ...reachedStatuses.map((status) => ({ status, state: "complete" })),
      { status: current, state: "active", terminal: true }
    ];
  }

  return current ? [{ status: current, state: "active" }] : [];
}
