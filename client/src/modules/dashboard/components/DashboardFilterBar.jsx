import { Button, MenuItem, Stack, TextField } from "@mui/material";

import {
  PERIOD_PRESETS,
  fromLocalInput,
  matchPreset,
  presetPeriod,
  toLocalInput,
} from "../utils/period";

/** Reporting-period filter: a preset, or a custom start/end. */
export default function DashboardFilterBar({ filters, onChange }) {
  const preset = matchPreset(filters);

  const setPeriod = (period) => onChange({ ...filters, ...period });

  return (
    <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems={{ md: "center" }}>
      <TextField
        select
        size="small"
        label="Period"
        value={preset}
        onChange={(event) => {
          if (event.target.value !== "custom") setPeriod(presetPeriod(event.target.value));
        }}
        sx={{ minWidth: 180 }}
      >
        {PERIOD_PRESETS.map((option) => (
          <MenuItem key={option.id} value={option.id}>
            {option.label}
          </MenuItem>
        ))}
        <MenuItem value="custom" disabled={preset !== "custom"}>
          Custom range
        </MenuItem>
      </TextField>

      <TextField
        size="small"
        label="From"
        type="datetime-local"
        value={toLocalInput(filters.periodStart)}
        onChange={(event) => setPeriod({ periodStart: fromLocalInput(event.target.value) })}
        slotProps={{ inputLabel: { shrink: true } }}
      />
      <TextField
        size="small"
        label="To"
        type="datetime-local"
        value={toLocalInput(filters.periodEnd)}
        onChange={(event) => setPeriod({ periodEnd: fromLocalInput(event.target.value) })}
        slotProps={{ inputLabel: { shrink: true } }}
      />

      <Button variant="text" onClick={() => onChange({})} disabled={!Object.keys(filters).length}>
        Clear filters
      </Button>
    </Stack>
  );
}
