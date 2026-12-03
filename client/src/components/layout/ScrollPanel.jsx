import { forwardRef } from "react";
import { Box, Card } from "@mui/material";

/**
 * A card that fills the remaining page height and scrolls its body.
 *
 *   header   always visible at the top (title, summary, filters)
 *   body     the only part that scrolls
 *   footer   always visible at the bottom (primary actions)
 *
 * Desktop (md and up): the panel takes the space left in a flex-column page
 * and scrolls internally, so the header and the actions stay on screen. It
 * keeps at least `minHeight`; in a shorter window the page itself scrolls
 * instead of squeezing the body to nothing.
 *
 * Small screens: an internal scroll area would be too cramped, so the panel
 * takes its natural height and the page scrolls; the footer sticks to the
 * bottom of the viewport so the actions stay reachable.
 *
 * Why this is needed: MUI Card sets `overflow: hidden`, which lets a flex
 * item shrink below its content. Inside a fixed-height page the card would
 * otherwise be cut off at the viewport with no way to scroll to the rest.
 *
 * The body is a focusable, labelled region so keyboard users can scroll it
 * (WCAG 2.1.1 / axe "scrollable-region-focusable").
 */
const ScrollPanel = forwardRef(function ScrollPanel(
  { header, footer, children, bodyLabel, minHeight = 520, sx, bodySx },
  bodyRef,
) {
  return (
    <Card
      variant="outlined"
      sx={{
        width: "100%",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        flex: { xs: "0 0 auto", md: "1 1 auto" },
        minHeight: { xs: "auto", md: minHeight },
        // Visible on small screens so the sticky footer can stick to the
        // page viewport; hidden on desktop where the body scrolls instead.
        overflow: { xs: "visible", md: "hidden" },
        ...sx,
      }}
    >
      {header ? (
        <Box sx={{ flexShrink: 0, px: 2, pt: 2, pb: 1.5 }}>{header}</Box>
      ) : null}

      <Box
        ref={bodyRef}
        role="region"
        aria-label={bodyLabel}
        tabIndex={0}
        sx={{
          flex: "1 1 auto",
          minHeight: 0,
          // Contain absolutely positioned descendants (visually hidden text)
          // so they scroll with the list instead of extending the page.
          position: "relative",
          overflowY: { xs: "visible", md: "auto" },
          overscrollBehavior: "contain",
          scrollbarGutter: { md: "stable" },
          px: 2,
          pb: 2,
          pt: { xs: 0.5, md: 2 },
          // Marks where the scrolling list starts under the fixed header.
          // Longhands: a responsive `borderTop` shorthand would reset the
          // colour to currentColor inside the media query.
          borderTopStyle: "solid",
          borderTopWidth: header ? { xs: 0, md: "1px" } : 0,
          borderTopColor: "divider",
          outline: "none",
          "&:focus-visible": {
            boxShadow: (theme) =>
              `inset 0 0 0 2px ${theme.palette.primary.main}`,
            borderRadius: 1,
          },
          ...bodySx,
        }}
      >
        {children}
      </Box>

      {footer ? (
        <Box
          sx={{
            flexShrink: 0,
            px: 2,
            py: 1.5,
            borderTop: 1,
            borderColor: "divider",
            bgcolor: "background.paper",
            position: { xs: "sticky", md: "static" },
            // Sticks to the viewport's padding edge; offset by PageViewport's
            // bottom padding (xs: 8px, sm: 16px) so no content shows below it.
            bottom: { xs: -8, sm: -16, md: 0 },
            boxShadow: { xs: "0 -4px 12px rgba(0, 0, 0, 0.08)", md: "none" },
            zIndex: 1,
            borderBottomLeftRadius: "inherit",
            borderBottomRightRadius: "inherit",
          }}
        >
          {footer}
        </Box>
      ) : null}
    </Card>
  );
});

export default ScrollPanel;
