/**
 * driveUploader.ts
 * Uploads branded graphic PNGs directly to Google Drive using a Service Account.
 * Completely independent of Apps Script — no OAuth popup, no deployment issues.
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

function getCredentials() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON env var is not set.");
  try {
    const parsed = JSON.parse(raw) as {
      client_email: string;
      private_key: string;
    };
    if (parsed.private_key) {
      parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
    }
    return parsed;
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }
}

function getFolderId(): string {
  const id = process.env.GOOGLE_DRIVE_GRAPHICS_FOLDER_ID;
  if (!id) throw new Error("GOOGLE_DRIVE_GRAPHICS_FOLDER_ID env var is not set.");
  return id;
}

async function getAccessToken(credentials: {
  client_email: string;
  private_key: string;
}): Promise<string> {
  // Build a JWT for Google OAuth2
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

  // Use Node crypto to sign with RS256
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

  // Exchange JWT for access token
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
    const credentials = getCredentials();
    const folderId = getFolderId();
    const accessToken = await getAccessToken(credentials);

    // Convert base64 to Buffer
    const imageBuffer = Buffer.from(params.base64Data, "base64");

    // Multipart upload to Drive
    const boundary = "InsideTheIOM_boundary_" + Date.now();
    const metadataPart = JSON.stringify({
      name: params.fileName,
      parents: [folderId],
      description: `InsideTheIOM branded graphic — Post ID: ${params.postId}`,
    });

    // Build multipart body manually (avoids stream issues in edge-compatible contexts)
    const metaBytes = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      "utf8"
    );
    const closingBytes = Buffer.from(`\r\n--${boundary}--`, "utf8");
    const bodyBuffer = Buffer.concat([metaBytes, imageBuffer, closingBytes]);

    const uploadRes = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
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
      return { ok: false, error: `Drive upload failed (${uploadRes.status}): ${errText}` };
    }

    const uploadData = await uploadRes.json();
    const fileId = uploadData.id as string;

    // Make file publicly viewable (anyone with link)
    const permRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}/permissions`,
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
      // Non-fatal — file is uploaded, just not public. Use proxy URL.
      console.warn("[DriveUploader] Could not set public permission on file:", fileId);
    }

    const driveUrl = `https://drive.google.com/uc?export=view&id=${fileId}`;
    // Use our own media proxy so Buffer can always fetch it
    const publicUrl = `${params.origin}/api/studio/media/${fileId}.${
      params.mimeType === "image/jpeg" ? "jpg" : "png"
    }`;

    return { ok: true, fileId, driveUrl, publicUrl };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}
