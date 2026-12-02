import { Suspense, lazy, useEffect, useState } from "react";
import { Box, Skeleton } from "@mui/material";

const AppDataGrid = lazy(() => import("./AppDataGrid"));

// Upper bound for waiting on an idle period before loading the grid anyway.
const IDLE_TIMEOUT_MS = 600;

function GridPlaceholder({ minHeight = 420, containerSx, ariaLabel }) {
  return (
    <Box
      role="status"
      aria-label={ariaLabel ? `Loading ${ariaLabel}` : "Loading table"}
      sx={{
        width: "100%",
        minHeight,
        display: "flex",
        flexDirection: "column",
        gap: 1,
        ...containerSx,
      }}
    >
      <Skeleton variant="rounded" height={40} />
      <Skeleton variant="rounded" sx={{ flex: 1, minHeight: minHeight - 96 }} />
      <Skeleton variant="rounded" height={40} />
    </Box>
  );
}

/**
 * True once the first frame has been rendered and the browser is idle (or
 * IDLE_TIMEOUT_MS has passed). Starting the grid download then keeps it off
 * the page's critical rendering path, so the header paints first.
 */
function useAfterFirstPaint() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const markReady = () => setReady(true);
    let idleHandle = null;
    let timeout = null;

    const frame = window.requestAnimationFrame(() => {
      if (typeof window.requestIdleCallback === "function") {
        idleHandle = window.requestIdleCallback(markReady, {
          timeout: IDLE_TIMEOUT_MS,
        });
      } else {
        timeout = window.setTimeout(markReady, 50);
      }
    });

    return () => {
      window.cancelAnimationFrame(frame);
      if (idleHandle !== null) window.cancelIdleCallback(idleHandle);
      if (timeout !== null) window.clearTimeout(timeout);
    };
  }, []);

  return ready;
}

/**
 * AppDataGrid loaded on demand, after the first paint.
 *
 * The DataGrid bundle is large (~116 KB gzipped). Requesting it after the
 * first frame lets the page header and filters render first (better LCP on
 * slow devices), while a same-size placeholder prevents layout shift.
 * Accepts the same props as AppDataGrid.
 */
export default function LazyAppDataGrid(props) {
  const ready = useAfterFirstPaint();

  const placeholder = (
    <GridPlaceholder
      minHeight={props.minHeight}
      containerSx={props.containerSx}
      ariaLabel={props.ariaLabel}
    />
  );

  if (!ready) {
    return placeholder;
  }

  return (
    <Suspense fallback={placeholder}>
      <AppDataGrid {...props} />
    </Suspense>
  );
}
