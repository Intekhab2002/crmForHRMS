import AppError from "../../helpers/AppError.js";
import repository from "./sla.repository.js";
import { SLA_STATUS, SLA_ERROR_CODES } from "./sla.constants.js";
import runtimeCalculator from "./slaRuntimeCalculator.service.js";
import breachEpisodeService from "./slaBreachEpisode.service.js";
import {
  buildPolicySnapshot,
  persistedSeconds,
  readHolidaySnapshot,
  remainingMinutes,
  runtimeElapsedSeconds,
  toWholeMinutes,
} from "./slaSnapshot.js";

const TERMINAL_STATUSES = Object.freeze([
  SLA_STATUS.COMPLETED,
  SLA_STATUS.STOPPED,
]);

async function requireTicket(id, tx = null) {
  const ticket = await repository.oneTicket(id, tx);
  if (!ticket)
    throw AppError.notFound("Ticket not found.", {
      code: SLA_ERROR_CODES.TICKET_NOT_FOUND,
    });
  return ticket;
}

/**
 * Holidays applying to a run.
 *
 * Holidays are frozen when a run starts. Later transitions of the same run
 * (resume, duration change, rule removal/re-addition) keep that frozen list so
 * every segment of a run is measured against the same calendar.
 */
async function resolveRunHolidays(existing, policy, { newRun = false }, tx) {
  const frozen = newRun ? null : readHolidaySnapshot(existing);
  const sameCalendar =
    existing?.policy_snapshot?.policy?.calendarId === policy.calendar_id;

  if (frozen !== null && sameCalendar) {
    return frozen;
  }

  return repository.listHolidays(policy.calendar_id, {}, tx);
}

/** Reads consumed seconds from an engine consumption result. */
function consumption(consumedResult) {
  return {
    totalSeconds: persistedSeconds(
      consumedResult?.totalConsumedSeconds,
      consumedResult?.totalConsumed,
    ),
    segmentSeconds: persistedSeconds(
      consumedResult?.activeSegmentConsumedSeconds,
      consumedResult?.activeSegmentConsumed,
    ),
  };
}

/** Closes the open segment of the runtime's current run, if one exists. */
async function closeOpenSegment(
  runtime,
  { now, consumedSeconds, status, endReason },
  tx,
) {
  const openSegment = await repository.oneOpenSegmentForRun(
    runtime.id,
    runtime.run_number,
    tx,
  );

  if (!openSegment) {
    return null;
  }

  return repository.closeSegment(
    {
      ticketSlaId: runtime.id,
      runNumber: runtime.run_number,
      endedAt: now,
      consumedSeconds,
      status,
      endReason,
    },
    tx,
  );
}

function openSegmentData(runtime, { startedAt, policy, durationValueKey, targetMinutes }) {
  return {
    ticketSlaId: runtime.id,
    runNumber: runtime.run_number,
    startedAt,
    triggerValueKey: policy.trigger_value_key,
    durationValueKey,
    targetMinutes,
    consumedBusinessSeconds: 0,
    status: SLA_STATUS.RUNNING,
  };
}

/** Maps calculateLiveRuntime() output to the ticket SLA API fields. */
function liveFields(live) {
  return {
    status: live.status,

    elapsedBusinessMinutes: live.elapsedBusinessMinutes,
    remainingBusinessMinutes: live.remainingBusinessMinutes,

    elapsed_business_minutes: live.elapsedBusinessMinutes,
    remaining_business_minutes: live.remainingBusinessMinutes,

    elapsed_business_seconds: live.elapsedBusinessSeconds,
    remaining_business_seconds: live.remainingBusinessSeconds,

    // Total due time: elapsed − target (negative while time remains).
    target_business_seconds: live.targetBusinessSeconds,
    due_business_seconds: live.dueBusinessSeconds,
    overdue_business_seconds: live.overdueBusinessSeconds,
    breached_elapsed_business_seconds: live.breachedElapsedBusinessSeconds,

    // Elapsed time of the currently open segment only.
    current_segment_elapsed_business_seconds:
      live.currentSegmentElapsedBusinessSeconds,
    current_segment_started_at: live.currentSegmentStartedAt,
    current_segment_duration_value_key: live.currentSegmentDurationValueKey,
    current_segment_target_minutes: live.currentSegmentTargetMinutes,

    calculated_at: live.calculatedAt,
    clock_state: live.clockState,
    next_transition_at: live.nextTransitionAt,
  };
}

/**
 * Returns the live SLA view of a ticket. This is a read-only path: it never
 * writes or takes row locks.
 *
 * @param {string} id Ticket id.
 * @param {{ now?: Date, tx?: object|null }} [options]
 */
async function get(id, { now = new Date(), tx = null } = {}) {
  await requireTicket(id, tx);

  const sla = await repository.oneTicketSla(id, tx);

  if (!sla) {
    return {
      ticketId: id,
      ...liveFields(runtimeCalculator.calculateLiveRuntime(null, [], now)),
      segments: [],
      breach_episodes: [],
      breached_elapsed_business_minutes: null,
      breached_target_resolution_minutes: null,
      breached_at: null,
    };
  }

  const snapshotCalendarId = sla.policy_snapshot?.policy?.calendarId;
  const needsLiveHolidays =
    readHolidaySnapshot(sla) === null && Boolean(snapshotCalendarId);

  const [segments, activeEpisode, episodes, liveHolidays] = await Promise.all([
    repository.listSegments(sla.id, null, tx),
    repository.activeBreachEpisode(sla.id, sla.run_number, tx, {
      forUpdate: false,
    }),
    repository.listBreachEpisodes(sla.id, null, tx),
    needsLiveHolidays
      ? repository.listHolidays(snapshotCalendarId, {}, tx)
      : Promise.resolve(null),
  ]);

  const currentRunSegments = segments.filter(
    (segment) => Number(segment.run_number) === Number(sla.run_number),
  );

  const live = runtimeCalculator.calculateLiveRuntime(
    sla,
    currentRunSegments,
    now,
    activeEpisode,
    liveHolidays,
  );

  return {
    ...sla,
    ...liveFields(live),

    breached_at: activeEpisode?.breached_at ?? null,
    breached_elapsed_business_minutes: activeEpisode
      ? toWholeMinutes(activeEpisode.elapsed_business_seconds_at_breach)
      : null,
    breached_target_resolution_minutes:
      activeEpisode?.target_resolution_minutes ?? null,

    breach_episodes: episodes,
    segments,
  };
}

async function history(id) {
  await requireTicket(id);
  const sla = await repository.oneTicketSla(id);

  if (!sla) {
    return {
      ticketId: id,
      status: SLA_STATUS.NOT_TRACKED,
      segments: [],
      breachEpisodes: [],
    };
  }

  const [segments, breachEpisodes] = await Promise.all([
    repository.listSegments(sla.id),
    repository.listBreachEpisodes(sla.id),
  ]);

  return { ticketId: id, status: sla.status, segments, breachEpisodes };
}

async function setNotTracked(
  ticket,
  policy = null,
  durationValueKey = null,
  tx = null,
  options = {},
) {
  if (!policy?.id) {
    return null;
  }

  const existing = await repository.oneTicketSla(ticket.id, tx);
  const now = options.now ?? new Date();

  const elapsedSeconds = persistedSeconds(
    options.totalConsumedSeconds,
    options.preserveElapsed ?? existing?.elapsed_business_minutes,
  );

  if (existing) {
    await breachEpisodeService.clear({
      runtime: existing,
      now,
      reason: "RULE_REMOVED",
      elapsedBusinessSeconds: elapsedSeconds,
      tx,
    });
  }

  if (
    existing &&
    [SLA_STATUS.RUNNING, SLA_STATUS.BREACHED].includes(existing.status)
  ) {
    await closeOpenSegment(
      existing,
      {
        now,
        consumedSeconds: persistedSeconds(
          options.activeSegmentConsumedSeconds,
          options.activeSegmentConsumed,
        ),
        status: SLA_STATUS.PAUSED,
        endReason: options.endReason ?? "NO_VALID_RULE",
      },
      tx,
    );
  }

  const holidayRows = await resolveRunHolidays(existing, policy, {}, tx);
  const durationValue = durationValueKey ?? null;

  return repository.upsertTicketSla(
    {
      ticketId: ticket.id,
      runNumber: existing?.run_number ?? 1,
      slaPolicyId: policy.id,
      status: SLA_STATUS.NOT_TRACKED,

      // Keep the run's original activation time when tracking resumes later.
      activatedAt: existing?.activated_at ?? null,

      breachedAt: null,
      breachedElapsedBusinessMinutes: null,
      breachedTargetResolutionMinutes: null,

      elapsedBusinessMinutes: toWholeMinutes(elapsedSeconds),
      elapsedBusinessSeconds: elapsedSeconds,
      remainingBusinessMinutes: null,

      lastCalculatedAt: now,

      activationFieldKey: policy.trigger_field_key,
      activationFieldValueKey: policy.trigger_value_key,
      // The database requires the duration key and value to be set together.
      durationFieldKey: durationValue ? policy.duration_field_key : null,
      durationFieldValueKey: durationValue,

      policySnapshot: buildPolicySnapshot(policy, null, holidayRows),
    },
    tx,
  );
}

async function activate(ticket, policy, rule, now, tx = null) {
  const existing = await repository.oneTicketSla(ticket.id, tx);
  const isNewRuntime = !existing || existing.status === SLA_STATUS.NOT_TRACKED;
  const isRestart = Boolean(
    existing && TERMINAL_STATUSES.includes(existing.status),
  );

  let runNumber = existing?.run_number ?? 1;

  if (isRestart) {
    await repository.archiveTicketSlaRun(existing.id, tx);

    runNumber = await repository.nextTicketSlaRunNumber(ticket.id, tx);
  }

  const holidayRows = await resolveRunHolidays(
    existing,
    policy,
    { newRun: isRestart || !existing },
    tx,
  );

  // A restart begins a new run; otherwise the run keeps its first activation.
  const activationAt = isRestart ? now : (existing?.activated_at ?? now);

  const initialConsumedSeconds = isRestart
    ? 0
    : runtimeElapsedSeconds(existing);

  const targetMinutes = Number(rule.resolution_minutes);

  const runtime = await repository.upsertTicketSla(
    {
      ticketId: ticket.id,
      slaPolicyId: policy.id,
      runNumber,
      status: SLA_STATUS.RUNNING,

      activatedAt: activationAt,
      pausedAt: null,
      stoppedAt: null,
      completedAt: null,

      breachedAt: null,
      breachedElapsedBusinessMinutes: null,
      breachedTargetResolutionMinutes: null,

      targetResolutionMinutes: targetMinutes,
      elapsedBusinessSeconds: initialConsumedSeconds,
      elapsedBusinessMinutes: toWholeMinutes(initialConsumedSeconds),
      remainingBusinessMinutes: remainingMinutes(
        targetMinutes,
        initialConsumedSeconds,
      ),

      lastCalculatedAt: now,
      activationFieldKey: policy.trigger_field_key,
      activationFieldValueKey: policy.trigger_value_key,
      durationFieldKey: policy.duration_field_key,
      durationFieldValueKey: rule.field_value_key,
      policySnapshot: buildPolicySnapshot(policy, rule, holidayRows),
    },
    tx,
  );

  if (isNewRuntime || isRestart) {
    await repository.createSegment(
      openSegmentData(runtime, {
        startedAt: now,
        policy,
        durationValueKey: rule.field_value_key,
        targetMinutes,
      }),
      tx,
    );
  }

  return runtime;
}

async function pause(runtime, now, consumedResult, tx = null) {
  const { totalSeconds, segmentSeconds } = consumption(consumedResult);

  if (runtime.status !== SLA_STATUS.PAUSED) {
    await closeOpenSegment(
      runtime,
      {
        now,
        consumedSeconds: segmentSeconds,
        status: SLA_STATUS.PAUSED,
        endReason: "TRIGGER_LOST",
      },
      tx,
    );
  }

  return repository.updateTicketSla(
    runtime.id,
    {
      status: SLA_STATUS.PAUSED,
      pausedAt: now,
      elapsedBusinessSeconds: totalSeconds,
      elapsedBusinessMinutes: toWholeMinutes(totalSeconds),
      remainingBusinessMinutes: remainingMinutes(
        runtime.target_resolution_minutes,
        totalSeconds,
      ),
      lastCalculatedAt: now,
    },
    tx,
  );
}

async function changeDuration(
  runtime,
  { policy, rule, durationValueKey, endReason = "SEVERITY_CHANGED" },
  now,
  currentSegmentConsumedSeconds,
  totalConsumedSeconds,
  tx = null,
) {
  const segmentSeconds = Math.max(0, Number(currentSegmentConsumedSeconds));
  const totalSeconds = Math.max(0, Number(totalConsumedSeconds));

  if (
    !Number.isSafeInteger(segmentSeconds) ||
    !Number.isSafeInteger(totalSeconds)
  ) {
    throw new TypeError("SLA duration values must be integer seconds.");
  }

  const closed = await closeOpenSegment(
    runtime,
    {
      now,
      consumedSeconds: segmentSeconds,
      status: SLA_STATUS.STOPPED,
      endReason,
    },
    tx,
  );

  if (!closed) {
    throw AppError.conflict(
      "Cannot change SLA duration because no active segment exists.",
      { code: SLA_ERROR_CODES.INVALID_RUNTIME },
    );
  }

  const targetMinutes = Number(rule.resolution_minutes);

  await repository.createSegment(
    openSegmentData(runtime, {
      startedAt: now,
      policy,
      durationValueKey,
      targetMinutes,
    }),
    tx,
  );

  const holidayRows = await resolveRunHolidays(runtime, policy, {}, tx);

  return repository.updateTicketSla(
    runtime.id,
    {
      status: SLA_STATUS.RUNNING,
      pausedAt: null,
      targetResolutionMinutes: targetMinutes,
      elapsedBusinessSeconds: totalSeconds,
      elapsedBusinessMinutes: toWholeMinutes(totalSeconds),
      remainingBusinessMinutes: remainingMinutes(targetMinutes, totalSeconds),
      durationFieldValueKey: durationValueKey,
      lastCalculatedAt: now,
      policySnapshot: buildPolicySnapshot(policy, rule, holidayRows),
    },
    tx,
  );
}

async function resume(ticket, policy, rule, now, consumedSeconds, tx = null) {
  const runtime = await repository.oneTicketSla(ticket.id, tx);
  if (!runtime) {
    throw AppError.conflict("Cannot resume SLA because no SLA runtime exists.");
  }

  const existingOpenSegment = await repository.oneOpenSegmentForRun(
    runtime.id,
    runtime.run_number,
    tx,
  );

  if (existingOpenSegment) {
    throw AppError.conflict(
      "Cannot resume SLA because an active segment already exists.",
      { code: SLA_ERROR_CODES.MULTIPLE_OPEN_SEGMENTS },
    );
  }

  const targetMinutes = Number(rule.resolution_minutes);

  await repository.createSegment(
    openSegmentData(runtime, {
      startedAt: now,
      policy,
      durationValueKey: rule.field_value_key,
      targetMinutes,
    }),
    tx,
  );

  const holidayRows = await resolveRunHolidays(runtime, policy, {}, tx);

  return repository.updateTicketSla(
    runtime.id,
    {
      status: SLA_STATUS.RUNNING,
      pausedAt: null,
      targetResolutionMinutes: targetMinutes,
      elapsedBusinessSeconds: consumedSeconds,
      elapsedBusinessMinutes: toWholeMinutes(consumedSeconds),
      remainingBusinessMinutes: remainingMinutes(targetMinutes, consumedSeconds),
      durationFieldValueKey: rule.field_value_key,
      lastCalculatedAt: now,
      policySnapshot: buildPolicySnapshot(policy, rule, holidayRows),
    },
    tx,
  );
}

/** Breach-episode clearance reason recorded for each terminal end reason. */
function breachClearReason(status, endReason) {
  if (endReason === "TICKET_CLOSED" || endReason === "POLICY_CHANGED") {
    return endReason;
  }

  return status === SLA_STATUS.STOPPED ? "SLA_STOPPED" : "SLA_COMPLETED";
}

/**
 * Finalizes a run as COMPLETED or STOPPED, closes its open segment, clears any
 * open breach episode and archives the run.
 */
async function terminal(
  runtime,
  { now, status, endReason, totalSeconds, segmentSeconds },
  tx = null,
) {
  if (!TERMINAL_STATUSES.includes(status)) {
    throw AppError.conflict(`Invalid terminal SLA status: ${status}.`, {
      code: SLA_ERROR_CODES.INVALID_RUNTIME,
    });
  }

  // Completed runs are immutable. Stopped runs may only be finalized as
  // completed for the explicit ticket-closure transition.
  const isClosingStoppedRun =
    runtime.status === SLA_STATUS.STOPPED &&
    status === SLA_STATUS.COMPLETED &&
    endReason === "TICKET_CLOSED";

  if (
    runtime.status === SLA_STATUS.COMPLETED ||
    (runtime.status === SLA_STATUS.STOPPED && !isClosingStoppedRun)
  ) {
    if (runtime.status === status) {
      return runtime;
    }

    throw AppError.conflict(
      `Cannot transition SLA from ${runtime.status} to ${status}.`,
      { code: SLA_ERROR_CODES.INVALID_RUNTIME },
    );
  }

  const total = Math.max(0, Number(totalSeconds) || 0);

  await closeOpenSegment(
    runtime,
    {
      now,
      consumedSeconds: Math.max(0, Number(segmentSeconds) || 0),
      status,
      endReason,
    },
    tx,
  );

  const updated = await repository.updateTicketSla(
    runtime.id,
    {
      status,
      completedAt:
        status === SLA_STATUS.COMPLETED
          ? (runtime.completed_at ?? now)
          : (runtime.completed_at ?? null),
      stoppedAt:
        status === SLA_STATUS.STOPPED
          ? (runtime.stopped_at ?? now)
          : (runtime.stopped_at ?? null),

      // A terminal transition must never erase the first breach timestamp.
      breachedAt: runtime.breached_at ?? null,

      elapsedBusinessSeconds: total,
      elapsedBusinessMinutes: toWholeMinutes(total),
      remainingBusinessMinutes: remainingMinutes(
        runtime.target_resolution_minutes,
        total,
      ),
      lastCalculatedAt: now,
    },
    tx,
  );

  if (!updated) {
    throw AppError.conflict("Unable to finalize SLA runtime.", {
      code: SLA_ERROR_CODES.INVALID_RUNTIME,
    });
  }

  await breachEpisodeService.clear({
    runtime,
    now,
    reason: breachClearReason(status, endReason),
    elapsedBusinessSeconds: total,
    tx,
  });

  // This must use the same transaction as the runtime/segment writes.
  await repository.archiveTicketSlaRun(updated.id, tx);

  return updated;
}

async function complete(
  runtime,
  now,
  consumedResult,
  tx = null,
  endReason = "RESOLVED",
) {
  const { totalSeconds, segmentSeconds } = consumption(consumedResult);

  return terminal(
    runtime,
    {
      now,
      status: SLA_STATUS.COMPLETED,
      endReason,
      totalSeconds,
      segmentSeconds,
    },
    tx,
  );
}

async function stop(
  runtime,
  now,
  consumedResult,
  tx = null,
  endReason = "STOPPED",
) {
  const { totalSeconds, segmentSeconds } = consumption(consumedResult);

  return terminal(
    runtime,
    {
      now,
      status: SLA_STATUS.STOPPED,
      endReason,
      totalSeconds,
      segmentSeconds,
    },
    tx,
  );
}

async function reconcileBreach(
  runtime,
  {
    now,
    targetMinutes,
    totalConsumedSeconds,
    breachAt = null,
    elapsedBusinessSecondsAtBreach = null,
    segmentId = null,
  },
  tx = null,
) {
  return breachEpisodeService.reconcile({
    runtime,
    now,
    targetMinutes,
    elapsedBusinessSeconds: totalConsumedSeconds,
    breachAt,
    elapsedBusinessSecondsAtBreach,
    segmentId,
    tx,
  });
}

export default Object.freeze({
  get,
  history,
  setNotTracked,
  activate,
  pause,
  resume,
  changeDuration,
  complete,
  stop,
  reconcileBreach,
  breach: reconcileBreach,
});
