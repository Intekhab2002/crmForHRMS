import { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Chip,
  Divider,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import PauseOutlinedIcon from "@mui/icons-material/PauseOutlined";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import { useNavigate, useParams } from "react-router";
import CanAccess from "../../../components/rbac/CanAccess";
import PageHeader from "../../../components/page/PageHeader";
import SlaPolicyForm from "../components/SlaPolicyForm";
import SlaTestDrawer from "../components/SlaTestDrawer";
import slaApi from "../services/sla.api";
import { useAsyncResource } from "../hooks/useAsyncResource";
import { SLA_PERMISSIONS, SLA_ROUTES } from "../config/sla.config";
import { formatDurationMinutes } from "../utils/slaFormatters";
import { getSlaErrorMessage } from "../utils/slaErrors";
import { useNotification } from "../../../components/feedback";

function toFormRule(rule) {
  return {
    id: rule.id,
    fieldValueKey: rule.field_value_key,
    resolutionMinutes: rule.resolution_minutes,
    isEnabled: rule.is_enabled,
  };
}

async function loadPolicy(policyId) {
  const [policy, rules] = await Promise.all([
    slaApi.getPolicy(policyId),
    slaApi.listRules(policyId),
  ]);

  return { policy, rules: (rules ?? []).map(toFormRule) };
}

function PolicyRulesList({ rules }) {
  if (!rules.length) {
    return (
      <Typography color="text.secondary">
        No resolution rules have been configured.
      </Typography>
    );
  }

  return rules.map((rule) => (
    <Stack
      key={rule.id}
      direction="row"
      justifyContent="space-between"
      alignItems="center"
      sx={{
        p: 1.5,
        border: 1,
        borderColor: "divider",
        borderRadius: 1.5,
        opacity: rule.isEnabled ? 1 : 0.6,
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography>{rule.fieldValueKey}</Typography>
        {!rule.isEnabled ? <Chip size="small" label="Disabled" /> : null}
      </Stack>
      <Typography fontWeight={700}>
        {rule.resolutionMinutes
          ? formatDurationMinutes(rule.resolutionMinutes)
          : "Not tracked"}
      </Typography>
    </Stack>
  ));
}

export default function SlaPolicyDetailPage() {
  const { policyId } = useParams();
  const navigate = useNavigate();
  const { success, error: notifyError } = useNotification();
  const [testOpen, setTestOpen] = useState(false);
  const [tab, setTab] = useState(0);

  const { data, loading, error, reload } = useAsyncResource(
    () => loadPolicy(policyId),
    policyId ?? null,
    { enabled: Boolean(policyId) },
  );

  const policy = data?.policy ?? null;
  const rules = data?.rules;

  const initialValues = useMemo(
    () =>
      policy
        ? {
            code: policy.code,
            name: policy.name,
            description: policy.description ?? "",
            triggerFieldKey: policy.trigger_field_key,
            triggerValueKey: policy.trigger_value_key,
            durationFieldKey: policy.duration_field_key,
            calendarId: policy.calendar_id,
            priority: policy.priority,
            effectiveFrom: policy.effective_from ?? "",
            effectiveTo: policy.effective_to ?? null,
            isActive: policy.is_active,
            rules: rules ?? [],
          }
        : undefined,
    [policy, rules],
  );

  const save = async (values) => {
    try {
      await slaApi.updatePolicyConfiguration(policyId, {
        code: values.code,
        name: values.name,
        description: values.description || null,
        triggerFieldKey: values.triggerFieldKey,
        triggerValueKey: values.triggerValueKey,
        durationFieldKey: values.durationFieldKey,
        calendarId: values.calendarId,
        priority: values.priority,
        effectiveFrom: values.effectiveFrom,
        effectiveTo: values.effectiveTo,
        isActive: values.isActive,
        rules: (values.rules ?? []).map((rule) => ({
          ...(rule.id ? { id: rule.id } : {}),
          fieldValueKey: rule.fieldValueKey,
          resolutionMinutes: rule.resolutionMinutes,
          isEnabled: rule.isEnabled,
        })),
      });

      success("SLA policy updated successfully.");
      reload();
    } catch (requestError) {
      notifyError(getSlaErrorMessage(requestError, "Unable to update SLA policy."));
    }
  };

  const toggleActive = async () => {
    try {
      if (policy.is_active) {
        await slaApi.deactivatePolicy(policyId);
        success("SLA policy deactivated successfully.");
      } else {
        await slaApi.activatePolicy(policyId);
        success("SLA policy activated successfully.");
      }

      reload();
    } catch (requestError) {
      notifyError(
        getSlaErrorMessage(requestError, "Unable to change SLA policy status."),
      );
    }
  };

  if (!policy) {
    return loading ? (
      <Typography>Loading SLA policy…</Typography>
    ) : (
      <Alert severity="error">
        {getSlaErrorMessage(error, "SLA policy not found.")}
      </Alert>
    );
  }

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title={policy.name}
        description={`${policy.code} · ${policy.is_active ? "Active" : "Inactive"}`}
        actions={
          <Stack direction="row" spacing={1}>
            <Button
              variant="outlined"
              startIcon={<ArrowBackOutlinedIcon />}
              onClick={() => navigate(SLA_ROUTES.policies)}
            >
              Back
            </Button>
            <CanAccess permission={SLA_PERMISSIONS.read}>
              <Button
                variant="outlined"
                startIcon={<ScienceOutlinedIcon />}
                onClick={() => setTestOpen(true)}
              >
                Test SLA
              </Button>
            </CanAccess>
            <CanAccess permission={SLA_PERMISSIONS.activate}>
              <Button
                variant="contained"
                startIcon={
                  policy.is_active ? <PauseOutlinedIcon /> : <PlayArrowOutlinedIcon />
                }
                onClick={toggleActive}
              >
                {policy.is_active ? "Deactivate" : "Activate"}
              </Button>
            </CanAccess>
          </Stack>
        }
      />
      {error ? (
        <Alert severity="warning">
          {getSlaErrorMessage(error, "Unable to refresh the SLA policy.")}
        </Alert>
      ) : null}
      <Paper variant="outlined">
        <Tabs
          value={tab}
          onChange={(_, value) => setTab(value)}
          aria-label="SLA policy sections"
        >
          <Tab label="Configuration" />
          <Tab label="Resolution rules" />
          <Tab label="Calendar" />
        </Tabs>
        <Divider />
        {tab === 0 ? (
          <Stack sx={{ p: 2.5 }}>
            <SlaPolicyForm
              initialValues={initialValues}
              onSubmit={save}
              submitLabel="Save policy"
            />
          </Stack>
        ) : null}
        {tab === 1 ? (
          <Stack spacing={1} sx={{ p: 2.5 }}>
            <PolicyRulesList rules={rules ?? []} />
          </Stack>
        ) : null}
        {tab === 2 ? (
          <Stack spacing={1} sx={{ p: 2.5 }}>
            <Typography variant="subtitle1" fontWeight={700}>
              {policy.calendar_name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {policy.calendar_timezone} · {policy.business_hours_per_day}{" "}
              hours/day · {policy.workday_start_time}–{policy.workday_end_time}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Saturday: {policy.include_saturday ? "included" : "excluded"} ·
              Sunday: {policy.include_sunday ? "included" : "excluded"}
            </Typography>
          </Stack>
        ) : null}
      </Paper>
      <SlaTestDrawer
        open={testOpen}
        onClose={() => setTestOpen(false)}
        calendarId={policy.calendar_id}
      />
    </Stack>
  );
}
