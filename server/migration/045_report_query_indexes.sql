-- ============================================================================
-- CRM for HRMS
-- Migration 045: Indexes for report generation
-- ============================================================================
--
-- * Report scope filters SLA runs by activation time. Neither the history
--   table nor the runtime table had an index on activated_at, so every
--   preview and report scanned both tables in full.
-- * The report worker polls for QUEUED runs and sweeps stale PROCESSING runs;
--   small partial indexes keep both lookups constant-time as history grows.
-- ============================================================================

BEGIN;

CREATE INDEX IF NOT EXISTS idx_ticket_sla_run_history_activated
    ON ticket_sla_run_history (activated_at);

CREATE INDEX IF NOT EXISTS idx_ticket_sla_activated
    ON ticket_sla (activated_at);

CREATE INDEX IF NOT EXISTS report_runs_queued_idx
    ON report_runs (created_at)
    WHERE status = 'QUEUED';

CREATE INDEX IF NOT EXISTS report_runs_processing_idx
    ON report_runs (started_at)
    WHERE status = 'PROCESSING';

COMMIT;
