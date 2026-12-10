/**
 * "WAIT_FOR_RESPONSE" -> "Wait For Response", "count" -> "Count".
 * Title case matches the names the lookup tables store (e.g. "In Progress"),
 * so a label derived from a code reads the same as one read from the database.
 */
export const humanizeCode = (code) =>
  String(code)
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

export default Object.freeze({ humanizeCode });
