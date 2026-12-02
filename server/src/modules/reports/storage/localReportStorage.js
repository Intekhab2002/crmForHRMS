import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import AppError from "../../../helpers/AppError.js";
import reportsConfig from "../reports.config.js";
import { REPORT_ERROR_CODES } from "../reports.constants.js";

/**
 * Local-disk artifact storage. Storage keys are relative POSIX paths
 * ("<reportId>/<fileName>") and are always resolved inside the storage root.
 */
export function createLocalReportStorage({ root = reportsConfig.storageRoot } = {}) {
  const storageRoot = path.resolve(root);

  function resolveKey(storageKey) {
    if (typeof storageKey !== "string" || storageKey.trim() === "") {
      throw new Error("Invalid report storage key.");
    }

    const absolutePath = path.resolve(storageRoot, path.normalize(storageKey));

    if (!absolutePath.startsWith(`${storageRoot}${path.sep}`)) {
      throw new Error("Invalid report storage key.");
    }

    return absolutePath;
  }

  const missing = () =>
    AppError.notFound("Report artifact file is no longer available.", {
      code: REPORT_ERROR_CODES.ARTIFACT_MISSING,
    });

  /** Writes to a temporary file and renames it, so readers never see a partial file. */
  async function write({ reportId, fileName, buffer }) {
    const storageKey = `${path.basename(String(reportId))}/${path.basename(String(fileName))}`;
    const absolutePath = resolveKey(storageKey);
    const temporaryPath = `${absolutePath}.${randomUUID()}.tmp`;

    await fs.mkdir(path.dirname(absolutePath), { recursive: true });

    try {
      await fs.writeFile(temporaryPath, buffer, { flag: "wx" });
      await fs.rename(temporaryPath, absolutePath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true });
      throw error;
    }

    return { storageKey, absolutePath };
  }

  async function read(storageKey) {
    try {
      return await fs.readFile(resolveKey(storageKey));
    } catch (error) {
      if (error.code === "ENOENT") throw missing();
      throw error;
    }
  }

  /** Opens an artifact for streaming. Resolves only once the file exists. */
  async function open(storageKey) {
    const absolutePath = resolveKey(storageKey);

    let stats;
    try {
      stats = await fs.stat(absolutePath);
    } catch (error) {
      if (error.code === "ENOENT") throw missing();
      throw error;
    }

    return {
      size: stats.size,
      createStream: () => createReadStream(absolutePath),
    };
  }

  async function remove(storageKey) {
    await fs.rm(resolveKey(storageKey), { force: true });
  }

  /**
   * Removes a report's folder ("<reportId>/") with everything in it,
   * including temporary files left by an interrupted write.
   */
  async function removeReport(reportId) {
    const directory = resolveKey(path.basename(String(reportId)));
    await fs.rm(directory, { recursive: true, force: true });
  }

  return Object.freeze({ write, read, open, remove, removeReport, resolveKey });
}

const defaultStorage = createLocalReportStorage();

// Backwards-compatible named exports.
export const writeLocalArtifact = defaultStorage.write;
export const readLocalArtifact = defaultStorage.read;
export const removeLocalArtifact = defaultStorage.remove;

export default defaultStorage;
