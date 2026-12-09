import { Box } from "@mui/material";

import MetricPanel from "./MetricPanel";
import DashboardChart from "../charts/DashboardChart";

export default function ChartCard({ metric, viewMode, onViewChange, onOpenTickets, onSelectRow }) {
  return (
    <MetricPanel metric={metric} viewMode={viewMode} onViewChange={onViewChange} onOpenTickets={onOpenTickets}>
      <Box sx={{ minWidth: 0 }}>
        <DashboardChart metric={metric} onSelectRow={onSelectRow} />
      </Box>
    </MetricPanel>
  );
}
