import { Stack, Typography } from "@mui/material";
import { useLocation, useNavigate } from "react-router";
import { useAuth } from "../../../context/useAuth";
import { AUTH_CONFIG } from "../../../config/auth.config";
import { getApiErrorMessage } from "../../../services/api/apiError";
import LoginForm from "../components/LoginForm";

export default function LoginPage() {
  const { login, isAuthenticating } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleSubmit = async (values, helpers) => {
    helpers.setStatus(null);

    try {
      await login(values);
      const destination =
        location.state?.from?.pathname || AUTH_CONFIG.defaultAuthenticatedPath;
      navigate(destination, { replace: true });
    } catch (error) {
      // Server messages (wrong credentials, locked account, too many
      // attempts) are shown as-is; connectivity problems are reported as such
      // instead of being presented as a credentials problem.
      helpers.setStatus(
        getApiErrorMessage(error, "Unable to sign in. Please try again."),
      );
    }
  };

  return (
    <Stack spacing={3}>
      <Stack spacing={0.5}>
        <Typography variant="h5" component="h2" fontWeight={800}>Sign in</Typography>
        <Typography color="text.secondary">Use your CRM credentials to continue.</Typography>
      </Stack>
      <LoginForm onSubmit={handleSubmit} loading={isAuthenticating} />
    </Stack>
  );
}
