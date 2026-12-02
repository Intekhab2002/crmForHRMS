import { useState } from "react";
import { Alert, Button, Grid, Typography } from "@mui/material";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import { useLocation, useNavigate, useParams } from "react-router";
import PageHeader from "../../../components/page/PageHeader";
import { useAuth } from "../../../context/useAuth";
import SlaCalendarForm from "../components/SlaCalendarForm";
import {
  EMPTY_SLA_CALENDAR,
  toSlaCalendarFormValues,
} from "../utils/slaCalendarForm";
import SlaHolidayCalendar from "../components/SlaHolidayCalendar";
import SlaHolidayDialog from "../components/SlaHolidayDialog";
import SlaHolidayList from "../components/SlaHolidayList";
import SlaHolidayExcelActions from "../components/SlaHolidayExcelActions";
import slaApi from "../services/sla.api";
import { useAsyncResource } from "../hooks/useAsyncResource";
import { SLA_PERMISSIONS, SLA_ROUTES } from "../config/sla.config";
import { moveMonth } from "../utils/slaCalendar";
import { getSlaErrorMessage } from "../utils/slaErrors";

const CLOSED_DIALOG = Object.freeze({
  open: false,
  holiday: null,
  initialDate: "",
});

function useSlaPermissions() {
  const { canAccess } = useAuth();
  const can = (permission) => canAccess({ permission });

  return {
    calendarCreate: can(SLA_PERMISSIONS.calendarCreate),
    calendarUpdate: can(SLA_PERMISSIONS.calendarUpdate),
    holidayCreate: can(SLA_PERMISSIONS.holidayCreate),
    holidayUpdate: can(SLA_PERMISSIONS.holidayUpdate),
    holidayDelete: can(SLA_PERMISSIONS.holidayDelete),
  };
}

export default function SlaCalendarDetailPage() {
  const { calendarId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const permissions = useSlaPermissions();

  const isNew = location.pathname === SLA_ROUTES.calendarCreate;
  const hasCalendar =
    !isNew && typeof calendarId === "string" && calendarId.trim().length > 0;

  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [monthIndex, setMonthIndex] = useState(today.getMonth());
  const [holidayDialog, setHolidayDialog] = useState(CLOSED_DIALOG);
  const [savingCalendar, setSavingCalendar] = useState(false);
  const [savingHoliday, setSavingHoliday] = useState(false);
  const [deletingHoliday, setDeletingHoliday] = useState(false);
  const [actionError, setActionError] = useState("");

  const calendarQuery = useAsyncResource(
    () => slaApi.getCalendar(calendarId),
    calendarId ?? null,
    { enabled: hasCalendar },
  );

  const holidaysQuery = useAsyncResource(
    () => slaApi.listHolidays(calendarId, year),
    [calendarId ?? null, year],
    { enabled: hasCalendar },
  );

  const calendar = calendarQuery.data ?? null;
  const holidays = holidaysQuery.data ?? [];
  const loadError = calendarQuery.error ?? holidaysQuery.error;

  const runAction = async (setBusy, action, fallbackMessage) => {
    setBusy(true);
    setActionError("");

    try {
      await action();
      return true;
    } catch (requestError) {
      setActionError(getSlaErrorMessage(requestError, fallbackMessage));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveCalendar = (payload) =>
    runAction(
      setSavingCalendar,
      async () => {
        if (isNew) {
          const item = await slaApi.createCalendar(payload);
          navigate(SLA_ROUTES.calendarDetail(item.id), { replace: true });
        } else {
          await slaApi.updateCalendar(calendarId, payload);
          calendarQuery.reload();
        }
      },
      "Unable to save calendar.",
    );

  const closeHolidayDialog = () => setHolidayDialog(CLOSED_DIALOG);

  const saveHoliday = async (payload) => {
    const saved = await runAction(
      setSavingHoliday,
      () =>
        holidayDialog.holiday
          ? slaApi.updateHoliday(calendarId, holidayDialog.holiday.id, payload)
          : slaApi.createHoliday(calendarId, payload),
      "Unable to save holiday.",
    );

    if (saved) {
      closeHolidayDialog();
      holidaysQuery.reload();
    }
  };

  const deleteHoliday = async (holiday) => {
    if (!holiday?.id || !window.confirm(`Remove holiday “${holiday.name}”?`)) {
      return;
    }

    const removed = await runAction(
      setDeletingHoliday,
      () => slaApi.deleteHoliday(calendarId, holiday.id),
      "Unable to remove holiday.",
    );

    if (removed) {
      closeHolidayDialog();
      holidaysQuery.reload();
    }
  };

  const handleMonthChange = (offset) => {
    const next = moveMonth(year, monthIndex, offset);

    setYear(next.year);
    setMonthIndex(next.monthIndex);
  };

  const openHolidayForDate = (dateKey) =>
    setHolidayDialog({ open: true, holiday: null, initialDate: dateKey });

  const openHolidayForEdit = (holiday) =>
    setHolidayDialog({
      open: true,
      holiday,
      initialDate: holiday.holiday_date,
    });

  const canSaveCalendar = isNew
    ? permissions.calendarCreate
    : permissions.calendarUpdate;

  if (hasCalendar && !calendar) {
    return calendarQuery.loading ? (
      <Typography>Loading SLA calendar…</Typography>
    ) : (
      <Alert severity="error">
        {getSlaErrorMessage(calendarQuery.error, "SLA calendar not found.")}
      </Alert>
    );
  }

  return (
    <>
      <Grid container spacing={1}>
        <Grid size={{ xs: 12 }}>
          <PageHeader
            title={isNew ? "Create SLA calendar" : (calendar?.name ?? "SLA calendar")}
            description="Business time is authoritative on the server; this screen manages its configuration."
            actions={
              <Button
                variant="outlined"
                startIcon={<ArrowBackOutlinedIcon />}
                onClick={() => navigate(SLA_ROUTES.calendars)}
              >
                Back
              </Button>
            }
          />
        </Grid>
        {actionError || loadError ? (
          <Grid size={{ xs: 12 }}>
            <Alert severity="error">
              {actionError || getSlaErrorMessage(loadError, "Unable to load data.")}
            </Alert>
          </Grid>
        ) : null}
        <Grid size={{ xs: 12 }}>
          <SlaCalendarForm
            key={calendar ? `${calendar.id}:${calendar.updated_at}` : "new"}
            initialValues={
              calendar ? toSlaCalendarFormValues(calendar) : EMPTY_SLA_CALENDAR
            }
            onSubmit={saveCalendar}
            saving={savingCalendar}
            canSave={canSaveCalendar}
          />
        </Grid>
        {hasCalendar ? (
          <>
            <Grid size={{ xs: 12, md: 8 }}>
              <SlaHolidayCalendar
                year={year}
                monthIndex={monthIndex}
                holidays={holidays}
                onMonthChange={handleMonthChange}
                onDateClick={openHolidayForDate}
                onEdit={openHolidayForEdit}
                onDelete={deleteHoliday}
                canCreate={permissions.holidayCreate}
                canUpdate={permissions.holidayUpdate}
                canDelete={permissions.holidayDelete}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <SlaHolidayList
                year={year}
                holidays={holidays}
                onHolidayClick={
                  permissions.holidayUpdate ? openHolidayForEdit : undefined
                }
              />
            </Grid>
            <Grid size={12}>
              <SlaHolidayExcelActions
                calendarId={calendarId}
                year={year}
                onImported={holidaysQuery.reload}
              />
            </Grid>
          </>
        ) : null}
      </Grid>
      <SlaHolidayDialog
        open={holidayDialog.open}
        holiday={holidayDialog.holiday}
        initialDate={holidayDialog.initialDate}
        onClose={closeHolidayDialog}
        onSave={saveHoliday}
        onDelete={deleteHoliday}
        saving={savingHoliday}
        deleting={deletingHoliday}
        canDelete={permissions.holidayDelete}
      />
    </>
  );
}
