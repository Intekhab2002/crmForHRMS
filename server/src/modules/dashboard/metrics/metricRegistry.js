/**
 * Metric registry: collects every catalog, and turns a definition plus its
 * resolved data into the response envelope the client renders.
 *
 * To add a metric: declare it in a catalog file (or a new catalog listed in
 * CATALOGS), then reference its code from a dashboard definition.
 */
import { VISUALIZATION } from "../dashboard.constants.js";
import { resolveDrillDown } from "./drillDown.js";
import ticketVolumeMetrics from "./catalog/ticketVolume.metrics.js";
import ticketBreakdownMetrics from "./catalog/ticketBreakdown.metrics.js";
import ticketFlowMetrics from "./catalog/ticketFlow.metrics.js";
import slaPerformanceMetrics from "./catalog/slaPerformance.metrics.js";
import serviceOperationsMetrics from "./catalog/serviceOperations.metrics.js";
import professionalMetrics from "./catalog/professional.metrics.js";

const CATALOGS = [
  ticketVolumeMetrics,
  ticketBreakdownMetrics,
  ticketFlowMetrics,
  slaPerformanceMetrics,
  serviceOperationsMetrics,
  professionalMetrics,
];

const REGISTRY = new Map();
for (const definition of CATALOGS.flat()) {
  if (REGISTRY.has(definition.code)) {
    throw new Error(`Duplicate dashboard metric code '${definition.code}'.`);
  }
  REGISTRY.set(definition.code, definition);
}

export const getMetric = (code) => REGISTRY.get(code) ?? null;
export const listMetrics = () => [...REGISTRY.values()];

/* ---------------------------------------------------------------------------
 * Presentation helpers (static per definition)
 * ------------------------------------------------------------------------- */

function viewModesOf(definition) {
  if (definition.visualization === VISUALIZATION.KPI) return ["kpi"];
  if (definition.visualization === VISUALIZATION.TABLE) return ["table"];
  return ["graph", "table"];
}

function defaultViewOf(definition, viewModes) {
  if (definition.defaultView && viewModes.includes(definition.defaultView)) {
    return definition.defaultView;
  }
  return viewModes.includes("graph") ? "graph" : viewModes[0];
}

/** Thresholds drive the KPI status color; null when no rule is configured. */
function thresholdsOf({ targets }) {
  if (!targets || targets.good == null) return null;
  return { warning: targets.good, ...targets };
}

function describe(definition, viewModes, defaultView) {
  const targets = definition.targets ?? {};
  return {
    code: definition.code,
    description: definition.description,
    filters: definition.filters,
    timePeriod: definition.timePeriod,
    visualization: definition.visualization,
    viewModes,
    defaultView,
    calculation: definition.docs.calculation ?? null,
    interpretation: definition.docs.interpretation ?? null,
    dataSource: definition.docs.dataSource ?? null,
    belowTarget: definition.docs.belowTarget ?? null,
    aboveTarget: definition.docs.aboveTarget ?? null,
    direction: targets.direction ? `${targets.direction} is better` : null,
    idealValue: targets.idealValue ?? null,
    minimum: targets.minimum ?? null,
    maximum: targets.maximum ?? null,
    target: targets.target ?? null,
    thresholds: thresholdsOf(definition),
  };
}

const PRESENTATION = new Map(
  listMetrics().map((definition) => {
    const viewModes = viewModesOf(definition);
    const defaultView = defaultViewOf(definition, viewModes);
    return [definition.code, { viewModes, defaultView, info: describe(definition, viewModes, defaultView) }];
  }),
);

/* ---------------------------------------------------------------------------
 * Envelope
 * ------------------------------------------------------------------------- */

function normalizeResult(result) {
  if (Array.isArray(result)) return { data: result };
  if (result === null || typeof result !== "object") return { value: result ?? null };
  return result;
}

function envelope(definition, ctx, result, extraMetadata = {}) {
  const { viewModes, defaultView, info } = PRESENTATION.get(definition.code);
  const drillDown = resolveDrillDown(definition, ctx);

  return {
    code: definition.code,
    label: definition.name,
    description: definition.description,
    value: result.value ?? null,
    unit: definition.unit,
    trend: null,
    visualization: definition.visualization,
    data: result.data ?? null,
    drillDown: drillDown ?? null,
    viewModes,
    defaultView,
    metadata: {
      ...(result.metadata ?? {}),
      ...extraMetadata,
      ...(definition.chart ? { chart: definition.chart } : {}),
      ...(definition.table ? { table: definition.table } : {}),
      thresholds: info.thresholds,
      definition: info,
    },
  };
}

/** Run a metric and wrap the result. Throws if the metric fails. */
export async function executeMetric(definition, ctx) {
  return envelope(definition, ctx, normalizeResult(await definition.resolve(ctx)));
}

/**
 * Run a metric; a failure becomes an error envelope so one broken metric
 * never takes the whole dashboard down.
 */
export async function executeMetricSafely(definition, ctx, onError) {
  try {
    return await executeMetric(definition, ctx);
  } catch (error) {
    onError?.(definition, error);
    return envelope(definition, ctx, { value: null, data: null }, {
      error: {
        code: "METRIC_QUERY_FAILED",
        message: "Metric data is temporarily unavailable.",
      },
    });
  }
}

export default Object.freeze({
  getMetric,
  listMetrics,
  executeMetric,
  executeMetricSafely,
});
