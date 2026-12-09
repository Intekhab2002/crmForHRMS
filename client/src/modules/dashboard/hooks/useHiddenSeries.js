import { useCallback, useState } from "react";

/**
 * Which legend entries are hidden. The last visible entry cannot be hidden,
 * so a chart never goes blank by accident.
 */
export function useHiddenSeries() {
  const [hidden, setHidden] = useState(() => new Set());

  const toggle = useCallback((key, allKeys) => {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        const visible = allKeys.filter((item) => !next.has(item));
        if (visible.length <= 1) return current;
        next.add(key);
      }
      return next;
    });
  }, []);

  return { hidden, toggle, isHidden: (key) => hidden.has(key) };
}
