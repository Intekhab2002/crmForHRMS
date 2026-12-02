/**
 * Report queries against the real PostgreSQL schema and the real SLA engine.
 *
 * Every scenario runs in its own transaction that is ALWAYS rolled back, so
 * nothing is persisted. Fixtures are isolated by a dedicated SLA policy.
 *
 * Opt-in (needs a migrated database configured in .env):
 *   npm run test:reports:db
 *   or: REPORT_DB_TESTS=1 node --test tests/reports/reportCutoff.db.test.js
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const enabled =
  process.env.REPORT_DB_TESTS === "1" ||
  process.env.npm_lifecycle_event === "test:reports:db";

const load = async (path) => (enabled ? (await import(path)).default : null);

const database = await load("../../src/database/postgres.js");
const engine = await load("../../src/modules/sla/slaEngine.service.js");
const slaRepository = await load("../../src/modules/sla/sla.repository.js");
const reportRepository = await load("../../src/modules/reports/reports.repository.js");
const runQuery = enabled ? await import("../../src/modules/reports/queries/reportRun.query.js") : null;
const compliance = enabled
  ? await import("../../src/modules/reports/handlers/slaCompliance.handler.js")
  : null;
const ticketDetails = enabled
  ? await import("../../src/modules/reports/handlers/slaTicketDetails.handler.js")
  : null;

if (enabled) {
  await database.initialize();
  after(() => database.close());
}

const MINUTE = 60_000;
// Monday 2026-03-02 00:00 UTC; the fixture calendar is 24x7 UTC, so business
// minutes equal wall-clock minutes.
const BASE = Date.UTC(2026, 2, 2, 0, 0, 0);
const at = (minutes) => new Date(BASE + minutes * MINUTE);
const iso = (minutes) => at(minutes).toISOString();
const suffix = () => randomUUID().slice(0, 8).toUpperCase();

/** One 24x7 policy: category CAT, severity A = 60 minutes. */
async function createFixtures(client, tx) {
  const id = suffix();
  const lower = id.toLowerCase();
  const one = async (sql, params = []) => (await client.query(sql, params)).rows[0];

  await client.query("UPDATE sla_policies SET is_active = FALSE");

  const user = await one("SELECT id FROM users ORDER BY created_at LIMIT 1");
  const organization = await one("SELECT id FROM organizations LIMIT 1");
  const department = await one("SELECT id FROM departments LIMIT 1");
  const option = (table, code) =>
    one(`INSERT INTO ${table} (code, name) VALUES ($1, $1) RETURNING id`, [code]);

  const category = await option("ticket_dependency_categories", `ZZ_CAT_${id}`);
  const severity = await option("ticket_severities", `ZZ_SEV_A_${id}`);
  const status = async (code) =>
    (await one("SELECT id FROM ticket_statuses WHERE code = $1", [code])) ??
    option("ticket_statuses", code);

  const calendar = await slaRepository.createCalendar(
    {
      code: `zz_rpt_24x7_${lower}`,
      name: "ZZ Report 24x7",
      timezone: "UTC",
      businessHoursPerDay: 24,
      workdayStartTime: "00:00",
      workdayEndTime: "24:00",
      includeSaturday: true,
      includeSunday: true,
      isActive: true,
    },
    tx,
  );

  const policy = await slaRepository.createPolicy(
    {
      code: `zz_rpt_${lower}`,
      name: "ZZ Report Policy",
      triggerFieldKey: "dependency_category",
      triggerValueKey: `zz_cat_${lower}`,
      durationFieldKey: "severity",
      calendarId: calendar.id,
      priority: 100,
      effectiveFrom: "2020-01-01T00:00:00Z",
      isActive: true,
      actorUserId: user.id,
    },
    tx,
  );

  await slaRepository.createRule(
    { policyId: policy.id, fieldValueKey: `zz_sev_a_${lower}`, resolutionMinutes: 60, isEnabled: true },
    tx,
  );

  return {
    user,
    organization,
    department,
    category,
    severity,
    policy,
    statuses: { OPEN: (await status("OPEN")).id, RESOLVED: (await status("RESOLVED")).id },
  };
}

function scenario(name, body) {
  test(name, { skip: !enabled && "set REPORT_DB_TESTS=1 to run report DB tests" }, async () => {
    const client = await database.getClient();
    const tx = { client };
    await client.query("BEGIN");

    try {
      const fx = await createFixtures(client, tx);

      const createTicket = async () => {
        const ticketId = randomUUID();
        await client.query(
          `INSERT INTO tickets (
             id, ticket_number, subject, description,
             requester_user_id, created_by_user_id, organization_id, department_id,
             dependency_category_id, severity_id, status_id)
           VALUES ($1, $2, 'Report scenario', 'Report scenario', $3, $3, $4, $5, $6, $7, $8)`,
          [
            ticketId,
            `ZZ-${suffix()}`,
            fx.user.id,
            fx.organization.id,
            fx.department.id,
            fx.category.id,
            fx.severity.id,
            fx.statuses.OPEN,
          ],
        );

        return {
          id: ticketId,
          sync: (minutes) => engine.syncTicket(ticketId, { now: at(minutes), tx }),
          resolve: () =>
            client.query("UPDATE tickets SET status_id = $2 WHERE id = $1", [
              ticketId,
              fx.statuses.RESOLVED,
            ]),
        };
      };

      const reportInput = (cutoffMinutes, overrides = {}) => ({
        period: "CUSTOM",
        timezone: "UTC",
        periodStart: "2026-03-01T00:00:00.000Z",
        periodEnd: "2026-04-01T00:00:00.000Z",
        dataCutoff: iso(cutoffMinutes),
        policyIds: [fx.policy.id],
        severityKeys: [],
        statuses: [],
        ...overrides,
      });

      await body({ fx, client, tx, createTicket, reportInput });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
}

/** Ticket activated at 0, breached at 60, resolved (and archived) at 90. */
async function createFinishedLateTicket(createTicket) {
  const ticket = await createTicket();
  await ticket.sync(0);
  await ticket.sync(70);
  await ticket.resolve();
  await ticket.sync(90);
  return ticket;
}

scenario("an archived run that finished after the cut-off is reported as at the cut-off", async ({ client, tx, createTicket, reportInput }) => {
  const ticket = await createFinishedLateTicket(createTicket);

  const archived = await client.query(
    "SELECT status FROM ticket_sla_run_history WHERE ticket_id = $1",
    [ticket.id],
  );
  assert.equal(archived.rows.length, 1, "precondition: the run is archived");

  const [atThirty] = await runQuery.listRuns(reportInput(30), tx);
  assert.equal(atThirty.source, "HISTORY");
  assert.equal(atThirty.status, "RUNNING");
  assert.equal(atThirty.elapsed_business_minutes, 30);
  assert.equal(atThirty.remaining_business_minutes, 30);
  assert.equal(atThirty.completed_at, null, "completion after the cut-off is hidden");
  assert.equal(atThirty.breached_at, null, "breach after the cut-off is hidden");

  const [atSeventyFive] = await runQuery.listRuns(reportInput(75), tx);
  assert.equal(atSeventyFive.status, "BREACHED");
  assert.equal(atSeventyFive.elapsed_business_minutes, 75);
  assert.equal(atSeventyFive.completed_at, null);

  const [afterFinish] = await runQuery.listRuns(reportInput(120), tx);
  assert.equal(afterFinish.status, archived.rows[0].status, "recorded state once finished");
  assert.equal(Number(afterFinish.elapsed_business_minutes), 90);
});

scenario("archiving does not change a report's numbers", async ({ tx, createTicket, reportInput }) => {
  await createFinishedLateTicket(createTicket); // archived
  const live = await createTicket(); // never archived
  await live.sync(0);

  const runs = await runQuery.listRuns(reportInput(30), tx);
  assert.equal(runs.length, 2);

  const bySource = Object.fromEntries(runs.map((run) => [run.source, run]));
  for (const field of ["status", "elapsed_business_minutes", "remaining_business_minutes"]) {
    assert.equal(bySource.HISTORY[field], bySource.RUNTIME[field], field);
  }
});

scenario("the status filter applies to the status at the cut-off", async ({ tx, createTicket, reportInput }) => {
  await createFinishedLateTicket(createTicket);

  assert.equal((await runQuery.listRuns(reportInput(30, { statuses: ["RUNNING"] }), tx)).length, 1);
  assert.equal((await runQuery.listRuns(reportInput(30, { statuses: ["COMPLETED"] }), tx)).length, 0);
  assert.equal((await runQuery.listRuns(reportInput(30, { statuses: ["BREACHED"] }), tx)).length, 0);
});

scenario("the compliance dataset reconciles on real data", async ({ tx, createTicket, reportInput }) => {
  await createFinishedLateTicket(createTicket);
  const met = await createTicket();
  await met.sync(0);
  await met.resolve();
  await met.sync(20);

  const data = await compliance.buildComplianceDataset(reportInput(120), tx);

  assert.equal(data.runs.length, 2);
  assert.equal(data.compliance.metRuns, 1);
  assert.equal(data.compliance.breachedRuns, 1);
  assert.equal(data.compliance.complianceRate, 50);
  assert.equal(data.reconciliation.status, "PASS", JSON.stringify(data.reconciliation.checks));
  assert.ok(data.segments.length >= 2);
  assert.equal(data.breachEpisodes.length, 1);

  const severityTotals = data.severityPerformance.reduce(
    (sum, row) => ({ met: sum.met + row.met, breached: sum.breached + row.breached }),
    { met: 0, breached: 0 },
  );
  assert.deepEqual(severityTotals, { met: 1, breached: 1 });
});

scenario("segments and episodes after the cut-off are excluded", async ({ tx, createTicket, reportInput }) => {
  await createFinishedLateTicket(createTicket);

  const data = await compliance.buildComplianceDataset(reportInput(30), tx);

  assert.equal(data.breachEpisodes.length, 0, "the breach at 60 is after the cut-off");
  assert.ok(data.segments.every((segment) => new Date(segment.started_at) <= at(30)));
  assert.equal(data.compliance.eligibleRuns, 0);
  assert.equal(data.compliance.runningRuns, 1);
});

scenario("the ticket details dataset uses the same cut-off view", async ({ tx, createTicket, reportInput }) => {
  await createFinishedLateTicket(createTicket);

  const { ticketDetails: [row] } = await ticketDetails.buildTicketDetailsDataset(reportInput(30), tx);

  assert.equal(row.status, "RUNNING");
  assert.equal(row.elapsedMinutes, 30);
  assert.equal(row.breachCount, 0);
  assert.equal(row.dueAt, iso(60));
  assert.ok(row.ticketCreatedAt, "ticket fields come from the run query");
});

scenario("a completed report can be deleted only through the delete path", async ({ client, tx, fx }) => {
  // Apply migration 046 inside this (rolled back) transaction.
  const { readFile } = await import("node:fs/promises");
  const migration = await readFile(
    new URL("../../migration/046_report_delete_permission.sql", import.meta.url),
    "utf8",
  );
  await client.query(migration.replace(/^\s*BEGIN;\s*$/m, "").replace(/^\s*COMMIT;\s*$/m, ""));

  const permission = await client.query(
    `SELECT r.code FROM role_permissions rp
       JOIN roles r ON r.id = rp.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE p.code = 'reports:delete'`,
  );
  assert.ok(permission.rows.some((row) => row.code.toLowerCase() === "superadmin"));

  const definition = await reportRepository.findDefinition("SLA_COMPLIANCE", tx);
  const reportId = `ZZ-RPT-${suffix()}`;
  const run = await reportRepository.createRun(
    {
      reportId,
      definitionId: definition.id,
      reportCode: "SLA_COMPLIANCE",
      reportVersion: "1.1",
      calculationVersion: "SLA-CALC-2.0",
      periodStart: "2026-03-01T00:00:00.000Z",
      periodEnd: "2026-04-01T00:00:00.000Z",
      dataCutoff: "2026-04-01T00:00:00.000Z",
      timezone: "UTC",
      filters: {},
      parameters: {},
      requestedByUserId: fx.user.id,
    },
    tx,
  );
  await reportRepository.createArtifact(
    {
      reportRunId: run.id,
      artifactType: "PDF",
      fileName: `${reportId}.pdf`,
      mimeType: "application/pdf",
      storageKey: `${reportId}/${reportId}.pdf`,
      fileSizeBytes: 10,
      sha256: "a".repeat(64),
    },
    tx,
  );
  await client.query("UPDATE report_runs SET status = 'COMPLETED' WHERE id = $1", [run.id]);

  // Finalized evidence is still protected against ordinary deletes.
  await client.query("SAVEPOINT plain_delete");
  await assert.rejects(
    client.query("DELETE FROM report_artifacts WHERE report_run_id = $1", [run.id]),
    /immutable/,
  );
  await client.query("ROLLBACK TO SAVEPOINT plain_delete");

  const { createReportDeletion } = await import(
    "../../src/modules/reports/services/reportDeletion.js"
  );
  const removed = [];
  const deletion = createReportDeletion({
    repository: reportRepository,
    storage: {
      remove: async (key) => removed.push(key),
      removeReport: async (id) => removed.push(`${id}/`),
    },
    runInTransaction: (work) => work(tx),
    logger: { info() {}, warn() {} },
  });

  assert.deepEqual(await deletion.deleteRun(run.id, fx.user.id), { id: run.id, reportId });
  assert.deepEqual(removed.sort(), [`${reportId}/`, `${reportId}/${reportId}.pdf`]);

  const left = await client.query(
    `SELECT (SELECT COUNT(*) FROM report_runs WHERE id = $1)::int AS runs,
            (SELECT COUNT(*) FROM report_artifacts WHERE report_run_id = $1)::int AS artifacts`,
    [run.id],
  );
  assert.deepEqual(left.rows[0], { runs: 0, artifacts: 0 });
});

scenario("a queued report cannot be deleted", async ({ tx, fx }) => {
  const definition = await reportRepository.findDefinition("SLA_COMPLIANCE", tx);
  const run = await reportRepository.createRun(
    {
      reportId: `ZZ-RPT-${suffix()}`,
      definitionId: definition.id,
      reportCode: "SLA_COMPLIANCE",
      reportVersion: "1.1",
      calculationVersion: "SLA-CALC-2.0",
      periodStart: "2026-03-01T00:00:00.000Z",
      periodEnd: "2026-04-01T00:00:00.000Z",
      dataCutoff: "2026-04-01T00:00:00.000Z",
      timezone: "UTC",
      filters: {},
      parameters: {},
      requestedByUserId: fx.user.id,
    },
    tx,
  );

  const { createReportDeletion } = await import(
    "../../src/modules/reports/services/reportDeletion.js"
  );
  const deletion = createReportDeletion({
    repository: reportRepository,
    storage: { remove: async () => {}, removeReport: async () => {} },
    runInTransaction: (work) => work(tx),
    logger: { info() {}, warn() {} },
  });

  await assert.rejects(deletion.deleteRun(run.id, fx.user.id), { code: "REPORT_RUN_IN_PROGRESS" });
  assert.ok(await reportRepository.getRun(run.id, tx), "the queued run is untouched");
});

scenario("stale PROCESSING runs are failed and the requester name resolves", async ({ client, tx, fx }) => {
  const definition = await reportRepository.findDefinition("SLA_COMPLIANCE", tx);
  assert.ok(definition, "precondition: SLA_COMPLIANCE is registered");

  const run = await reportRepository.createRun(
    {
      reportId: `ZZ-RPT-${suffix()}`,
      definitionId: definition.id,
      reportCode: "SLA_COMPLIANCE",
      reportVersion: "1.1",
      calculationVersion: "SLA-CALC-2.0",
      periodStart: "2026-03-01T00:00:00.000Z",
      periodEnd: "2026-04-01T00:00:00.000Z",
      dataCutoff: "2026-04-01T00:00:00.000Z",
      timezone: "UTC",
      filters: {},
      parameters: {},
      requestedByUserId: fx.user.id,
    },
    tx,
  );

  await client.query(
    "UPDATE report_runs SET status = 'PROCESSING', started_at = NOW() - INTERVAL '2 hours' WHERE id = $1",
    [run.id],
  );

  const failed = await reportRepository.failStaleRuns(
    { olderThanMs: 60 * 60 * 1000, errorCode: "REPORT_WORKER_INTERRUPTED", errorMessage: "Interrupted." },
    tx,
  );
  assert.ok(failed.some((row) => row.id === run.id));

  const after = await reportRepository.getRunWithArtifacts(run.id, tx);
  assert.equal(after.status, "FAILED");
  assert.equal(after.error_code, "REPORT_WORKER_INTERRUPTED");

  const name = await reportRepository.findRequesterDisplayName(fx.user.id, tx);
  assert.equal(typeof name, "string");
  assert.ok(name.length > 0);
});
