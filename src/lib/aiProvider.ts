import { AiProviderUsed } from "@/types/intelligence";

interface AiCallResult {
  ok: boolean;
  provider: AiProviderUsed;
  text?: string;
  error?: string;
}

async function callGemini(prompt: string): Promise<AiCallResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, provider: "Statistical Engine", error: "GEMINI_API_KEY not configured." };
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
      return { ok: false, provider: "Gemini", error: `Gemini HTTP ${res.status}` };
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
      error: err instanceof Error ? err.message : "Gemini request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(prompt: string): Promise<AiCallResult> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, provider: "Statistical Engine", error: "GROQ_API_KEY not configured." };
  }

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
        model: "llama-3.3-70b-versatile",
        temperature: 0.3,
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
      return { ok: false, provider: "Groq", error: `Groq HTTP ${res.status}` };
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
      error: err instanceof Error ? err.message : "Groq request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateStructuredAiJson<T>(
  prompt: string
): Promise<{
  ok: boolean;
  provider: AiProviderUsed;
  data?: T;
  note: string | null;
}> {
  // Prefer Groq (available in production) and use Gemini as optional fallback
  const groq = await callGroq(prompt);
  if (groq.ok && groq.text) {
    try {
      const cleaned = groq.text.replace(/^```json\s*|\s*```$/g, "").trim();
      return {
        ok: true,
        provider: "Groq",
        data: JSON.parse(cleaned) as T,
        note: null,
      };
    } catch {
      // fall through to Gemini
    }
  }

  const gemini = await callGemini(prompt);
  if (gemini.ok && gemini.text) {
    try {
      const cleaned = gemini.text.replace(/^```json\s*|\s*```$/g, "").trim();
      return {
        ok: true,
        provider: "Gemini",
        data: JSON.parse(cleaned) as T,
        note: groq.error ? `Groq unavailable (${groq.error}); used Gemini fallback.` : null,
      };
    } catch {
      // fall through to deterministic statistical engine
    }
  }

  return {
    ok: false,
    provider: "Statistical Engine",
    note:
      "GROQ_API_KEY / GEMINI_API_KEY not configured on Next.js server; using deterministic statistical analysis.",
  };
}
