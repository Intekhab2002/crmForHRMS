import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";

import {
  normalizeReportInput,
  resolveReportingWindow,
  restoreReportInput,
} from "../../src/modules/reports/services/reportPeriod.js";

// 17 Nov 2026 13:06 IST.
const NOW = DateTime.fromISO("2026-11-17T07:36:00.000Z", { zone: "utc" });
const at = (now = NOW) => ({ now, maxPeriodDays: 366 });

describe("reporting window - preset periods", () => {
  it("CURRENT_MONTH ends the data at now, in the report timezone", () => {
    const window = resolveReportingWindow(
      { period: "CURRENT_MONTH", timezone: "Asia/Kolkata" },
      at(),
    );

    assert.deepEqual(window, {
      timezone: "Asia/Kolkata",
      periodStart: "2026-10-31T18:30:00.000Z",
      periodEnd: "2026-11-30T18:30:00.000Z",
      dataCutoff: "2026-11-17T07:36:00.000Z",
    });
  });

  it("PREVIOUS_MONTH cuts off at the end of that month", () => {
    const window = resolveReportingWindow({ period: "PREVIOUS_MONTH", timezone: "UTC" }, at());

    assert.deepEqual(window, {
      timezone: "UTC",
      periodStart: "2026-10-01T00:00:00.000Z",
      periodEnd: "2026-11-01T00:00:00.000Z",
      dataCutoff: "2026-11-01T00:00:00.000Z",
    });
  });

  it("rejects an invalid timezone", () => {
    assert.throws(
      () => resolveReportingWindow({ period: "CURRENT_MONTH", timezone: "Mars/Olympus" }, at()),
      { statusCode: 422, message: "Reporting timezone is invalid." },
    );
  });
});

describe("reporting window - custom periods", () => {
  const custom = (overrides) => ({
    period: "CUSTOM",
    timezone: "UTC",
    periodStart: "2026-10-01T00:00:00.000Z",
    periodEnd: "2026-11-01T00:00:00.000Z",
    ...overrides,
  });

  it("defaults the cut-off to the period end for a past period", () => {
    assert.equal(
      resolveReportingWindow(custom(), at()).dataCutoff,
      "2026-11-01T00:00:00.000Z",
    );
  });

  it("caps the cut-off at now for a period still in progress", () => {
    // Previously the cut-off was the future period end, so running SLAs were
    // charged business time that had not happened yet.
    const window = resolveReportingWindow(
      custom({ periodStart: "2026-11-01T00:00:00.000Z", periodEnd: "2026-12-01T00:00:00.000Z" }),
      at(),
    );

    assert.equal(window.periodEnd, "2026-12-01T00:00:00.000Z");
    assert.equal(window.dataCutoff, "2026-11-17T07:36:00.000Z");
  });

  it("accepts an explicit cut-off after the period end", () => {
    const window = resolveReportingWindow(
      custom({ dataCutoff: "2026-11-05T00:00:00.000Z" }),
      at(),
    );
    assert.equal(window.dataCutoff, "2026-11-05T00:00:00.000Z");
  });

  it("rejects a cut-off before the period end", () => {
    assert.throws(
      () => resolveReportingWindow(custom({ dataCutoff: "2026-10-15T00:00:00.000Z" }), at()),
      /dataCutoff must be on or after periodEnd/,
    );
  });

  it("rejects a cut-off in the future, tolerating small clock skew", () => {
    assert.throws(
      () => resolveReportingWindow(custom({ dataCutoff: "2026-11-18T00:00:00.000Z" }), at()),
      /cannot be in the future/,
    );

    const skewed = resolveReportingWindow(
      custom({ dataCutoff: NOW.plus({ minutes: 2 }).toISO() }),
      at(),
    );
    assert.equal(skewed.dataCutoff, "2026-11-17T07:36:00.000Z");
  });

  it("rejects a period that starts in the future", () => {
    assert.throws(
      () =>
        resolveReportingWindow(
          custom({ periodStart: "2026-12-01T00:00:00.000Z", periodEnd: "2027-01-01T00:00:00.000Z" }),
          at(),
        ),
      /cannot start in the future/,
    );
  });

  it("rejects an empty or inverted period", () => {
    for (const periodEnd of ["2026-10-01T00:00:00.000Z", "2026-09-01T00:00:00.000Z"]) {
      assert.throws(() => resolveReportingWindow(custom({ periodEnd }), at()), {
        statusCode: 422,
        message: "Reporting period is invalid.",
      });
    }
  });

  it("rejects missing or malformed dates", () => {
    assert.throws(
      () => resolveReportingWindow(custom({ periodStart: undefined }), at()),
      /requires periodStart and periodEnd/,
    );
    assert.throws(
      () => resolveReportingWindow(custom({ periodStart: "not-a-date" }), at()),
      /Reporting period is invalid/,
    );
  });

  it("rejects a period longer than the configured maximum", () => {
    assert.throws(
      () =>
        resolveReportingWindow(
          custom({ periodStart: "2024-01-01T00:00:00.000Z", periodEnd: "2026-01-01T00:00:00.000Z" }),
          at(),
        ),
      { code: "REPORT_PERIOD_TOO_LONG" },
    );
  });

  it("accepts Date objects as well as ISO strings", () => {
    const window = resolveReportingWindow(
      custom({
        periodStart: new Date("2026-10-01T00:00:00.000Z"),
        periodEnd: new Date("2026-11-01T00:00:00.000Z"),
      }),
      at(),
    );
    assert.equal(window.periodStart, "2026-10-01T00:00:00.000Z");
  });
});

describe("report input normalization", () => {
  it("fills missing filters with empty lists", () => {
    const input = normalizeReportInput({ period: "PREVIOUS_MONTH", timezone: "UTC" }, at());

    assert.deepEqual(input.policyIds, []);
    assert.deepEqual(input.severityKeys, []);
    assert.deepEqual(input.statuses, []);
    assert.equal(input.period, "PREVIOUS_MONTH");
  });

  it("restores the exact stored window of a queued run", () => {
    // A CURRENT_MONTH run queued on 30 Nov and processed on 1 Dec must still
    // report November up to the stored cut-off.
    const restored = restoreReportInput({
      parameters: { period: "CURRENT_MONTH" },
      timezone: "UTC",
      period_start: new Date("2026-11-01T00:00:00.000Z"),
      period_end: new Date("2026-12-01T00:00:00.000Z"),
      data_cutoff: new Date("2026-11-30T23:59:00.000Z"),
      filters: { policyIds: ["p1"], severityKeys: ["high"], statuses: [] },
    });

    assert.deepEqual(restored, {
      period: "CURRENT_MONTH",
      timezone: "UTC",
      periodStart: "2026-11-01T00:00:00.000Z",
      periodEnd: "2026-12-01T00:00:00.000Z",
      dataCutoff: "2026-11-30T23:59:00.000Z",
      policyIds: ["p1"],
      severityKeys: ["high"],
      statuses: [],
    });
  });

  it("tolerates runs persisted without filters or parameters", () => {
    const restored = restoreReportInput({
      timezone: "UTC",
      period_start: "2026-10-01T00:00:00.000Z",
      period_end: "2026-11-01T00:00:00.000Z",
      data_cutoff: "2026-11-01T00:00:00.000Z",
    });

    assert.equal(restored.period, "CUSTOM");
    assert.deepEqual(restored.policyIds, []);
  });
});
