import { apiClient } from "../../../services/api/apiClient";
import { getSlaErrorMessage } from "../utils/slaErrors";
import { useAsyncResource } from "./useAsyncResource";

const EMPTY_OPTIONS = Object.freeze([]);

const normalizeKey = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

async function fetchFieldOptions(endpoint) {
  const response = await apiClient.get(endpoint);
  const payload = response.data?.data ?? response.data ?? [];
  const rows = Array.isArray(payload) ? payload : (payload.rows ?? []);

  return rows
    .map((item) => ({
      value: normalizeKey(item.code),
      label: item.name ?? item.code ?? normalizeKey(item.code),
    }))
    .filter((option) => option.value);
}

/**
 * Loads the selectable values (code + label) of an SLA ticket field.
 * Options of a previously selected field are never exposed.
 */
export default function useSlaFieldOptions(field) {
  const enabled = Boolean(field?.key && field?.endpoint);

  const { data, loading, error } = useAsyncResource(
    () => fetchFieldOptions(field.endpoint),
    enabled ? [field.key, field.endpoint] : null,
    { enabled },
  );

  return {
    options: data ?? EMPTY_OPTIONS,
    loading,
    error: error ? getSlaErrorMessage(error, "Unable to load field values.") : "",
  };
}
