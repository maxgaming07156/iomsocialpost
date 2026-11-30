import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "iom_studio_session_v1";

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + "=".repeat(padLen);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function verifySessionTokenEdge(token: string | undefined): Promise<boolean> {
  const secret = process.env.SESSION_SECRET?.trim();
  const password = process.env.DASHBOARD_PASSWORD?.trim();
  // Fail closed if required auth env vars are missing
  if (!secret || !password || !token) return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return false;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const sigBytes = base64UrlToUint8Array(encodedSig);
    const validSig = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      encoder.encode(encodedPayload)
    );
    if (!validSig) return false;

    const payloadJson = new TextDecoder().decode(
      base64UrlToUint8Array(encodedPayload)
    );
    const payload = JSON.parse(payloadJson) as { exp?: number };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function isPublicPath(pathname: string): boolean {
  if (
    pathname === "/login" ||
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico"
  ) {
    return true;
  }

  // Auth endpoints
  if (
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/logout" ||
    pathname === "/api/auth/status"
  ) {
    return true;
  }

  // Cron endpoint uses its own CRON_SECRET Bearer check
  if (pathname === "/api/cron/automation") {
    return true;
  }

  // Public media proxy required by Buffer servers to fetch saved 1080x1350 graphics
  // Only match /api/studio/media/<fileId> (10+ char IDs), never /library, /upload, or /delete
  if (/^\/api\/studio\/media\/[a-zA-Z0-9_-]{10,120}(\.(png|jpe?g|webp))?$/i.test(pathname)) {
    return true;
  }

  // OAuth callbacks (if legacy OAuth is ever invoked)
  if (
    pathname === "/api/integrations/instagram/callback" ||
    pathname === "/api/integrations/tiktok/callback"
  ) {
    return true;
  }

  return false;
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const authenticated = await verifySessionTokenEdge(token);

  if (authenticated) {
    return NextResponse.next();
  }

  // Protect all private API routes with 401 JSON
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }

  // Redirect unauthenticated page requests to /login
  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  const nextTarget = `${pathname}${search || ""}`;
  if (nextTarget && nextTarget !== "/") {
    loginUrl.searchParams.set("next", nextTarget);
  } else {
    loginUrl.search = "";
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
