/**
 * End-to-end SLA lifecycle scenarios against the real PostgreSQL schema.
 *
 * Every scenario runs inside its own transaction that is ALWAYS rolled back,
 * so nothing is persisted. Pre-existing SLA policies are deactivated inside
 * the transaction to isolate the scenario.
 *
 * Opt-in (needs a migrated database configured in .env):
 *   npm run test:sla:db
 *   or: SLA_DB_TESTS=1 node --test tests/sla/slaScenarios.db.test.js
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const enabled =
  process.env.SLA_DB_TESTS === "1" ||
  process.env.npm_lifecycle_event === "test:sla:db";

const { default: database } = enabled
  ? await import("../../src/database/postgres.js")
  : { default: null };
const engine = enabled
  ? (await import("../../src/modules/sla/slaEngine.service.js")).default
  : null;
const ticketSla = enabled
  ? (await import("../../src/modules/sla/ticketSla.service.js")).default
  : null;
const repository = enabled
  ? (await import("../../src/modules/sla/sla.repository.js")).default
  : null;

if (enabled) {
  await database.initialize();
  after(() => database.close());
}

const MINUTE = 60_000;
// Monday 2026-03-02 00:00 UTC. Default scenarios use a 24x7 UTC calendar, so
// business seconds equal wall-clock seconds.
const BASE = Date.UTC(2026, 2, 2, 0, 0, 0);
const at = (minutes) => new Date(BASE + minutes * MINUTE);

const suffix = () => randomUUID().slice(0, 8).toUpperCase();

/**
 * Creates isolated reference data in the open transaction:
 * categories CAT1/CAT2/CAT3/OTHER, severities A–F, a RESOLVED status,
 * a 24x7 calendar, a business-hours calendar, and three policies.
 *
 *   P1 (CAT1, 24x7): A=60, B=120, C=30, D=60 disabled, E=untracked, F=no rule
 *   P2 (CAT2, 24x7): A=45
 *   P3 (CAT3, Mon–Fri 09:00–17:00 Asia/Kolkata): A=180
 */
async function createFixtures(client, tx) {
  const id = suffix();
  const one = async (sql, params = []) => (await client.query(sql, params)).rows[0];

  await client.query("UPDATE sla_policies SET is_active = FALSE");

  const user = await one("SELECT id FROM users ORDER BY created_at LIMIT 1");
  const organization = await one("SELECT id FROM organizations LIMIT 1");
  const department = await one("SELECT id FROM departments LIMIT 1");

  const option = (table, code) =>
    one(`INSERT INTO ${table} (code, name) VALUES ($1, $1) RETURNING id`, [code]);

  const categories = {};
  for (const key of ["CAT1", "CAT2", "CAT3", "OTHER"]) {
    categories[key] = (await option("ticket_dependency_categories", `ZZ_${key}_${id}`)).id;
  }

  const severities = {};
  for (const key of ["A", "B", "C", "D", "E", "F"]) {
    severities[key] = (await option("ticket_severities", `ZZ_SEV_${key}_${id}`)).id;
  }

  const statusRow = async (code) =>
    (await one("SELECT id FROM ticket_statuses WHERE code = $1", [code])) ??
    option("ticket_statuses", code);

  const statuses = {
    OPEN: (await statusRow("OPEN")).id,
    CLOSED: (await statusRow("CLOSED")).id,
    RESOLVED: (await statusRow("RESOLVED")).id,
  };

  const allDay = await repository.createCalendar(
    {
      code: `zz_24x7_${id.toLowerCase()}`,
      name: "ZZ 24x7",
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

  const office = await repository.createCalendar(
    {
      code: `zz_office_${id.toLowerCase()}`,
      name: "ZZ Office",
      timezone: "Asia/Kolkata",
      businessHoursPerDay: 8,
      workdayStartTime: "09:00",
      workdayEndTime: "17:00",
      includeSaturday: false,
      includeSunday: false,
      isActive: true,
    },
    tx,
  );

  const severityCode = (key) => `zz_sev_${key.toLowerCase()}_${id.toLowerCase()}`;
  const categoryCode = (key) => `zz_${key.toLowerCase()}_${id.toLowerCase()}`;

  const policy = async (key, calendarId, rules) => {
    const created = await repository.createPolicy(
      {
        code: `zz_${key.toLowerCase()}_${id.toLowerCase()}`,
        name: `ZZ ${key}`,
        triggerFieldKey: "dependency_category",
        triggerValueKey: categoryCode(key === "P1" ? "CAT1" : key === "P2" ? "CAT2" : "CAT3"),
        durationFieldKey: "severity",
        calendarId,
        priority: 100,
        effectiveFrom: "2020-01-01T00:00:00Z",
        isActive: true,
        actorUserId: user.id,
      },
      tx,
    );

    const ruleIds = {};
    for (const [severity, minutes, isEnabled = true] of rules) {
      const rule = await repository.createRule(
        {
          policyId: created.id,
          fieldValueKey: severityCode(severity),
          resolutionMinutes: minutes,
          isEnabled,
        },
        tx,
      );
      ruleIds[severity] = rule.id;
    }

    return { ...created, ruleIds };
  };

  const policies = {
    P1: await policy("P1", allDay.id, [
      ["A", 60],
      ["B", 120],
      ["C", 30],
      ["D", 60, false],
      ["E", null],
    ]),
    P2: await policy("P2", allDay.id, [["A", 45]]),
    P3: await policy("P3", office.id, [["A", 180]]),
  };

  return {
    user,
    organization,
    department,
    categories,
    severities,
    statuses,
    calendars: { allDay, office },
    policies,
  };
}

/** Runs `body` with a fresh fixture set inside a rolled-back transaction. */
function scenario(name, body) {
  test(name, { skip: !enabled && "set SLA_DB_TESTS=1 to run DB scenarios" }, async () => {
    const client = await database.getClient();
    const tx = { client };

    await client.query("BEGIN");

    try {
      const fx = await createFixtures(client, tx);

      const createTicket = async ({
        category = "CAT1",
        severity = "A",
        status = "OPEN",
      } = {}) => {
        const ticketId = randomUUID();

        await client.query(
          `INSERT INTO tickets (
             id, ticket_number, subject, description,
             requester_user_id, created_by_user_id, organization_id, department_id,
             dependency_category_id, severity_id, status_id)
           VALUES ($1, $2, 'SLA scenario', 'SLA scenario', $3, $3, $4, $5, $6, $7, $8)`,
          [
            ticketId,
            `ZZ-${suffix()}`,
            fx.user.id,
            fx.organization.id,
            fx.department.id,
            category ? fx.categories[category] : null,
            severity ? fx.severities[severity] : null,
            fx.statuses[status],
          ],
        );

        const update = async (changes) => {
          const column = {
            category: "dependency_category_id",
            severity: "severity_id",
            status: "status_id",
          };
          const lookup = {
            category: fx.categories,
            severity: fx.severities,
            status: fx.statuses,
          };

          for (const [key, value] of Object.entries(changes)) {
            await client.query(`UPDATE tickets SET ${column[key]} = $2 WHERE id = $1`, [
              ticketId,
              value == null ? null : lookup[key][value],
            ]);
          }
        };

        return {
          id: ticketId,
          update,
          sync: (now) => engine.syncTicket(ticketId, { now, tx }),
          view: (now) => ticketSla.get(ticketId, { now, tx }),
          segments: async () =>
            (
              await client.query(
                `SELECT s.* FROM ticket_sla_segments s
                   JOIN ticket_sla t ON t.id = s.ticket_sla_id
                  WHERE t.ticket_id = $1
                  ORDER BY s.run_number, s.started_at`,
                [ticketId],
              )
            ).rows,
          episodes: async () =>
            (
              await client.query(
                `SELECT e.* FROM ticket_sla_breach_episodes e
                  WHERE e.ticket_id = $1
                  ORDER BY e.run_number, e.episode_number`,
                [ticketId],
              )
            ).rows,
          history: async () =>
            (
              await client.query(
                "SELECT * FROM ticket_sla_run_history WHERE ticket_id = $1 ORDER BY run_number",
                [ticketId],
              )
            ).rows,
        };
      };

      await body({ ...fx, client, tx, createTicket });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
}

const iso = (date) => new Date(date).toISOString();

// ---------------------------------------------------------------------------
// Activation and live counters
// ---------------------------------------------------------------------------

scenario("activation starts a running SLA with the rule target", async ({ createTicket }) => {
  const ticket = await createTicket();
  const runtime = await ticket.sync(at(0));

  assert.equal(runtime.status, "RUNNING");
  assert.equal(Number(runtime.target_resolution_minutes), 60);
  assert.equal(Number(runtime.run_number), 1);
  assert.equal(iso(runtime.activated_at), iso(at(0)));
  assert.equal((await ticket.segments()).length, 1);
});

scenario("live view reports total, current segment and due time", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));

  const view = await ticket.view(at(30));

  assert.equal(view.status, "RUNNING");
  assert.equal(view.elapsed_business_seconds, 1800);
  assert.equal(view.current_segment_elapsed_business_seconds, 1800);
  assert.equal(view.target_business_seconds, 3600);
  assert.equal(view.due_business_seconds, -1800);
  assert.equal(view.remaining_business_seconds, 1800);
  assert.equal(view.overdue_business_seconds, 0);
  assert.equal(view.clock_state, "ADVANCING");
  // 24x7 calendar: the window ends at the next midnight.
  assert.equal(view.next_transition_at, iso(at(24 * 60)));

  // A persisted sync must not double count time.
  await ticket.sync(at(30));
  assert.equal((await ticket.view(at(45))).elapsed_business_seconds, 2700);
});

scenario("repeated syncs are idempotent", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));
  await ticket.sync(at(10));
  await ticket.sync(at(10));
  await ticket.sync(at(10));

  assert.equal((await ticket.segments()).length, 1);
  assert.equal((await ticket.episodes()).length, 0);
  assert.equal((await ticket.view(at(10))).elapsed_business_seconds, 600);
});

// ---------------------------------------------------------------------------
// Breach
// ---------------------------------------------------------------------------

scenario("breach is recorded at the exact crossing time", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));

  const runtime = await ticket.sync(at(75));
  assert.equal(runtime.status, "BREACHED");

  const [episode] = await ticket.episodes();
  assert.equal(iso(episode.breached_at), iso(at(60)));
  assert.equal(Number(episode.elapsed_business_seconds_at_breach), 3600);

  const view = await ticket.view(at(80));
  assert.equal(view.status, "BREACHED");
  assert.equal(view.overdue_business_seconds, 1200);
  assert.equal(view.due_business_seconds, 1200);
  assert.equal(view.remaining_business_seconds, 0);
  assert.equal(iso(view.breached_at), iso(at(60)));

  await ticket.sync(at(90));
  assert.equal((await ticket.episodes()).length, 1, "no duplicate episode");
});

// ---------------------------------------------------------------------------
// Severity (duration) changes
// ---------------------------------------------------------------------------

scenario("severity change keeps total elapsed and starts a new segment", async ({ createTicket }) => {
  const ticket = await createTicket({ severity: "A" });
  await ticket.sync(at(0));

  await ticket.update({ severity: "B" });
  const runtime = await ticket.sync(at(20));

  assert.equal(runtime.status, "RUNNING");
  assert.equal(Number(runtime.target_resolution_minutes), 120);

  const segments = await ticket.segments();
  assert.equal(segments.length, 2);
  assert.equal(segments[0].end_reason, "SEVERITY_CHANGED");
  assert.equal(Number(segments[0].consumed_business_seconds), 1200);
  assert.equal(segments[1].ended_at, null);
  assert.equal(Number(segments[1].target_minutes), 120);

  const view = await ticket.view(at(50));
  assert.equal(view.elapsed_business_seconds, 3000);
  assert.equal(view.current_segment_elapsed_business_seconds, 1800);
  assert.equal(view.current_segment_target_minutes, 120);
  assert.equal(view.due_business_seconds, 3000 - 7200);
});

scenario("severity change to a shorter target breaches against the new target", async ({ createTicket }) => {
  const ticket = await createTicket({ severity: "B" });
  await ticket.sync(at(0));

  await ticket.update({ severity: "C" });
  const runtime = await ticket.sync(at(50));
  assert.equal(runtime.status, "BREACHED");

  const view = await ticket.view(at(60));
  assert.equal(view.target_business_seconds, 1800);
  assert.equal(view.overdue_business_seconds, 3600 - 1800);
  assert.equal(view.current_segment_elapsed_business_seconds, 600);
});

scenario("raising the target clears a breach; lowering it again re-breaches", async ({ createTicket }) => {
  const ticket = await createTicket({ severity: "A" });
  await ticket.sync(at(0));
  await ticket.sync(at(75));

  await ticket.update({ severity: "B" });
  const raised = await ticket.sync(at(75));
  assert.equal(raised.status, "RUNNING");

  const [cleared] = await ticket.episodes();
  assert.equal(cleared.clear_reason, "TARGET_INCREASED");

  const runningView = await ticket.view(at(75));
  assert.equal(runningView.remaining_business_seconds, 7200 - 4500);
  assert.equal(runningView.overdue_business_seconds, 0);

  await ticket.update({ severity: "A" });
  const lowered = await ticket.sync(at(100));
  assert.equal(lowered.status, "BREACHED");
  assert.equal((await ticket.episodes()).length, 2);

  // Overdue is elapsed − current target, not time since the latest episode.
  assert.equal((await ticket.view(at(100))).overdue_business_seconds, 6000 - 3600);
});

scenario("admin changing the rule minutes splits the segment", async ({ createTicket, policies, tx }) => {
  const ticket = await createTicket({ severity: "A" });
  await ticket.sync(at(0));

  await repository.updateRule(policies.P1.ruleIds.A, { resolutionMinutes: 90 }, tx);
  const runtime = await ticket.sync(at(30));

  assert.equal(Number(runtime.target_resolution_minutes), 90);

  const segments = await ticket.segments();
  assert.equal(segments.length, 2);
  assert.equal(segments[0].end_reason, "DURATION_RULE_CHANGED");

  const view = await ticket.view(at(30));
  assert.equal(view.elapsed_business_seconds, 1800);
  assert.equal(view.remaining_business_seconds, 3600);
  assert.equal(view.current_segment_elapsed_business_seconds, 0);
});

// ---------------------------------------------------------------------------
// Not tracked
// ---------------------------------------------------------------------------

scenario("clearing the severity stops tracking and keeps elapsed time", async ({ createTicket }) => {
  const ticket = await createTicket({ severity: "A" });
  await ticket.sync(at(0));

  await ticket.update({ severity: null });
  const notTracked = await ticket.sync(at(20));

  assert.equal(notTracked.status, "NOT_TRACKED");
  assert.equal(Number(notTracked.elapsed_business_seconds), 1200);
  assert.equal(notTracked.duration_field_key, null);
  assert.equal(notTracked.duration_field_value_key, null);

  const segments = await ticket.segments();
  assert.equal(segments[0].end_reason, "NO_VALID_RULE");

  const idle = await ticket.view(at(40));
  assert.equal(idle.elapsed_business_seconds, 1200, "time does not count while not tracked");
  assert.equal(idle.due_business_seconds, null);

  await ticket.update({ severity: "A" });
  const resumed = await ticket.sync(at(40));
  assert.equal(resumed.status, "RUNNING");
  assert.equal(iso(resumed.activated_at), iso(at(0)), "activation time preserved");

  const view = await ticket.view(at(70));
  assert.equal(view.elapsed_business_seconds, 1200 + 1800);
  assert.equal(view.current_segment_elapsed_business_seconds, 1800);
});

scenario("disabled, untracked and missing rules are not tracked", async ({ createTicket }) => {
  for (const severity of ["D", "E", "F"]) {
    const ticket = await createTicket({ severity });
    const runtime = await ticket.sync(at(0));

    assert.equal(runtime.status, "NOT_TRACKED", `severity ${severity}`);
    assert.equal((await ticket.segments()).length, 0);
  }
});

scenario("a ticket matching no policy has no runtime", async ({ createTicket }) => {
  const ticket = await createTicket({ category: "OTHER" });

  assert.equal(await ticket.sync(at(0)), null);
  assert.equal((await ticket.view(at(10))).status, "NOT_TRACKED");
});

// ---------------------------------------------------------------------------
// Pause / policy switch
// ---------------------------------------------------------------------------

scenario("losing the trigger pauses the clock", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));

  await ticket.update({ category: "OTHER" });
  assert.equal((await ticket.sync(at(10))).status, "PAUSED");

  const paused = await ticket.view(at(40));
  assert.equal(paused.elapsed_business_seconds, 600);
  assert.equal(paused.clock_state, "PAUSED");
  assert.equal(paused.current_segment_elapsed_business_seconds, null);

  await ticket.update({ category: "CAT1" });
  assert.equal((await ticket.sync(at(40))).status, "RUNNING");
  assert.equal((await ticket.view(at(50))).elapsed_business_seconds, 1200);
});

scenario("pausing a breached SLA keeps one breach episode", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));
  await ticket.sync(at(70));

  await ticket.update({ category: "OTHER" });
  assert.equal((await ticket.sync(at(70))).status, "PAUSED");
  assert.equal((await ticket.view(at(100))).overdue_business_seconds, 600);

  await ticket.update({ category: "CAT1" });
  assert.equal((await ticket.sync(at(100))).status, "BREACHED");
  assert.equal((await ticket.episodes()).length, 1);
  assert.equal((await ticket.view(at(110))).overdue_business_seconds, 1200);
});

scenario("moving to another policy's trigger starts a new run", async ({ createTicket, policies }) => {
  const ticket = await createTicket({ category: "CAT1" });
  await ticket.sync(at(0));

  await ticket.update({ category: "CAT2" });
  const runtime = await ticket.sync(at(10));

  assert.equal(runtime.status, "RUNNING");
  assert.equal(Number(runtime.run_number), 2);
  assert.equal(runtime.sla_policy_id, policies.P2.id);
  assert.equal(Number(runtime.target_resolution_minutes), 45);

  const [run1] = await ticket.history();
  assert.equal(run1.status, "STOPPED");
  assert.equal(Number(run1.elapsed_business_seconds), 600);

  const segments = await ticket.segments();
  assert.equal(segments[0].end_reason, "POLICY_CHANGED");

  assert.equal((await ticket.view(at(20))).elapsed_business_seconds, 600);
});

// ---------------------------------------------------------------------------
// Completion and reopen
// ---------------------------------------------------------------------------

scenario("resolving completes the SLA and archives the run", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));

  await ticket.update({ status: "RESOLVED" });
  const runtime = await ticket.sync(at(30));

  assert.equal(runtime.status, "COMPLETED");
  assert.equal(Number(runtime.elapsed_business_seconds), 1800);
  assert.equal(iso(runtime.completed_at), iso(at(30)));

  const [archived] = await ticket.history();
  assert.equal(archived.status, "COMPLETED");
  assert.equal(Number(archived.elapsed_business_seconds), 1800);

  const view = await ticket.view(at(500));
  assert.equal(view.elapsed_business_seconds, 1800, "terminal runs are frozen");
  assert.equal(view.clock_state, "TERMINAL");
});

scenario("closing a breached ticket keeps the breach and closes the episode", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));
  await ticket.sync(at(70));

  await ticket.update({ status: "CLOSED" });
  const runtime = await ticket.sync(at(80));

  assert.equal(runtime.status, "COMPLETED");
  assert.equal(iso(runtime.breached_at), iso(at(60)));

  const [episode] = await ticket.episodes();
  assert.equal(episode.clear_reason, "TICKET_CLOSED");
  assert.equal((await ticket.view(at(90))).overdue_business_seconds, 1200);
});

scenario("reopening a completed ticket starts a fresh run", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));
  await ticket.update({ status: "RESOLVED" });
  await ticket.sync(at(30));

  await ticket.update({ status: "OPEN" });
  const runtime = await ticket.sync(at(40));

  assert.equal(runtime.status, "RUNNING");
  assert.equal(Number(runtime.run_number), 2);
  assert.equal((await ticket.view(at(50))).elapsed_business_seconds, 600);
  assert.equal((await ticket.history())[0].status, "COMPLETED");
});

scenario("a ticket created resolved completes immediately", async ({ createTicket }) => {
  const ticket = await createTicket({ status: "RESOLVED" });
  const runtime = await ticket.sync(at(0));

  assert.equal(runtime.status, "COMPLETED");
  assert.equal(Number(runtime.elapsed_business_seconds), 0);
});

scenario("resolving while paused completes with the paused elapsed time", async ({ createTicket }) => {
  const ticket = await createTicket();
  await ticket.sync(at(0));
  await ticket.update({ category: "OTHER" });
  await ticket.sync(at(10));

  await ticket.update({ status: "RESOLVED" });
  const runtime = await ticket.sync(at(30));

  assert.equal(runtime.status, "COMPLETED");
  assert.equal(Number(runtime.elapsed_business_seconds), 600);
});

// ---------------------------------------------------------------------------
// Business-hours calendar
// ---------------------------------------------------------------------------

scenario("business hours, weekends and frozen holidays", async ({ createTicket, calendars, client, tx }) => {
  // Monday 2026-03-09 is a holiday, known before activation.
  await repository.createHoliday(
    { calendarId: calendars.office.id, holidayDate: "2026-03-09", name: "ZZ Holiday" },
    tx,
  );

  const ist = (value) => new Date(`${value}+05:30`);
  const ticket = await createTicket({ category: "CAT3", severity: "A" });

  // Friday 16:00 IST: one business hour left in the day.
  await ticket.sync(ist("2026-03-06T16:00:00"));

  const holidayView = await ticket.view(ist("2026-03-09T12:00:00"));
  assert.equal(holidayView.elapsed_business_seconds, 3600);
  assert.equal(holidayView.clock_state, "WAITING_FOR_BUSINESS_HOURS");
  assert.equal(holidayView.next_transition_at, iso(ist("2026-03-10T09:00:00")));

  // Target 180 min: 1h Friday + 2h Tuesday → breach Tuesday 11:00 IST.
  const breached = await ticket.sync(ist("2026-03-10T12:00:00"));
  assert.equal(breached.status, "BREACHED");
  assert.equal(iso(breached.breached_at), iso(ist("2026-03-10T11:00:00")));
  assert.equal((await ticket.view(ist("2026-03-10T12:00:00"))).overdue_business_seconds, 3600);

  // A holiday added after activation does not change this run.
  await repository.createHoliday(
    { calendarId: calendars.office.id, holidayDate: "2026-03-11", name: "ZZ Later" },
    tx,
  );
  await client.query("SELECT 1");
  assert.equal(
    (await ticket.view(ist("2026-03-11T10:00:00"))).elapsed_business_seconds,
    (1 + 8 + 1) * 3600,
  );
});
