// Public settings only. These end up in the browser, so they must never contain secrets.
export const API_URL: string = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
export const SYNC_URL: string = import.meta.env.VITE_SYNC_URL ?? "ws://localhost:1234";
/** The sync service also answers normal HTTP calls (history, AI, comments): same address, http instead of ws. */
export const SYNC_HTTP: string = SYNC_URL.replace(/^ws/, "http").replace(/\/$/, "");
