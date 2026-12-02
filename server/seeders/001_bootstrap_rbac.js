/**
 * ============================================================================
 * CRM for HRMS
 * Initial RBAC Bootstrap Seeder
 * ============================================================================
 *
 * File:
 *     server/seeders/001_bootstrap_rbac.js
 *
 * Purpose:
 *     Bootstrap the minimum RBAC data required by the CRM for HRMS
 *     application.
 *
 * Initial system state:
 *
 *     Roles:
 *         - developer
 *         - superadmin
 *
 *     Users:
 *         - exactly one Developer bootstrap user
 *
 *     Super Admin users:
 *         - none
 *
 *     Permissions:
 *         - complete system permission catalog
 *
 *     Role permissions:
 *         - Developer receives every system permission.
 *         - Super Admin receives normal application permissions.
 *
 * IMPORTANT:
 *
 *     Only Developer and Super Admin are fixed semantic roles.
 *
 *     The following roles MUST NOT be created by this seeder:
 *
 *         admin
 *         manager
 *         agent
 *         customer
 *
 *     Those are normal/custom roles and must be created through the
 *     application role-management workflow.
 *
 * Characteristics:
 *     - Idempotent.
 *     - Transactional.
 *     - Production-safe.
 *     - Does not reset existing passwords.
 *     - Does not create duplicate users.
 *     - Does not create operational roles.
 *     - Does not delete application data.
 *
 * ============================================================================
 */

import { randomUUID } from "node:crypto";

import appConfig from "../src/config/app.config.js";
import database from "../src/database/postgres.js";
import { executeTransaction } from "../src/database/transaction.js";
import { getQueryExecutor } from "../src/database/queryExecutor.js";
import passwordService from "../src/modules/auth/auth.password.js";
import authConstants from "../src/modules/auth/auth.constants.js";
import logger from "../src/config/logger.js";

const { AUTH_ACCOUNT_STATUS } = authConstants;

/**
 * ============================================================================
 * Fixed System Roles
 * ============================================================================
 *
 * These are the ONLY roles created by the bootstrap seeder.
 *
 * Their semantic codes are immutable.
 *
 * Display names are also protected by the database because these two roles
 * represent fixed system identities.
 */

const SYSTEM_ROLES = Object.freeze([
  Object.freeze({
    code: "developer",
    name: "Developer",
    description:
      "Protected highest-authority system role used for system administration, bootstrap and recovery.",
  }),

  Object.freeze({
    code: "superadmin",
    name: "Super Administrator",
    description:
      "Protected application administrator role.",
  }),
]);

/**
 * ============================================================================
 * System Permissions
 * ============================================================================
 *
 * Permission codes are stable machine-readable authorization identifiers.
 *
 * Do NOT use role names in authorization logic.
 */

const SYSTEM_PERMISSIONS = Object.freeze([
  // -------------------------------------------------------------------------
  // User Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "user:read",
    name: "Read Users",
    description: "View user records.",
    resource: "user",
    action: "read",
  }),

  Object.freeze({
    code: "user:navigation",
    name: "User Management Navigation",
    description: "Controls visibility of the User Management navigation item.",
    resource: "user",
    action: "navigation",
  }),

  Object.freeze({
    code: "user:create",
    name: "Create Users",
    description: "Create new users.",
    resource: "user",
    action: "create",
  }),

  Object.freeze({
    code: "user:update",
    name: "Update Users",
    description: "Update existing users.",
    resource: "user",
    action: "update",
  }),

  Object.freeze({
    code: "user:delete",
    name: "Delete Users",
    description: "Delete users where permitted by business rules.",
    resource: "user",
    action: "delete",
  }),

  // -------------------------------------------------------------------------
  // Role Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "role:read",
    name: "Read Roles",
    description: "View roles.",
    resource: "role",
    action: "read",
  }),

  Object.freeze({
    code: "role:navigation",
    name: "Role Management Navigation",
    description: "Controls visibility of the Role Management navigation item.",
    resource: "role",
    action: "navigation",
  }),

  Object.freeze({
    code: "role:create",
    name: "Create Roles",
    description: "Create normal application roles.",
    resource: "role",
    action: "create",
  }),

  Object.freeze({
    code: "role:update",
    name: "Update Roles",
    description: "Update normal application roles.",
    resource: "role",
    action: "update",
  }),

  Object.freeze({
    code: "role:delete",
    name: "Delete Roles",
    description: "Delete normal application roles where permitted.",
    resource: "role",
    action: "delete",
  }),

  // -------------------------------------------------------------------------
  // Permission Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "permission:read",
    name: "Read Permissions",
    description: "View permissions.",
    resource: "permission",
    action: "read",
  }),

  Object.freeze({
    code: "permission:create",
    name: "Create Permissions",
    description: "Create application permissions where permitted.",
    resource: "permission",
    action: "create",
  }),

  Object.freeze({
    code: "permission:update",
    name: "Update Permissions",
    description: "Update application permissions where permitted.",
    resource: "permission",
    action: "update",
  }),

  Object.freeze({
    code: "permission:delete",
    name: "Delete Permissions",
    description: "Delete application permissions where permitted.",
    resource: "permission",
    action: "delete",
  }),

  // -------------------------------------------------------------------------
  // Organization Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "organization:read",
    name: "Read Organizations",
    description: "View organization records.",
    resource: "organization",
    action: "read",
  }),

  Object.freeze({
    code: "organization:create",
    name: "Create Organizations",
    description: "Create organizations.",
    resource: "organization",
    action: "create",
  }),

  Object.freeze({
    code: "organization:update",
    name: "Update Organizations",
    description: "Update organization records.",
    resource: "organization",
    action: "update",
  }),

  Object.freeze({
    code: "organization:delete",
    name: "Delete Organizations",
    description: "Deactivate organizations where permitted.",
    resource: "organization",
    action: "delete",
  }),

  // -------------------------------------------------------------------------
  // Ticket Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "ticket:read",
    name: "Read Tickets",
    description: "View tickets.",
    resource: "ticket",
    action: "read",
  }),

  Object.freeze({
    code: "ticket:navigation",
    name: "Ticket Management Navigation",
    description:
      "Controls visibility of the Ticket Management navigation item.",
    resource: "ticket",
    action: "navigation",
  }),
  Object.freeze({
    code: "ticket:export",
    name: "Export Tickets",
    description: "Export tickets accessible to the authenticated user.",
    resource: "ticket",
    action: "export",
  }),

  Object.freeze({
    code: "ticket:create",
    name: "Create Tickets",
    description: "Create tickets.",
    resource: "ticket",
    action: "create",
  }),

  Object.freeze({
    code: "ticket:update",
    name: "Update Tickets",
    description: "Update tickets.",
    resource: "ticket",
    action: "update",
  }),

  Object.freeze({
    code: "ticket:assign",
    name: "Assign Tickets",
    description: "Assign and reassign tickets.",
    resource: "ticket",
    action: "assign",
  }),

  Object.freeze({
    code: "ticket:comment",
    name: "Comment on Tickets",
    description: "Add comments to tickets.",
    resource: "ticket",
    action: "comment",
  }),

  Object.freeze({
    code: "ticket:attachment",
    name: "Manage Ticket Attachments",
    description: "Upload, view, download, and delete ticket attachments.",
    resource: "ticket",
    action: "attachment",
  }),

  Object.freeze({
    code: "ticket:resolve",
    name: "Resolve Tickets",
    description: "Resolve tickets.",
    resource: "ticket",
    action: "resolve",
  }),

  Object.freeze({
    code: "ticket:close",
    name: "Close Tickets",
    description: "Close tickets.",
    resource: "ticket",
    action: "close",
  }),

  //-------------------------------------------------------------------------
  //Option Management
  //-------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Option Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "option:read",
    name: "Read Options",
    description: "View configurable select options.",
    resource: "option",
    action: "read",
  }),

  Object.freeze({
    code: "option:navigation",
    name: "Option Management Navigation",
    description:
      "Controls visibility of the Option Management navigation item.",
    resource: "option",
    action: "navigation",
  }),
  Object.freeze({
    code: "option:create",
    name: "Create Options",
    description: "Create configurable select options.",
    resource: "option",
    action: "create",
  }),

  Object.freeze({
    code: "option:update",
    name: "Update Options",
    description: "Update configurable select options.",
    resource: "option",
    action: "update",
  }),

  Object.freeze({
    code: "option:delete",
    name: "Delete Options",
    description: "Deactivate configurable select options.",
    resource: "option",
    action: "delete",
  }),

  // -------------------------------------------------------------------------
  // SLA Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "sla:read",
    name: "Read SLA",
    description: "View SLA configuration and information.",
    resource: "sla",
    action: "read",
  }),

  Object.freeze({
    code: "sla:create",
    name: "Create SLA",
    description: "Create SLA policies.",
    resource: "sla",
    action: "create",
  }),

  Object.freeze({
    code: "sla:navigation",
    name: "SLA Navigation",
    description: "Controls visibility of the top-level SLA navigation item.",
    resource: "sla",
    action: "navigation",
  }),

  Object.freeze({
    code: "sla:update",
    name: "Update SLA",
    description: "Update SLA policies.",
    resource: "sla",
    action: "update",
  }),

  Object.freeze({
    code: "sla:delete",
    name: "Delete SLA",
    description: "Delete SLA policies where permitted.",
    resource: "sla",
    action: "delete",
  }),

  Object.freeze({
    code: "sla:activate",
    name: "Activate SLA",
    description: "Activate or deactivate SLA policies and calendars.",
    resource: "sla",
    action: "activate",
  }),

  Object.freeze({
    code: "sla:calendar_read",
    name: "Read SLA Calendars",
    description: "View SLA business calendars and holidays.",
    resource: "sla",
    action: "calendar_read",
  }),

  Object.freeze({
    code: "sla:calendar_create",
    name: "Create SLA Calendar",
    description: "Create SLA business calendars.",
    resource: "sla",
    action: "calendar_create",
  }),

  Object.freeze({
    code: "sla:calendar_update",
    name: "Update SLA Calendar",
    description: "Update SLA business calendar settings.",
    resource: "sla",
    action: "calendar_update",
  }),

  Object.freeze({
    code: "sla:calendar_delete",
    name: "Delete SLA Calendar",
    description: "Delete or safely deactivate SLA calendars.",
    resource: "sla",
    action: "calendar_delete",
  }),

  Object.freeze({
    code: "sla:holiday_read",
    name: "Read SLA Holidays",
    description: "View SLA calendar holidays.",
    resource: "sla",
    action: "holiday_read",
  }),

  Object.freeze({
    code: "sla:holiday_create",
    name: "Create SLA Holiday",
    description: "Create SLA calendar holidays.",
    resource: "sla",
    action: "holiday_create",
  }),

  Object.freeze({
    code: "sla:holiday_update",
    name: "Update SLA Holiday",
    description: "Update SLA calendar holidays.",
    resource: "sla",
    action: "holiday_update",
  }),

  Object.freeze({
    code: "sla:holiday_delete",
    name: "Delete SLA Holiday",
    description: "Delete SLA calendar holidays.",
    resource: "sla",
    action: "holiday_delete",
  }),

  Object.freeze({
    code: "sla:recalculate",
    name: "Recalculate Ticket SLA",
    description: "Recalculate a ticket SLA for administrative diagnostics.",
    resource: "sla",
    action: "recalculate",
  }),

  // -------------------------------------------------------------------------
  // Dashboard
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "dashboard:read",
    name: "Read Dashboard",
    description: "Access the dashboard module.",
    resource: "dashboard",
    action: "read",
  }),

  Object.freeze({
    code: "dashboard:navigation",
    name: "Dashboard Navigation",
    description: "Controls visibility of the Dashboard navigation item.",
    resource: "dashboard",
    action: "navigation",
  }),

  Object.freeze({
    code: "dashboard_operational:read",
    name: "Read Operational Dashboard",
    description: "View the operational dashboard.",
    resource: "dashboard_operational",
    action: "read",
  }),

  Object.freeze({
    code: "dashboard_management:read",
    name: "Read Management Dashboard",
    description: "View the management dashboard.",
    resource: "dashboard_management",
    action: "read",
  }),

  Object.freeze({
    code: "dashboard_professional:read",
    name: "Read Professional Dashboard",
    description: "View the professional dashboard.",
    resource: "dashboard_professional",
    action: "read",
  }),

  Object.freeze({
    code: "dashboard_executive:read",
    name: "Read Executive Dashboard",
    description: "View the executive dashboard.",
    resource: "dashboard_executive",
    action: "read",
  }),

  Object.freeze({
    code: "dashboard_audit:read",
    name: "Read Audit Dashboard",
    description: "View the audit dashboard.",
    resource: "dashboard_audit",
    action: "read",
  }),

  //--------------------------------------------------------------------------
  //Report
  //--------------------------------------------------------------------------
  Object.freeze({
    code: "reports:read",
    name: "View Reports",
    description:
      "View report definitions, generated report history and run details.",
    resource: "reports",
    action: "read",
  }),

  Object.freeze({
    code: "reports:navigation",
    name: "Reports Navigation",
    description: "Controls visibility of the Reports navigation item.",
    resource: "reports",
    action: "navigation",
  }),
  Object.freeze({
    code: "reports:generate",
    name: "Generate Reports",
    description:
      "Generate SLA reports using the configured reporting definitions.",
    resource: "reports",
    action: "generate",
  }),

  Object.freeze({
    code: "reports:download",
    name: "Download Reports",
    description: "Download finalized report artifacts.",
    resource: "reports",
    action: "download",
  }),

  Object.freeze({
    code: "reports:delete",
    name: "Delete Reports",
    description:
      "Permanently delete generated reports and their PDF and Excel files.",
    resource: "reports",
    action: "delete",
  }),

  // -------------------------------------------------------------------------
  // Contact Management
  // -------------------------------------------------------------------------

  Object.freeze({
    code: "contact:read",
    name: "Read Contacts",
    description: "View contacts and their associated ticket counts.",
    resource: "contact",
    action: "read",
  }),

  Object.freeze({
    code: "contact:navigation",
    name: "Contact Management Navigation",
    description: "Controls visibility of the Contacts navigation item.",
    resource: "contact",
    action: "navigation",
  }),

  Object.freeze({
    code: "contact:create",
    name: "Create Contacts",
    description: "Create contact records.",
    resource: "contact",
    action: "create",
  }),

  Object.freeze({
    code: "contact:update",
    name: "Update Contacts",
    description: "Update contact records.",
    resource: "contact",
    action: "update",
  }),

  Object.freeze({
    code: "contact:delete",
    name: "Deactivate Contacts",
    description:
      "Deactivate contacts while preserving historical ticket references.",
    resource: "contact",
    action: "delete",
  }),
  Object.freeze({
  code: "contact:restore",
  name: "Reactivate Contacts",
  description:
    "Reactivate previously deactivated contacts while preserving historical ticket references.",
  resource: "contact",
  action: "restore",
}),
]);

/**
 * ============================================================================
 * Permission Groups
 * ============================================================================
 *
 * Super Admin receives normal application permissions.
 *
 * Developer receives every system permission.
 *
 * IMPORTANT:
 *
 * Developer authority itself is not represented by ordinary business
 * permissions. Developer-specific authority is enforced by the server RBAC
 * policy.
 */

const SUPERADMIN_PERMISSION_CODES = Object.freeze(
  SYSTEM_PERMISSIONS.map(({ code }) => code),
);

const DEVELOPER_PERMISSION_CODES = Object.freeze(
  SYSTEM_PERMISSIONS.map(({ code }) => code),
);

/**
 * ============================================================================
 * Seed Configuration
 * ============================================================================
 *
 * All environment access is centralized through app.config.js.
 *
 * The seeder must never read process.env directly.
 */

function getSeedConfiguration() {
  const username = appConfig.seeding?.developerUsername?.trim();

  const email = appConfig.seeding?.developerEmail?.trim();

  const password = appConfig.seeding?.developerPassword;

  const defaultOrganizationCode =
    appConfig.seeding?.defaultOrganizationCode?.trim();

  const defaultOrganizationName =
    appConfig.seeding?.defaultOrganizationName?.trim();

  const defaultOrganizationStatus =
    appConfig.seeding?.defaultOrganizationStatus?.trim();

  if (!username) {
    throw new Error("SEED_DEVELOPER_USERNAME is required.");
  }

  if (!email) {
    throw new Error("SEED_DEVELOPER_EMAIL is required.");
  }

  if (!password) {
    throw new Error("SEED_DEVELOPER_PASSWORD is required.");
  }

  if (password.length < 12) {
    throw new Error(
      "SEED_DEVELOPER_PASSWORD must contain at least 12 characters.",
    );
  }

  if (!defaultOrganizationCode) {
    throw new Error("DEFAULT_ORGANIZATION_CODE is required.");
  }

  if (!defaultOrganizationName) {
    throw new Error("DEFAULT_ORGANIZATION_NAME is required.");
  }

  if (!defaultOrganizationStatus) {
    throw new Error("DEFAULT_ORGANIZATION_STATUS is required.");
  }

  if (!["active", "inactive"].includes(defaultOrganizationStatus)) {
    throw new Error(
      "DEFAULT_ORGANIZATION_STATUS must be either 'active' or 'inactive'.",
    );
  }

  return Object.freeze({
    username,
    email,
    password,
    defaultOrganizationCode,
    defaultOrganizationName,
    defaultOrganizationStatus,
  });
}

/**
 * ============================================================================
 * Environment Validation
 * ============================================================================
 */

function validateEnvironment() {
  if (
    appConfig.app.environment !== "development" &&
    appConfig.app.environment !== "production"
  ) {
    throw new Error(
      "RBAC bootstrap seeder can only run in development or production environments.",
    );
  }
}

/**
 * ============================================================================
 * Static Definition Validation
 * ============================================================================
 */

function validateRbacDefinitions() {
  const roleCodes = new Set(SYSTEM_ROLES.map(({ code }) => code));

  if (roleCodes.size !== SYSTEM_ROLES.length) {
    throw new Error("Duplicate system role code detected.");
  }

  if (!roleCodes.has("developer") || !roleCodes.has("superadmin")) {
    throw new Error("Developer and Super Admin system roles are mandatory.");
  }

  if (SYSTEM_ROLES.length !== 2) {
    throw new Error("Bootstrap seeder must contain exactly two system roles.");
  }

  const permissionCodes = new Set(SYSTEM_PERMISSIONS.map(({ code }) => code));

  if (permissionCodes.size !== SYSTEM_PERMISSIONS.length) {
    throw new Error("Duplicate system permission code detected.");
  }

  for (const permission of SYSTEM_PERMISSIONS) {
    if (permission.code !== `${permission.resource}:${permission.action}`) {
      throw new Error(
        `Permission code/resource/action mismatch: ${permission.code}`,
      );
    }
  }

  for (const permissionCode of SUPERADMIN_PERMISSION_CODES) {
    if (!permissionCodes.has(permissionCode)) {
      throw new Error(`Unknown Super Admin permission: ${permissionCode}`);
    }
  }

  for (const permissionCode of DEVELOPER_PERMISSION_CODES) {
    if (!permissionCodes.has(permissionCode)) {
      throw new Error(`Unknown Developer permission: ${permissionCode}`);
    }
  }
}

/**
 * ============================================================================
 * Role Upsert
 * ============================================================================
 */

async function ensureSystemRole(executor, role) {
  const existingResult = await executor.query(
    `
            SELECT
                id,
                code,
                name,
                description,
                is_system,
                is_immutable,
                is_active
            FROM roles
            WHERE code = $1
            LIMIT 1
        `,
    [role.code],
  );

  if (existingResult.rowCount === 0) {
    const insertResult = await executor.query(
      `
                INSERT INTO roles (
                    id,
                    code,
                    name,
                    description,
                    is_system,
                    is_immutable,
                    is_active
                )
                VALUES (
                    $1,
                    $2,
                    $3,
                    $4,
                    TRUE,
                    TRUE,
                    TRUE
                )
                RETURNING
                    id,
                    code,
                    name,
                    description,
                    is_system,
                    is_immutable,
                    is_active
            `,
      [randomUUID(), role.code, role.name, role.description],
    );

    return insertResult.rows[0];
  }

  const existingRole = existingResult.rows[0];

  if (
    existingRole.is_system !== true ||
    existingRole.is_immutable !== true ||
    existingRole.is_active !== true
  ) {
    throw new Error(
      `Protected role '${role.code}' exists in an invalid state.`,
    );
  }

  if (existingRole.name !== role.name) {
    throw new Error(
      `Protected role '${role.code}' has an invalid name '${existingRole.name}'.`,
    );
  }

  return existingRole;
}

/**
 * ============================================================================
 * Permission Upsert
 * ============================================================================
 */

async function ensureSystemPermission(executor, permission) {
  const result = await executor.query(
    `
            INSERT INTO permissions (
                id,
                code,
                name,
                description,
                resource,
                action,
                is_system,
                is_active
            )
            VALUES (
                $1,
                $2,
                $3,
                $4,
                $5,
                $6,
                TRUE,
                TRUE
            )
            ON CONFLICT (code)
            DO UPDATE SET
                name = EXCLUDED.name,
                description = EXCLUDED.description,
                resource = EXCLUDED.resource,
                action = EXCLUDED.action,
                is_system = TRUE,
                is_active = TRUE,
                updated_at = CURRENT_TIMESTAMP
            RETURNING
                id,
                code,
                name,
                description,
                resource,
                action,
                is_system,
                is_active
        `,
    [
      randomUUID(),
      permission.code,
      permission.name,
      permission.description,
      permission.resource,
      permission.action,
    ],
  );

  return result.rows[0];
}

/**
 * ============================================================================
 * Role Permission Assignment
 * ============================================================================
 */

async function ensureRolePermission(executor, roleId, permissionId) {
  await executor.query(
    `
            INSERT INTO role_permissions (
                role_id,
                permission_id
            )
            VALUES ($1, $2)
            ON CONFLICT (
                role_id,
                permission_id
            )
            DO NOTHING
        `,
    [roleId, permissionId],
  );
}

/**
 * ============================================================================
 * Developer User
 * ============================================================================
 */

async function ensureDeveloperUser(executor, seedConfiguration) {
  const existingResult = await executor.query(
    `
            SELECT
                id,
                username,
                email,
                password_hash,
                status,
                failed_login_attempts,
                locked_until,
                email_verified_at,
                password_changed_at,
                deactivated_at
            FROM users
            WHERE
                LOWER(username) = LOWER($1)
                OR LOWER(email) = LOWER($2)
            LIMIT 1
        `,
    [seedConfiguration.username, seedConfiguration.email],
  );

  if (existingResult.rowCount > 0) {
    const existingUser = existingResult.rows[0];

    if (
      existingUser.username.toLowerCase() !==
        seedConfiguration.username.toLowerCase() ||
      existingUser.email.toLowerCase() !== seedConfiguration.email.toLowerCase()
    ) {
      throw new Error(
        "Developer bootstrap username/email conflicts with an existing user.",
      );
    }

    if (existingUser.status !== AUTH_ACCOUNT_STATUS.ACTIVE) {
      throw new Error("Existing Developer bootstrap user is not active.");
    }

    return existingUser;
  }

  const passwordHash = await passwordService.hashPassword(
    seedConfiguration.password,
  );

  const result = await executor.query(
    `
            INSERT INTO users (
                id,
                username,
                email,
                password_hash,
                status,
                failed_login_attempts,
                locked_until,
                email_verified_at,
                password_changed_at
            )
            VALUES (
                $1,
                $2,
                $3,
                $4,
                $5,
                0,
                NULL,
                NOW(),
                NOW()
            )
            RETURNING
                id,
                username,
                email,
                status,
                failed_login_attempts,
                locked_until,
                email_verified_at,
                password_changed_at,
                deactivated_at
        `,
    [
      randomUUID(),
      seedConfiguration.username,
      seedConfiguration.email,
      passwordHash,
      AUTH_ACCOUNT_STATUS.ACTIVE,
    ],
  );

  return result.rows[0];
}

async function ensureDefaultOrganization(executor, seedConfiguration) {
  const result = await executor.query(
    `
      INSERT INTO organizations (
        id,
        code,
        name,
        description,
        status
      )
      VALUES (
        gen_random_uuid(),
        $1,
        $2,
        $3,
        $4
      )
      ON CONFLICT (LOWER(code))
      DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        status = EXCLUDED.status
      RETURNING
        id,
        code,
        name,
        description,
        status;
    `,
    [
      seedConfiguration.defaultOrganizationCode,
      seedConfiguration.defaultOrganizationName,
      seedConfiguration.defaultOrganizationDescription ?? null,
      seedConfiguration.defaultOrganizationStatus,
    ],
  );

  return result.rows[0];
}

/**
 * ============================================================================
 * Developer Role Assignment
 * ============================================================================
 *
 * The Developer bootstrap account must have exactly the Developer role.
 *
 * Existing role assignments for this specific bootstrap user are removed
 * before the Developer role is assigned.
 *
 * This does not affect any other user.
 */

async function synchronizeDeveloperRole(
  executor,
  developerUserId,
  developerRoleId,
) {
  await executor.query(
    `
            DELETE FROM user_roles
            WHERE user_id = $1
              AND role_id <> $2
        `,
    [developerUserId, developerRoleId],
  );

  await executor.query(
    `
            INSERT INTO user_roles (
                user_id,
                role_id
            )
            VALUES ($1, $2)
            ON CONFLICT (
                user_id,
                role_id
            )
            DO NOTHING
        `,
    [developerUserId, developerRoleId],
  );
}

/**
 * ============================================================================
 * Verify Initial State
 * ============================================================================
 */

async function verifyBootstrapState(
  executor,
  developerUser,
  developerRole,
  superadminRole,
) {
  const developerAssignment = await executor.query(
    `
                SELECT COUNT(*)::INTEGER AS count
                FROM user_roles ur
                INNER JOIN roles r
                    ON r.id = ur.role_id
                WHERE ur.user_id = $1
                  AND r.code = 'developer'
            `,
    [developerUser.id],
  );

  if (developerAssignment.rows[0].count !== 1) {
    throw new Error("Developer bootstrap role assignment validation failed.");
  }

  const developerRoleAssignments = await executor.query(
    `
                SELECT COUNT(*)::INTEGER AS count
                FROM user_roles ur
                WHERE ur.role_id = $1
            `,
    [developerRole.id],
  );

  if (developerRoleAssignments.rows[0].count !== 1) {
    throw new Error("Developer role must have exactly one assigned user.");
  }

  const superadminAssignments = await executor.query(
    `
                SELECT COUNT(*)::INTEGER AS count
                FROM user_roles ur
                WHERE ur.role_id = $1
            `,
    [superadminRole.id],
  );

  if (superadminAssignments.rows[0].count !== 0) {
    logger.debug(
      "Super Admin role already has a user assignment. Existing assignment will be preserved.",
    );
  }

  const roleCountResult = await executor.query(
    `
                SELECT COUNT(*)::INTEGER AS count
                FROM roles
                WHERE code IN (
                    'developer',
                    'superadmin'
                )
            `,
  );

  if (roleCountResult.rows[0].count !== 2) {
    throw new Error("Developer and Super Admin system-role validation failed.");
  }

  logger.info("RBAC bootstrap state validated successfully.", {
    developerUserId: developerUser.id,
    developerRoleId: developerRole.id,
    superadminRoleId: superadminRole.id,
  });
}

/**
 * ============================================================================
 * Main Seeder
 * ============================================================================
 */

async function seedRbac() {
  validateEnvironment();
  validateRbacDefinitions();

  const seedConfiguration = getSeedConfiguration();

  await database.initialize();

  try {
    await executeTransaction(async (transactionContext) => {
      const executor = getQueryExecutor(transactionContext);
      await executor.query("SET LOCAL app.rbac_bootstrap = 'true'");

      /**
       * ------------------------------------------------------------
       * 1. Ensure fixed system roles.
       * ------------------------------------------------------------
       */

      const roles = new Map();

      for (const role of SYSTEM_ROLES) {
        const systemRole = await ensureSystemRole(executor, role);

        roles.set(systemRole.code, systemRole);
      }

      const developerRole = roles.get("developer");

      const superadminRole = roles.get("superadmin");

      if (!developerRole || !superadminRole) {
        throw new Error("Required system roles are unavailable.");
      }

      /**
       * ------------------------------------------------------------
       * 2. Ensure system permissions.
       * ------------------------------------------------------------
       */

      const permissions = new Map();

      for (const permission of SYSTEM_PERMISSIONS) {
        const systemPermission = await ensureSystemPermission(
          executor,
          permission,
        );

        permissions.set(systemPermission.code, systemPermission);
      }

      /**
       * ------------------------------------------------------------
       * 3. Developer permissions.
       * ------------------------------------------------------------
       */

      for (const permissionCode of DEVELOPER_PERMISSION_CODES) {
        const permission = permissions.get(permissionCode);

        if (!permission) {
          throw new Error(
            `Developer permission was not found: ${permissionCode}`,
          );
        }

        await ensureRolePermission(executor, developerRole.id, permission.id);
      }

      /**
       * ------------------------------------------------------------
       * 4. Super Admin permissions.
       * ------------------------------------------------------------
       */

      for (const permissionCode of SUPERADMIN_PERMISSION_CODES) {
        const permission = permissions.get(permissionCode);

        if (!permission) {
          throw new Error(
            `Super Admin permission was not found: ${permissionCode}`,
          );
        }

        await ensureRolePermission(executor, superadminRole.id, permission.id);
      }

      /**
       * ------------------------------------------------------------
       * 5. Ensure Developer bootstrap user.
       * ------------------------------------------------------------
       */

      const developerUser = await ensureDeveloperUser(
        executor,
        seedConfiguration,
      );

      const defaultOrganization = await ensureDefaultOrganization(
        executor,
        seedConfiguration,
      );

      logger.info("Default organization ensured.", {
        organizationId: defaultOrganization.id,
        organizationCode: defaultOrganization.code,
      });

      /**
       * ------------------------------------------------------------
       * 6. Assign Developer role.
       * ------------------------------------------------------------
       */

      await synchronizeDeveloperRole(
        executor,
        developerUser.id,
        developerRole.id,
      );

      /**
       * ------------------------------------------------------------
       * 7. Final verification.
       * ------------------------------------------------------------
       */

      await verifyBootstrapState(
        executor,
        developerUser,
        developerRole,
        superadminRole,
      );

      logger.info("Initial RBAC bootstrap completed.", {
        roleCount: SYSTEM_ROLES.length,
        permissionCount: SYSTEM_PERMISSIONS.length,
        developerUser: developerUser.email,
        superadminUserCount: 0,
      });
    });
  } finally {
    await database.close();
  }
}

/**
 * ============================================================================
 * Process Entry Point
 * ============================================================================
 */

try {
  await seedRbac();

  logger.info("RBAC bootstrap seeder completed successfully.");
} catch (error) {
  logger.error("RBAC bootstrap seeder failed.", {
    message: error.message,
    stack: error.stack,
  });

  process.exitCode = 1;
}
