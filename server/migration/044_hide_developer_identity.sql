-- ============================================================================
-- CRM for HRMS
-- Migration 044: Hide the Developer role and its accounts everywhere
-- ============================================================================
--
-- The Developer role and any account holding it must never be visible to
-- other users: not in lists, pickers, counts, dashboards, reports, exports or
-- ticket history.
--
-- * crm_is_hidden_user(user_id) is the single SQL definition of a hidden
--   account (holds the Developer role, active or not).
-- * display_users exposes users for DISPLAY purposes (ticket requester,
--   creator, assignee, comment author, lifecycle actor, ...). Hidden accounts
--   keep their id (so records stay intact) but their identity is masked as
--   "System". Credentials and login data are never exposed by this view.
--
-- Lists and pickers must FILTER hidden accounts out with
-- NOT crm_is_hidden_user(u.id); display joins must use display_users.
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION crm_is_hidden_user(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM user_roles ur
        INNER JOIN roles r
            ON r.id = ur.role_id
        WHERE ur.user_id = p_user_id
          AND LOWER(r.code) = 'developer'
    );
$$;

CREATE OR REPLACE VIEW display_users AS
SELECT
    u.id,
    CASE WHEN h.hidden THEN 'system' ELSE u.username END AS username,
    CASE WHEN h.hidden THEN NULL ELSE u.email END AS email,
    u.status,
    CASE WHEN h.hidden THEN 'System' ELSE u.first_name END AS first_name,
    CASE WHEN h.hidden THEN NULL ELSE u.last_name END AS last_name,
    CASE WHEN h.hidden THEN NULL ELSE u.mobile_phone END AS mobile_phone,
    CASE WHEN h.hidden THEN NULL ELSE u.employee_code END AS employee_code,
    CASE WHEN h.hidden THEN NULL ELSE u.designation END AS designation,
    CASE WHEN h.hidden THEN NULL ELSE u.phone END AS phone,
    u.organization_id,
    u.department_id,
    u.created_at,
    u.updated_at,
    h.hidden AS is_hidden
FROM users u
CROSS JOIN LATERAL (
    SELECT crm_is_hidden_user(u.id) AS hidden
) h;

-- Visible role descriptions must not mention the hidden role.
UPDATE roles
SET description = 'Protected application administrator role.'
WHERE code = 'superadmin'
  AND description ILIKE '%developer%';

COMMIT;
