// All settings come from environment variables. Nothing secret is written in code.
export interface Config {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  internalSecret: string;
  /** After this many stored updates for one board we merge them into a snapshot. */
  compactEvery: number;
  /** Close a cached internal connection to a board after this many ms without use. */
  idleMs: number;
  /** Browser origins allowed to call the board HTTP API (history, AI, comments). */
  corsOrigins: string[];
  /** Same flag as the API's EVAL_ENABLED: also enables the 2,000-object seeding helper. */
  evalEnabled: boolean;
  /** AI provider settings. The key is optional: without it AI jobs fail with a clear message. */
  llm: { provider: "gemini" | "openai"; apiKey: string; model: string; baseUrl: string };
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export function loadConfig(): Config {
  const jwtSecret = required("JWT_SECRET");
  if (Buffer.byteLength(jwtSecret) < 32) throw new Error("JWT_SECRET must be at least 32 characters");
  const internalSecret = required("INTERNAL_API_SECRET");
  if (internalSecret.length < 16) throw new Error("INTERNAL_API_SECRET must be at least 16 characters");
  return {
    port: Number(process.env.PORT ?? 1234),
    databaseUrl: required("DATABASE_URL"),
    jwtSecret,
    internalSecret,
    compactEvery: Number(process.env.COMPACT_EVERY ?? 200),
    idleMs: Number(process.env.IDLE_MS ?? 30_000),
    corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:5173")
      .split(",")
      .map((o) => o.trim().replace(/\/$/, ""))
      .filter(Boolean),
    evalEnabled: process.env.EVAL_ENABLED === "true",
    llm: {
      provider: process.env.LLM_PROVIDER === "openai" ? "openai" : "gemini",
      apiKey: process.env.LLM_API_KEY ?? "",
      model: process.env.LLM_MODEL ?? "",
      baseUrl: process.env.LLM_BASE_URL ?? "",
    },
  };
}
