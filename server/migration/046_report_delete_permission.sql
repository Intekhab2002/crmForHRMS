-- ============================================================================
-- CRM for HRMS
-- Migration 046: Delete generated reports
-- ============================================================================
--
-- * Adds the reports:delete permission and grants it to the protected system
--   roles (developer, superadmin). Other roles receive it through Role
--   Management.
-- * Completed report artifacts stay immutable: UPDATE is always rejected and
--   DELETE is rejected unless the deleting transaction has explicitly opted
--   in with
--       SET LOCAL crm.allow_report_delete = 'on';
--   which only the "delete report" API does. Accidental or ad-hoc deletes of
--   finalized evidence therefore still fail.
-- ============================================================================

BEGIN;

INSERT INTO permissions (
    id, code, name, description, resource, action, is_system, is_active
)
VALUES (
    gen_random_uuid(),
    'reports:delete',
    'Delete Reports',
    'Permanently delete generated reports and their PDF and Excel files.',
    'reports',
    'delete',
    TRUE,
    TRUE
)
ON CONFLICT (code) DO UPDATE
SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    resource = EXCLUDED.resource,
    action = EXCLUDED.action,
    is_system = TRUE,
    is_active = TRUE;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE LOWER(r.code) IN ('developer', 'superadmin')
  AND p.code = 'reports:delete'
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION prevent_completed_report_artifact_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    run_status VARCHAR(20);
BEGIN
    -- Explicit, transaction-scoped opt-in used only by report deletion.
    IF TG_OP = 'DELETE'
       AND COALESCE(current_setting('crm.allow_report_delete', TRUE), '') = 'on' THEN
        RETURN OLD;
    END IF;

    SELECT status INTO run_status
    FROM report_runs
    WHERE id = COALESCE(OLD.report_run_id, NEW.report_run_id);

    IF run_status = 'COMPLETED' THEN
        RAISE EXCEPTION 'Artifacts belonging to completed report runs are immutable.';
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

COMMIT;
