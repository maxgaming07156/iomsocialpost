/**
 * driveUploader.ts
 * Uploads branded graphic PNGs directly to Google Drive.
 * Supports:
 *  1. OAuth2 Refresh Token (recommended for personal Google Drive — uses your own Drive quota)
 *  2. Service Account JSON (for Google Workspace Shared Drives)
 */

interface DriveUploadResult {
  ok: true;
  fileId: string;
  driveUrl: string;
  publicUrl: string;
}

interface DriveUploadError {
  ok: false;
  error: string;
}

export interface GoogleDriveStatus {
  configured: boolean;
  statusText: string;
  folderConfigured: boolean;
  oauthConfigured: boolean;
  serviceAccountConfigured: boolean;
}

export function isGoogleDriveConfigured(): boolean {
  const folderId = process.env.GOOGLE_DRIVE_GRAPHICS_FOLDER_ID?.trim();
  const hasOAuth = Boolean(
    process.env.GOOGLE_DRIVE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() &&
      process.env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim()
  );
  const hasSa = Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim());
  return Boolean(folderId && (hasOAuth || hasSa));
}

export function getGoogleDriveStatus(): GoogleDriveStatus {
  const folderConfigured = Boolean(
    process.env.GOOGLE_DRIVE_GRAPHICS_FOLDER_ID?.trim()
  );
  const oauthConfigured = Boolean(
    process.env.GOOGLE_DRIVE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() &&
      process.env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim()
  );
  const serviceAccountConfigured = Boolean(
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()
  );
  const configured =
    folderConfigured && (oauthConfigured || serviceAccountConfigured);

  return {
    configured,
    statusText: configured
      ? "Configured (Optional Secondary)"
      : "Unavailable — Not configured",
    folderConfigured,
    oauthConfigured,
    serviceAccountConfigured,
  };
}

function getFolderId(): string {
  const id = process.env.GOOGLE_DRIVE_GRAPHICS_FOLDER_ID?.trim();
  if (!id) {
    throw new Error("GOOGLE_DRIVE_GRAPHICS_FOLDER_ID env var is not set.");
  }
  return id;
}

async function getOAuthRefreshAccessToken(): Promise<string | null> {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim();

  if (!clientId || !clientSecret || !refreshToken) {
    return null;
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    throw new Error(`Failed to refresh Google Drive OAuth token: ${err}`);
  }

  const tokenData = await tokenRes.json();
  return tokenData.access_token as string;
}

async function getServiceAccountAccessToken(): Promise<string> {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    throw new Error(
      "Google Drive credentials are not configured. Set GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and GOOGLE_DRIVE_REFRESH_TOKEN."
    );
  }

  let credentials: { client_email: string; private_key: string };
  try {
    credentials = JSON.parse(raw) as {
      client_email: string;
      private_key: string;
    };
    if (credentials.private_key) {
      credentials.private_key = credentials.private_key.replace(/\\n/g, "\n");
    }
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: credentials.client_email,
    scope: "https://www.googleapis.com/auth/drive.file",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };

  const encode = (obj: object) =>
    Buffer.from(JSON.stringify(obj))
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");

  const signingInput = `${encode(header)}.${encode(payload)}`;

  const { createSign } = await import("crypto");
  const sign = createSign("RSA-SHA256");
  sign.update(signingInput);
  const signature = sign
    .sign(credentials.private_key)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const jwt = `${signingInput}.${signature}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    throw new Error(`Failed to get Drive access token: ${err}`);
  }

  const tokenData = await tokenRes.json();
  return tokenData.access_token as string;
}

async function getAccessToken(): Promise<string> {
  const oauthToken = await getOAuthRefreshAccessToken();
  if (oauthToken) return oauthToken;
  return getServiceAccountAccessToken();
}

/**
 * Upload a base64-encoded PNG/JPEG to Google Drive.
 * Returns a publicly accessible URL (anyone with link can view).
 */
export async function uploadGraphicToDrive(params: {
  base64Data: string; // raw base64, no data: prefix
  mimeType: "image/png" | "image/jpeg";
  fileName: string;
  postId: string;
  origin: string; // e.g. https://iomsocialpost.vercel.app
}): Promise<DriveUploadResult | DriveUploadError> {
  try {
    const folderId = getFolderId();
    const accessToken = await getAccessToken();

    const imageBuffer = Buffer.from(params.base64Data, "base64");

    const boundary = "InsideTheIOM_boundary_" + Date.now();
    const metadataPart = JSON.stringify({
      name: params.fileName,
      parents: [folderId],
      description: `InsideTheIOM branded graphic — Post ID: ${params.postId}`,
    });

    const metaBytes = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      "utf8"
    );
    const closingBytes = Buffer.from(`\r\n--${boundary}--`, "utf8");
    const bodyBuffer = Buffer.concat([metaBytes, imageBuffer, closingBytes]);

    const uploadRes = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
          "Content-Length": String(bodyBuffer.length),
        },
        body: bodyBuffer,
      }
    );

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      return {
        ok: false,
        error: `Drive upload failed (${uploadRes.status}): ${errText}`,
      };
    }

    const uploadData = await uploadRes.json();
    const fileId = uploadData.id as string;

    const permRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?supportsAllDrives=true`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ role: "reader", type: "anyone" }),
      }
    );

    if (!permRes.ok) {
      console.warn(
        "[DriveUploader] Could not set public permission on file:",
        fileId
      );
    }

    const driveUrl = `https://drive.google.com/uc?export=view&id=${fileId}`;
    const publicUrl = `${params.origin}/api/studio/media/${fileId}.${
      params.mimeType === "image/jpeg" ? "jpg" : "png"
    }`;

    return { ok: true, fileId, driveUrl, publicUrl };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}
