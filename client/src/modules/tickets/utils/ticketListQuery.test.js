// Run with: npm run test:drilldown  (node --test, no browser needed)
import test from "node:test";
import assert from "node:assert/strict";

import {
  buildTicketListSearch,
  countTicketListFilters,
  parseTicketListSearch,
} from "./ticketListQuery.js";

const UUID = "22222222-2222-4222-8222-222222222222";

test("round-trips filters through the URL", () => {
  const filters = {
    statusCode: ["OPEN", "IN_PROGRESS"],
    departmentId: [UUID],
    assignment: "UNASSIGNED",
    createdAfter: "2026-01-01T00:00:00.000Z",
    ticketNumber: "TKT-1",
  };
  const search = buildTicketListSearch(filters, { context: "Open Tickets" });

  assert.match(search, /statusCode=OPEN&statusCode=IN_PROGRESS/);
  assert.deepEqual(parseTicketListSearch(search), { filters, context: "Open Tickets" });
});

test("reads legacy key[] links and single values of multi params", () => {
  const { filters } = parseTicketListSearch(`?status[]=${UUID}&slaStatus=BREACHED`);
  assert.deepEqual(filters, { status: [UUID], slaStatus: ["BREACHED"] });
});

test("drops unknown params, blanks and duplicates", () => {
  const { filters, context } = parseTicketListSearch("?foo=1&statusCode=OPEN&statusCode=OPEN&subject=&page=3");
  assert.deepEqual(filters, { statusCode: ["OPEN"] });
  assert.equal(context, null);
  assert.equal(buildTicketListSearch({ foo: "x", subject: "" }), "");
});

test("counts a timestamp window once", () => {
  assert.equal(
    countTicketListFilters({
      createdAfter: "2026-01-01T00:00:00Z",
      createdBefore: "2026-02-01T00:00:00Z",
      createdFrom: "2026-01-01",
      createdTo: "2026-01-31",
      statusCode: ["OPEN"],
    }),
    3,
  );
});
