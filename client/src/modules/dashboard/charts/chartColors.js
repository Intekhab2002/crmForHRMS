/**
 * Dashboard color system: the only place chart and KPI colors are defined.
 *
 * Every value was checked with a palette validator (lightness band, chroma
 * floor, color-vision-deficiency separation, normal-vision separation) against
 * the white card surface. Re-validate before changing a hex or the slot order:
 * the ORDER is what keeps neighbouring series distinguishable.
 *
 * Roles
 * - CATEGORICAL: identity of series/categories, assigned in fixed slot order.
 * - TONE: semantic series ("positive" = met/closed, "negative" = breached),
 *   declared on the server with `series(..., { tone })`; `{ colorKey }`
 *   gives a series its entity color instead (e.g. a status code).
 * - CATEGORY_COLORS: well-known entities (ticket / SLA status) keep one color
 *   everywhere, whatever the data order.
 * - STATUS: KPI health. `mark` for dots/borders/fills, `text` (WCAG AA on
 *   white) for numbers, `soft` for tinted backgrounds. Never used as series 4.
 * - CHROME: grid, axes and the surface used for 2px gaps between marks.
 */

/** Categorical slots. Adjacent pairs pass CVD ΔE ≥ 11.7, normal-vision ΔE ≥ 20. */
export const CATEGORICAL = Object.freeze([
  "#2f6fdb", // blue
  "#f47230", // orange
  "#0fa98c", // teal
  "#f2a600", // amber
  "#e46fa3", // magenta
  "#1f8a3b", // green
  "#6a4ce2", // violet
  "#e5484d", // red
]);

export const NEUTRAL = "#8a94a6";

export const TONE = Object.freeze({
  primary: CATEGORICAL[0],
  positive: "#1f8a3b",
  negative: "#e5484d",
  caution: "#f2a600",
  neutral: NEUTRAL,
});

/**
 * Entity colors, listed in their display order (slices of a donut are drawn
 * in this order, so the validated neighbour pairs hold around the ring).
 */
const ENTITY_GROUPS = [
  // Ticket lifecycle: all pairs validated, so any arrangement stays readable.
  [
    ["OPEN", TONE.primary],
    ["IN_PROGRESS", TONE.caution],
    ["WAIT_FOR_RESPONSE", "#e46fa3"],
    ["CLOSED", TONE.positive],
  ],
  // Severity: natural order, categorical slots 1-6 (validated around the ring).
  [
    ["SEVERITY1", CATEGORICAL[0]],
    ["SEVERITY2", CATEGORICAL[1]],
    ["SEVERITY3", CATEGORICAL[2]],
    ["SEVERITY4", CATEGORICAL[3]],
    ["PHC", CATEGORICAL[4]],
    ["ENQUIRY_ENHANCEMENT", CATEGORICAL[5]],
  ],
  // SLA runtime state: breached is kept away from completed (red/green).
  [
    ["RUNNING", TONE.primary],
    ["PAUSED", TONE.caution],
    ["COMPLETED", TONE.positive],
    ["STOPPED", NEUTRAL],
    ["BREACHED", TONE.negative],
  ],
];

const ENTITY_COLOR = new Map(ENTITY_GROUPS.flat());
const ENTITY_ORDER = new Map(ENTITY_GROUPS.flatMap((group) => group.map(([key], index) => [key, index])));

export const STATUS = Object.freeze({
  good: Object.freeze({ mark: "#1f8a3b", text: "#0f7a33", soft: "#e9f6ee" }),
  warning: Object.freeze({ mark: "#f2a600", text: "#b45309", soft: "#fff5df" }),
  critical: Object.freeze({ mark: "#e5484d", text: "#b42318", soft: "#fdeced" }),
  neutral: Object.freeze({ mark: "#2f6fdb", text: null, soft: "#eaf1fc" }),
});

export const CHROME = Object.freeze({
  surface: "#ffffff",
  grid: "#ebedf0",
  axis: "#c9ced6",
  cursor: "rgba(47, 111, 219, 0.06)",
});

/**
 * Color of the n-th series: its semantic tone, else its entity color (a
 * "Closed" series matches the "Closed" donut slice), else the next
 * categorical slot.
 */
export function seriesColor(series, index) {
  return TONE[series?.tone] ?? ENTITY_COLOR.get(series?.colorKey) ?? CATEGORICAL[index % CATEGORICAL.length];
}

/**
 * Category rows (donut slices, legend entries) in a stable order with a stable
 * color each, so a filter that removes one category never repaints the rest.
 * Known entities use their own color; others take slots by key order.
 */
export function colorCategories(rows, keyOf = (row) => row.key ?? row.label) {
  const known = rows.filter((row) => ENTITY_COLOR.has(keyOf(row)));
  const unknown = rows
    .filter((row) => !ENTITY_COLOR.has(keyOf(row)))
    .sort((a, b) => String(keyOf(a)).localeCompare(String(keyOf(b)), undefined, { numeric: true }));

  known.sort((a, b) => ENTITY_ORDER.get(keyOf(a)) - ENTITY_ORDER.get(keyOf(b)));

  return [
    ...known.map((row) => ({ row, color: ENTITY_COLOR.get(keyOf(row)) })),
    ...unknown.map((row, index) => ({ row, color: CATEGORICAL[index % CATEGORICAL.length] })),
  ];
}
