import { ROLE_ROUTES } from "../roles.config";

/**
 * Remembers where the roles list was (page, page size, search) so screens
 * nested under /roles can return to exactly that view, even after a reload.
 * Only the query string is stored; it holds no sensitive data.
 */
const STORAGE_KEY = "crm_hrms.roles.list_search";

function readStorage() {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function rememberRoleListSearch(search) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, search || "");
  } catch {
    // Storage unavailable (private mode, quota): fall back to the plain list.
  }
}

/** Location of the roles list as the user last left it. */
export function roleListLocation() {
  const search = readStorage();
  return {
    pathname: ROLE_ROUTES.list,
    search: search.startsWith("?") ? search : "",
  };
}

export default Object.freeze({ rememberRoleListSearch, roleListLocation });
