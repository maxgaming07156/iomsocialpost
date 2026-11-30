const EXTERNAL_PUBLISHER_PATTERNS: RegExp[] = [
  /\b(?:according to|as reported by|reported by|via|courtesy of|source:)\s+(?:bbc(?:\s+isle\s+of\s+man)?|manx\s+radio|isle\s+of\s+man\s+today|iom\s+today|3fm|energy\s+fm|gef(?:\s+the\s+mongoose)?|isle\s+of\s+man\s+government|gov\.im)\b[:,]?\s*/gi,
  /\b(?:bbc\s+isle\s+of\s+man|bbc\s+news|bbc|manx\s+radio|isle\s+of\s+man\s+today|iom\s+today|3fm|energy\s+fm|gef\s+the\s+mongoose)\b/gi,
];

const EXTERNAL_URL_REGEX = /https?:\/\/(?!insidetheiom\.com\b)[^\s)]+/gi;

const SPAM_HASHTAGS = new Set([
  "#fyp",
  "#foryou",
  "#foryoupage",
  "#viral",
  "#trending",
  "#explore",
  "#explorepage",
  "#viralvideo",
  "#instagood",
  "#followme",
]);

/**
 * Removes external publisher names, attribution phrases, and external URLs
 * from public-facing copy (headlines, graphic descriptions, captions).
 */
export function sanitizePublicCopy(
  input: string,
  options: { includeWebsiteCta?: boolean; ctaText?: string } = {}
): string {
  let text = String(input || "").trim();
  if (!text) return "";

  text = text.replace(/read\s+more\s*:?\s*https?:\/\/(?!insidetheiom\.com\b)[^\s)]+/gi, "");
  text = text.replace(EXTERNAL_URL_REGEX, "");

  for (const pattern of EXTERNAL_PUBLISHER_PATTERNS) {
    text = text.replace(pattern, "");
  }

  // Remove orphaned attribution lead-ins left behind after publisher removal
  text = text
    .replace(/^\s*(?:previously\s+reported\s+that|reportedly\s+said\s+that|has\s+reported\s+that)\s+/i, "")
    .trim();

  text = text
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/read\s+more\s*:\s*$/gim, "")
    .trim();

  if (options.includeWebsiteCta) {
    const hasIomCta = /insidetheiom\.com/i.test(text);
    if (!hasIomCta) {
      const cta = options.ctaText || "Read more at insidetheiom.com";
      text = `${text}\n\n${cta}`;
    }
  }

  return text;
}

/**
 * Cleans graphic headline or supporting description (never includes URLs or hashtags).
 */
export function sanitizeGraphicText(input: string): string {
  return sanitizePublicCopy(input, { includeWebsiteCta: false })
    .replace(/#\w+/g, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Deduplicates hashtags case-insensitively, removes spam tags (#FYP, #Viral, etc.),
 * ensures #IsleOfMan and #InsideTheIOM are included, and keeps a focused 3–6 tag set.
 */
export function normalizeHashtags(
  rawTags: string[],
  options: { max?: number } = {}
): string[] {
  const maxTags = Math.min(8, Math.max(3, options.max ?? 6));
  const seen = new Set<string>();
  const cleaned: string[] = [];

  const addTag = (tag: string) => {
    const trimmed = String(tag || "").trim().replace(/[^a-zA-Z0-9_#]/g, "");
    if (!trimmed || trimmed === "#") return;
    const formatted = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    const key = formatted.toLowerCase();
    if (SPAM_HASHTAGS.has(key) || seen.has(key)) return;
    seen.add(key);
    cleaned.push(formatted);
  };

  addTag("#IsleOfMan");
  addTag("#InsideTheIOM");

  for (const raw of rawTags) {
    if (cleaned.length >= maxTags) break;
    addTag(raw);
  }

  return cleaned.slice(0, maxTags);
}
