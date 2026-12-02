/**
 * Authentication errors must reach clients with their specific error codes.
 *
 * The client relies on these codes (e.g. refreshing only when an access token
 * expired). Previously every auth error was sent as plain "UNAUTHORIZED"
 * because AppError helpers were called with a positional code argument.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";

import appConfig from "../../src/config/app.config.js";
import authMiddleware from "../../src/modules/auth/auth.middleware.js";
import { AUTH_ERROR_CODES } from "../../src/modules/auth/auth.constants.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const authDir = path.resolve(here, "../../src/modules/auth");

/** Runs the authenticate middleware and returns the error passed to next(). */
function authenticateWith(authorization) {
  return new Promise((resolve) => {
    const req = {
      get: (name) => (name.toLowerCase() === "authorization" ? authorization : undefined),
    };
    authMiddleware.authenticate(req, {}, (error) => resolve(error ?? null));
  });
}

test("missing Authorization header reports ACCESS_TOKEN_REQUIRED", async () => {
  const error = await authenticateWith(undefined);

  assert.equal(error.statusCode, 401);
  assert.equal(error.code, AUTH_ERROR_CODES.ACCESS_TOKEN_REQUIRED);
});

test("malformed Authorization header reports INVALID_ACCESS_TOKEN", async () => {
  const error = await authenticateWith("Token abc");

  assert.equal(error.statusCode, 401);
  assert.equal(error.code, AUTH_ERROR_CODES.INVALID_ACCESS_TOKEN);
});

test("expired access token reports ACCESS_TOKEN_EXPIRED", async () => {
  const expired = jwt.sign(
    {
      sub: randomUUID(),
      sid: randomUUID(),
      jti: randomUUID(),
      type: "access",
      exp: Math.floor(Date.now() / 1000) - 60,
    },
    appConfig.jwt.secret,
    { algorithm: "HS256" },
  );

  const error = await authenticateWith(`Bearer ${expired}`);

  assert.equal(error.statusCode, 401);
  assert.equal(error.code, AUTH_ERROR_CODES.ACCESS_TOKEN_EXPIRED);
});

test("tampered access token reports INVALID_ACCESS_TOKEN", async () => {
  const forged = jwt.sign(
    { sub: randomUUID(), sid: randomUUID(), type: "access" },
    "x".repeat(64),
    { algorithm: "HS256", expiresIn: "5m" },
  );

  const error = await authenticateWith(`Bearer ${forged}`);

  assert.equal(error.statusCode, 401);
  assert.equal(error.code, AUTH_ERROR_CODES.INVALID_ACCESS_TOKEN);
});

test("auth modules never pass error codes positionally to AppError helpers", async () => {
  for (const file of ["auth.service.js", "auth.middleware.js"]) {
    const source = await fs.readFile(path.join(authDir, file), "utf8");

    assert.doesNotMatch(
      source,
      /AppError\.\w+\(\s*["'`][^"'`]*["'`],\s*\[\],/,
      `${file} passes [] and a positional code to an AppError helper`,
    );
  }
});

test("no source file logs LOGIN_TRACE debug traces", async () => {
  const srcDir = path.resolve(here, "../../src");
  const entries = await fs.readdir(srcDir, { recursive: true });
  const offenders = [];

  for (const entry of entries) {
    if (!entry.endsWith(".js")) continue;
    const source = await fs.readFile(path.join(srcDir, entry), "utf8");
    if (source.includes("LOGIN_TRACE")) offenders.push(entry);
  }

  assert.deepEqual(offenders, []);
});

test("malformed refresh token is a 401 INVALID_REFRESH_TOKEN, not a 500", async () => {
  const { default: authService } = await import("../../src/modules/auth/auth.service.js");

  await assert.rejects(
    authService.refresh({ refreshToken: "not-a-jwt" }),
    (error) => error.statusCode === 401 && error.code === AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN,
  );
});

test("expired refresh token is a 401 REFRESH_TOKEN_EXPIRED, not a 500", async () => {
  const { default: authService } = await import("../../src/modules/auth/auth.service.js");

  const expired = jwt.sign(
    {
      sub: randomUUID(),
      sid: randomUUID(),
      jti: randomUUID(),
      type: "refresh",
      exp: Math.floor(Date.now() / 1000) - 60,
    },
    appConfig.jwt.secret,
    { algorithm: "HS256" },
  );

  await assert.rejects(
    authService.refresh({ refreshToken: expired }),
    (error) => error.statusCode === 401 && error.code === AUTH_ERROR_CODES.REFRESH_TOKEN_EXPIRED,
  );
});
