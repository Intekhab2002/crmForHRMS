export function formatPercentage(value) {
  return value == null ? "—" : `${Number(value).toFixed(2)}%`;
}

export function formatDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}
