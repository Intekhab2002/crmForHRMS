import { useCallback, useMemo, useState } from "react";
import { useAsyncResource } from "./useAsyncResource";
import { useDebouncedValue } from "./useDebouncedValue";

const EMPTY_ROWS = Object.freeze([]);
const EMPTY_META = Object.freeze({});

/**
 * Loads one page of a server-paginated list.
 *
 * @param {(params: object) => Promise<{rows: Array, meta: object}>} fetchPage
 * @param {object} params Query parameters (page, limit, search, ...).
 */
export function usePaginatedResource(fetchPage, params = {}) {
  const { data, loading, error, reload } = useAsyncResource(
    () => fetchPage(params),
    params,
  );

  return {
    rows: data?.rows ?? EMPTY_ROWS,
    meta: data?.meta ?? EMPTY_META,
    loading,
    error,
    reload,
  };
}

/**
 * Search + pagination state for DataGrid list pages. The search text is
 * debounced before it reaches the request parameters, and any search change
 * returns to the first page.
 */
export function useServerListState({ pageSize = 20, debounceMs = 300 } = {}) {
  const [search, setSearchValue] = useState("");
  const [pageModel, setPageModel] = useState({ page: 0, pageSize });
  const debouncedSearch = useDebouncedValue(search.trim(), debounceMs);

  const setSearch = useCallback((value) => {
    setSearchValue(value);
    setPageModel((current) =>
      current.page === 0 ? current : { ...current, page: 0 },
    );
  }, []);

  const params = useMemo(
    () => ({
      page: pageModel.page + 1,
      limit: pageModel.pageSize,
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
    }),
    [pageModel, debouncedSearch],
  );

  return { search, setSearch, pageModel, setPageModel, params };
}
