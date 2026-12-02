import { getQueryExecutor } from "../../../database/queryExecutor.js";
import { runKeyOf } from "../utils/runKey.js";

/** Distinct (ticket_id, run_number) pairs, as parallel arrays for unnest(). */
export function toRunPairs(runs) {
  const seen = new Set();
  const ticketIds = [];
  const runNumbers = [];

  for (const run of runs) {
    if (!run.ticket_id || run.run_number == null) continue;

    const key = runKeyOf(run);
    if (seen.has(key)) continue;

    seen.add(key);
    ticketIds.push(run.ticket_id);
    runNumbers.push(Number(run.run_number));
  }

  return { ticketIds, runNumbers };
}

/**
 * Execution segments for exactly the given SLA runs, as at the cut-off.
 *
 * One query serves the severity filter, severity performance, exceptions,
 * reconciliation and the appendix. Runs are matched on (ticket, run number)
 * in SQL, so other runs of the same tickets are never transferred, and
 * segments that started after the cut-off are excluded.
 */
export async function fetchSegments(runs, dataCutoff, tx = null) {
  const { ticketIds, runNumbers } = toRunPairs(runs);
  if (!ticketIds.length) return [];

  const result = await getQueryExecutor(tx).query(
    `
      SELECT
        seg.id AS segment_id,
        seg.ticket_sla_id,
        ts.ticket_id,
        seg.run_number,
        seg.started_at,
        seg.ended_at,
        seg.trigger_value_key,
        seg.duration_value_key,
        seg.target_minutes,
        seg.consumed_minutes,
        seg.consumed_business_seconds,
        seg.status,
        seg.end_reason
      FROM unnest($1::uuid[], $2::integer[]) AS scope(ticket_id, run_number)
      JOIN ticket_sla ts
        ON ts.ticket_id = scope.ticket_id
      JOIN ticket_sla_segments seg
        ON seg.ticket_sla_id = ts.id
       AND seg.run_number = scope.run_number
      WHERE seg.started_at <= $3::timestamptz
      ORDER BY ts.ticket_id, seg.run_number, seg.started_at, seg.id
    `,
    [ticketIds, runNumbers, dataCutoff],
  );

  return result.rows;
}

export default Object.freeze({ fetchSegments, toRunPairs });
