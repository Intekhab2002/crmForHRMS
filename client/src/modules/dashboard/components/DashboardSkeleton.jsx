import { Box, Card, CardContent, Skeleton, Stack } from "@mui/material";

const KPI_CARDS = 4;
const CHART_CARDS = 2;

function SkeletonCard({ chart = false }) {
  return (
    <Card variant="outlined" sx={{ gridColumn: chart ? { xs: "span 1", sm: "span 2" } : "span 1" }}>
      <CardContent>
        <Stack spacing={1}>
          <Skeleton width="45%" />
          {chart ? <Skeleton variant="rounded" height={220} /> : <Skeleton height={44} width="35%" />}
        </Stack>
      </CardContent>
    </Card>
  );
}

/** Placeholder grid shown while a dashboard loads. */
export default function DashboardSkeleton() {
  return (
    <Box
      role="status"
      aria-label="Loading dashboard"
      sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(4, 1fr)" } }}
    >
      {Array.from({ length: KPI_CARDS }, (_, index) => (
        <SkeletonCard key={`kpi-${index}`} />
      ))}
      {Array.from({ length: CHART_CARDS }, (_, index) => (
        <SkeletonCard key={`chart-${index}`} chart />
      ))}
    </Box>
  );
}
