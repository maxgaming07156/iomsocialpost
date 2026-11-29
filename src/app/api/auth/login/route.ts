import { NextRequest, NextResponse } from "next/server";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  createSignedSessionToken,
  isAuthConfigured,
  recordFailedLoginAttempt,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  verifyDashboardPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  const rate = await checkLoginRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Too many failed attempts. Please wait ${Math.ceil(rate.retryAfterSec / 60)} minute(s) before trying again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
      }
    );
  }

  let body: { password?: unknown };
  try {
    body = (await req.json()) as { password?: unknown };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400 }
    );
  }

  const password = typeof body.password === "string" ? body.password : "";

  if (!isAuthConfigured() || !password || !verifyDashboardPassword(password)) {
    const failed = await recordFailedLoginAttempt(ip);
    if (failed.locked) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Too many failed attempts. Login temporarily locked for 15 minutes.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(failed.retryAfterSec) },
        }
      );
    }

    // Brief progressive delay to slow brute-force guesses
    await new Promise((r) => setTimeout(r, Math.min(1500, failed.attempts * 250)));

    return NextResponse.json(
      { ok: false, error: "Invalid credentials or authentication unavailable." },
      { status: 401 }
    );
  }

  const token = createSignedSessionToken();
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "Invalid credentials or authentication unavailable." },
      { status: 401 }
    );
  }

  await clearLoginRateLimit(ip);

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}
