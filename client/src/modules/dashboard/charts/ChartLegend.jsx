import { Box, ButtonBase, Stack } from "@mui/material";
import { alpha } from "@mui/material/styles";

const SWATCH = {
  line: { width: 14, height: 3, borderRadius: 2 },
  dot: { width: 10, height: 10, borderRadius: "50%" },
};

/**
 * Interactive legend: each entry toggles its series. Identity is carried by
 * the swatch next to the label; the label itself stays in text color.
 *
 * @param {{ key: string, label: string, color: string, value?: string, shape?: "dot" | "line" }[]} items
 * @param {"dot" | "line"} [shape] Default swatch; an item's own `shape` wins.
 */
export default function ChartLegend({ items, hidden, onToggle, shape = "dot" }) {
  if (items.length < 2) return null;
  const keys = items.map((item) => item.key);

  return (
    <Stack
      direction="row"
      useFlexGap
      flexWrap="wrap"
      justifyContent="center"
      spacing={0.5}
      role="group"
      aria-label="Chart series"
      sx={{ pt: 1 }}
    >
      {items.map((item) => {
        const off = hidden.has(item.key);

        return (
          <ButtonBase
            key={item.key}
            onClick={() => onToggle(item.key, keys)}
            aria-pressed={!off}
            title={off ? `Show ${item.label}` : `Hide ${item.label}`}
            sx={(theme) => ({
              gap: 0.75,
              px: 1,
              py: 0.375,
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 600,
              color: off ? "text.disabled" : "text.secondary",
              transition: "background-color 120ms ease, color 120ms ease",
              "&:hover": { bgcolor: alpha(theme.palette.text.primary, 0.05), color: "text.primary" },
              "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 1 },
            })}
          >
            <Box
              component="span"
              sx={{
                ...SWATCH[item.shape ?? shape],
                flexShrink: 0,
                bgcolor: off ? "transparent" : item.color,
                boxShadow: off ? `inset 0 0 0 1.5px ${item.color}` : "none",
                opacity: off ? 0.6 : 1,
              }}
            />
            <Box component="span" sx={{ textDecoration: off ? "line-through" : "none", whiteSpace: "nowrap" }}>
              {item.label}
            </Box>
            {item.value != null && (
              <Box component="span" sx={{ color: off ? "text.disabled" : "text.primary", fontVariantNumeric: "tabular-nums" }}>
                {item.value}
              </Box>
            )}
          </ButtonBase>
        );
      })}
    </Stack>
  );
}
