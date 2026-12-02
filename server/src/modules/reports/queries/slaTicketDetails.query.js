import { addBusinessMinutes } from "../../sla/businessTime.service.js";
import { resolveRunCalendar } from "./reportRun.query.js";
import { groupBy, isAtOrBefore, requireCutoffTime, runKeyOf } from "../utils/runKey.js";

const toNumberOrNull = (value) => (value == null ? null : Number(value));

/** When the run was (BREACHED) or will be (RUNNING) due, as at the cut-off. */
export function resolveDueAt(run, dataCutoff) {
  if (run.status === "BREACHED" && run.breached_at) return run.breached_at;
  if (run.status !== "RUNNING") return null;

  const remaining = Number(run.remaining_business_minutes);
  if (!Number.isInteger(remaining) || remaining < 0) return null;

  const resolved = resolveRunCalendar(run.policy_snapshot);
  if (!resolved) return null;

  try {
    return addBusinessMinutes({
      startAt: dataCutoff,
      businessMinutes: remaining,
      calendar: resolved.calendar,
      holidays: resolved.holidays,
    }).toISOString();
  } catch {
    return null;
  }
}

function breachMinutesAtFirstBreach(run, cutoffTime) {
  // Business minutes beyond the target at first breach, from the immutable
  // breach snapshot so later target changes do not rewrite history.
  if (
    !isAtOrBefore(run.breached_at, cutoffTime) ||
    run.breached_elapsed_business_minutes == null ||
    run.breached_target_resolution_minutes == null
  ) {
    return null;
  }

  return Math.max(
    Number(run.breached_elapsed_business_minutes) -
      Number(run.breached_target_resolution_minutes),
    0,
  );
}

function toEpisodeRow(episode, cutoffTime) {
  const clearedByCutoff = isAtOrBefore(episode.cleared_at, cutoffTime);

  return {
    id: episode.id,
    episodeNumber: episode.episode_number,
    segmentId: episode.segment_id,
    breachedAt: episode.breached_at,
    targetMinutes: Number(episode.target_resolution_minutes),
    elapsedMinutesAtBreach: Number(episode.elapsed_business_seconds_at_breach) / 60,
    clearedAt: clearedByCutoff ? episode.cleared_at : null,
    elapsedMinutesAtClearance:
      clearedByCutoff && episode.elapsed_business_seconds_at_clear != null
        ? Number(episode.elapsed_business_seconds_at_clear) / 60
        : null,
    clearReason: clearedByCutoff ? episode.clear_reason : null,
    status: clearedByCutoff ? "CLEARED" : "ACTIVE",
  };
}

/**
 * Pure mapping (no database access) from report runs and their breach
 * episodes to ticket-level rows. Ticket ids are deliberately not exposed.
 */
export function buildSlaTicketDetails(runs, breachEpisodes, dataCutoff) {
  const cutoffTime = requireCutoffTime(dataCutoff);
  const episodesByRun = groupBy(breachEpisodes, runKeyOf);

  const rows = runs.map((run) => {
    const episodes = (episodesByRun.get(runKeyOf(run)) || []).map((episode) =>
      toEpisodeRow(episode, cutoffTime),
    );
    const activeBreachCount = episodes.filter((row) => row.status === "ACTIVE").length;

    return {
      ticketNumber: run.ticket_number ?? "—",
      ticketCreatedAt: run.ticket_created_at ?? null,
      ticketLastUpdatedAt: run.ticket_updated_at ?? null,
      targetMinutes: toNumberOrNull(run.target_resolution_minutes),
      elapsedMinutes: toNumberOrNull(run.elapsed_business_minutes),
      remainingMinutes: toNumberOrNull(run.remaining_business_minutes),
      breachMinutes: breachMinutesAtFirstBreach(run, cutoffTime),
      dueAt: resolveDueAt(run, dataCutoff),
      policyName: run.policy_name || run.policy_code || "—",
      activatedAt: run.activated_at ?? null,
      breachedAt: run.breached_at ?? null,
      status: run.status,
      breachCount: episodes.length,
      activeBreachCount,
      clearedBreachCount: episodes.length - activeBreachCount,
      breachEpisodes: episodes,
    };
  });

  // Runs arrive ordered by activation; keep the sort for callers that pass
  // unordered runs.
  return rows.sort(
    (a, b) => new Date(a.activatedAt || 0) - new Date(b.activatedAt || 0),
  );
}

export default Object.freeze({ buildSlaTicketDetails, resolveDueAt });
