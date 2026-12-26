import { SYNC_HTTP } from "./config";
import { useAuth } from "./auth";

/** Calls the sync service's HTTP routes (version history, AI, comments, notifications) with the user's login token. */
export async function syncApi<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = useAuth.getState().token;
  let response: Response;
  try {
    response = await fetch(`${SYNC_HTTP}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error("Cannot reach the sync server. It may be waking up: try again in a minute.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data && typeof data.error === "string" ? data.error : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}
