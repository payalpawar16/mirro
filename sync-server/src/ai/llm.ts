import type { Config } from "../config.js";

/** An error whose message is safe to show to the user (never contains the API key). */
export class LlmError extends Error {}

type LlmConfig = Config["llm"];

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GROQ_BASE = "https://api.groq.com/openai/v1";

function stripFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1] : trimmed;
}

function short(text: string): string {
  return text.replace(/\s+/g, " ").slice(0, 300);
}

function providerMessage(body: string): string {
  try {
    const parsed = JSON.parse(body);
    const message = parsed?.error?.message ?? parsed?.message;
    if (typeof message === "string") return short(message);
  } catch {
    /* not JSON */
  }
  return short(body);
}

async function once(config: LlmConfig, system: string, user: string): Promise<string> {
  const model = config.model.replace(/^models\//, "");
  let url: string;
  let headers: Record<string, string>;
  let body: unknown;
  if (config.provider === "openai") {
    url = `${(config.baseUrl || GROQ_BASE).replace(/\/$/, "")}/chat/completions`;
    headers = { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` };
    body = {
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    };
  } else {
    url = `${(config.baseUrl || GEMINI_BASE).replace(/\/$/, "")}/models/${encodeURIComponent(model)}:generateContent`;
    headers = { "content-type": "application/json", "x-goog-api-key": config.apiKey };
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
    };
  }
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  const raw = await response.text();
  if (!response.ok) {
    const error = new LlmError(`The AI provider answered ${response.status}: ${providerMessage(raw)}`);
    (error as LlmError & { status?: number }).status = response.status;
    throw error;
  }
  let json: any;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new LlmError("The AI provider sent an answer that is not JSON");
  }
  const text: string | undefined =
    config.provider === "openai"
      ? json?.choices?.[0]?.message?.content
      : (json?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  if (!text || !text.trim()) {
    const why = json?.candidates?.[0]?.finishReason ?? json?.promptFeedback?.blockReason ?? "no text";
    throw new LlmError(`The AI model returned no answer (${why})`);
  }
  return text;
}

/**
 * Asks the model for a JSON answer. Retries a couple of times for rate limits (429),
 * server errors and timeouts. The returned value is untrusted: callers must validate it.
 */
export async function askForJson(config: LlmConfig, system: string, user: string): Promise<unknown> {
  if (!config.apiKey) throw new LlmError("AI is not configured on this server (LLM_API_KEY is missing)");
  if (!config.model) throw new LlmError("AI is not configured on this server (LLM_MODEL is missing)");
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const text = await once(config, system, user);
      try {
        return JSON.parse(stripFences(text));
      } catch {
        throw new LlmError("The AI answer was not valid JSON");
      }
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number }).status;
      const retriable =
        status === 429 || (status !== undefined && status >= 500) || (error as Error).name === "TimeoutError" ||
        (error as Error).name === "TypeError"; // network failure from fetch
      if (!retriable || attempt === 3) break;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  if (lastError instanceof LlmError) throw lastError;
  const name = (lastError as Error)?.name;
  throw new LlmError(name === "TimeoutError" ? "The AI provider took too long to answer" : "Could not reach the AI provider");
}
