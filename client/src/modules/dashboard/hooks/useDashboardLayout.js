import { useCallback, useEffect, useRef, useState } from "react";
import dashboardApi from "../services/dashboardApi";

const SAVE_DEBOUNCE_MS = 500;

/** Only geometry is persisted; display fields (label, ...) come from the server. */
const toPayload = (layout) => ({
  version: layout.version,
  widgets: layout.widgets.map(({ id, x, y, w, h, minW, minH, visible, order }) => ({
    id, x, y, w, h, minW, minH, visible: visible !== false, order,
  })),
});

const errorMessage = (error, fallback) =>
  error?.response?.data?.message ?? error?.message ?? fallback;

/**
 * Editable dashboard layout.
 *
 * The layout arrives with the dashboard response (`serverLayout`). Once the
 * user edits it, the local copy wins; edits are saved with a debounce, and
 * saves are serialized so they reach the server in order.
 */
export function useDashboardLayout(dashboardType, serverLayout) {
  const [edited, setEdited] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [isCustomizing, setIsCustomizing] = useState(false);

  const serverLayoutRef = useRef(serverLayout);
  const editedRef = useRef(null);
  const pendingRef = useRef(null);
  const timerRef = useRef(null);
  const queueRef = useRef(Promise.resolve());
  const inFlightRef = useRef(0);

  useEffect(() => {
    serverLayoutRef.current = serverLayout;
  }, [serverLayout]);

  /** Run requests one at a time and track the saving indicator. */
  const enqueue = useCallback((request) => {
    const task = queueRef.current.then(async () => {
      inFlightRef.current += 1;
      setSaving(true);
      try {
        return await request();
      } finally {
        inFlightRef.current -= 1;
        setSaving(inFlightRef.current > 0);
      }
    });
    queueRef.current = task.catch(() => undefined);
    return task;
  }, []);

  const flush = useCallback(() => {
    window.clearTimeout(timerRef.current);
    const layout = pendingRef.current;
    pendingRef.current = null;
    if (!layout) return Promise.resolve();

    return enqueue(() => dashboardApi.saveLayout(dashboardType, toPayload(layout)))
      .then(() => setSaveError(""))
      .catch((error) =>
        setSaveError(errorMessage(error, "Unable to save the dashboard layout. Your changes remain on screen.")),
      );
  }, [dashboardType, enqueue]);

  // Save anything still pending when leaving the dashboard.
  useEffect(() => () => void flush(), [flush]);

  /** Apply a change and schedule a save. Returns the new layout. */
  const updateLayout = useCallback((nextOrUpdater) => {
    const current = editedRef.current ?? serverLayoutRef.current;
    if (!current) return null;

    const next = typeof nextOrUpdater === "function" ? nextOrUpdater(current) : nextOrUpdater;
    if (!next || !Array.isArray(next.widgets)) return null;

    // The grid reports its layout on mount too; ignore no-op changes.
    if (JSON.stringify(toPayload(next)) === JSON.stringify(toPayload(current))) return current;

    editedRef.current = next;
    pendingRef.current = next;
    setEdited(next);
    setSaveError("");
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void flush(), SAVE_DEBOUNCE_MS);
    return next;
  }, [flush]);

  const toggleWidgetVisibility = useCallback(
    (widgetId) =>
      updateLayout((current) => ({
        ...current,
        widgets: current.widgets.map((widget) =>
          widget.id === widgetId ? { ...widget, visible: widget.visible === false } : widget,
        ),
      })),
    [updateLayout],
  );

  /** Restore the default layout. Returns the new layout. */
  const reset = useCallback(async () => {
    window.clearTimeout(timerRef.current);
    pendingRef.current = null;
    setSaveError("");

    try {
      const result = await enqueue(() => dashboardApi.resetLayout(dashboardType));
      editedRef.current = result.layout;
      setEdited(result.layout);
      setIsCustomizing(false);
      return result.layout;
    } catch (error) {
      setSaveError(errorMessage(error, "Unable to reset the dashboard layout."));
      return null;
    }
  }, [dashboardType, enqueue]);

  return {
    layout: edited ?? serverLayout ?? null,
    saving,
    saveError,
    isCustomizing,
    setLayout: updateLayout,
    toggleWidgetVisibility,
    startCustomization: useCallback(() => setIsCustomizing(true), []),
    finishCustomization: useCallback(() => {
      setIsCustomizing(false);
      void flush();
    }, [flush]),
    reset,
  };
}

export default useDashboardLayout;
