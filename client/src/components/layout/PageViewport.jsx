import { Box } from "@mui/material";

export default function PageViewport({
  children,
}) {
  return (
    <Box
      sx={{
        flex: "1 1 0",
        minWidth: 0,
        minHeight: 0,

        overflowY: "auto",
        overflowX: "hidden",

        // The scroll container must also be the containing block of
        // absolutely positioned descendants (e.g. visually hidden screen
        // reader text). Otherwise they are positioned against the document,
        // at their place deep inside a long page, which stretches <html>
        // and lets the whole app shell scroll out of view.
        position: "relative",

        display: "flex",
        flexDirection: "column",

        px: {
          xs: 1,
          sm: 2,
        },
        py: {
          xs: 1,
          sm: 2,
        },
      }}
    >
      {children}
    </Box>
  );
}