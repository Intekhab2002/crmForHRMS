import { getQueryExecutor } from "../../../database/queryExecutor.js";
import { toRunPairs } from "./slaAuditEvidence.query.js";

/** Breach episodes of exactly the given SLA runs that began by the cut-off. */
export async function fetchBreachEpisodes(runs, dataCutoff, tx = null) {
  const { ticketIds, runNumbers } = toRunPairs(runs);
  if (!ticketIds.length) return [];

  const result = await getQueryExecutor(tx).query(
    `
      SELECT
        episode.id,
        episode.ticket_sla_id,
        episode.ticket_id,
        episode.run_number,
        episode.episode_number,
        episode.segment_id,
        episode.breached_at,
        episode.target_resolution_minutes,
        episode.elapsed_business_seconds_at_breach,
        episode.cleared_at,
        episode.clear_reason,
        episode.elapsed_business_seconds_at_clear
      FROM unnest($1::uuid[], $2::integer[]) AS scope(ticket_id, run_number)
      JOIN ticket_sla_breach_episodes episode
        ON episode.ticket_id = scope.ticket_id
       AND episode.run_number = scope.run_number
      WHERE episode.breached_at <= $3::timestamptz
      ORDER BY episode.ticket_id, episode.run_number, episode.episode_number
    `,
    [ticketIds, runNumbers, dataCutoff],
  );

  return result.rows;
}

export default Object.freeze({ fetchBreachEpisodes });
