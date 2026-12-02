/**
 * The Developer role and its accounts must never be visible to anyone.
 *
 * Runs against the real database inside a transaction that is ALWAYS rolled
 * back. Migration 044 is (re)applied inside the transaction, and Developer
 * activity (created/assigned ticket, comment, history event) is seeded so the
 * display paths are exercised even when the Developer has no real activity.
 *
 * Opt-in:  npm run test:rbac:db
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const enabled =
  process.env.RBAC_DB_TESTS === "1" ||
  process.env.npm_lifecycle_event === "test:rbac:db";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, "../..");
const load = async (p) => import(new URL(`file:///${path.join(serverRoot, p).replace(/\\/g, "/")}`));

let ctx = null;

before(async () => {
  if (!enabled) return;

  const { default: database, pool } = await load("src/database/postgres.js");
  await database.initialize();

  const client = await database.getClient();
  const tx = { client };
  await client.query("BEGIN");

  const migration = fs
    .readFileSync(path.join(serverRoot, "migration/044_hide_developer_identity.sql"), "utf8")
    .replace(/^\s*BEGIN;\s*$/m, "")
    .replace(/^\s*COMMIT;\s*$/m, "");
  await client.query(migration);

  const dev = (
    await client.query(
      `SELECT u.id, u.username, u.email, u.first_name, u.last_name
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
        WHERE r.code = 'developer'
        LIMIT 1`,
    )
  ).rows[0];
  const devRole = (await client.query("SELECT id FROM roles WHERE code = 'developer'")).rows[0];
  const ticket = (await client.query("SELECT id FROM tickets ORDER BY created_at LIMIT 1")).rows[0];

  const repos = {
    users: (await load("src/modules/users/user.repository.js")).default,
    roles: (await load("src/modules/roles/role.repository.js")).default,
    tickets: (await load("src/modules/tickets/ticket.repository.js")).default,
    comments: (await load("src/modules/ticketComments/ticketComment.repository.js")).default,
    lifecycle: (await load("src/modules/tickets/ticketLifecycle.repository.js")).default,
    ticketDashboard: (await load("src/modules/dashboard/queries/ticketDashboard.query.js")).default,
    managementDashboard: await load("src/modules/dashboard/queries/managementDashboard.query.js"),
    exports: await load("src/modules/tickets/export/ticketExport.repository.js"),
    hidden: await load("src/modules/rbac/hiddenIdentity.js"),
  };

  if (dev && ticket) {
    await client.query(
      "UPDATE tickets SET created_by_user_id = $2, assigned_user_id = $2 WHERE id = $1",
      [ticket.id, dev.id],
    );
    await repos.comments.createComment(ticket.id, dev.id, "hidden-identity audit comment", tx);
    await repos.lifecycle.create(
      {
        id: randomUUID(),
        ticketId: ticket.id,
        actorUserId: dev.id,
        eventType: "ASSIGNMENT",
        eventAction: "UPDATED",
        fieldName: "assigned_to",
        newValue: dev.id,
      },
      tx,
    );
  }

  const secrets = dev
    ? [dev.username, dev.email, dev.first_name, dev.last_name, "developer", "Developer"]
        .filter((value) => value && String(value).trim().length >= 3)
        .map(String)
    : [];

  ctx = { database, pool, client, tx, dev, devRole, ticket, repos, secrets };
});

after(async () => {
  if (!ctx) return;
  await ctx.client.query("ROLLBACK");
  ctx.client.release();
  await ctx.database.close();
});

/** Asserts that no Developer identity string appears in the value. */
function assertNoLeak(value, label) {
  const text = JSON.stringify(value ?? null);
  const found = ctx.secrets.filter((secret) => text.includes(secret));
  assert.equal(found.length, 0, `${label} reveals the hidden identity`);
}

const scenario = (name, body) =>
  test(name, { skip: !enabled && "set RBAC_DB_TESTS=1 (npm run test:rbac:db)" }, async (t) => {
    if (!ctx.dev) return t.skip("no Developer account in this database");
    await body(ctx);
  });

scenario("leak detector recognizes the Developer identity", ({ dev, secrets }) => {
  assert.ok(secrets.some((secret) => JSON.stringify(dev).includes(secret)));
});

scenario("user list and count exclude the Developer", async ({ repos, tx, dev }) => {
  const users = await repos.users.findUsers(100, 0, {}, tx);
  const total = await repos.users.countUsers({}, tx);

  assert.ok(!users.some((user) => user.id === dev.id));
  assert.equal(total, users.length);
  assertNoLeak(users, "user list");
});

scenario("role list, count and descriptions never mention the Developer", async ({ repos, tx, devRole }) => {
  const roles = await repos.roles.findRoles({ limit: 100, offset: 0 }, tx);
  const total = await repos.roles.countRoles({}, tx);

  assert.ok(!roles.some((role) => role.id === devRole.id));
  assert.equal(total, roles.length);
  assertNoLeak(roles, "role list");
});

scenario("Developer is not assignable and role membership is hidden", async ({ repos, tx, dev, devRole }) => {
  assert.equal(await repos.hidden.isHiddenUser(dev.id, tx), true);
  assert.equal((await repos.roles.findRoleUsers(devRole.id, tx)).length, 0);
  assert.equal(await repos.roles.countVisibleRoleUsers(devRole.id, tx), 0);
  assert.ok(!(await repos.tickets.getAssignableUsers(tx)).some((user) => user.id === dev.id));
  assert.equal(await repos.tickets.findUserForAssignment(dev.id, tx), null);
});

scenario("ticket detail, comments and history show System instead", async ({ repos, tx, ticket }) => {
  const detail = await repos.tickets.findTicketById(ticket.id, tx);
  assertNoLeak(detail, "ticket detail");
  assert.match(JSON.stringify(detail), /System/);

  const comments = await repos.comments.listComments(ticket.id, tx);
  assert.ok(comments.some((comment) => JSON.stringify(comment).includes("hidden-identity audit comment")));
  assertNoLeak(
    comments.map(({ comment, body, content, ...rest }) => rest),
    "comment authors",
  );

  assertNoLeak(await repos.lifecycle.findByTicket(ticket.id, tx), "ticket history");
});

scenario("dashboards and export never reveal the Developer", async ({ repos, tx, pool, client, ticket }) => {
  assertNoLeak(
    await repos.ticketDashboard.fetchTicketDimensionDistribution("assignedTo", {}, tx),
    "assigned-to dashboard",
  );
  assertNoLeak(
    await repos.ticketDashboard.fetchTicketDimensionDistribution("createdBy", {}, tx),
    "created-by dashboard",
  );
  assertNoLeak(await repos.managementDashboard.fetchSlaByAgent({}, tx), "SLA by agent");

  // The export reads through the pool; route it to this transaction.
  const original = pool.query.bind(pool);
  pool.query = (text, params) => client.query(text, params);
  try {
    const rows = await repos.exports.fetchTicketExportBatch({
      mode: "selected",
      ticketIds: [ticket.id],
      upperBound: new Date(Date.now() + 86_400_000),
      limit: 10,
    });
    assert.equal(rows.length, 1);
    assertNoLeak(rows, "ticket export");
  } finally {
    pool.query = original;
  }
});
