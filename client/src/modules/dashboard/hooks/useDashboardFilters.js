import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

/** Multi-value filters, kept in the URL as `key[]=a&key[]=b`. */
const ARRAY_KEYS = [
  "departmentId",
  "organizationId",
  "assignedUserId",
  "priority",
  "severity",
  "category",
  "status",
  "slaPolicyId",
  "slaStatus",
];

const SCALAR_KEYS = ["periodStart", "periodEnd"];

/** Dashboard filters stored in the URL, so a filtered view can be shared. */
export function useDashboardFilters() {
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(() => {
    const result = {};
    for (const key of ARRAY_KEYS) {
      const values = searchParams.getAll(`${key}[]`);
      if (values.length) result[key] = values;
    }
    for (const key of SCALAR_KEYS) {
      const value = searchParams.get(key);
      if (value) result[key] = value;
    }
    return result;
  }, [searchParams]);

  const update = useCallback(
    (next) => {
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          for (const key of [...ARRAY_KEYS, ...SCALAR_KEYS]) {
            params.delete(key);
            params.delete(`${key}[]`);
          }
          for (const [key, value] of Object.entries(next || {})) {
            if (Array.isArray(value)) {
              value.forEach((item) => params.append(`${key}[]`, item));
            } else if (value !== undefined && value !== null && value !== "") {
              params.set(key, value);
            }
          }
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  return { filters, update };
}

export default useDashboardFilters;
