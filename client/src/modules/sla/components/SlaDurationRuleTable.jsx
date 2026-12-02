import { useMemo } from "react";
import {
  Autocomplete,
  Box,
  Checkbox,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { formatDurationMinutes } from "../utils/slaFormatters";

const normalizeKey = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

/** Parses the minutes input into a positive integer, or null when blank. */
function parseMinutes(raw) {
  if (raw === "") return null;

  const value = Math.trunc(Number(raw));
  return Number.isFinite(value) && value >= 1 ? value : null;
}

export default function SlaDurationRuleTable({
  values,
  options,
  onChange,
  errors,
}) {
  const optionMap = useMemo(
    () =>
      new Map(
        (options ?? []).map((option) => [normalizeKey(option.value), option]),
      ),
    [options],
  );

  const rows = useMemo(
    () =>
      (values ?? []).map((rule) => {
        const fieldValueKey = String(rule.fieldValueKey ?? "").trim();

        return {
          id: rule.id,
          fieldValueKey,
          label: optionMap.get(normalizeKey(fieldValueKey))?.label ?? fieldValueKey,
          resolutionMinutes: rule.resolutionMinutes ?? null,
          isEnabled: rule.isEnabled ?? true,
        };
      }),
    [values, optionMap],
  );

  // Values of the duration field that do not have a rule yet.
  const missingOptions = useMemo(() => {
    const used = new Set(rows.map((row) => normalizeKey(row.fieldValueKey)));
    return (options ?? []).filter(
      (option) => !used.has(normalizeKey(option.value)),
    );
  }, [options, rows]);

  const toRule = ({ id, fieldValueKey, resolutionMinutes, isEnabled }) => ({
    ...(id ? { id } : {}),
    fieldValueKey,
    resolutionMinutes,
    isEnabled,
  });

  const update = (fieldValueKey, patch) => {
    onChange(
      rows.map((row) =>
        toRule(row.fieldValueKey === fieldValueKey ? { ...row, ...patch } : row),
      ),
    );
  };

  const remove = (fieldValueKey) => {
    onChange(
      rows
        .filter((row) => row.fieldValueKey !== fieldValueKey)
        .map(toRule),
    );
  };

  const add = (option) => {
    if (!option) return;

    onChange([
      ...rows.map(toRule),
      { fieldValueKey: option.value, resolutionMinutes: null, isEnabled: true },
    ]);
  };

  return (
    <Stack spacing={1.5}>
      <TableContainer component={Paper} variant="outlined">
        <Table size="small" aria-label="SLA duration rules">
          <TableHead>
            <TableRow>
              <TableCell>Value</TableCell>
              <TableCell width={180}>Resolution minutes</TableCell>
              <TableCell width={150}>Tracking</TableCell>
              <TableCell width={70} align="right">
                Remove
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length ? (
              rows.map((row, index) => {
                const rowError = errors?.[index]?.resolutionMinutes;

                return (
                  <TableRow key={row.fieldValueKey} hover>
                    <TableCell>
                      <Typography fontWeight={600}>{row.label}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {row.fieldValueKey}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <TextField
                        size="small"
                        fullWidth
                        type="number"
                        slotProps={{
                          htmlInput: {
                            min: 1,
                            step: 1,
                            inputMode: "numeric",
                            "aria-label": `${row.label} resolution minutes`,
                          },
                        }}
                        value={row.resolutionMinutes ?? ""}
                        placeholder="No SLA"
                        onChange={(event) =>
                          update(row.fieldValueKey, {
                            resolutionMinutes: parseMinutes(event.target.value),
                          })
                        }
                        error={Boolean(rowError)}
                        helperText={
                          rowError ||
                          (row.resolutionMinutes
                            ? formatDurationMinutes(row.resolutionMinutes)
                            : "Not tracked")
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" alignItems="center">
                        <Checkbox
                          checked={row.isEnabled}
                          onChange={(event) =>
                            update(row.fieldValueKey, {
                              isEnabled: event.target.checked,
                            })
                          }
                          inputProps={{
                            "aria-label": `Enable ${row.label} SLA rule`,
                          }}
                        />
                        <Typography variant="body2">
                          {row.isEnabled ? "Enabled" : "Disabled"}
                        </Typography>
                      </Stack>
                    </TableCell>
                    <TableCell align="right">
                      <Tooltip title="Remove rule">
                        <IconButton
                          size="small"
                          aria-label={`Remove ${row.label} rule`}
                          onClick={() => remove(row.fieldValueKey)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={4}>
                  <Box p={3} textAlign="center">
                    No rules configured.
                  </Box>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {missingOptions.length ? (
        <Autocomplete
          size="small"
          options={missingOptions}
          value={null}
          onChange={(_, option) => add(option)}
          getOptionLabel={(option) => option.label}
          blurOnSelect
          sx={{ maxWidth: 360 }}
          renderInput={(params) => (
            <TextField {...params} label="Add rule for value" />
          )}
        />
      ) : null}
    </Stack>
  );
}
