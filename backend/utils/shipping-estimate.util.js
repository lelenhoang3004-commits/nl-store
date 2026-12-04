import { randomInt } from "node:crypto";

const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";
const BUSINESS_DAY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: VIETNAM_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

export function createDeliveryEstimate({ now = new Date(), days = randomInt(2, 5) } = {}) {
  const deliveryDays = Number(days);
  if (!Number.isInteger(deliveryDays) || deliveryDays < 2 || deliveryDays > 4) {
    throw new RangeError("Delivery estimate must be between 2 and 4 business days.");
  }

  const dateParts = Object.fromEntries(
    BUSINESS_DAY_FORMATTER.formatToParts(now).map(({ type, value }) => [type, value])
  );
  let day = Date.UTC(Number(dateParts.year), Number(dateParts.month) - 1, Number(dateParts.day));
  let remaining = deliveryDays;

  while (remaining > 0) {
    day += 24 * 60 * 60 * 1000;
    const weekday = new Date(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6) remaining -= 1;
  }

  return { days: deliveryDays, date: new Date(day).toISOString().slice(0, 10) };
}
