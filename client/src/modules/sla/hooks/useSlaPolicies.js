import slaApi from "../services/sla.api";
import { usePaginatedResource } from "./useServerList";

export function useSlaPolicies(params = {}) {
  return usePaginatedResource(slaApi.listPolicies, params);
}

export default useSlaPolicies;
