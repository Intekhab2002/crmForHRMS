import { Alert, Box, CircularProgress, Stack, Typography } from "@mui/material";

export function EmptyMetricState({ label = "No data available." }) {
  return (
    <Stack alignItems="center" justifyContent="center" sx={{ minHeight: 140 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
    </Stack>
  );
}

export function MetricErrorState({ message = "Metric data is unavailable." }) {
  return (
    <Alert severity="warning" variant="outlined">
      {message}
    </Alert>
  );
}

export function WidgetLoading({ height = 240, label = "Loading" }) {
  return (
    <Box role="status" aria-label={label} sx={{ height, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <CircularProgress size={24} />
    </Box>
  );
}
