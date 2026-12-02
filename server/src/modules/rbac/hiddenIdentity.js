/**
 * Hidden system identity.
 *
 * The Developer role and every account holding it must never be visible to
 * other users: not in lists, counts, pickers, lookups, dashboards, reports,
 * exports, error messages or ticket history.
 *
 * Rules (database side: migration 044):
 * - Lists/pickers/counts FILTER hidden accounts: `hiddenUserFilter("u")`.
 * - Display joins (who created/commented/acted) use the `display_users` view,
 *   which keeps the row but masks the identity as "System".
 * - Lookups by id or code answer exactly like a missing record ("not found"),
 *   so their existence is never confirmed.
 */

import { getQueryExecutor } from "../../database/queryExecutor.js";

export const HIDDEN_ROLE_CODE = "developer";

/** SQL source for user display joins (see migration 044). */
export const DISPLAY_USERS = "display_users";

/** True when a role (object or code) is the hidden role. */
export function isHiddenRole(role) {
  const code = typeof role === "string" ? role : role?.code;
  return String(code ?? "").trim().toLowerCase() === HIDDEN_ROLE_CODE;
}

/** True when any of the given roles (objects or codes) is the hidden role. */
export function hasHiddenRole(roles = []) {
  return (roles ?? []).some(isHiddenRole);
}

/**
 * SQL condition excluding hidden accounts, for the users table alias given.
 * Example: `WHERE ${hiddenUserFilter("u")}`.
 */
export function hiddenUserFilter(alias) {
  return `NOT crm_is_hidden_user(${alias}.id)`;
}

/** SQL condition excluding the hidden role, for the roles table alias given. */
export function hiddenRoleFilter(alias) {
  return `LOWER(${alias}.code) <> '${HIDDEN_ROLE_CODE}'`;
}

/** True when the user id belongs to a hidden account. */
export async function isHiddenUser(userId, transactionContext = null) {
  if (!userId) return false;

  const result = await getQueryExecutor(transactionContext).query(
    "SELECT crm_is_hidden_user($1::UUID) AS hidden",
    [userId],
  );

  return Boolean(result.rows[0]?.hidden);
}

export default Object.freeze({
  HIDDEN_ROLE_CODE,
  DISPLAY_USERS,
  isHiddenRole,
  hasHiddenRole,
  hiddenUserFilter,
  hiddenRoleFilter,
  isHiddenUser,
});
