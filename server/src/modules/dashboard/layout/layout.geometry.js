/**
 * Pure layout geometry: default placement, validation, and merging a saved
 * user layout with the current dashboard definition. No I/O.
 */
import { DASHBOARD_GRID_COLUMNS as COLUMNS } from "../dashboard.constants.js";

const MAX_HEIGHT = 100;

/** Place widgets left-to-right, wrapping at the grid width, from `startY`. */
function pack(widgets, startY = 0) {
  const placed = [];
  let x = 0;
  let y = startY;
  let rowHeight = 0;

  for (const widget of widgets) {
    const w = Math.min(Math.max(Number(widget.w) || 1, Number(widget.minW) || 1), COLUMNS);
    const h = Math.max(Number(widget.h) || 1, Number(widget.minH) || 1);

    if (x > 0 && x + w > COLUMNS) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }

    placed.push({ ...widget, x, y, w, h });
    x += w;
    rowHeight = Math.max(rowHeight, h);
  }

  return placed;
}

export function buildDefaultLayout(dashboard) {
  return {
    version: dashboard.layoutVersion,
    widgets: pack(dashboard.widgets.map((widget) => ({ ...widget }))),
  };
}

const overlaps = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function fitsGrid(widget) {
  const { x, y, w, h, minW, minH } = widget;
  return (
    [x, y, w, h].every(Number.isInteger) &&
    x >= 0 && y >= 0 &&
    w >= 1 && w <= COLUMNS && x + w <= COLUMNS &&
    h >= 1 && h <= MAX_HEIGHT &&
    (minW === undefined || minW <= w) &&
    (minH === undefined || minH <= h)
  );
}

/** Unique ids, every widget inside the grid, no overlapping visible widgets. */
export function isValidGeometry(widgets) {
  const ids = new Set(widgets.map((widget) => widget.id));
  if (ids.size !== widgets.length || !widgets.every(fitsGrid)) return false;

  const visible = widgets.filter((widget) => widget.visible !== false);
  return visible.every((a, i) => visible.slice(i + 1).every((b) => !overlaps(a, b)));
}

/**
 * Merge a stored layout with the dashboard definition:
 * - widgets no longer in the definition are dropped;
 * - size constraints always come from the definition;
 * - widgets added to the definition since the layout was saved are placed
 *   below the saved widgets with their default visibility.
 *
 * Returns null when the stored layout is unusable (wrong version, corrupt
 * or invalid geometry); the caller then falls back to the default layout.
 */
export function mergeSavedLayout(stored, dashboard) {
  let parsed = stored;
  if (typeof stored === "string") {
    try {
      parsed = JSON.parse(stored);
    } catch {
      return null;
    }
  }

  if (parsed?.version !== dashboard.layoutVersion || !Array.isArray(parsed.widgets)) {
    return null;
  }

  const definitions = new Map(dashboard.widgets.map((widget) => [widget.id, widget]));
  const saved = [];
  for (const item of parsed.widgets) {
    const definition = definitions.get(item?.id);
    if (!definition || saved.some((widget) => widget.id === item.id)) continue;

    const { x, y, w, h, visible, order } = item;
    saved.push({ ...definition, x, y, w, h, visible: visible !== false, order: order ?? definition.order });
  }

  if (!isValidGeometry(saved)) return null;

  const savedIds = new Set(saved.map((widget) => widget.id));
  const bottom = Math.max(0, ...saved.map((widget) => widget.y + widget.h));
  const added = pack(dashboard.widgets.filter((widget) => !savedIds.has(widget.id)), bottom);

  return { version: dashboard.layoutVersion, widgets: [...saved, ...added] };
}
