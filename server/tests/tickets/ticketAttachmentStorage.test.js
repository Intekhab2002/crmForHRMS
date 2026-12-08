import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

// The storage module reads its directory at import time.
const STORAGE_DIR = path.resolve("/var/lib/crm-hrms/ticket-attachments");
process.env.TICKET_ATTACHMENT_STORAGE_PATH = STORAGE_DIR;
const { resolveStoredAttachmentPath } = await import(
  "../../src/modules/tickets/ticketAttachment.storage.js"
);

const UUID = "3f2b9c1e-7a4d-4e8b-9c1a-2b3c4d5e6f70";
const expected = (name) => path.join(STORAGE_DIR, name);

test("resolves every historical storage_path format to the configured directory", () => {
  const cases = [
    [`${UUID}.pdf`, `${UUID}.pdf`],
    // Written by the legacy build running from /opt/crm-hrms/server
    [`../../../var/lib/crm-hrms/ticket-attachments/${UUID}.pdf`, `${UUID}.pdf`],
    // Written by a release running from /opt/crm-hrms/releases/<id>/server
    [`../../../../../var/lib/crm-hrms/ticket-attachments/${UUID}.docx`, `${UUID}.docx`],
    [`/var/lib/crm-hrms/ticket-attachments/${UUID}.my-file`, `${UUID}.my-file`],
    [["storage", "ticket-attachments", `${UUID}.png`].join("\\"), `${UUID}.png`],
    [UUID, UUID],
  ];
  for (const [stored, name] of cases) {
    assert.equal(resolveStoredAttachmentPath(stored), expected(name), stored);
  }
});

test("rejects values that are not generated attachment file names", () => {
  for (const bad of ["", null, "..", "../../etc/passwd", `${UUID}/..`, "x.pdf", `../${UUID}.pdf/..`]) {
    assert.throws(() => resolveStoredAttachmentPath(bad), undefined, String(bad));
  }
});
