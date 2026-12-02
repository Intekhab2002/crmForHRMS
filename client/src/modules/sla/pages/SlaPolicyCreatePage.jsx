import { useNavigate } from "react-router";
import { Stack } from "@mui/material";
import PageHeader from "../../../components/page/PageHeader";
import SlaPolicyForm from "../components/SlaPolicyForm";
import slaApi from "../services/sla.api";
import { SLA_ROUTES } from "../config/sla.config";
import { getSlaErrorMessage } from "../utils/slaErrors";
import { useNotification } from "../../../components/feedback";

export default function SlaPolicyCreatePage() {
  const navigate = useNavigate();
  const { success, error: notifyError } = useNotification();

  const submit = async (values) => {
    try {
      const policy = await slaApi.createPolicyConfiguration({
        ...values,
        rules: values.rules ?? [],
      });

      success("SLA policy created successfully.");

      navigate(SLA_ROUTES.policyDetail(policy.id), { replace: true });
    } catch (requestError) {
      notifyError(
        getSlaErrorMessage(requestError, "Unable to create SLA policy."),
      );
    }
  };

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Create SLA policy"
        description="Create a policy, then activate it when its trigger and resolution rules are ready."
      />
      <SlaPolicyForm onSubmit={submit} />
    </Stack>
  );
}
