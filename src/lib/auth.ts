import crypto from "node:crypto";
import { callAppsScript, isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";

export const SESSION_COOKIE_NAME = "iom_studio_session_v1";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

interface RateLimitEntry {
  attempts: number;
  lockedUntilMs: number;
  lastAttemptMs: number;
}

const memoryRateLimits = new Map<string, RateLimitEntry>();

function toBase64Url(buf: Buffer | string): string {
  const b = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  return b
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function isAuthConfigured(): boolean {
  return Boolean(
    process.env.DASHBOARD_PASSWORD?.trim() && process.env.SESSION_SECRET?.trim()
  );
}

/**
 * Constant-time password verification using SHA-256 digests + timingSafeEqual.
 * Fails closed if DASHBOARD_PASSWORD is missing.
 */
export function verifyDashboardPassword(providedPassword: string): boolean {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected || !expected.trim() || !providedPassword) {
    return false;
  }

  const providedHash = crypto
    .createHash("sha256")
    .update(providedPassword, "utf8")
    .digest();
  const expectedHash = crypto
    .createHash("sha256")
    .update(expected, "utf8")
    .digest();

  return crypto.timingSafeEqual(providedHash, expectedHash);
}

export function createSignedSessionToken(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
    jti: crypto.randomBytes(16).toString("hex"),
  };

  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${toBase64Url(sig)}`;
}

export function hashClientKey(ip: string): string {
  return crypto.createHash("sha256").update(ip || "unknown").digest("hex").slice(0, 16);
}

export async function checkLoginRateLimit(ip: string): Promise<{
  allowed: boolean;
  retryAfterSec: number;
}> {
  const key = hashClientKey(ip);
  const now = Date.now();
  const mem = memoryRateLimits.get(key);
  if (mem && mem.lockedUntilMs > now) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((mem.lockedUntilMs - now) / 1000),
    };
  }

  // Also check persistent Google Sheets lockout if configured
  if (isBackendConfigured()) {
    try {
      const state = await callAppsScript<{
        jobs?: Array<Record<string, unknown>>;
      }>("automation_state", 5000);
      const row = state.ok
        ? state.data?.jobs?.find(
            (j) => String(j.job_id || "") === `ratelimit_${key}`
          )
        : undefined;
      if (row?.last_error) {
        const lockedUntil = Date.parse(String(row.last_error));
        if (!Number.isNaN(lockedUntil) && lockedUntil > now) {
          memoryRateLimits.set(key, {
            attempts: Number(row.execution_attempt || MAX_FAILED_ATTEMPTS),
            lockedUntilMs: lockedUntil,
            lastAttemptMs: now,
          });
          return {
            allowed: false,
            retryAfterSec: Math.ceil((lockedUntil - now) / 1000),
          };
        }
      }
    } catch {
      // Fall back to in-memory check if Sheets times out
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

export async function recordFailedLoginAttempt(ip: string): Promise<{
  attempts: number;
  locked: boolean;
  retryAfterSec: number;
}> {
  const key = hashClientKey(ip);
  const now = Date.now();
  const prev = memoryRateLimits.get(key);
  const withinWindow = prev && now - prev.lastAttemptMs < LOCKOUT_MS;
  const attempts = withinWindow ? prev.attempts + 1 : 1;
  const locked = attempts >= MAX_FAILED_ATTEMPTS;
  const lockedUntilMs = locked ? now + LOCKOUT_MS : 0;

  memoryRateLimits.set(key, {
    attempts,
    lockedUntilMs,
    lastAttemptMs: now,
  });

  if (isBackendConfigured()) {
    try {
      await postToAppsScript(
        "upsert_automation_job",
        {
          job: {
            job_id: `ratelimit_${key}`,
            job_type: "AUTH_RATE_LIMIT",
            related_id: key,
            job_status: locked ? "LOCKED" : "ATTEMPTING",
            execution_attempt: attempts,
            created_at: new Date(now).toISOString(),
            updated_at: new Date(now).toISOString(),
            last_error: locked ? new Date(lockedUntilMs).toISOString() : "",
          },
        },
        5000
      );
    } catch {
      // Non-fatal
    }
  }

  return {
    attempts,
    locked,
    retryAfterSec: locked ? Math.ceil(LOCKOUT_MS / 1000) : Math.min(8, attempts),
  };
}

export async function clearLoginRateLimit(ip: string): Promise<void> {
  const key = hashClientKey(ip);
  memoryRateLimits.delete(key);
  if (isBackendConfigured()) {
    try {
      await postToAppsScript(
        "upsert_automation_job",
        {
          job: {
            job_id: `ratelimit_${key}`,
            job_type: "AUTH_RATE_LIMIT",
            related_id: key,
            job_status: "CLEARED",
            execution_attempt: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            last_error: "",
          },
        },
        5000
      );
    } catch {
      // Non-fatal
    }
  }
}
