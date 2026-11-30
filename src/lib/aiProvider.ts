import { AiProviderUsed } from "@/types/intelligence";

interface AiCallResult {
  ok: boolean;
  provider: AiProviderUsed;
  text?: string;
  error?: string;
}

export interface AiStructuredResult<T> {
  ok: boolean;
  provider: AiProviderUsed;
  status: "success" | "unconfigured" | "error";
  data?: T;
  note: string | null;
}

function readServerEnvKey(name: "GROQ_API_KEY" | "GEMINI_API_KEY"): string {
  const raw = process.env[name]?.trim() || "";
  // Strip accidental surrounding quotes if pasted with quotes in Vercel env UI
  return raw.replace(/^["']|["']$/g, "").trim();
}

export function getAiKeyPresence(): {
  groqConfigured: boolean;
  geminiConfigured: boolean;
} {
  return {
    groqConfigured: Boolean(readServerEnvKey("GROQ_API_KEY")),
    geminiConfigured: Boolean(readServerEnvKey("GEMINI_API_KEY")),
  };
}

function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/^```json\s*|\s*```$/gi, "").trim();
  if (cleaned.startsWith("{") && cleaned.endsWith("}")) return cleaned;
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) {
    return cleaned.slice(first, last + 1);
  }
  return cleaned;
}

async function callGemini(prompt: string): Promise<AiCallResult> {
  const apiKey = readServerEnvKey("GEMINI_API_KEY");
  if (!apiKey) {
    return {
      ok: false,
      provider: "Statistical Engine",
      error: "GEMINI_API_KEY not configured.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: "application/json",
          },
        }),
      }
    );
    if (!res.ok) {
      const detail =
        res.status === 401 || res.status === 403
          ? "authentication failed (invalid GEMINI_API_KEY)"
          : res.status === 429
            ? "rate limit exceeded"
            : `HTTP ${res.status}`;
      return { ok: false, provider: "Gemini", error: `Gemini ${detail}` };
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      return { ok: false, provider: "Gemini", error: "Empty Gemini response." };
    }
    return { ok: true, provider: "Gemini", text };
  } catch (err) {
    return {
      ok: false,
      provider: "Gemini",
      error:
        err instanceof Error && err.name === "AbortError"
          ? "Gemini request timed out."
          : err instanceof Error
            ? err.message
            : "Gemini network request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

const PREFERRED_GROQ_MODELS = [
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3-32b",
  "gemma2-9b-it",
];

async function listAvailableGroqModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = (json.data || [])
      .map((m) => String(m.id || "").trim())
      .filter(
        (id) =>
          id &&
          !/whisper|guard|tts|playai|orpheus|safeguard|prompt-guard/i.test(id)
      );
    return ids;
  } catch {
    return [];
  }
}

async function callGroq(prompt: string): Promise<AiCallResult> {
  const apiKey = readServerEnvKey("GROQ_API_KEY");
  if (!apiKey) {
    return {
      ok: false,
      provider: "Statistical Engine",
      error: "GROQ_API_KEY not configured.",
    };
  }

  const runModel = async (model: string): Promise<AiCallResult & { status?: number }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You are an editorial strategist for InsideTheIOM (Isle of Man). Always respond with valid JSON only. Never invent facts, statistics, or external publisher names.",
            },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (!res.ok) {
        let apiMsg = "";
        try {
          const errJson = (await res.json()) as { error?: { message?: string } };
          apiMsg = errJson?.error?.message ? ` (${errJson.error.message})` : "";
        } catch {
          // ignore body parse errors
        }
        const detail =
          res.status === 401 || res.status === 403
            ? `authentication failed — check GROQ_API_KEY${apiMsg}`
            : res.status === 429
              ? `rate limit exceeded${apiMsg}`
              : `HTTP ${res.status}${apiMsg}`;
        return { ok: false, provider: "Groq", error: `Groq ${detail}`, status: res.status };
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content?.trim();
      if (!text) {
        return { ok: false, provider: "Groq", error: "Empty Groq response." };
      }
      return { ok: true, provider: "Groq", text };
    } catch (err) {
      return {
        ok: false,
        provider: "Groq",
        error:
          err instanceof Error && err.name === "AbortError"
            ? "Groq request timed out."
            : err instanceof Error
              ? err.message
              : "Groq network request failed.",
      };
    } finally {
      clearTimeout(timer);
    }
  };

  // Try preferred model first; if 404 (model inaccessible/deprecated), discover available models on this key
  const first = await runModel(PREFERRED_GROQ_MODELS[0]);
  if (first.ok || first.status !== 404) {
    return first;
  }

  const available = await listAvailableGroqModels(apiKey);
  const candidates = [
    ...PREFERRED_GROQ_MODELS.slice(1).filter((m) =>
      available.length === 0 ? true : available.includes(m)
    ),
    ...available.filter((m) => !PREFERRED_GROQ_MODELS.includes(m)),
  ].slice(0, 4);

  let lastResult: AiCallResult = first;
  for (const model of candidates) {
    const attempt = await runModel(model);
    if (attempt.ok || (attempt.status && attempt.status !== 404)) {
      return attempt;
    }
    lastResult = attempt;
  }
  return lastResult;
}

export async function generateStructuredAiJson<T>(
  prompt: string
): Promise<AiStructuredResult<T>> {
  const { groqConfigured, geminiConfigured } = getAiKeyPresence();

  if (!groqConfigured && !geminiConfigured) {
    return {
      ok: false,
      provider: "Statistical Engine",
      status: "unconfigured",
      note: "Neither GROQ_API_KEY nor GEMINI_API_KEY is configured on the Next.js server; using Statistical Engine.",
    };
  }

  const errors: string[] = [];

  // Prefer Groq (configured in production) and use Gemini as optional fallback
  if (groqConfigured) {
    const groq = await callGroq(prompt);
    if (groq.ok && groq.text) {
      try {
        const parsed = JSON.parse(extractJsonObject(groq.text)) as T;
        return {
          ok: true,
          provider: "Groq",
          status: "success",
          data: parsed,
          note: "Analysis generated by Groq AI (llama-3.3-70b-versatile).",
        };
      } catch {
        errors.push("Groq returned invalid JSON.");
      }
    } else if (groq.error) {
      errors.push(groq.error);
    }
  }

  if (geminiConfigured) {
    const gemini = await callGemini(prompt);
    if (gemini.ok && gemini.text) {
      try {
        const parsed = JSON.parse(extractJsonObject(gemini.text)) as T;
        return {
          ok: true,
          provider: "Gemini",
          status: "success",
          data: parsed,
          note:
            errors.length > 0
              ? `Groq unavailable (${errors.join("; ")}); used Gemini AI fallback.`
              : "Analysis generated by Gemini AI (gemini-2.0-flash).",
        };
      } catch {
        errors.push("Gemini returned invalid JSON.");
      }
    } else if (gemini.error) {
      errors.push(gemini.error);
    }
  }

  return {
    ok: false,
    provider: "Statistical Engine",
    status: "error",
    note: `AI provider configured, but request failed (${errors.join(" | ") || "unknown error"}). Using Statistical Engine fallback.`,
  };
}
