/**
 * Human-readable names for the id-valued dashboard filters, for exported
 * reports ("Department: Finance" rather than a UUID).
 */
import { SqlParams, run, userDisplayName } from "./sqlFilters.js";

/** Filter key -> [table, name expression]. Identifiers are server-defined. */
const LOOKUPS = Object.freeze({
  departmentId: ["departments", "name"],
  organizationId: ["organizations", "name"],
  severity: ["ticket_severities", "name"],
  category: ["ticket_categories", "name"],
  slaPolicyId: ["sla_policies", "name"],
  assignedUserId: ["display_users", userDisplayName("lookup")],
});

/**
 * @param {object} filters Normalized dashboard filters.
 * @returns {Promise<Record<string, string[]>>} Names per filter key; ids
 *   that no longer exist keep their raw value.
 */
export async function fetchFilterLabels(filters, tx = null) {
  const params = new SqlParams();
  const selects = Object.entries(LOOKUPS)
    .filter(([key]) => filters[key]?.length)
    .map(([key, [table, nameExpression]]) => `
      SELECT '${key}' AS filter, lookup.id::text AS id, ${nameExpression} AS name
      FROM ${table} lookup
      WHERE lookup.id = ANY(${params.add(filters[key])}::uuid[])`);

  const names = new Map();
  if (selects.length) {
    const { rows } = await run(tx, selects.join(" UNION ALL "), params.values);
    for (const row of rows) names.set(`${row.filter}:${row.id}`, row.name);
  }

  return Object.fromEntries(
    Object.keys(LOOKUPS)
      .filter((key) => filters[key]?.length)
      .map((key) => [key, filters[key].map((id) => names.get(`${key}:${id}`) ?? id)]),
  );
}

export default Object.freeze({ fetchFilterLabels });
