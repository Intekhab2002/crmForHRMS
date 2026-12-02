import { TextField } from "@mui/material";
import {
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from "../utils/dateTimeLocal";

/**
 * Date-time input working with ISO timestamps.
 *
 * `value` is an ISO string (or empty); `onChange` receives an ISO string or
 * null. The input shows and edits the time in the user's local timezone.
 */
export default function SlaDateTimeField({ value, onChange, name, ...props }) {
  return (
    <TextField
      fullWidth
      type="datetime-local"
      name={name}
      value={toDateTimeLocalValue(value)}
      onChange={(event) => onChange(fromDateTimeLocalValue(event.target.value))}
      slotProps={{ inputLabel: { shrink: true } }}
      {...props}
    />
  );
}
