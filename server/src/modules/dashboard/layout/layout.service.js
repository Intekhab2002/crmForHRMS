/**
 * Per-user dashboard layouts: resolve (saved or default), save and reset.
 * Access checks are done by the caller (dashboard.service.js).
 */
import AppError from "../../../helpers/AppError.js";
import { layoutSchema } from "../dashboard.validator.js";
import layoutRepository from "./layout.repository.js";
import {
  buildDefaultLayout,
  isValidGeometry,
  mergeSavedLayout,
} from "./layout.geometry.js";

/** The user's layout merged with the definition, or the default layout. */
export async function resolveLayout(dashboard, userId, tx = null) {
  const saved = await layoutRepository.findByUserAndType(userId, dashboard.code, tx);
  const merged = saved ? mergeSavedLayout(saved.layout_json, dashboard) : null;

  return merged
    ? { source: "user", layout: merged }
    : { source: "default", layout: buildDefaultLayout(dashboard) };
}

export async function saveLayout(dashboard, userId, input, tx = null) {
  const parsed = layoutSchema.safeParse(input);
  if (!parsed.success) {
    throw AppError.badRequest("The dashboard layout is invalid.", {
      code: "INVALID_DASHBOARD_LAYOUT",
      errors: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  const layout = parsed.data;
  if (layout.version !== dashboard.layoutVersion) {
    throw AppError.badRequest("The dashboard layout version is not supported.", {
      code: "INVALID_DASHBOARD_LAYOUT_VERSION",
    });
  }

  const known = new Set(dashboard.widgets.map((widget) => widget.id));
  const unknown = layout.widgets.find((widget) => !known.has(widget.id));
  if (unknown) {
    throw AppError.badRequest(`Widget '${unknown.id}' is not configured for this dashboard.`, {
      code: "UNKNOWN_DASHBOARD_WIDGET",
    });
  }

  if (!isValidGeometry(layout.widgets)) {
    throw AppError.badRequest(
      "The dashboard layout contains invalid dimensions or overlapping visible widgets.",
      { code: "INVALID_DASHBOARD_LAYOUT_GEOMETRY" },
    );
  }

  await layoutRepository.upsert(
    {
      userId,
      dashboardType: dashboard.code,
      layoutVersion: dashboard.layoutVersion,
      layoutJson: { version: dashboard.layoutVersion, widgets: layout.widgets },
    },
    tx,
  );

  // Return the stored layout as the server will serve it next time.
  return resolveLayout(dashboard, userId, tx);
}

export async function resetLayout(dashboard, userId, tx = null) {
  await layoutRepository.remove(userId, dashboard.code, tx);
  return { source: "default", layout: buildDefaultLayout(dashboard) };
}

export default Object.freeze({ resolveLayout, saveLayout, resetLayout });
