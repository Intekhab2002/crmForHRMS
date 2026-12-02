import { useState } from "react";
import {
  Button,
  Divider,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import { EMPTY_SLA_CALENDAR } from "../utils/slaCalendarForm";

const END_OF_DAY = "24:00";
const CODE_PATTERN = /^[a-z][a-z0-9_-]*$/;

function minutesOf(time) {
  const [hours, minutes] = String(time).split(":").map(Number);
  return hours * 60 + minutes;
}

/** Client-side checks mirroring the server's calendar validation. */
function validate(values) {
  const errors = {};

  if (!CODE_PATTERN.test(values.code.trim())) {
    errors.code = "Start with a letter; use lowercase letters, numbers, _ or -.";
  }

  if (!values.name.trim()) {
    errors.name = "Name is required.";
  }

  const windowHours =
    (minutesOf(values.workdayEndTime) - minutesOf(values.workdayStartTime)) / 60;
  const hours = Number(values.businessHoursPerDay);

  if (windowHours <= 0) {
    errors.workdayEndTime = "End time must be later than start time.";
  } else if (!(hours > 0) || hours > windowHours) {
    errors.businessHoursPerDay = `Enter more than 0 and at most ${windowHours} hours.`;
  }

  return errors;
}

/**
 * Create/edit form for an SLA working calendar. Remount it (via `key`) to
 * load different initial values.
 */
export default function SlaCalendarForm({
  initialValues = EMPTY_SLA_CALENDAR,
  onSubmit,
  saving = false,
  canSave = true,
}) {
  const [values, setValues] = useState(initialValues);
  const errors = validate(values);
  const runsUntilMidnight = values.workdayEndTime === END_OF_DAY;

  const set = (patch) => setValues((current) => ({ ...current, ...patch }));

  const submit = () =>
    onSubmit({
      ...values,
      code: values.code.trim(),
      name: values.name.trim(),
      timezone: values.timezone.trim(),
      businessHoursPerDay: Number(values.businessHoursPerDay),
    });

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
      <Stack spacing={2}>
        <Typography variant="h6">Working calendar</Typography>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField
            fullWidth
            label="Code"
            value={values.code}
            onChange={(event) => set({ code: event.target.value })}
            error={Boolean(values.code && errors.code)}
            helperText={values.code ? errors.code : undefined}
          />
          <TextField
            fullWidth
            label="Name"
            value={values.name}
            onChange={(event) => set({ name: event.target.value })}
          />
          <TextField
            fullWidth
            label="Timezone"
            value={values.timezone}
            onChange={(event) => set({ timezone: event.target.value })}
            helperText="IANA timezone, e.g. Asia/Kolkata"
          />
        </Stack>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField
            fullWidth
            type="number"
            label="Business hours/day"
            value={values.businessHoursPerDay}
            onChange={(event) => set({ businessHoursPerDay: event.target.value })}
            error={Boolean(errors.businessHoursPerDay)}
            helperText={
              errors.businessHoursPerDay ??
              "Counted from the workday start; may be shorter than the window."
            }
            slotProps={{ htmlInput: { min: 0.5, max: 24, step: 0.5 } }}
          />
          <TextField
            fullWidth
            type="time"
            label="Workday start"
            value={values.workdayStartTime}
            onChange={(event) => set({ workdayStartTime: event.target.value })}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            fullWidth
            type="time"
            label="Workday end"
            value={runsUntilMidnight ? "" : values.workdayEndTime}
            disabled={runsUntilMidnight}
            onChange={(event) => set({ workdayEndTime: event.target.value })}
            error={Boolean(errors.workdayEndTime)}
            helperText={
              runsUntilMidnight ? "Until midnight (24:00)" : errors.workdayEndTime
            }
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} flexWrap="wrap">
          <FormControlLabel
            control={
              <Switch
                checked={runsUntilMidnight}
                onChange={(event) =>
                  set({ workdayEndTime: event.target.checked ? END_OF_DAY : "17:00" })
                }
              />
            }
            label="Runs until midnight"
          />
          <FormControlLabel
            control={
              <Switch
                checked={values.includeSaturday}
                onChange={(event) => set({ includeSaturday: event.target.checked })}
              />
            }
            label="Include Saturday"
          />
          <FormControlLabel
            control={
              <Switch
                checked={values.includeSunday}
                onChange={(event) => set({ includeSunday: event.target.checked })}
              />
            }
            label="Include Sunday"
          />
          <FormControlLabel
            control={
              <Switch
                checked={values.isActive}
                onChange={(event) => set({ isActive: event.target.checked })}
              />
            }
            label={values.isActive ? "Active" : "Inactive"}
          />
        </Stack>
        {canSave ? (
          <>
            <Divider />
            <Button
              variant="contained"
              startIcon={<SaveOutlinedIcon />}
              onClick={submit}
              disabled={saving || Object.keys(errors).length > 0}
              sx={{ alignSelf: "flex-start" }}
            >
              {saving ? "Saving…" : "Save calendar"}
            </Button>
          </>
        ) : null}
      </Stack>
    </Paper>
  );
}
