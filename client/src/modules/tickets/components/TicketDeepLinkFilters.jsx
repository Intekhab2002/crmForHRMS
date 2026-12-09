import { useMemo } from "react";
import { Alert, Button, Chip, Stack } from "@mui/material";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import { useLocation, useNavigate } from "react-router";

import { useAuth } from "../../../context/useAuth";
import { TICKET_DEEP_LINK_FILTERS } from "../utils/ticketListQuery";

const ASSIGNMENT_LABELS = Object.freeze({ ASSIGNED: "Assigned", UNASSIGNED: "Unassigned" });

const humanizeCode = (code) =>
  String(code)
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const formatTimestamp = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

function describeValues(filter, values, currentUserId) {
  switch (filter.format) {
    case "code":
      return values.map(humanizeCode).join(", ");
    case "assignment":
      return ASSIGNMENT_LABELS[values[0]] ?? values[0];
    case "user":
      return values.length === 1 && values[0] === currentUserId ? "Me" : `${values.length} user(s)`;
    default:
      return `${values.length} selected`;
  }
}

/** One chip per deep-link filter (a created window is one chip). */
function buildChips(filters, currentUserId) {
  const chips = [];
  const groups = new Map();

  for (const filter of TICKET_DEEP_LINK_FILTERS) {
    const value = filters[filter.key];
    if (value === undefined) continue;

    if (filter.group) {
      const group = groups.get(filter.group) ?? { label: filter.label, keys: [], parts: {} };
      group.keys.push(filter.key);
      group.parts[filter.key] = formatTimestamp(value);
      groups.set(filter.group, group);
      continue;
    }

    const values = [value].flat();
    chips.push({
      id: filter.key,
      keys: [filter.key],
      label: filter.format === "assignment"
        ? describeValues(filter, values, currentUserId)
        : `${filter.label}: ${describeValues(filter, values, currentUserId)}`,
    });
  }

  for (const [id, group] of groups) {
    const { createdAfter: from, createdBefore: to } = group.parts;
    const range = from && to ? `${from} – ${to}` : from ? `from ${from}` : `before ${to}`;
    chips.push({ id, keys: group.keys, label: `${group.label}: ${range}` });
  }

  return chips;
}

/**
 * Shows how the list was reached (a dashboard drill-down) and the filters that
 * only links can set, each removable. Filters edited in the filter dialog are
 * summarized by the toolbar badge instead.
 */
export default function TicketDeepLinkFilters({ filters, context, onRemove }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const chips = useMemo(() => buildChips(filters, user?.id), [filters, user?.id]);
  const canGoBack = location.key !== "default";

  if (!context && chips.length === 0) return null;

  return (
    <Stack spacing={1}>
      {context ? (
        <Alert
          severity="info"
          variant="outlined"
          icon={<InsightsOutlinedIcon fontSize="small" />}
          action={
            canGoBack ? (
              <Button color="inherit" size="small" onClick={() => navigate(-1)}>
                Back
              </Button>
            ) : null
          }
        >
          Showing tickets for <strong>{context}</strong>
        </Alert>
      ) : null}

      {chips.length > 0 ? (
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          {chips.map((chip) => (
            <Chip
              key={chip.id}
              label={chip.label}
              size="small"
              variant="outlined"
              color="primary"
              onDelete={() => onRemove(chip.keys)}
            />
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}
