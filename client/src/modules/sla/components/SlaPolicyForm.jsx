import { useEffect, useMemo, useRef } from "react";
import { Formik } from "formik";
import * as Yup from "yup";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Divider,
  FormControlLabel,
  Grid,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import useSlaFieldOptions from "../hooks/useSlaFieldOptions";
import { useAsyncResource } from "../hooks/useAsyncResource";
import slaApi from "../services/sla.api";
import { SLA_FIELDS } from "../config/sla.config";
import { currentMinuteIso } from "../utils/dateTimeLocal";
import SlaDurationRuleTable from "./SlaDurationRuleTable";
import SlaDateTimeField from "./SlaDateTimeField";

const schema = Yup.object({
  code: Yup.string()
    .trim()
    .matches(
      /^[a-z][a-z0-9_-]*$/,
      "Start with a letter; use lowercase letters, numbers, _ or -.",
    )
    .max(100)
    .required("Code is required."),
  name: Yup.string().trim().max(150).required("Name is required."),
  triggerFieldKey: Yup.string().required("Trigger field is required."),
  triggerValueKey: Yup.string().required("Trigger value is required."),
  durationFieldKey: Yup.string().required("Duration field is required."),
  calendarId: Yup.string()
    .uuid("Select a valid calendar.")
    .required("Calendar is required."),
  priority: Yup.number()
    .typeError("Priority must be a number.")
    .integer("Priority must be a whole number.")
    .min(0)
    .required("Priority is required."),
  effectiveFrom: Yup.string().required("Effective date is required."),
  effectiveTo: Yup.string()
    .nullable()
    .test(
      "after-from",
      "Effective to must be later than effective from.",
      function isAfterFrom(value) {
        const { effectiveFrom } = this.parent;
        return !value || !effectiveFrom || new Date(value) > new Date(effectiveFrom);
      },
    ),
  rules: Yup.array().of(
    Yup.object({
      resolutionMinutes: Yup.number()
        .nullable()
        .integer("Use whole minutes.")
        .min(1, "Must be at least 1 minute."),
    }),
  ),
});

const fieldByKey = (key) => SLA_FIELDS.find((item) => item.key === key);

/**
 * Active calendars, plus the policy's current calendar when it is inactive,
 * so an existing policy always shows (and can keep) its calendar.
 */
function usePolicyCalendars(currentCalendarId) {
  const { data } = useAsyncResource(async () => {
    const { rows } = await slaApi.listCalendars({
      page: 1,
      limit: 100,
      isActive: true,
    });

    if (!currentCalendarId || rows.some((row) => row.id === currentCalendarId)) {
      return rows;
    }

    const current = await slaApi.getCalendar(currentCalendarId).catch(() => null);
    return current ? [...rows, current] : rows;
  }, ["policy-calendars", currentCalendarId ?? null]);

  return data ?? [];
}

function calendarLabel(calendar) {
  const name = calendar.name ?? calendar.code;
  return calendar.is_active === false ? `${name} (inactive)` : name;
}

function PolicyFormBody({ formik, calendars, initialDurationFieldKey }) {
  const { values, errors, touched, handleChange, handleBlur, setFieldValue } =
    formik;

  const selectedTrigger = fieldByKey(values.triggerFieldKey);
  const selectedDuration = fieldByKey(values.durationFieldKey);

  const {
    options: triggerOptions,
    loading: triggerLoading,
    error: triggerError,
  } = useSlaFieldOptions(selectedTrigger);

  const {
    options: durationOptions,
    loading: durationLoading,
    error: durationError,
  } = useSlaFieldOptions(selectedDuration);

  // Default rules are generated once per duration field. For an existing
  // policy the saved rules belong to its initial duration field, so rules are
  // only generated after the administrator selects a different field.
  const initializedDurationFieldRef = useRef(initialDurationFieldKey);

  useEffect(() => {
    if (
      !selectedDuration ||
      durationLoading ||
      durationError ||
      durationOptions.length === 0 ||
      initializedDurationFieldRef.current === selectedDuration.key
    ) {
      return;
    }

    initializedDurationFieldRef.current = selectedDuration.key;

    if ((values.rules ?? []).length === 0) {
      setFieldValue(
        "rules",
        durationOptions.map((option) => ({
          fieldValueKey: option.value,
          resolutionMinutes: null,
          isEnabled: true,
        })),
        false,
      );
    }
  }, [
    selectedDuration,
    durationLoading,
    durationError,
    durationOptions,
    values.rules,
    setFieldValue,
  ]);

  const fieldError = (name) => Boolean(touched[name] && errors[name]);
  const fieldHelper = (name) => (touched[name] && errors[name]) || "";

  return (
    <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
        <Stack spacing={2.5}>
          <Box>
            <Typography variant="h6">Policy identity</Typography>
            <Typography variant="body2" color="text.secondary">
              Use a stable code and a clear administrator-facing name.
            </Typography>
          </Box>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField
                fullWidth
                label="Code"
                name="code"
                value={values.code}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError("code")}
                helperText={fieldHelper("code")}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 8 }}>
              <TextField
                fullWidth
                label="Name"
                name="name"
                value={values.name}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError("name")}
                helperText={fieldHelper("name")}
              />
            </Grid>
            <Grid size={{ xs: 12 }}>
              <TextField
                fullWidth
                multiline
                minRows={2}
                label="Description"
                name="description"
                value={values.description}
                onChange={handleChange}
                slotProps={{ htmlInput: { maxLength: 5000 } }}
              />
            </Grid>
          </Grid>
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
        <Stack spacing={2.5}>
          <Box>
            <Typography variant="h6">Trigger and duration</Typography>
            <Typography variant="body2" color="text.secondary">
              Select the ticket field that activates tracking and the field that
              determines its duration.
            </Typography>
          </Box>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 4 }}>
              <Autocomplete
                options={SLA_FIELDS}
                value={selectedTrigger ?? null}
                onChange={(_, option) => {
                  setFieldValue("triggerFieldKey", option?.key ?? "");
                  setFieldValue("triggerValueKey", "");
                }}
                getOptionLabel={(option) => option.label}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Trigger field"
                    error={fieldError("triggerFieldKey")}
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <Autocomplete
                options={triggerOptions}
                loading={triggerLoading}
                disabled={
                  !selectedTrigger || triggerLoading || Boolean(triggerError)
                }
                value={
                  triggerOptions.find(
                    (item) => item.value === values.triggerValueKey,
                  ) ?? null
                }
                onChange={(_, option) =>
                  setFieldValue("triggerValueKey", option?.value ?? "")
                }
                getOptionLabel={(option) => option.label}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Trigger value"
                    error={Boolean(triggerError) || fieldError("triggerValueKey")}
                    helperText={
                      triggerError ||
                      fieldHelper("triggerValueKey") ||
                      (triggerLoading ? "Loading trigger values..." : "")
                    }
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <Autocomplete
                options={SLA_FIELDS}
                value={selectedDuration ?? null}
                onChange={(_, option) => {
                  setFieldValue("rules", []);
                  setFieldValue("durationFieldKey", option?.key ?? "");
                }}
                getOptionLabel={(option) => option.label}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Duration field"
                    error={fieldError("durationFieldKey")}
                  />
                )}
              />
            </Grid>
          </Grid>
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
        <Stack spacing={2}>
          <Box>
            <Typography variant="h6">Resolution rules</Typography>
            <Typography variant="body2" color="text.secondary">
              Blank resolution minutes means the selected value is intentionally
              not SLA-tracked.
            </Typography>
          </Box>
          {durationLoading ? (
            <Alert severity="info">Loading available duration values...</Alert>
          ) : null}

          {durationError ? (
            <Alert severity="error">{durationError}</Alert>
          ) : null}
          <SlaDurationRuleTable
            values={values.rules}
            options={durationOptions}
            errors={Array.isArray(errors.rules) ? errors.rules : undefined}
            onChange={(next) => setFieldValue("rules", next)}
          />
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
        <Stack spacing={2}>
          <Typography variant="h6">Calendar and activation</Typography>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 5 }}>
              <Autocomplete
                options={calendars}
                value={
                  calendars.find((item) => item.id === values.calendarId) ??
                  null
                }
                onChange={(_, option) =>
                  setFieldValue("calendarId", option?.id ?? "")
                }
                getOptionLabel={calendarLabel}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Business calendar"
                    error={fieldError("calendarId")}
                    helperText={fieldHelper("calendarId")}
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <TextField
                fullWidth
                type="number"
                label="Priority"
                name="priority"
                value={values.priority}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError("priority")}
                helperText={
                  fieldHelper("priority") ||
                  "Higher number wins when several policies match."
                }
                slotProps={{ htmlInput: { min: 0, step: 1 } }}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <SlaDateTimeField
                label="Effective from"
                name="effectiveFrom"
                value={values.effectiveFrom}
                onChange={(iso) => setFieldValue("effectiveFrom", iso ?? "")}
                error={Boolean(errors.effectiveFrom)}
                helperText={errors.effectiveFrom}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <SlaDateTimeField
                label="Effective to"
                name="effectiveTo"
                value={values.effectiveTo}
                onChange={(iso) => setFieldValue("effectiveTo", iso)}
                error={Boolean(errors.effectiveTo)}
                helperText={errors.effectiveTo || "Leave empty for no end date."}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 8 }}>
              <FormControlLabel
                control={
                  <Switch
                    checked={values.isActive}
                    onChange={(event) =>
                      setFieldValue("isActive", event.target.checked)
                    }
                  />
                }
                label={values.isActive ? "Policy active" : "Policy inactive"}
              />
            </Grid>
          </Grid>
        </Stack>
      </Paper>
    </Stack>
  );
}

/**
 * Create/edit form for an SLA policy and its duration rules.
 *
 * Effective dates are ISO strings in `initialValues` and in the submitted
 * values.
 */
export default function SlaPolicyForm({
  initialValues,
  onSubmit,
  submitting = false,
  submitLabel = "Save policy",
}) {
  const initial = useMemo(
    () => ({
      code: "",
      name: "",
      description: "",
      triggerFieldKey: "dependency_category",
      triggerValueKey: "",
      durationFieldKey: "severity",
      calendarId: "",
      priority: 100,
      effectiveFrom: currentMinuteIso(),
      effectiveTo: null,
      isActive: true,
      rules: [],
      ...initialValues,
    }),
    [initialValues],
  );

  const calendars = usePolicyCalendars(initialValues?.calendarId);

  return (
    <Formik
      enableReinitialize
      initialValues={initial}
      validationSchema={schema}
      onSubmit={(values, helpers) =>
        onSubmit(
          {
            ...values,
            priority: Number(values.priority),
            effectiveTo: values.effectiveTo || null,
          },
          helpers,
        )
      }
    >
      {(formik) => (
        <Box component="form" onSubmit={formik.handleSubmit} noValidate>
          <Stack spacing={2}>
            {formik.status ? (
              <Typography role="alert" color="error">
                {formik.status}
              </Typography>
            ) : null}
            <PolicyFormBody
              formik={formik}
              calendars={calendars}
              initialDurationFieldKey={
                initialValues ? initial.durationFieldKey : null
              }
            />
            <Divider />
            <Stack direction="row" justifyContent="flex-end">
              <Button
                type="submit"
                variant="contained"
                startIcon={<SaveOutlinedIcon />}
                disabled={submitting || formik.isSubmitting}
              >
                {submitLabel}
              </Button>
            </Stack>
          </Stack>
        </Box>
      )}
    </Formik>
  );
}
