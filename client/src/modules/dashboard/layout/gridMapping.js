/**
 * Pure conversions between the stored 12-column layout and the grid that is
 * actually rendered (12, 6 or 1 columns depending on width).
 */
export const GRID_COLUMNS = 12;
export const GRID_ROW_HEIGHT = 70;
export const GRID_GAP = 16;

/** Set on each grid item (the element the grid positions with a transform). */
export const WIDGET_ID_ATTRIBUTE = "data-widget-id";

/**
 * Set on each widget's own root, inside its grid item. PDF export captures
 * this element: it is not positioned by the grid, so it renders the same in
 * the grid, the maximized dialog and the capture.
 */
export const WIDGET_ROOT_ATTRIBUTE = "data-widget-root";

const BREAKPOINTS = [
  { maxWidth: 600, columns: 1 },
  { maxWidth: 900, columns: 6 },
];

/**
 * Minimum rows so each kind of content stays readable. Charts and tables
 * scale to their cell, so these are floors, not sizes.
 */
const MIN_ROWS = Object.freeze({ kpi: 2, table: 4, chart: 4 });

export function columnsForWidth(width) {
  return BREAKPOINTS.find((breakpoint) => width < breakpoint.maxWidth)?.columns ?? GRID_COLUMNS;
}

export function minRowsFor(widget, metric) {
  const configured = Math.max(1, Number(widget.minH) || 1);
  const kind = metric?.visualization === "kpi" || metric?.visualization === "table" ? metric.visualization : "chart";
  return Math.max(configured, MIN_ROWS[kind]);
}

/** Column span of a widget when rendered at `columns` wide. */
export function spanFor(widget, columns) {
  if (columns === 1) return 1;
  const scaled = Math.ceil((Number(widget.w) || 1) * (columns / GRID_COLUMNS));
  return Math.min(columns, Math.max(1, scaled));
}

/** Stored widget -> react-grid-layout item at the current column count. */
export function toGridItem(widget, metric, columns) {
  const minH = minRowsFor(widget, metric);
  const scale = columns / GRID_COLUMNS;
  const w = spanFor(widget, columns);

  return {
    i: widget.id,
    x: Math.min(columns - w, Math.max(0, Math.round((Number(widget.x) || 0) * scale))),
    y: Math.max(0, Number(widget.y) || 0),
    w,
    h: Math.max(Number(widget.h) || 1, minH),
    minW: Math.min(w, Math.max(1, Math.round((Number(widget.minW) || 1) * scale))),
    minH,
  };
}

/**
 * Grid items -> stored layout. Positions are scaled back to 12 columns and
 * `order` follows reading order (used for exports and "Manage widgets").
 */
export function fromGridLayout(gridItems, currentLayout, columns) {
  const scale = GRID_COLUMNS / columns;
  const positions = new Map(
    gridItems.map((item) => [
      item.i,
      {
        x: Math.min(GRID_COLUMNS - 1, Math.round(item.x * scale)),
        y: item.y,
        w: Math.min(GRID_COLUMNS, Math.max(1, Math.round(item.w * scale))),
        h: item.h,
      },
    ]),
  );

  const readingOrder = [...gridItems].sort((a, b) => a.y - b.y || a.x - b.x).map((item) => item.i);
  const orderById = new Map(readingOrder.map((id, index) => [id, (index + 1) * 10]));

  return {
    version: currentLayout.version,
    widgets: currentLayout.widgets.map((widget) => {
      const position = positions.get(widget.id);
      if (!position || widget.visible === false) return widget;
      const next = { ...widget, ...position, order: orderById.get(widget.id) ?? widget.order };
      // Keep the widget inside the grid after rounding.
      next.x = Math.min(next.x, GRID_COLUMNS - next.w);
      return next;
    }),
  };
}
