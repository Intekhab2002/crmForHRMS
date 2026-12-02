-- ============================================================================
-- CRM for HRMS
-- Migration 043: Allow scheduled successor SLA policies
-- ============================================================================
--
-- sla_policies_active_match_uk prevented two active policies with the same
-- trigger and priority even when their effective windows do not overlap
-- (for example, a policy scheduled to replace the current one next month).
--
-- Overlap of effective windows is now validated by the SLA policy service
-- under a per-trigger advisory lock (slaPolicy.service.js assertNoOverlap).
--
-- Precedence: a HIGHER priority value wins when several active policies
-- match a ticket (ORDER BY priority DESC). This supersedes the comment in
-- migration 021.
-- ============================================================================
BEGIN;

DROP INDEX IF EXISTS sla_policies_active_match_uk;

CREATE INDEX IF NOT EXISTS sla_policies_active_trigger_idx
    ON sla_policies (trigger_field_key, trigger_value_key, priority)
    WHERE is_active = TRUE;

COMMIT;
