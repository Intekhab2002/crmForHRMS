/**
 * Returns the user-facing message of an API/axios error.
 */
export function getSlaErrorMessage(error, fallback = "Something went wrong.") {
  return error?.response?.data?.message ?? error?.message ?? fallback;
}

/**
 * Returns field/row validation errors sent by the API. The server places them
 * in `errors`; `data.errors` is accepted for older responses.
 */
export function getSlaValidationErrors(error) {
  const body = error?.response?.data;
  const errors = body?.errors ?? body?.data?.errors;

  return Array.isArray(errors) ? errors : [];
}
