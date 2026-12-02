import {
  addBusinessSeconds,
  addBusinessMinutes,
  calculateBusinessSeconds,
} from "./businessTime.service.js";
import repository from "./sla.repository.js";
import resolver from "./slaPolicyResolver.service.js";
import ticketSla from "./ticketSla.service.js";
import { SLA_STATUS } from "./sla.constants.js";
import { executeTransaction } from "../../database/transaction.js";
import {
  calendarFromPolicy,
  policyFromSnapshot as readPolicySnapshot,
  readHolidaySnapshot,
  runtimeElapsedSeconds,
  segmentConsumedSeconds,
  toWholeMinutes,
} from "./slaSnapshot.js";

function statusCode(ticket) {
  return String(ticket.status_code ?? "")
    .trim()
    .toUpperCase();
}

function closed(ticket) {
  const status = statusCode(ticket);
  return status === "CLOSED" || status === "CLOSE";
}

function resolved(ticket) {
  return statusCode(ticket) === "RESOLVED";
}

function normalize(value) {
  return resolver.normalizeValueKey(value);
}

function sameKey(a, b) {
  return normalize(a) === normalize(b);
}

/** A rule tracks time only when it is enabled and has a positive target. */
function isTrackableRule(rule) {
  return Boolean(
    rule &&
      rule.is_enabled &&
      rule.resolution_minutes != null &&
      Number(rule.resolution_minutes) >= 1,
  );
}

function policyFromSnapshot(runtime) {
  return readPolicySnapshot(runtime, normalize);
}

/**
 * Holidays used for a runtime: the run's frozen snapshot when present,
 * otherwise the calendar's current holidays (legacy runtimes).
 */
async function runtimeHolidays(runtime, policy, tx) {
  const snapshotHolidays = readHolidaySnapshot(runtime);

  return snapshotHolidays !== null
    ? snapshotHolidays
    : repository.listHolidays(policy.calendar_id, {}, tx);
}

function liveSegmentSeconds(segment, now, calendar, holidayRows) {
  const baseline = segmentConsumedSeconds(segment);

  if (segment.ended_at) {
    return baseline;
  }

  return (
    baseline +
    calculateBusinessSeconds({
      startAt: segment.started_at,
      endAt: now,
      calendar,
      holidays: holidayRows,
    })
  );
}

async function calculateRuntimeConsumed(runtime, now, policy, tx) {
  // Restrict calculations to the current run.
  const segments = await repository.listSegments(runtime.id, runtime.run_number, tx);

  const holidayRows = await runtimeHolidays(runtime, policy, tx);
  const calendar = calendarFromPolicy(policy);

  const openSegments = segments.filter((segment) => !segment.ended_at);

  if (openSegments.length > 1) {
    throw new Error(
      `Invalid SLA runtime ${runtime.id}: multiple open segments exist.`,
    );
  }

  const activeSegment = openSegments[0] ?? null;
  let totalConsumedSeconds = 0;
  let activeSegmentConsumedSeconds = 0;

  for (const segment of segments) {
    const seconds = liveSegmentSeconds(segment, now, calendar, holidayRows);

    totalConsumedSeconds += seconds;

    if (segment === activeSegment) {
      activeSegmentConsumedSeconds = seconds;
    }
  }

  return {
    totalConsumedSeconds,
    totalConsumed: toWholeMinutes(totalConsumedSeconds),

    activeSegmentConsumedSeconds,
    activeSegmentConsumed: toWholeMinutes(activeSegmentConsumedSeconds),

    segments,
    activeSegment,
    holidayRows,
  };
}

/**
 * Calculates the actual business-time instant at which the cumulative
 * SLA consumption crossed its resolution target.
 *
 * Closed segments contribute their persisted consumed seconds.
 * Open segments contribute their live business seconds up to `now`.
 *
 * Returns null when the segment history cannot establish the crossing.
 */
export function calculateBreachTimestamp({
  segments,
  targetMinutes,
  now,
  policy,
  holidayRows,
  durationValueKey,
}) {
  const targetSeconds = Number(targetMinutes) * 60;

  if (
    !Number.isSafeInteger(targetSeconds) ||
    targetSeconds < 60 ||
    !segments.length
  ) {
    return null;
  }

  const calendar = calendarFromPolicy(policy);

  const ordered = [...segments].sort(
    (a, b) =>
      new Date(a.started_at).getTime() - new Date(b.started_at).getTime(),
  );

  const activeIndex = ordered.findLastIndex((segment) => !segment.ended_at);
  const lastIndex = activeIndex >= 0 ? activeIndex : ordered.length - 1;

  const matchesCurrentRule = (segment) =>
    sameKey(segment.duration_value_key, durationValueKey) &&
    Number(segment.target_minutes) === Number(targetMinutes);

  if (!matchesCurrentRule(ordered[lastIndex])) {
    return null;
  }

  // Include contiguous segments for the current duration rule.
  // This includes pause/resume segments but excludes earlier
  // severity or target configurations.
  let firstIndex = lastIndex;

  while (firstIndex > 0 && matchesCurrentRule(ordered[firstIndex - 1])) {
    firstIndex -= 1;
  }

  // Earlier configurations still contribute to cumulative elapsed time.
  let consumedBefore = 0;

  for (let i = 0; i < firstIndex; i += 1) {
    consumedBefore += segmentConsumedSeconds(ordered[i]);
  }

  for (let i = firstIndex; i <= lastIndex; i += 1) {
    const segment = ordered[i];
    const baseline = segmentConsumedSeconds(segment);
    const availableSeconds = liveSegmentSeconds(
      segment,
      now,
      calendar,
      holidayRows,
    );
    const requiredSeconds = targetSeconds - consumedBefore;

    // The target was already exceeded before this segment began.
    // The current duration configuration becomes effective here.
    if (requiredSeconds <= 0) {
      return {
        breachedAt: new Date(segment.started_at),
        elapsedBusinessSecondsAtBreach: consumedBefore,
      };
    }

    if (requiredSeconds <= availableSeconds) {
      // The persisted baseline already exceeds the remaining target.
      if (requiredSeconds <= baseline) {
        return {
          breachedAt: new Date(segment.started_at),
          elapsedBusinessSecondsAtBreach: consumedBefore + baseline,
        };
      }

      return {
        breachedAt: addBusinessSeconds({
          startAt: segment.started_at,
          businessSeconds: requiredSeconds - baseline,
          calendar,
          holidays: holidayRows,
        }),
        elapsedBusinessSecondsAtBreach: targetSeconds,
      };
    }

    consumedBefore += availableSeconds;
  }

  return null;
}

async function markBreached(
  runtime,
  consumedResult,
  target,
  now,
  policy,
  tx,
  options = {},
) {
  const crossing = options.breachAt
    ? {
        breachedAt: options.breachAt,
        elapsedBusinessSecondsAtBreach:
          options.elapsedBusinessSecondsAtBreach ??
          consumedResult.totalConsumedSeconds,
      }
    : calculateBreachTimestamp({
        segments: consumedResult.segments,
        targetMinutes: target,
        now,
        policy,
        holidayRows: consumedResult.holidayRows,
        durationValueKey: runtime.duration_field_value_key,
      });

  if (!crossing?.breachedAt) {
    throw new Error(
      `Unable to determine breach timestamp for SLA ${runtime.id}.`,
    );
  }

  // Do not use consumedResult.activeSegment here.
  // It may refer to the segment closed by changeDuration().
  const currentOpenSegment = await repository.oneOpenSegmentForRun(
    runtime.id,
    runtime.run_number,
    tx,
  );

  return ticketSla.reconcileBreach(
    runtime,
    {
      now,
      targetMinutes: target,
      totalConsumedSeconds: consumedResult.totalConsumedSeconds,
      breachAt: crossing.breachedAt,
      elapsedBusinessSecondsAtBreach: crossing.elapsedBusinessSecondsAtBreach,
      segmentId: options.segmentId ?? currentOpenSegment?.id ?? null,
    },
    tx,
  );
}

async function updateRunning(runtime, consumedResult, target, now, tx) {
  return ticketSla.reconcileBreach(
    runtime,
    {
      now,
      targetMinutes: target,
      totalConsumedSeconds: consumedResult.totalConsumedSeconds,
    },
    tx,
  );
}

/**
 * Evaluates the target after a resume/activation where the crossing moment
 * cannot be reconstructed: an exceeded target is breached at `now`.
 */
async function evaluateAfterRestart(runtime, consumedResult, rule, now, policy, tx) {
  const target = Number(rule.resolution_minutes);
  const consumedSeconds = consumedResult.totalConsumedSeconds;

  if (consumedSeconds >= target * 60) {
    return markBreached(runtime, consumedResult, target, now, policy, tx, {
      breachAt: now,
      elapsedBusinessSecondsAtBreach: consumedSeconds,
    });
  }

  return updateRunning(runtime, consumedResult, target, now, tx);
}

async function ensureActiveBreachedSegment(runtime, policy, now, tx) {
  if (runtime.status !== SLA_STATUS.BREACHED) {
    return;
  }

  const openSegment = await repository.oneOpenSegmentForRun(
    runtime.id,
    runtime.run_number,
    tx,
  );

  if (openSegment) {
    return;
  }

  const triggerValueKey =
    runtime.activation_field_value_key ?? policy.trigger_value_key;

  const durationValueKey = runtime.duration_field_value_key;
  const targetMinutes = Number(runtime.target_resolution_minutes ?? 0);

  if (
    !triggerValueKey ||
    !durationValueKey ||
    !Number.isFinite(targetMinutes) ||
    targetMinutes < 1
  ) {
    throw new Error(
      `Cannot recover breached SLA ${runtime.id}: invalid segment data.`,
    );
  }

  // Restrict the calculation to this run. Older runs must not contribute
  // to the current run's elapsed time.
  const segments = await repository.listSegments(
    runtime.id,
    runtime.run_number,
    tx,
  );

  const closedConsumedSeconds = segments
    .filter((segment) => Boolean(segment.ended_at))
    .reduce((total, segment) => total + segmentConsumedSeconds(segment), 0);

  const baselineConsumedSeconds = Math.max(
    0,
    runtimeElapsedSeconds(runtime) - closedConsumedSeconds,
  );

  await repository.createSegment(
    {
      ticketSlaId: runtime.id,
      runNumber: runtime.run_number,
      startedAt: runtime.last_calculated_at ?? now,
      triggerValueKey,
      durationValueKey,
      targetMinutes,
      consumedMinutes: toWholeMinutes(baselineConsumedSeconds),
      consumedBusinessSeconds: baselineConsumedSeconds,
      status: SLA_STATUS.BREACHED,
    },
    tx,
  );
}

/**
 * When the ticket no longer matches the runtime's policy trigger but now
 * qualifies under a different policy, the current run is stopped and a new
 * run starts under that policy. Returns null when no switch applies.
 */
async function switchPolicyIfQualified(runtime, ticket, policy, consumedResult, now, tx) {
  const nextPolicy = await resolver.resolve(ticket, now, tx);

  if (!nextPolicy || nextPolicy.id === policy.id) {
    return null;
  }

  const { rule } = await resolver.resolveRule(nextPolicy, ticket, tx);

  if (!isTrackableRule(rule)) {
    return null;
  }

  await ticketSla.stop(runtime, now, consumedResult, tx, "POLICY_CHANGED");

  return ticketSla.activate(ticket, nextPolicy, rule, now, tx);
}

export async function syncTicketInTransaction(
  ticketId,
  { now = new Date(), tx = null } = {},
) {
  const ticket = await repository.oneTicket(ticketId, tx);

  if (!ticket) {
    return null;
  }

  const runtime = await repository.oneTicketSla(ticketId, tx);

  /*
   * A completed SLA run is immutable.
   *
   * If its ticket is reopened, start a fresh SLA run only when the ticket
   * currently qualifies under an enabled policy and resolution rule.
   */
  if (runtime?.status === SLA_STATUS.COMPLETED) {
    // Do not restart a ticket that is still closed or remains resolved.
    if (closed(ticket) || resolved(ticket)) {
      return runtime;
    }

    const policy = await resolver.resolve(ticket, now, tx);

    if (!policy) {
      return runtime;
    }

    const { rule } = await resolver.resolveRule(policy, ticket, tx);

    if (!isTrackableRule(rule)) {
      return runtime;
    }

    /*
     * activate() detects the COMPLETED runtime, archives the previous run,
     * increments the run number, resets elapsed time, and creates a new
     * RUNNING segment.
     */
    return ticketSla.activate(ticket, policy, rule, now, tx);
  }

  /*
   * Ticket closure takes precedence over STOPPED.
   * A ticket that is now closed must have a COMPLETED SLA runtime,
   * including when its runtime was previously STOPPED or BREACHED.
   */
  if (closed(ticket)) {
    if (!runtime) {
      return null;
    }

    const policy = policyFromSnapshot(runtime);

    if (policy && runtime.status === SLA_STATUS.BREACHED) {
      await ensureActiveBreachedSegment(runtime, policy, now, tx);
    }

    const consumedResult = policy
      ? await calculateRuntimeConsumed(runtime, now, policy, tx)
      : {
          totalConsumedSeconds: runtimeElapsedSeconds(runtime),
          activeSegmentConsumedSeconds: 0,
        };

    return ticketSla.complete(
      runtime,
      now,
      consumedResult,
      tx,
      "TICKET_CLOSED",
    );
  }

  // A stopped runtime remains immutable while its ticket is not closed.
  if (runtime?.status === SLA_STATUS.STOPPED) {
    return runtime;
  }

  if (!runtime) {
    const policy = await resolver.resolve(ticket, now, tx);

    if (!policy) {
      return null;
    }

    const { valueKey, rule } = await resolver.resolveRule(policy, ticket, tx);

    if (!isTrackableRule(rule)) {
      return ticketSla.setNotTracked(ticket, policy, valueKey, tx, { now });
    }

    const created = await ticketSla.activate(ticket, policy, rule, now, tx);

    if (resolved(ticket)) {
      return ticketSla.complete(
        created,
        now,
        { totalConsumedSeconds: 0, activeSegmentConsumedSeconds: 0 },
        tx,
        "RESOLVED",
      );
    }

    return created;
  }

  const policy = policyFromSnapshot(runtime);

  if (!policy) {
    throw new Error(
      `Invalid SLA runtime ${runtime.id}: missing policy snapshot.`,
    );
  }

  if (runtime.status === SLA_STATUS.BREACHED) {
    await ensureActiveBreachedSegment(runtime, policy, now, tx);
  }

  const consumedResult = await calculateRuntimeConsumed(
    runtime,
    now,
    policy,
    tx,
  );

  const consumedSeconds = consumedResult.totalConsumedSeconds;

  // Resolution/closure takes precedence over breach evaluation.
  if (resolved(ticket)) {
    return ticketSla.complete(runtime, now, consumedResult, tx, "RESOLVED");
  }

  const currentTriggerValue = normalize(
    resolver.getTicketFieldValue(ticket, policy.trigger_field_key),
  );

  // A trigger change moves the ticket to another qualifying policy, or
  // pauses the SLA (even if it has already breached).
  if (!sameKey(currentTriggerValue, runtime.activation_field_value_key)) {
    const switched = await switchPolicyIfQualified(
      runtime,
      ticket,
      policy,
      consumedResult,
      now,
      tx,
    );

    return switched ?? ticketSla.pause(runtime, now, consumedResult, tx);
  }

  const { valueKey, rule } = await resolver.resolveRule(policy, ticket, tx);

  if (!isTrackableRule(rule)) {
    return ticketSla.setNotTracked(ticket, policy, valueKey, tx, {
      preserveElapsed: toWholeMinutes(consumedSeconds),
      totalConsumedSeconds: consumedSeconds,
      activeSegmentConsumed: consumedResult.activeSegmentConsumed,
      activeSegmentConsumedSeconds: consumedResult.activeSegmentConsumedSeconds,
      now,
    });
  }

  if (runtime.status === SLA_STATUS.PAUSED) {
    const resumed = await ticketSla.resume(
      ticket,
      policy,
      rule,
      now,
      consumedSeconds,
      tx,
    );

    return evaluateAfterRestart(resumed, consumedResult, rule, now, policy, tx);
  }

  if (runtime.status === SLA_STATUS.NOT_TRACKED) {
    const activated = await ticketSla.activate(ticket, policy, rule, now, tx);

    return evaluateAfterRestart(activated, consumedResult, rule, now, policy, tx);
  }

  /*
   * A new segment is required when either:
   * 1. The severity/duration value changes.
   * 2. The configured resolution target changes.
   * Previously consumed business time remains part of the run.
   */
  const durationValueChanged = !sameKey(
    valueKey,
    runtime.duration_field_value_key,
  );

  const targetValueChanged =
    Number(runtime.target_resolution_minutes) !==
    Number(rule.resolution_minutes);

  const durationChanged = durationValueChanged || targetValueChanged;

  let currentRuntime = runtime;

  if (durationChanged) {
    currentRuntime = await ticketSla.changeDuration(
      runtime,
      {
        ticket,
        policy,
        rule,
        durationValueKey: normalize(valueKey),
        endReason: durationValueChanged
          ? "SEVERITY_CHANGED"
          : "DURATION_RULE_CHANGED",
      },
      now,
      consumedResult.activeSegmentConsumedSeconds,
      consumedSeconds,
      tx,
    );
  }

  const target = Number(
    currentRuntime.target_resolution_minutes ?? rule.resolution_minutes,
  );

  if (consumedSeconds >= target * 60) {
    return markBreached(
      currentRuntime,
      consumedResult,
      target,
      now,
      policy,
      tx,
      durationChanged
        ? {
            breachAt: now,
            elapsedBusinessSecondsAtBreach: consumedSeconds,
          }
        : {},
    );
  }

  return updateRunning(currentRuntime, consumedResult, target, now, tx);
}

export async function syncTicket(
  ticketId,
  { now = new Date(), tx = null } = {},
) {
  const run = async (transaction) => {
    await repository.lockTicketForUpdate(ticketId, transaction);

    return syncTicketInTransaction(ticketId, { now, tx: transaction });
  };

  return tx ? run(tx) : executeTransaction(run);
}

export async function preview({
  startAt,
  durationMinutes,
  calendar,
  holidays = [],
}) {
  const targetAt = addBusinessMinutes({
    startAt,
    businessMinutes: durationMinutes,
    calendar,
    holidays,
  });

  return {
    targetAt: targetAt.toISOString(),
    businessMinutes: durationMinutes,
  };
}

export default Object.freeze({
  syncTicket,
  preview,
});
