import { Box } from "@mui/material";

import { formatValue } from "../utils/metricFormat";

/**
 * Tooltip shared by every dashboard chart (pass as `content` to recharts'
 * <Tooltip>). Values are formatted with their series unit; the colored dot
 * carries identity, the text stays in text colors.
 *
 * @param {(value) => string} [labelFormatter]
 * @param {Map<string, {unit?: string}>} [seriesByKey]
 * @param {string} [hint] Footer, e.g. "Click to view tickets".
 * @param {boolean} [showTotal] Add a total row (stacked charts).
 */
export default function ChartTooltip({ active, payload, label, labelFormatter, seriesByKey, hint, showTotal = false }) {
  if (!active || !payload?.length) return null;

  const title = labelFormatter ? labelFormatter(label, payload) : label ?? payload[0]?.name;
  const total = showTotal ? payload.reduce((sum, item) => sum + (Number(item.value) || 0), 0) : null;

  return (
    <Box
      sx={{
        minWidth: 150,
        maxWidth: 280,
        px: 1.5,
        py: 1.25,
        bgcolor: "background.paper",
        border: 1,
        borderColor: "divider",
        borderRadius: 2,
        boxShadow: "0 8px 24px rgba(15, 23, 42, 0.12)",
      }}
    >
      {title != null && title !== "" && (
        <Box sx={{ mb: 0.75, fontSize: 12, fontWeight: 700, color: "text.primary", overflowWrap: "anywhere" }}>
          {title}
        </Box>
      )}

      {payload.map((item) => {
        const unit = seriesByKey?.get(item.dataKey)?.unit;
        return (
          <Box
            key={item.dataKey ?? item.name}
            sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, py: 0.25, fontSize: 12 }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0 }}>
              <Box
                sx={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  bgcolor: item.color ?? item.payload?.fill,
                  flexShrink: 0,
                }}
              />
              <Box sx={{ color: "text.secondary", overflowWrap: "anywhere" }}>{item.name}</Box>
            </Box>
            <Box sx={{ fontWeight: 700, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>
              {formatValue(item.value, unit ?? "count")}
            </Box>
          </Box>
        );
      })}

      {total != null && (
        <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, mt: 0.5, pt: 0.5, borderTop: 1, borderColor: "divider", fontSize: 12 }}>
          <Box sx={{ color: "text.secondary", fontWeight: 600 }}>Total</Box>
          <Box sx={{ fontWeight: 800, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>{formatValue(total, "count")}</Box>
        </Box>
      )}

      {hint && <Box sx={{ mt: 0.75, pt: 0.75, borderTop: 1, borderColor: "divider", fontSize: 11, color: "text.secondary" }}>{hint}</Box>}
    </Box>
  );
}
