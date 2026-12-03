import { Stack, Typography } from "@mui/material";

/**
 * Page title row.
 *
 * - `breadcrumbs`: optional trail rendered above the title (nested pages).
 * - `titleRef`: optional ref to the <h1>. When given, the heading becomes
 *   programmatically focusable (tabIndex -1) so a page can move focus to it
 *   after client-side navigation, the way a full page load would.
 */
export default function PageHeader({
  title,
  description,
  actions = null,
  breadcrumbs = null,
  titleRef,
}) {
  return (
    <Stack spacing={0.5}>
      {breadcrumbs}

      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={2}
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", md: "center" }}
      >
        <Stack spacing={0.5} sx={{ minWidth: 0 }}>
          <Typography
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
            variant="h5"
            component="h1"
            fontWeight={800}
            sx={{ outline: "none", overflowWrap: "anywhere" }}
          >
            {title}
          </Typography>
          {description ? (
            <Typography color="text.secondary">{description}</Typography>
          ) : null}
        </Stack>
        {actions}
      </Stack>
    </Stack>
  );
}
