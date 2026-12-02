/**
 * Reports must never print database ids (UUIDs). Business identifiers only:
 * ticket number, run number, episode number and "Segment N" labels.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";

import { assembleComplianceDataset } from "../../src/modules/reports/handlers/slaCompliance.handler.js";
import { buildSlaTicketDetails } from "../../src/modules/reports/queries/slaTicketDetails.query.js";
import { generateReportExcel } from "../../src/modules/reports/generators/excel/reportExcel.generator.js";
import { generateReportPdf } from "../../src/modules/reports/generators/pdf/reportPdf.generator.js";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const CUTOFF = "2026-11-17T12:00:00.000Z";

const TICKET = "6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7";
const SLA = "7a1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7";
const SEGMENT_1 = "8b1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7";
const SEGMENT_2 = "9c1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7";
const POLICY = "ad1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7";
const EPISODE = "be1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7";

function fixture() {
  const run = {
    id: SLA,
    ticket_id: TICKET,
    ticket_number: "TCK-1001",
    run_number: 1,
    sla_policy_id: POLICY,
    policy_code: "P1",
    policy_name: "Policy 1",
    status: "BREACHED",
    source: "HISTORY",
    activated_at: "2026-11-02T09:00:00.000Z",
    breached_at: "2026-11-02T10:00:00.000Z",
    target_resolution_minutes: 60,
    elapsed_business_minutes: 90,
    policy_snapshot: { policy: { calendarId: "c", timezone: "UTC" } },
  };

  const segment = (id, startedAt, endedAt, severity) => ({
    segment_id: id,
    ticket_sla_id: SLA,
    ticket_id: TICKET,
    run_number: 1,
    started_at: startedAt,
    ended_at: endedAt,
    trigger_value_key: "cat",
    duration_value_key: severity,
    target_minutes: 60,
    consumed_minutes: 45,
    consumed_business_seconds: 2700,
    status: "PAUSED",
  });

  const segments = [
    segment(SEGMENT_1, "2026-11-02T09:00:00.000Z", "2026-11-02T09:45:00.000Z", "low"),
    // Ends before it starts: produces a segment exception without a ticket number.
    segment(SEGMENT_2, "2026-11-02T10:00:00.000Z", "2026-11-02T09:59:00.000Z", "high"),
  ];

  const breachEpisodes = [
    {
      id: EPISODE,
      ticket_sla_id: SLA,
      ticket_id: TICKET,
      run_number: 1,
      episode_number: 1,
      segment_id: SEGMENT_2,
      breached_at: "2026-11-02T10:00:00.000Z",
      target_resolution_minutes: 60,
      elapsed_business_seconds_at_breach: 3600,
      cleared_at: null,
    },
  ];

  return { run, segments, breachEpisodes };
}

const documentControl = (reportCode, reportType) => ({
  reportId: "SLA-RPT-2026-11-000001",
  reportType,
  reportCode,
  reportVersion: "1.1",
  calculationVersion: "x",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  dataCutoff: CUTOFF,
  generatedAt: "2026-11-17T12:00:00.000Z",
  generatedByName: "System",
  timezone: "UTC",
  status: "FINAL",
  recordCount: 1,
});

const company = { name: "Co", classification: "Internal", footer: "Co" };

async function cellsOf(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const cells = [];
  workbook.eachSheet((sheet) => {
    sheet.eachRow((row) => {
      row.eachCell((cell) => cells.push({ sheet: sheet.name, value: String(cell.text ?? "") }));
    });
  });
  return { workbook, cells };
}

describe("reports never print database ids", () => {
  it("SLA compliance workbook contains no UUID in any sheet", async () => {
    const { run, segments, breachEpisodes } = fixture();
    const data = assembleComplianceDataset(
      { runs: [run], segments, breachEpisodes },
      { dataCutoff: CUTOFF, timezone: "UTC" },
    );

    const buffer = await generateReportExcel({
      ...data,
      documentControl: documentControl("SLA_COMPLIANCE", "SLA Compliance & Performance"),
      company,
    });
    const { workbook, cells } = await cellsOf(buffer);

    const leaks = cells.filter((cell) => UUID.test(cell.value));
    assert.deepEqual(leaks, []);

    // The episode points at the run's second segment, labelled as on the
    // "06 SLA Segments" sheet.
    const episodes = workbook.getWorksheet("05 Breach Episodes");
    const header = episodes.getRow(1).values.filter(Boolean);
    assert.ok(header.includes("Segment"));
    assert.ok(!header.some((title) => /id\b/i.test(title)), `headers: ${header}`);

    const segmentColumn = header.indexOf("Segment") + 1;
    assert.equal(episodes.getRow(2).getCell(segmentColumn).text, "Segment 2");
    assert.equal(workbook.getWorksheet("06 SLA Segments").getRow(3).getCell(1).text, "Segment 2");
  });

  it("gives segment and episode exceptions the ticket number", () => {
    const { run, segments, breachEpisodes } = fixture();
    const { exceptions } = assembleComplianceDataset(
      { runs: [run], segments, breachEpisodes },
      { dataCutoff: CUTOFF, timezone: "UTC" },
    );

    const segmentException = exceptions.find((row) => row.code === "INVALID_SEGMENT");
    assert.ok(segmentException, "fixture produces a segment exception");
    assert.ok(exceptions.every((row) => row.ticketNumber === "TCK-1001"));
  });

  it("SLA ticket details workbook contains no UUID", async () => {
    const { run, breachEpisodes } = fixture();
    const details = buildSlaTicketDetails([run], breachEpisodes, CUTOFF);

    const buffer = await generateReportExcel({
      ticketDetails: details,
      runs: details,
      scope: { ticketCount: 1 },
      documentControl: documentControl("SLA_TICKET_DETAILS", "SLA Ticket Details"),
      company,
    });

    const { cells } = await cellsOf(buffer);
    assert.deepEqual(cells.filter((cell) => UUID.test(cell.value)), []);
  });

  it("the PDF still renders", async () => {
    const { run, segments, breachEpisodes } = fixture();
    const data = assembleComplianceDataset(
      { runs: [run], segments, breachEpisodes },
      { dataCutoff: CUTOFF, timezone: "UTC" },
    );

    const pdf = await generateReportPdf({
      ...data,
      documentControl: documentControl("SLA_COMPLIANCE", "SLA Compliance & Performance"),
      company,
    });

    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  });
});
