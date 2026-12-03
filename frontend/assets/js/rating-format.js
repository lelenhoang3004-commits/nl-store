export function formatRating(value) {
  const rating = Number(value);
  if (!Number.isFinite(rating)) return "0";
  return rating.toFixed(2).replace(/\.?0+$/, "");
}
