/**
 * Per-request metric context.
 *
 * Several metrics are views over the same dataset (e.g. six management KPIs
 * all read the SLA overview). `once` runs each dataset query a single time
 * per request and shares the result, instead of repeating identical SQL.
 */
export function createMetricContext({ filters, actorUserId, tx = null }) {
  const datasets = new Map();

  return Object.freeze({
    filters,
    actorUserId,
    tx,

    /**
     * @template T
     * @param {string} key Dataset name, unique within the request.
     * @param {() => Promise<T>} load
     * @returns {Promise<T>}
     */
    once(key, load) {
      if (!datasets.has(key)) {
        datasets.set(key, Promise.resolve().then(load));
      }
      return datasets.get(key);
    },
  });
}

export default Object.freeze({ createMetricContext });
