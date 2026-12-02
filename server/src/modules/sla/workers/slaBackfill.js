import os from "node:os";
import { randomUUID } from "node:crypto";
import database from "../../../database/postgres.js";
import logger from "../../../config/logger.js";
import { enqueueMissingRuntimeReviews } from "../queue/slaWork.service.js";

const batchSize = Number(process.env.SLA_BACKFILL_SCAN_BATCH_SIZE ?? 500);
const maxBatches = Number(process.env.SLA_BACKFILL_MAX_BATCHES ?? 0); // 0 = scan to end
const dryRun = process.env.SLA_BACKFILL_DRY_RUN !== "false";
const workerId = `sla-backfill:${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 5000) {
  throw new Error("SLA_BACKFILL_SCAN_BATCH_SIZE must be between 1 and 5000.");
}
if (!dryRun) {
  throw new Error(
    "Automatic historical activation is intentionally disabled. Run the review scan first; do not set SLA_BACKFILL_DRY_RUN=false until qualification timestamps are reconstructable and approved.",
  );
}

async function main() {
  await database.initialize();
  let cursor = null;
  let batches = 0;
  let scanned = 0;
  try {
    while (maxBatches === 0 || batches < maxBatches) {
      const result = await enqueueMissingRuntimeReviews({ afterTicketId: cursor, limit: batchSize });
      if (result.scanned === 0) break;

      cursor = result.lastTicketId;
      scanned += result.scanned;
      batches += 1;
      logger.info("SLA backfill review scan batch completed.", {
        workerId, cursor, batch: batches, scanned, queued: result.queued, dryRun,
      });
    }
    logger.info("SLA backfill review scan completed.", { workerId, batches, scanned, dryRun });
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  logger.error("SLA backfill review scan failed.", { error: error.message, stack: error.stack });
  process.exitCode = 1;
});
