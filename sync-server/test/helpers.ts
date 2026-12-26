import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import pg from "pg";
import WebSocket from "ws";
import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import type { Config } from "../src/config.js";
import { createSyncServer, type SyncServer } from "../src/server.js";

export const JWT_SECRET = "test-secret-that-is-at-least-32-characters-long!!";
export const INTERNAL_SECRET = "internal-test-secret-123456";
export const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgresql://mirro:mirro@localhost:5432/mirro_sync";
process.env.QUIET = "1";

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    port: 0,
    databaseUrl: DATABASE_URL,
    jwtSecret: JWT_SECRET,
    internalSecret: INTERNAL_SECRET,
    compactEvery: 200,
    idleMs: 500,
    corsOrigins: ["http://localhost:5173"],
    evalEnabled: true,
    llm: { provider: "gemini", apiKey: "", model: "", baseUrl: "" },
    ...overrides,
  };
}

let nextPort = 14000 + Math.floor(Math.random() * 1000);

export async function startServer(pool: pg.Pool, overrides: Partial<Config> = {}) {
  const port = nextPort++;
  const sync: SyncServer = createSyncServer(testConfig({ port, ...overrides }), pool);
  await sync.server.listen();
  return { sync, port, http: `http://localhost:${port}` };
}

export function newPool() {
  return new pg.Pool({ connectionString: DATABASE_URL, max: 5 });
}

/** Spring signs with HS384 for our 48+ character secret; mimic that. */
export function tokenFor(userId: string, name = "Tester", secret = JWT_SECRET, alg: "HS256" | "HS384" = "HS384") {
  return jwt.sign({ name, email: `${userId}@test.dev` }, secret, { subject: userId, algorithm: alg, expiresIn: "1h" });
}

export interface Fixture {
  boardId: string;
  owner: string;
  editor: string;
  commenter: string;
  viewer: string;
  workspaceViewer: string;
  stranger: string;
}

/** Creates users, a workspace and a board with every role. */
export async function seedBoard(pool: pg.Pool): Promise<Fixture> {
  const ids = {
    owner: randomUUID(),
    editor: randomUUID(),
    commenter: randomUUID(),
    viewer: randomUUID(),
    workspaceViewer: randomUUID(),
    stranger: randomUUID(),
  };
  for (const [label, id] of Object.entries(ids)) {
    await pool.query("INSERT INTO users (id, email, password_hash, display_name) VALUES ($1,$2,'x',$3)", [
      id,
      `${label}-${id}@test.dev`,
      label,
    ]);
  }
  const workspaceId = randomUUID();
  const boardId = randomUUID();
  await pool.query("INSERT INTO workspaces (id, name, owner_id) VALUES ($1,'WS',$2)", [workspaceId, ids.owner]);
  await pool.query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,'VIEWER')", [
    workspaceId,
    ids.workspaceViewer,
  ]);
  await pool.query("INSERT INTO boards (id, workspace_id, title, created_by) VALUES ($1,$2,'Board',$3)", [
    boardId,
    workspaceId,
    ids.owner,
  ]);
  for (const [user, role] of [
    [ids.owner, "OWNER"],
    [ids.editor, "EDITOR"],
    [ids.commenter, "COMMENTER"],
    [ids.viewer, "VIEWER"],
  ]) {
    await pool.query("INSERT INTO board_members (board_id, user_id, role) VALUES ($1,$2,$3)", [boardId, user, role]);
  }
  return { boardId, ...ids };
}

export interface Client {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  synced: Promise<void>;
  failed: Promise<string>;
  close(): void;
}

export function connect(port: number, boardId: string, token: string | undefined): Client {
  const doc = new Y.Doc();
  let onSynced!: () => void;
  let onFailed!: (reason: string) => void;
  const synced = new Promise<void>((resolve) => (onSynced = resolve));
  const failed = new Promise<string>((resolve) => (onFailed = resolve));
  const provider = new HocuspocusProvider({
    url: `ws://localhost:${port}`,
    name: boardId,
    document: doc,
    token: token as string,
    WebSocketPolyfill: WebSocket,
    onSynced: () => onSynced(),
    onAuthenticationFailed: ({ reason }) => onFailed(reason),
  });
  return { doc, provider, synced, failed, close: () => provider.destroy() };
}

export async function waitFor(condition: () => boolean | Promise<boolean>, ms = 8000, what = "condition") {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await condition()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function api(base: string, boardId: string, method: string, path = "", body?: unknown, secret = INTERNAL_SECRET) {
  const response = await fetch(`${base}/internal/boards/${boardId}/objects${path}`, {
    method,
    headers: { "content-type": "application/json", "x-internal-secret": secret },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json().catch(() => null)) as any };
}

/** Calls the browser-facing board API with a user's JWT. */
export async function board(base: string, token: string | null, method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json().catch(() => null)) as any, headers: response.headers };
}
