// Regression tests for the SLA audit fixes. Runs in its own process, so the
// timezone below only affects this file.
process.env.TZ = "America/New_York";

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";

import {
  getBusinessWindow,
  toDateTime,
} from "../../src/modules/sla/businessCalendar.service.js";
import {
  addBusinessMinutes,
  calculateBusinessSeconds,
} from "../../src/modules/sla/businessTime.service.js";
import { calculateLiveRuntime } from "../../src/modules/sla/slaRuntimeCalculator.service.js";
import {
  createCalendarSchema,
  policyConfigurationUpdateSchema,
  updateCalendarSchema,
  updateHolidaySchema,
  updatePolicySchema,
  updateRuleSchema,
} from "../../src/modules/sla/sla.validator.js";
import { parseHolidayWorkbook } from "../../src/modules/sla/slaHoliday.excel.js";
import {
  buildPolicySnapshot,
  readHolidaySnapshot,
} from "../../src/modules/sla/slaSnapshot.js";
import { STANDARD_CALENDAR, policySnapshot } from "./test-fixtures.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const slaDir = path.resolve(here, "../../src/modules/sla");

test("run-history archive INSERT supplies one placeholder per column", async () => {
  const source = await fs.readFile(path.join(slaDir, "sla.repository.js"), "utf8");
  const start = source.indexOf("INSERT INTO ticket_sla_run_history");
  const statement = source.slice(start, source.indexOf("ON CONFLICT", start));

  const columns = statement
    .slice(statement.indexOf("(") + 1, statement.indexOf(")"))
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const placeholders = statement.match(/\$\d+/g) ?? [];

  assert.equal(placeholders.length, columns.length);
});

test("business hours per day limit the working window", () => {
  const calendar = {
    ...STANDARD_CALENDAR,
    workday_end_time: "18:00:00",
    business_hours_per_day: 8,
  };

  const { start, end } = getBusinessWindow("2026-09-18T10:00:00+05:30", calendar);

  assert.equal(start.toFormat("HH:mm"), "09:00");
  assert.equal(end.toFormat("HH:mm"), "17:00");
  assert.equal(
    calculateBusinessSeconds({
      startAt: "2026-09-18T09:00:00+05:30",
      endAt: "2026-09-18T18:00:00+05:30",
      calendar,
    }),
    8 * 3600,
  );
});

test("missing business hours keep the full configured window", () => {
  const calendar = { ...STANDARD_CALENDAR, business_hours_per_day: undefined };
  const { end } = getBusinessWindow("2026-09-18T10:00:00+05:30", calendar);

  assert.equal(end.toFormat("HH:mm"), "17:00");
});

test("a 24:00 end time runs the window until midnight", () => {
  const calendar = {
    ...STANDARD_CALENDAR,
    workday_start_time: "00:00",
    workday_end_time: "24:00",
    business_hours_per_day: 24,
    include_saturday: true,
    include_sunday: true,
  };

  assert.equal(
    calculateBusinessSeconds({
      startAt: "2026-09-18T00:00:00+05:30",
      endAt: "2026-09-19T00:00:00+05:30",
      calendar,
    }),
    24 * 3600,
  );
});

test("adding business minutes keeps partial minutes of the first window", () => {
  const target = addBusinessMinutes({
    startAt: "2026-09-18T16:59:30+05:30",
    businessMinutes: 1,
    calendar: STANDARD_CALENDAR,
  });

  // 30 seconds on Friday, 30 seconds on Monday.
  assert.equal(
    toDateTime(target, "Asia/Kolkata").toISO({ suppressMilliseconds: true }),
    "2026-09-21T09:00:30+05:30",
  );
});

test("calendar validation accepts 24:00 only as an end time", () => {
  const base = { code: "full_day", name: "Full day" };

  assert.equal(
    createCalendarSchema.safeParse({ ...base, workdayEndTime: "24:00" }).success,
    true,
  );
  assert.equal(
    createCalendarSchema.safeParse({ ...base, workdayStartTime: "24:00" }).success,
    false,
  );
  assert.equal(
    createCalendarSchema.safeParse({ ...base, code: "1abc" }).success,
    false,
  );
});

test("policy configuration update does not default isActive or priority", () => {
  const parsed = policyConfigurationUpdateSchema.parse({
    code: "development-sla",
    name: "Development SLA",
    triggerFieldKey: "dependency_category",
    triggerValueKey: "dev_team",
    durationFieldKey: "severity",
    calendarId: "550e8400-e29b-41d4-a716-446655440000",
  });

  assert.equal(parsed.isActive, undefined);
  assert.equal(parsed.priority, undefined);
});

test("breach overage without a recorded episode is measured from the target", () => {
  const runtime = {
    id: "runtime",
    status: "BREACHED",
    run_number: 1,
    target_resolution_minutes: 60,
    breached_elapsed_business_minutes: null,
    policy_snapshot: policySnapshot,
  };

  const segments = [
    {
      started_at: "2026-09-18T03:30:00.000Z",
      ended_at: "2026-09-18T05:30:00.000Z",
      consumed_business_seconds: 7200,
    },
  ];

  const live = calculateLiveRuntime(
    runtime,
    segments,
    new Date("2026-09-18T06:00:00.000Z"),
    null,
  );

  assert.equal(live.breachedElapsedBusinessSeconds, 3600);
});

test("legacy runtimes without holiday snapshots use the supplied calendar holidays", () => {
  const runtime = {
    id: "runtime",
    status: "RUNNING",
    run_number: 1,
    target_resolution_minutes: 6000,
    policy_snapshot: {
      ...policySnapshot,
      policy: { ...policySnapshot.policy, holidays: undefined },
    },
  };

  const segments = [
    { started_at: "2026-09-14T03:30:00.000Z", ended_at: null, consumed_business_seconds: 0 },
  ];
  const now = new Date("2026-09-14T11:30:00.000Z");

  const withoutHoliday = calculateLiveRuntime(runtime, segments, now, null, []);
  const withHoliday = calculateLiveRuntime(runtime, segments, now, null, [
    { holiday_date: "2026-09-14" },
  ]);

  assert.equal(withoutHoliday.elapsedBusinessSeconds, 8 * 3600);
  assert.equal(withHoliday.elapsedBusinessSeconds, 0);
});

test("policy snapshot stores holiday dates and is readable back", () => {
  const snapshot = buildPolicySnapshot(
    { id: "p", calendar_id: "c", business_hours_per_day: "8.00" },
    null,
    [{ holiday_date: "2026-10-02" }, "2026-08-15"],
  );

  assert.deepEqual(snapshot.policy.holidays, ["2026-10-02", "2026-08-15"]);
  assert.deepEqual(readHolidaySnapshot({ policy_snapshot: snapshot }), [
    { holiday_date: "2026-10-02" },
    { holiday_date: "2026-08-15" },
  ]);
});

test("Excel holiday dates do not shift on servers west of UTC", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Holidays");

  sheet.addRow(["Date", "Holiday Name"]);
  sheet.addRow([new Date(Date.UTC(2026, 0, 26)), { richText: [{ text: "Republic Day" }] }]);

  const buffer = await workbook.xlsx.writeBuffer();
  const rows = await parseHolidayWorkbook(buffer, 2026);

  assert.deepEqual(rows, [
    { holidayDate: "2026-01-26", name: "Republic Day", isActive: true },
  ]);
});

test("PATCH schemas never inject create defaults (Zod 4 partial)", () => {
  assert.deepEqual(updateCalendarSchema.parse({ name: "Ops" }), { name: "Ops" });
  assert.deepEqual(updatePolicySchema.parse({ name: "Ops" }), { name: "Ops" });
  assert.deepEqual(updateHolidaySchema.parse({ name: "Diwali" }), { name: "Diwali" });
  assert.deepEqual(updateRuleSchema.parse({ resolutionMinutes: 30 }), {
    resolutionMinutes: 30,
  });
  assert.equal(updateCalendarSchema.safeParse({}).success, false);
});

test("live runtime reports current segment and signed due time", () => {
  const runtime = {
    id: "runtime",
    status: "RUNNING",
    run_number: 1,
    target_resolution_minutes: 120,
    policy_snapshot: {
      ...policySnapshot,
      policy: {
        ...policySnapshot.policy,
        timezone: "UTC",
        workdayStartTime: "00:00",
        workdayEndTime: "24:00",
        businessHoursPerDay: 24,
        includeSaturday: true,
        includeSunday: true,
        holidays: [],
      },
    },
  };

  // Severity changed at 01:20: first segment consumed 20 minutes.
  const segments = [
    {
      started_at: "2026-03-02T01:00:00.000Z",
      ended_at: "2026-03-02T01:20:00.000Z",
      consumed_business_seconds: 1200,
      duration_value_key: "severity1",
      target_minutes: 60,
    },
    {
      started_at: "2026-03-02T01:20:00.000Z",
      ended_at: null,
      consumed_business_seconds: 0,
      duration_value_key: "severity2",
      target_minutes: 120,
    },
  ];

  const running = calculateLiveRuntime(
    runtime,
    segments,
    new Date("2026-03-02T01:50:00.000Z"),
  );

  assert.equal(running.elapsedBusinessSeconds, 3000);
  assert.equal(running.currentSegmentElapsedBusinessSeconds, 1800);
  assert.equal(running.currentSegmentDurationValueKey, "severity2");
  assert.equal(running.dueBusinessSeconds, 3000 - 7200);
  assert.equal(running.overdueBusinessSeconds, 0);

  const overdue = calculateLiveRuntime(
    runtime,
    segments,
    new Date("2026-03-02T03:20:00.000Z"),
  );

  // 1200 + 7200 elapsed against a 7200 target.
  assert.equal(overdue.status, "BREACHED");
  assert.equal(overdue.dueBusinessSeconds, 1200);
  assert.equal(overdue.overdueBusinessSeconds, 1200);
});
