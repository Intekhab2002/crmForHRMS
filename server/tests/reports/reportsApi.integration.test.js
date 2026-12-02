/**
 * Reports HTTP API, end to end through Express.
 *
 * Real: router, route order, Zod validation, controller, streaming download,
 * global error middleware, and (in the last suite) the real authentication
 * middleware. Faked: the report service and the permission lookup, so no
 * database is needed.
 */
import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import express from "express";

import AppError from "../../src/helpers/AppError.js";
import errorMiddleware from "../../src/middleware/error.middleware.js";
import defaultReportsRouter, {
  createReportsRouter,
} from "../../src/modules/reports/reports.routes.js";
import { createReportsController } from "../../src/modules/reports/reports.controller.js";

const RUN_ID = "11111111-1111-4111-8111-111111111111";
const ALL_PERMISSIONS = "reports:read,reports:generate,reports:download,reports:delete";
const PDF_BYTES = Buffer.from("%PDF-1.7 fake report body");

/** Records calls; each method can be overridden per test via `service.next`. */
function createFakeService() {
  const calls = [];
  const overrides = {};
  const record = (name, fallback) => async (...args) => {
    calls.push({ name, args });
    return overrides[name] ? overrides[name](...args) : fallback(...args);
  };

  return {
    calls,
    overrides,
    service: {
      listDefinitions: record("listDefinitions", () => [{ code: "SLA_COMPLIANCE" }]),
      getDefinition: record("getDefinition", (code) => ({ code })),
      preview: record("preview", (code, body) => ({ reportCode: code, echo: body })),
      createGenerationRun: record("createGenerationRun", (code) => ({
        id: RUN_ID,
        report_id: "SLA-RPT-2026-11-000001",
        status: "QUEUED",
        report_code: code,
      })),
      listRuns: record("listRuns", () => ({ rows: [{ id: RUN_ID }], total: 41 })),
      getRun: record("getRun", (id) => ({ id, artifacts: [] })),
      deleteRun: record("deleteRun", (id) => ({ id, reportId: "SLA-RPT-2026-11-000001" })),
      openArtifact: record("openArtifact", () => ({
        artifact: {
          id: "artifact-1",
          artifact_type: "PDF",
          file_name: "SLA-RPT-2026-11-000001.pdf",
          mime_type: "application/pdf",
          sha256: "a".repeat(64),
        },
        file: { size: PDF_BYTES.length, createStream: () => Readable.from([PDF_BYTES]) },
      })),
    },
  };
}

const fakeAuthenticate = (req, res, next) => {
  const userId = req.get("x-test-user");
  if (!userId) {
    return next(
      AppError.unauthorized("Authentication is required.", {
        code: "AUTH_ACCESS_TOKEN_REQUIRED",
      }),
    );
  }
  req.auth = {
    userId,
    permissions: (req.get("x-test-permissions") ?? "").split(",").filter(Boolean),
  };
  return next();
};

const fakeRequirePermission = (permission) => (req, res, next) =>
  req.auth.permissions.includes(permission)
    ? next()
    : next(AppError.forbidden("Access denied.", { code: "RBAC_ACCESS_DENIED" }));

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };

async function startServer(router) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.use("/api/v1/reports", router);
  app.use(errorMiddleware);

  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });

  const base = `http://127.0.0.1:${server.address().port}/api/v1/reports`;
  return { server, base };
}

let fake;
let enqueued;
let base;
let server;

before(async () => {
  // The global error middleware prints every error; keep test output clean.
  mock.method(console, "error", () => {});

  fake = createFakeService();
  enqueued = [];

  const router = createReportsRouter({
    authenticate: fakeAuthenticate,
    requirePermission: fakeRequirePermission,
    controller: createReportsController({
      service: fake.service,
      enqueue: (id) => enqueued.push(id),
      logger: silentLogger,
    }),
  });

  ({ server, base } = await startServer(router));
});

after(() => new Promise((resolve) => server.close(resolve)));

function request(path, { method = "GET", body, user = "user-1", permissions = ALL_PERMISSIONS, headers = {} } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(user && { "x-test-user": user }),
      ...(permissions && { "x-test-permissions": permissions }),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

const ENDPOINTS = [
  { method: "GET", path: "/", permission: "reports:read" },
  { method: "GET", path: "/SLA_COMPLIANCE", permission: "reports:read" },
  { method: "POST", path: "/SLA_COMPLIANCE/preview", permission: "reports:read", body: { period: "CURRENT_MONTH" } },
  { method: "POST", path: "/SLA_COMPLIANCE/generate", permission: "reports:generate", body: { period: "CURRENT_MONTH" } },
  { method: "GET", path: "/runs", permission: "reports:read" },
  { method: "GET", path: `/runs/${RUN_ID}`, permission: "reports:read" },
  { method: "GET", path: `/runs/${RUN_ID}/artifacts/pdf`, permission: "reports:download" },
  { method: "DELETE", path: `/runs/${RUN_ID}`, permission: "reports:delete" },
];

describe("reports API - authentication and authorization", () => {
  for (const endpoint of ENDPOINTS) {
    it(`${endpoint.method} ${endpoint.path} requires authentication`, async () => {
      const callsBefore = fake.calls.length;
      const response = await request(endpoint.path, { ...endpoint, user: null, permissions: null });

      assert.equal(response.status, 401);
      assert.equal((await response.json()).code, "AUTH_ACCESS_TOKEN_REQUIRED");
      assert.equal(fake.calls.length, callsBefore, "service must not be reached");
    });

    it(`${endpoint.method} ${endpoint.path} requires ${endpoint.permission}`, async () => {
      const others = ALL_PERMISSIONS.split(",").filter((code) => code !== endpoint.permission);
      const response = await request(endpoint.path, { ...endpoint, permissions: others.join(",") });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, "RBAC_ACCESS_DENIED");
    });
  }

  it("checks authentication before validating input", async () => {
    const response = await request("/runs/not-a-uuid", { user: null, permissions: null });
    assert.equal(response.status, 401);
  });
});

describe("reports API - happy paths", () => {
  it("previews with normalized, de-duplicated filters", async () => {
    const response = await request("/SLA_COMPLIANCE/preview", {
      method: "POST",
      body: {
        period: "CURRENT_MONTH",
        statuses: ["BREACHED", "BREACHED", "RUNNING"],
        severityKeys: ["  high  "],
        unexpected: "stripped",
      },
    });

    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.deepEqual(data.echo, {
      period: "CURRENT_MONTH",
      statuses: ["BREACHED", "RUNNING"],
      severityKeys: ["high"],
      policyIds: [],
    });
  });

  it("queues a generation and wakes the worker", async () => {
    const response = await request("/SLA_COMPLIANCE/generate", {
      method: "POST",
      body: { period: "PREVIOUS_MONTH" },
    });

    assert.equal(response.status, 201);
    const { data } = await response.json();
    assert.deepEqual(data, {
      id: RUN_ID,
      reportId: "SLA-RPT-2026-11-000001",
      status: "QUEUED",
      reportCode: "SLA_COMPLIANCE",
    });
    assert.deepEqual(enqueued.at(-1), RUN_ID);

    const call = fake.calls.findLast((entry) => entry.name === "createGenerationRun");
    assert.equal(call.args[2], "user-1", "the authenticated user is recorded as requester");
  });

  it("paginates run history", async () => {
    const response = await request("/runs?page=2&limit=20&status=COMPLETED");
    assert.equal(response.status, 200);

    const { meta } = await response.json();
    assert.deepEqual(
      {
        page: meta.page,
        limit: meta.limit,
        total: meta.total,
        totalPages: meta.totalPages,
        hasNextPage: meta.hasNextPage,
        hasPreviousPage: meta.hasPreviousPage,
      },
      { page: 2, limit: 20, total: 41, totalPages: 3, hasNextPage: true, hasPreviousPage: true },
    );
  });

  it("routes /runs/:runId to the run, not to a report code", async () => {
    const response = await request(`/runs/${RUN_ID}`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.id, RUN_ID);
  });

  it("deletes a report as the authenticated user", async () => {
    const response = await request(`/runs/${RUN_ID}`, { method: "DELETE" });

    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, {
      id: RUN_ID,
      reportId: "SLA-RPT-2026-11-000001",
    });

    const call = fake.calls.findLast((entry) => entry.name === "deleteRun");
    assert.deepEqual(call.args, [RUN_ID, "user-1"]);
  });

  it("rejects a delete with a non-UUID run id", async () => {
    const response = await request("/runs/1%20OR%201=1", { method: "DELETE" });
    assert.equal(response.status, 422);
  });

  it("passes through 409 when the report is still being generated", async () => {
    fake.overrides.deleteRun = () => {
      throw AppError.conflict("This report is still being generated.", {
        code: "REPORT_RUN_IN_PROGRESS",
      });
    };

    try {
      const response = await request(`/runs/${RUN_ID}`, { method: "DELETE" });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, "REPORT_RUN_IN_PROGRESS");
    } finally {
      delete fake.overrides.deleteRun;
    }
  });

  it("streams a download with integrity and no-cache headers", async () => {
    const response = await request(`/runs/${RUN_ID}/artifacts/pdf`);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.equal(Number(response.headers.get("content-length")), PDF_BYTES.length);
    assert.equal(response.headers.get("x-report-sha256"), "a".repeat(64));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.match(
      response.headers.get("content-disposition"),
      /^attachment; filename="SLA-RPT-2026-11-000001\.pdf"$/,
    );
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), PDF_BYTES);
  });
});

describe("reports API - input validation", () => {
  const invalid = [
    ["non-UUID run id", `/runs/123`, {}],
    ["unknown artifact type", `/runs/${RUN_ID}/artifacts/exe`, {}],
    ["path traversal in artifact type", `/runs/${RUN_ID}/artifacts/..%2F..%2Fetc`, {}],
    ["lower-case or injected report code", "/sla_compliance'%3B--", {}],
    ["page beyond range", "/runs?page=0", {}],
    ["limit beyond range", "/runs?limit=1000", {}],
    ["unknown run status", "/runs?status=DELETED", {}],
  ];

  for (const [name, path] of invalid) {
    it(`rejects ${name}`, async () => {
      const response = await request(path);
      assert.equal(response.status, 422);
      assert.equal((await response.json()).success, false);
    });
  }

  const invalidBodies = [
    ["missing period", {}],
    ["unknown period", { period: "LAST_DECADE" }],
    ["CUSTOM without dates", { period: "CUSTOM" }],
    ["non-ISO date", { period: "CUSTOM", periodStart: "01/11/2026", periodEnd: "2026-12-01T00:00:00Z" }],
    ["invalid timezone", { period: "CURRENT_MONTH", timezone: "Not/AZone" }],
    ["non-UUID policy id", { period: "CURRENT_MONTH", policyIds: ["1 OR 1=1"] }],
    ["unknown SLA status", { period: "CURRENT_MONTH", statuses: ["'; DROP TABLE report_runs; --"] }],
    ["too many severity keys", { period: "CURRENT_MONTH", severityKeys: Array.from({ length: 101 }, (_, i) => `k${i}`) }],
    ["wrong types", { period: "CURRENT_MONTH", policyIds: "not-an-array" }],
    ["null body values", { period: null }],
  ];

  for (const [name, body] of invalidBodies) {
    it(`rejects a preview with ${name}`, async () => {
      const callsBefore = fake.calls.length;
      const response = await request("/SLA_COMPLIANCE/preview", { method: "POST", body });

      assert.equal(response.status, 422);
      assert.equal(fake.calls.length, callsBefore, "invalid input must not reach the service");
    });
  }

  it("names the missing CUSTOM fields", async () => {
    const response = await request("/SLA_COMPLIANCE/preview", {
      method: "POST",
      body: { period: "CUSTOM", periodStart: "2026-10-01T00:00:00Z" },
    });
    const body = await response.json();

    assert.deepEqual(
      body.errors.map((issue) => issue.path.join(".")),
      ["periodEnd"],
    );
  });

  it("rejects malformed JSON as a client error, not a 500", async () => {
    const response = await request("/SLA_COMPLIANCE/preview", {
      method: "POST",
      body: '{"period": "CURRENT_MONTH"',
    });

    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "INVALID_REQUEST_BODY");
  });

  it("rejects an oversized body with 413", async () => {
    const response = await request("/SLA_COMPLIANCE/preview", {
      method: "POST",
      body: { period: "CURRENT_MONTH", padding: "x".repeat(200 * 1024) },
    });

    assert.equal(response.status, 413);
    assert.equal((await response.json()).code, "PAYLOAD_TOO_LARGE");
  });

  it("does not let __proto__ in the body pollute objects", async () => {
    const response = await request("/SLA_COMPLIANCE/preview", {
      method: "POST",
      body: '{"period":"CURRENT_MONTH","__proto__":{"polluted":true}}',
    });

    assert.equal(response.status, 200);
    assert.equal({}.polluted, undefined);
    const { data } = await response.json();
    assert.equal(Object.hasOwn(data.echo, "__proto__"), false);
  });
});

describe("reports API - failures", () => {
  it("returns 404 with a code when the artifact file is gone", async () => {
    fake.overrides.openArtifact = () => {
      throw AppError.notFound("Report artifact file is no longer available.", {
        code: "REPORT_ARTIFACT_MISSING",
      });
    };

    try {
      const response = await request(`/runs/${RUN_ID}/artifacts/xlsx`);
      assert.equal(response.status, 404);
      assert.equal((await response.json()).code, "REPORT_ARTIFACT_MISSING");
    } finally {
      delete fake.overrides.openArtifact;
    }
  });

  it("does not leak database details on an unexpected failure", async () => {
    fake.overrides.preview = () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:5432 password=hunter2");
    };

    try {
      const response = await request("/SLA_COMPLIANCE/preview", {
        method: "POST",
        body: { period: "CURRENT_MONTH" },
      });
      const text = await response.text();

      assert.equal(response.status, 500);
      assert.doesNotMatch(text, /ECONNREFUSED|hunter2|10\.0\.0\.5/);
    } finally {
      delete fake.overrides.preview;
    }
  });

  it("maps a row-limit rejection to 400 with its code", async () => {
    fake.overrides.preview = () => {
      throw AppError.badRequest("Report contains 300000 rows.", {
        code: "REPORT_ROW_LIMIT_EXCEEDED",
      });
    };

    try {
      const response = await request("/SLA_COMPLIANCE/preview", {
        method: "POST",
        body: { period: "CURRENT_MONTH" },
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, "REPORT_ROW_LIMIT_EXCEEDED");
    } finally {
      delete fake.overrides.preview;
    }
  });

  it("survives a stream that fails after the download started", async () => {
    fake.overrides.openArtifact = () => ({
      artifact: {
        id: "artifact-1",
        artifact_type: "PDF",
        file_name: "broken.pdf",
        mime_type: "application/pdf",
        sha256: "b".repeat(64),
      },
      file: {
        size: 1_000_000,
        createStream: () =>
          new Readable({
            read() {
              this.push(Buffer.alloc(16));
              this.destroy(new Error("EIO: disk read failed"));
            },
          }),
      },
    });

    try {
      await assert.rejects(async () => {
        const response = await request(`/runs/${RUN_ID}/artifacts/pdf`);
        await response.arrayBuffer();
      });

      // The server is still healthy afterwards.
      const healthy = await request("/");
      assert.equal(healthy.status, 200);
    } finally {
      delete fake.overrides.openArtifact;
    }
  });
});

describe("reports API - production wiring", () => {
  let production;

  before(async () => {
    production = await startServer(defaultReportsRouter);
  });

  after(() => new Promise((resolve) => production.server.close(resolve)));

  for (const endpoint of ENDPOINTS) {
    it(`${endpoint.method} ${endpoint.path} is protected by the real authentication`, async () => {
      const response = await fetch(`${production.base}${endpoint.path}`, {
        method: endpoint.method,
        headers: { "Content-Type": "application/json" },
        body: endpoint.body ? JSON.stringify(endpoint.body) : undefined,
      });

      assert.equal(response.status, 401);
    });
  }

  it("rejects a forged token signed with another secret", async () => {
    const { default: jwt } = await import("jsonwebtoken");
    const forged = jwt.sign({ sub: "x", sid: "y", type: "access" }, "z".repeat(64), {
      algorithm: "HS256",
      expiresIn: "5m",
    });

    const response = await fetch(`${production.base}/runs`, {
      headers: { Authorization: `Bearer ${forged}` },
    });
    assert.equal(response.status, 401);
  });
});
