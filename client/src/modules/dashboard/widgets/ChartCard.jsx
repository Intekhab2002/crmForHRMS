import MetricPanel from "./MetricPanel";
import DashboardChart from "../charts/DashboardChart";

export default function ChartCard({ metric, viewMode, onViewChange, actions }) {
  return (
    <MetricPanel metric={metric} viewMode={viewMode} onViewChange={onViewChange} actions={actions}>
      <DashboardChart metric={metric} onSelectRow={actions.selectRow ?? undefined} />
    </MetricPanel>
  );
}
