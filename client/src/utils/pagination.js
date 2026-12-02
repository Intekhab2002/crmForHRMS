/**
 * Pagination helpers for list API responses.
 *
 * The API (ApiResponse.paginated) returns:
 *   { success, data: [...], meta: { page, limit, total, totalPages, ... } }
 * Older callers expected `pagination` instead of `meta`; both are accepted.
 */

export const EMPTY_PAGINATION = Object.freeze({
  page: 1,
  limit: 20,
  total: 0,
  totalPages: 0,
});

const toCount = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
};

/**
 * Extracts normalized pagination metadata from a list response body.
 *
 * @param {object|null} body Response body (axios `response.data`).
 * @param {{ limit?: number }} [fallback] Used when the body has no metadata.
 */
export function getPaginationMeta(body, { limit = EMPTY_PAGINATION.limit } = {}) {
  const meta = body?.meta ?? body?.pagination ?? null;
  const rows = Array.isArray(body?.data) ? body.data.length : 0;

  if (!meta) {
    return { ...EMPTY_PAGINATION, limit, total: rows, totalPages: rows ? 1 : 0 };
  }

  const pageLimit = toCount(meta.limit, limit) || limit;
  const total = toCount(meta.total, rows);

  return {
    page: toCount(meta.page, 1) || 1,
    limit: pageLimit,
    total,
    totalPages: toCount(meta.totalPages, Math.ceil(total / pageLimit)),
  };
}

/** Returns the `data` array of a list response body. */
export function getListRows(body) {
  return Array.isArray(body?.data) ? body.data : [];
}
