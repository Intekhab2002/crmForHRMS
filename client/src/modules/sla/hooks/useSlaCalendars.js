import slaApi from "../services/sla.api";
import { usePaginatedResource } from "./useServerList";

export function useSlaCalendars(params = {}) {
  return usePaginatedResource(slaApi.listCalendars, params);
}

export default useSlaCalendars;
