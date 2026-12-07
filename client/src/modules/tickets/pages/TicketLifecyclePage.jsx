// Original
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Skeleton,
  Stack,
  Tab,
  Tabs,
  Tooltip,
} from "@mui/material";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import CommentOutlinedIcon from "@mui/icons-material/CommentOutlined";
import AttachFileOutlinedIcon from "@mui/icons-material/AttachFileOutlined";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import EditNoteOutlinedIcon from "@mui/icons-material/EditNoteOutlined";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import RestartAltOutlinedIcon from "@mui/icons-material/RestartAltOutlined";
import { Link, useNavigate, useParams } from "react-router";

import CompactPageToolbar from "../../../components/page/CompactPageToolbar";
import CanAccess from "../../../components/rbac/CanAccess";
import TicketForm from "../components/TicketForm";
import TicketOverview from "../components/TicketOverview";
import TicketComments from "../components/TicketComments";
import TicketCommentComposer from "../components/TicketCommentComposer";
import TicketAttachmentList from "../components/TicketAttachmentList";
import TicketLifecycleTimeline from "../components/TicketLifecycleTimeline";
import { ticketService } from "../services/ticket.service";
import { useAuth } from "../../../context/useAuth";
import { getOptionSource } from "../utils/ticketForm.utils";
import {
  TICKET_FIELD_CONFIG,
  TICKET_MODULE_CONFIG,
  TICKET_FIELD_MAP,
} from "../../../config/ticket.config";
import { PERMISSIONS } from "../../../config/permission.config";
import TicketSlaCard from "../../sla/components/TicketSlaCard";
import TicketDetailsWorkspace from "../components/TicketDetailsWorkspace";
import TicketQuickUpdate from "../components/TicketQuickUpdate";
import TicketCreateDialog from "../components/TicketCreateDialog";
import { useTicketDetailsLayout } from "../hooks/useTicketDetailsLayout";
import { useNotification } from "../../../components/feedback";
import { getTicketErrorMessage } from "../utils/ticketError.utils";

const DETAIL_FIELDS = TICKET_FIELD_CONFIG.filter(
  (field) => field.form?.detail,
).map((field) => field.key);

const COMMENT_CONFIG = Object.freeze({
  permission: TICKET_MODULE_CONFIG.permissions.comment,
  title: "Add Comment",
  placeholder: "Write an internal update or note...",
  submitLabel: "Add Comment",
  successMessage: "Comment added successfully.",
});

function toFormDate(value) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toISOString().slice(0, 10);
}

function buildUpdateValues(ticket) {
  return TICKET_FIELD_CONFIG.filter((field) => field.form?.update).reduce(
    (values, field) => {
      let value = ticket[field.key] ?? "";

      if (field.key === "expected_resolution_date") {
        value = toFormDate(value);
      }

      values[field.key] = value;

      return values;
    },
    {},
  );
}

function getTicketStatusHeaderSx(ticket) {
  const status = String(ticket?.statusName ?? ticket?.status ?? "")
    .trim()
    .toLowerCase()
    .replace(/[ -]+/g, "_");

  const textStyles = (color) => ({
    color,
    "& .MuiTypography-root": { color },
    "& .MuiIconButton-root": { color },
    "& .MuiButton-root": { color },
  });

  if (["closed", "resolved", "completed", "complete"].includes(status)) {
    return {
      bgcolor: "success.light",
      borderColor: "success.main",
      ...textStyles("success.contrastText"),
    };
  }

  if (["cancelled", "canceled", "rejected", "invalid"].includes(status)) {
    return {
      bgcolor: "error.light",
      borderColor: "error.main",
      ...textStyles("error.dark"),
    };
  }

  if (
    [
      "wait_for_response",
      "waiting_for_response",
      "on_hold",
      "pending",
    ].includes(status)
  ) {
    return {
      bgcolor: "warning.light",
      borderColor: "warning.main",
      ...textStyles("secondary.contrastText"),
    };
  }

  if (["in_progress", "inprogress", "assigned"].includes(status)) {
    return {
      bgcolor: "info.light",
      borderColor: "info.main",
      ...textStyles("secondary.contrastText"),
    };
  }

  if (["open", "reopened"].includes(status)) {
    return {
      bgcolor: "secondary.light",
      borderColor: "secondary.main",
      ...textStyles("secondary.contrastText"),
    };
  }

  return {
    bgcolor: "background.paper",
  };
}

const QUICK_UPDATE_KEYS = [
  "status",
  "assigned_to",
  "severity",
  "dependency_category",
];

async function fetchTicketSnapshot(ticketId) {
  const [ticketResult, commentsResult, lifecycleResult, attachmentsResult] =
    await Promise.all([
      ticketService.getTicket(ticketId),
      ticketService.listComments(ticketId),
      ticketService.listLifecycle(ticketId),
      ticketService.listAttachments(ticketId),
    ]);

  if (!ticketResult) {
    return null;
  }

  return {
    ...ticketResult,
    comments: Array.isArray(commentsResult) ? commentsResult : [],
    lifecycle: Array.isArray(lifecycleResult) ? lifecycleResult : [],
    attachments: Array.isArray(attachmentsResult) ? attachmentsResult : [],
  };
}

export default function TicketLifecyclePage() {
  const { ticketId } = useParams();
  const { user, hasPermission } = useAuth();
  const canReadSla = hasPermission(PERMISSIONS.SLA_READ);
  const canUpdateTicket = hasPermission(
    TICKET_MODULE_CONFIG.permissions.update,
  );
  const navigate = useNavigate();
  const { success: notifySuccess, error: notifyError } = useNotification();
  const { layout, setPanelMode, resetLayout } = useTicketDetailsLayout();

  const [ticket, setTicket] = useState(null);
  const [comments, setComments] = useState([]);
  const [lifecycle, setLifecycle] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [lifecycleLoading, setLifecycleLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("activity");
  const [error, setError] = useState("");

  const [pendingQuickState, setPendingQuickState] = useState({
    ticket: null,
    values: {},
  });

  const pendingQuickValues = useMemo(() => {
    if (!ticket) return {};

    if (pendingQuickState.ticket === ticket) {
      return pendingQuickState.values;
    }

    return Object.fromEntries(
      QUICK_UPDATE_KEYS.map((key) => [key, ticket[key] ?? ""]),
    );
  }, [ticket, pendingQuickState]);

  const [quickOptions, setQuickOptions] = useState({});
  const [quickOptionsLoading, setQuickOptionsLoading] = useState({
    status: true,
    assigned_to: true,
    severity: true,
    dependency_category: true,
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  const refreshTicket = useCallback(
    async ({ showRefreshing = true } = {}) => {
      if (showRefreshing) {
        setRefreshing(true);
      }

      setCommentsLoading(true);
      setLifecycleLoading(true);
      setError("");

      try {
        const completeTicket = await fetchTicketSnapshot(ticketId);

        if (!completeTicket) {
          setTicket(null);
          setComments([]);
          setLifecycle([]);
          setError(TICKET_MODULE_CONFIG.labels.notFound);

          return null;
        }

        setTicket(completeTicket);
        setComments(completeTicket.comments);
        setLifecycle(completeTicket.lifecycle);

        return completeTicket;
      } catch (requestError) {
        setError(
          requestError?.response?.data?.message ??
            requestError?.message ??
            "Unable to load ticket.",
        );

        throw requestError;
      } finally {
        setCommentsLoading(false);
        setLifecycleLoading(false);

        if (showRefreshing) {
          setRefreshing(false);
        }
      }
    },
    [ticketId],
  );
  const loadComments = useCallback(async () => {
    setCommentsLoading(true);

    try {
      const result = await ticketService.listComments(ticketId);

      const normalizedComments = Array.isArray(result) ? result : [];

      setComments(normalizedComments);

      setTicket((currentTicket) => {
        if (!currentTicket) {
          return currentTicket;
        }

        return {
          ...currentTicket,
          comments: normalizedComments,
        };
      });

      return normalizedComments;
    } catch (requestError) {
      setError(
        requestError?.response?.data?.message ??
          requestError?.message ??
          "Unable to load ticket comments.",
      );

      return [];
    } finally {
      setCommentsLoading(false);
    }
  }, [ticketId]);

  const loadLifecycle = useCallback(async () => {
    setLifecycleLoading(true);

    try {
      const result = await ticketService.listLifecycle(ticketId);

      const normalizedLifecycle = Array.isArray(result) ? result : [];

      setLifecycle(normalizedLifecycle);

      setTicket((currentTicket) => {
        if (!currentTicket) {
          return currentTicket;
        }

        return {
          ...currentTicket,
          lifecycle: normalizedLifecycle,
        };
      });

      return normalizedLifecycle;
    } catch (requestError) {
      setError(
        requestError?.response?.data?.message ??
          requestError?.message ??
          "Unable to load ticket activity.",
      );

      return [];
    } finally {
      setLifecycleLoading(false);
    }
  }, [ticketId]);

  const loadAll = useCallback(async () => {
    try {
      await refreshTicket();
    } catch {
      // refreshTicket already updates the page error state.
    }
  }, [refreshTicket]);

  useEffect(() => {
    // The Quick Update panel is hidden without update permission, so skip
    // fetching its option lists.
    if (!canUpdateTicket) return undefined;

    let active = true;

    async function loadQuickUpdateOptions() {
      const fields = QUICK_UPDATE_KEYS.map(
        (key) => TICKET_FIELD_MAP[key],
      ).filter(Boolean);

      setQuickOptionsLoading(
        Object.fromEntries(fields.map((field) => [field.key, true])),
      );

      const results = await Promise.all(
        fields.map(async (field) => {
          try {
            const result = await getOptionSource(field, user);

            return [field.key, Array.isArray(result) ? result : []];
          } catch {
            return [field.key, []];
          }
        }),
      );

      if (!active) return;

      setQuickOptions(Object.fromEntries(results));
      setQuickOptionsLoading(
        Object.fromEntries(fields.map((field) => [field.key, false])),
      );
    }

    loadQuickUpdateOptions();

    return () => {
      active = false;
    };
  }, [user, canUpdateTicket]);

  useEffect(() => {
    let active = true;

    const loadInitialTicket = async () => {
      try {
        const completeTicket = await fetchTicketSnapshot(ticketId);

        if (!active) return;

        if (!completeTicket) {
          setTicket(null);
          setComments([]);
          setLifecycle([]);
          setError(TICKET_MODULE_CONFIG.labels.notFound);
          return;
        }

        setTicket(completeTicket);
        setComments(completeTicket.comments);
        setLifecycle(completeTicket.lifecycle);
      } catch (requestError) {
        if (!active) return;

        setError(
          requestError?.response?.data?.message ??
            requestError?.message ??
            "Unable to load ticket.",
        );
      } finally {
        if (active) {
          setLoading(false);
          setCommentsLoading(false);
          setLifecycleLoading(false);
        }
      }
    };

    void loadInitialTicket();

    return () => {
      active = false;
    };
  }, [ticketId]);

  const updateValues = useMemo(
    () => (ticket ? buildUpdateValues(ticket) : {}),
    [ticket],
  );

  const handleUpdate = async (values) => {
    setSaving(true);

    try {
      try {
        await ticketService.updateTicket(ticketId, values);
      } catch (requestError) {
        notifyError(
          getTicketErrorMessage(requestError, "Unable to update ticket."),
        );
        return;
      }

      setEditOpen(false);
      notifySuccess("Ticket updated successfully.");

      try {
        await refreshTicket({ showRefreshing: false });
      } catch {
        // refreshTicket already updates the page-level error state.
      }
    } finally {
      setSaving(false);
    }
  };

  const handleQuickValueChange = (key, value) => {
    if (!ticket) return;

    setPendingQuickState((current) => {
      const currentValues =
        current.ticket === ticket
          ? current.values
          : Object.fromEntries(
              QUICK_UPDATE_KEYS.map((field) => [field, ticket[field] ?? ""]),
            );

      return {
        ticket,
        values: {
          ...currentValues,
          [key]: value,
        },
      };
    });
  };

  const handleQuickUpdateReset = () => {
    if (!ticket) return;

    setPendingQuickState({
      ticket,
      values: Object.fromEntries(
        QUICK_UPDATE_KEYS.map((key) => [key, ticket[key] ?? ""]),
      ),
    });
  };

  const handleQuickUpdateSave = async () => {
    if (!ticket || saving) return;

    const changedValues = Object.fromEntries(
      QUICK_UPDATE_KEYS.filter((key) => {
        const currentValue = ticket[key] ?? "";
        const pendingValue = pendingQuickValues[key] ?? "";

        return String(currentValue) !== String(pendingValue);
      }).map((key) => [
        key,
        pendingQuickValues[key] === "" ? null : pendingQuickValues[key],
      ]),
    );

    if (Object.keys(changedValues).length === 0) return;

    setSaving(true);

    try {
      try {
        await ticketService.updateTicket(ticketId, changedValues);
      } catch (requestError) {
        notifyError(
          getTicketErrorMessage(requestError, "Unable to update ticket."),
        );
        return;
      }

      notifySuccess("Ticket updated successfully.");

      try {
        await refreshTicket({ showRefreshing: false });
      } catch {
        // refreshTicket already updates the page-level error state.
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTicket = async (values) => {
    setCreateSubmitting(true);

    try {
      let createdTicket;

      try {
        createdTicket = await ticketService.createTicket(values);

        if (!createdTicket?.id) {
          throw new Error(
            "The ticket was created, but its identifier was not returned.",
          );
        }
      } catch (requestError) {
        notifyError(
          getTicketErrorMessage(requestError, "Unable to create ticket."),
        );
        return;
      }

      setCreateOpen(false);
      notifySuccess("Ticket created successfully.");

      navigate(`/tickets/${createdTicket.id}`);
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleComment = async (comment) => {
    try {
      await ticketService.addComment(ticketId, comment);
    } catch (requestError) {
      notifyError(
        getTicketErrorMessage(requestError, "Unable to add comment."),
      );

      return false;
    }

    notifySuccess(COMMENT_CONFIG.successMessage);

    await Promise.all([loadComments(), loadLifecycle()]);

    return true;
  };

  const handleUpdateComment = async (commentId, comment) => {
    try {
      await ticketService.updateComment(ticketId, commentId, comment);
    } catch (requestError) {
      notifyError(
        getTicketErrorMessage(requestError, "Unable to update comment."),
      );

      return false;
    }

    notifySuccess("Comment updated successfully.");

    await Promise.all([loadComments(), loadLifecycle()]);

    return true;
  };

  if (loading) {
    return (
      <Stack spacing={2}>
        <Skeleton variant="rounded" height={64} />
        <Skeleton variant="rounded" height={120} />
        <Skeleton variant="rounded" height={500} />
      </Stack>
    );
  }

  return (
    <Stack
      spacing={2}
      className="ticket-details-page"
      sx={{ minWidth: 0, pb: 1 }}
    >
      <CompactPageToolbar
        title={ticket.ticketNumber ?? ticket.reference ?? "Ticket details"}
        // description={ticket.subject ?? ""}
        backAction={{ component: Link, to: "/tickets" }}
        backLabel="Back"
        backTooltip="Back to Tickets"
        refreshAction={{
          onClick: () => loadAll(false),
          disabled: refreshing,
          "aria-label": "Refresh ticket",
        }}
        sx={getTicketStatusHeaderSx(ticket)}
        actions={
          <Stack direction="row" spacing={0.5} alignItems="center">
            <CanAccess permission={TICKET_MODULE_CONFIG.permissions.update}>
              <Tooltip title="Edit ticket" arrow>
                <span>
                  <IconButton
                    size="small"
                    aria-label="Edit ticket"
                    onClick={() => setEditOpen(true)}
                    disabled={saving}
                  >
                    <EditOutlinedIcon />
                  </IconButton>
                </span>
              </Tooltip>
            </CanAccess>

            <CanAccess permission={TICKET_MODULE_CONFIG.permissions.create}>
              <Tooltip title="Duplicate ticket" arrow>
                <span>
                  <IconButton
                    size="small"
                    aria-label="Duplicate ticket"
                    onClick={() =>
                      navigate(
                        "/tickets/create?duplicateFrom=" +
                          encodeURIComponent(ticket.id),
                      )
                    }
                    disabled={!ticket?.id}
                  >
                    <ContentCopyOutlinedIcon />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title="Create new ticket" arrow>
                <IconButton
                  size="small"
                  aria-label="Create new ticket"
                  onClick={() => {
                    setCreateOpen(true);
                  }}
                >
                  <AddOutlinedIcon />
                </IconButton>
              </Tooltip>
            </CanAccess>

            <Tooltip title="Reset workspace layout" arrow>
              <IconButton
                size="small"
                aria-label="Reset workspace layout"
                onClick={resetLayout}
              >
                <RestartAltOutlinedIcon />
              </IconButton>
            </Tooltip>
          </Stack>
        }
      />

      {canReadSla ? (
        <TicketSlaCard
          ticketId={ticketId}
          refreshKey={ticket?.updatedAt ?? null}
        />
      ) : null}

      {error ? <Alert severity="error">{error}</Alert> : null}

      <TicketDetailsWorkspace
        layout={layout}
        onPanelModeChange={setPanelMode}
        panels={[
          {
            id: "ticket-details",
            title: "Ticket Details",
            icon: <DescriptionOutlinedIcon />,
            mode: layout.panels["ticket-details"],
            content: (
              <Box
                sx={{
                  minWidth: 0,
                  minHeight: 0,
                  overflow: "auto",
                  p: 1,
                }}
              >
                <TicketOverview
                  ticket={ticket}
                  fields={TICKET_FIELD_CONFIG}
                  fieldNames={DETAIL_FIELDS}
                  title="Ticket Information"
                  fallback={TICKET_MODULE_CONFIG.labels.notAvailable}
                  enforcePermissions={true}
                />
              </Box>
            ),
          },
          {
            id: "ticket-lifecycle",
            title: "Ticket Lifecycle",
            icon: <HistoryOutlinedIcon />,
            mode: layout.panels["ticket-lifecycle"],
            content: (
              <Box
                sx={{
                  display: "flex",
                  flex: "1 1 0%",
                  flexDirection: "column",
                  minWidth: 0,
                  minHeight: 0,
                  overflow: "hidden",
                }}
              >
                <Tabs
                  value={activeTab}
                  onChange={(_, value) => setActiveTab(value)}
                  variant="scrollable"
                  scrollButtons="auto"
                  aria-label="Ticket lifecycle sections"
                >
                  <Tab
                    value="activity"
                    icon={<HistoryOutlinedIcon />}
                    iconPosition="start"
                    label="Activity"
                  />
                  <Tab
                    value="comments"
                    icon={<CommentOutlinedIcon />}
                    iconPosition="start"
                    label="Comments"
                  />
                  <Tab
                    value="attachments"
                    icon={<AttachFileOutlinedIcon />}
                    iconPosition="start"
                    label="Files"
                  />
                </Tabs>
                <Divider />
                <Box
                  sx={{
                    display: "flex",
                    flex: "1 1 0%",
                    flexDirection: "column",
                    minWidth: 0,
                    minHeight: 0,
                    overflow: "auto",
                    "& > .MuiBox-root": {
                      flex: "1 1 auto",
                      minHeight: 0,
                    },
                  }}
                >
                  {activeTab === "activity" ? (
                    <Box
                      sx={{
                        minWidth: 0,
                        minHeight: 0,
                        overflow: "auto",
                        p: 1,
                      }}
                    >
                      <TicketLifecycleTimeline
                        events={lifecycle}
                        fields={TICKET_FIELD_CONFIG}
                        emptyMessage="No activity recorded yet."
                        fallback={TICKET_MODULE_CONFIG.labels.notAvailable}
                        loading={lifecycleLoading}
                      />
                    </Box>
                  ) : null}
                  {activeTab === "comments" ? (
                    <Box
                      sx={{
                        minWidth: 0,
                        minHeight: 0,
                        overflow: "auto",
                        p: 1,
                      }}
                    >
                      <Stack spacing={1}>
                        <TicketComments
                          comments={comments}
                          loading={commentsLoading}
                          currentUserId={user?.id}
                          onUpdateComment={handleUpdateComment}
                        />
                        <TicketCommentComposer
                          config={COMMENT_CONFIG}
                          onSubmit={handleComment}
                        />
                      </Stack>
                    </Box>
                  ) : null}
                  {activeTab === "attachments" ? (
                    <Box
                      sx={{
                        minWidth: 0,
                        minHeight: 0,
                        overflow: "auto",
                        p: 1,
                      }}
                    >
                      <TicketAttachmentList
                        ticketId={ticket.id}
                        onLifecycleChange={loadLifecycle}
                      />
                    </Box>
                  ) : null}
                </Box>
              </Box>
            ),
          },
          ...(canUpdateTicket
            ? [
                {
                  id: "ticket-quick-update",
                  title: "Quick Update",
                  icon: <EditNoteOutlinedIcon />,
                  mode: layout.panels["ticket-quick-update"],
                  content: (
                    <TicketQuickUpdate
                      currentValues={ticket}
                      pendingValues={pendingQuickValues}
                      options={quickOptions}
                      optionsLoading={quickOptionsLoading}
                      saving={saving}
                      onValueChange={handleQuickValueChange}
                      onSave={handleQuickUpdateSave}
                      onReset={handleQuickUpdateReset}
                    />
                  ),
                },
              ]
            : []),
        ]}
      />

      <Dialog
        open={editOpen}
        onClose={() => {
          if (!saving) setEditOpen(false);
        }}
        fullWidth
        maxWidth="lg"
      >
        <DialogTitle>Edit Ticket</DialogTitle>
        <DialogContent dividers>
          <TicketForm
            mode="update"
            initialValues={updateValues}
            onSubmit={handleUpdate}
            submitting={saving}
            submitLabel="Save Changes"
            onCancel={() => {
              if (!saving) setEditOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>

      <TicketCreateDialog
        open={createOpen}
        onClose={() => {
          if (!createSubmitting) setCreateOpen(false);
        }}
        onSubmit={handleCreateTicket}
        submitting={createSubmitting}
      />
    </Stack>
  );
}
