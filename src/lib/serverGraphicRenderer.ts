/**
 * serverGraphicRenderer.ts
 * Renders a genuine 1080×1350 branded InsideTheIOM editorial PNG on the Node.js server
 * using `sharp` (background photograph + dark editorial gradient + headline + branding).
 */

import sharp from "sharp";

const WIDTH = 1080;
const HEIGHT = 1350;

function escapeXml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if ((current + " " + word).trim().length <= maxCharsPerLine) {
      current = (current + " " + word).trim();
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\.*$/, "") + "...";
  }
  return lines;
}

async function fetchBackgroundBuffer(url?: string | null): Promise<Buffer | null> {
  if (!url || !url.startsWith("http")) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "InsideTheIOMStudio/1.0 (+https://insidetheiom.com)",
        Accept: "image/*,*/*;q=0.8",
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.startsWith("image/")) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function renderServerGraphicPng(params: {
  headline: string;
  supportingText?: string;
  categoryLabel?: string;
  template?: "breaking" | "general" | "text-first";
  backgroundImageUrl?: string | null;
  photoCredit?: string | null;
  dateLabel?: string;
}): Promise<{ ok: true; buffer: Buffer; width: number; height: number } | { ok: false; error: string }> {
  try {
    const bgRaw = await fetchBackgroundBuffer(params.backgroundImageUrl);

    let baseImage: ReturnType<typeof sharp>;
    if (bgRaw) {
      baseImage = sharp(bgRaw)
        .resize(WIDTH, HEIGHT, { fit: "cover", position: "center" })
        .modulate({ brightness: 0.72, saturation: 0.95 });
    } else {
      baseImage = sharp({
        create: {
          width: WIDTH,
          height: HEIGHT,
          channels: 4,
          background: { r: 16, g: 16, b: 20, alpha: 1 },
        },
      });
    }

    const headlineLines = wrapText(params.headline, 24, 4);
    const supportLines = wrapText(params.supportingText || "", 46, 3);
    const category = escapeXml((params.categoryLabel || "ISLE OF MAN").toUpperCase());
    const dateLabel = escapeXml(
      params.dateLabel ||
        new Date().toLocaleDateString("en-GB", {
          timeZone: "Europe/Isle_of_Man",
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
    );
    const credit = params.photoCredit ? escapeXml(params.photoCredit.slice(0, 64)) : "";

    const isBreaking = params.template === "breaking";
    const headlineStartY = 820 - (headlineLines.length - 2) * 32;

    const headlineSvg = headlineLines
      .map(
        (line, idx) =>
          `<text x="72" y="${headlineStartY + idx * 66}" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="56" font-weight="800" fill="#FFFFFF" letter-spacing="-0.5">${escapeXml(line)}</text>`
      )
      .join("");

    const supportStartY = headlineStartY + headlineLines.length * 66 + 24;
    const supportSvg = supportLines
      .map(
        (line, idx) =>
          `<text x="72" y="${supportStartY + idx * 36}" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="26" font-weight="500" fill="#E4E4E7">${escapeXml(line)}</text>`
      )
      .join("");

    const overlaySvg = `
<svg width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="topGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#09090B" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="#09090B" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="botGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#09090B" stop-opacity="0"/>
      <stop offset="35%" stop-color="#09090B" stop-opacity="0.78"/>
      <stop offset="100%" stop-color="#09090B" stop-opacity="0.96"/>
    </linearGradient>
  </defs>

  <rect x="0" y="0" width="${WIDTH}" height="320" fill="url(#topGrad)"/>
  <rect x="0" y="480" width="${WIDTH}" height="${HEIGHT - 480}" fill="url(#botGrad)"/>

  <!-- Top-left InsideTheIOM Seal -->
  <circle cx="114" cy="108" r="44" fill="#09090B" stroke="#C81E1E" stroke-width="4"/>
  <text x="114" y="103" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" font-weight="800" fill="#FFFFFF">INSIDE</text>
  <text x="114" y="121" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="15" font-weight="900" fill="#C81E1E">THE IOM</text>

  <text x="176" y="102" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="800" fill="#FFFFFF" letter-spacing="1.5">INSIDETHEIOM</text>
  <text x="176" y="128" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="600" fill="#D4D4D8" letter-spacing="2">${dateLabel}</text>

  <!-- Top-right Category / Breaking Pill -->
  <rect x="${WIDTH - 312}" y="78" width="240" height="46" rx="6" fill="${isBreaking ? "#C81E1E" : "#18181B"}" stroke="${isBreaking ? "#C81E1E" : "#3F3F46"}" stroke-width="2"/>
  <text x="${WIDTH - 192}" y="108" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="800" fill="#FFFFFF" letter-spacing="1.8">${isBreaking ? "BREAKING NEWS" : category.slice(0, 18)}</text>

  <!-- Red Editorial Accent Bar -->
  <rect x="72" y="${headlineStartY - 72}" width="96" height="8" rx="4" fill="#C81E1E"/>

  ${headlineSvg}
  ${supportSvg}

  <!-- Footer Branding -->
  <line x1="72" y1="1220" x2="${WIDTH - 72}" y2="1220" stroke="#27272A" stroke-width="2"/>
  <rect x="72" y="1244" width="290" height="48" rx="24" fill="#C81E1E"/>
  <text x="217" y="1275" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="21" font-weight="800" fill="#FFFFFF" letter-spacing="0.5">insidetheiom.com</text>
  <text x="${WIDTH - 72}" y="1274" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" font-weight="600" fill="#A1A1AA">@insidetheiom</text>
  ${credit ? `<text x="${WIDTH - 72}" y="1308" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="14" fill="#71717A">${credit}</text>` : ""}
</svg>`;

    const pngBuffer = await baseImage
      .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
      .png({ compressionLevel: 9 })
      .toBuffer();

    return { ok: true, buffer: pngBuffer, width: WIDTH, height: HEIGHT };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Server graphic render failed.",
    };
  }
}
