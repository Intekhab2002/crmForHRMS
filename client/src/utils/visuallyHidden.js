/**
 * Hides content visually while keeping it available to screen readers.
 * Use for text that adds context only assistive technology needs
 * (e.g. "Select all" -> "Select all Reports permissions").
 */
export const visuallyHidden = Object.freeze({
  border: 0,
  clip: "rect(0 0 0 0)",
  height: "1px",
  margin: "-1px",
  overflow: "hidden",
  padding: 0,
  position: "absolute",
  whiteSpace: "nowrap",
  width: "1px",
});

export default visuallyHidden;
