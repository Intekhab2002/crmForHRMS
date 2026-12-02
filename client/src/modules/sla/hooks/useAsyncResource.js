import { useCallback, useEffect, useRef, useState } from "react";

const INITIAL_STATE = Object.freeze({
  requestKey: null,
  dataKey: null,
  data: undefined,
  error: null,
});

/**
 * Loads async data identified by `key` (any JSON-serializable value).
 *
 * - Changing `key` reloads; responses for an outdated key are ignored.
 * - `reload()` refetches the current key.
 * - Data of the current key is kept while refreshing and after a failed
 *   refresh, so background refreshes never blank the screen.
 *
 * @param {() => Promise<any>} load Fetch function; may change every render.
 * @param {unknown} key Identity of the requested data.
 * @param {{ enabled?: boolean, refreshKey?: unknown }} [options]
 *   `refreshKey`: changing it refetches the same data (keeping the current
 *   data on screen meanwhile), e.g. after the underlying record was edited.
 */
export function useAsyncResource(
  load,
  key,
  { enabled = true, refreshKey = null } = {},
) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState(INITIAL_STATE);
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  });

  const dataKey = JSON.stringify(key ?? null);
  const requestKey = JSON.stringify([dataKey, version, refreshKey ?? null]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    let active = true;

    Promise.resolve()
      .then(() => loadRef.current())
      .then(
        (data) => {
          if (active) {
            setState({ requestKey, dataKey, data, error: null });
          }
        },
        (error) => {
          if (active) {
            setState((current) => ({
              requestKey,
              dataKey,
              data: current.dataKey === dataKey ? current.data : undefined,
              error,
            }));
          }
        },
      );

    return () => {
      active = false;
    };
  }, [enabled, requestKey, dataKey]);

  const reload = useCallback(() => {
    setVersion((current) => current + 1);
  }, []);

  const isCurrentRequest = state.requestKey === requestKey;

  return {
    data: state.dataKey === dataKey ? state.data : undefined,
    loading: enabled && !isCurrentRequest,
    error: isCurrentRequest ? state.error : null,
    reload,
  };
}

export default useAsyncResource;
