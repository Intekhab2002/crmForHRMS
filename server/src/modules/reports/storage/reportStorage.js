import localReportStorage from "./localReportStorage.js";

/**
 * Report artifact storage port: write, read, open (streaming), remove.
 * Swap the implementation here (e.g. S3) without touching the service.
 */
export const storage = localReportStorage;

export default storage;
