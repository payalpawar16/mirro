import type { IncomingMessage, ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type pg from "pg";
import { boardExists, isUuid } from "./auth.js";
import type { BoardGateway } from "./gateway.js";
import {
  ValidationError,
  createObject,
  getObject,
  listObjects,
  patchObject,
  validateCreate,
  validatePatch,
} from "./objects.js";

/**
 * A small HTTP API that only the Spring API (and later the AI worker) may call.
 * It is protected by a shared secret header, never exposed to browsers.
 * Browsers talk to Spring; Spring checks the user's role; Spring then calls this.
 */
const MAX_BODY_BYTES = 256 * 1024;

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

function secretMatches(given: string | string[] | undefined, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new ValidationError("Request body too large");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ValidationError("Body is not valid JSON");
  }
}

export interface InternalApiDeps {
  pool: pg.Pool;
  gateway: BoardGateway;
  internalSecret: string;
}

/** Returns true when it answered the request, false when the URL is not ours. */
export async function handleInternalRequest(
  request: IncomingMessage,
  response: ServerResponse,
  deps: InternalApiDeps,
): Promise<boolean> {
  const url = new URL(request.url ?? "/", "http://localhost");
  const method = request.method ?? "GET";

  if (url.pathname === "/health" && method === "GET") {
    send(response, 200, { status: "ok" });
    return true;
  }

  const match = url.pathname.match(/^\/internal\/boards\/([^/]+)\/objects(?:\/([^/]+))?$/);
  if (!match) return false;

  if (!secretMatches(request.headers["x-internal-secret"], deps.internalSecret)) {
    send(response, 401, { error: "Unauthorized" });
    return true;
  }
  const boardId = match[1];
  const objectId = match[2];
  if (!isUuid(boardId) || !(await boardExists(deps.pool, boardId))) {
    send(response, 404, { error: "Board not found" });
    return true;
  }

  try {
    if (!objectId && method === "GET") {
      const objects = await deps.gateway.run(boardId, (doc) => listObjects(doc));
      send(response, 200, { objects });
    } else if (!objectId && method === "POST") {
      const { type, fields } = validateCreate(await readJson(request));
      const id = await deps.gateway.run(boardId, (doc) => createObject(doc, type, fields));
      send(response, 201, { id });
    } else if (objectId && method === "GET") {
      const found = await deps.gateway.run(boardId, (doc) => getObject(doc, objectId));
      if (found) send(response, 200, found);
      else send(response, 404, { error: "Object not found" });
    } else if (objectId && method === "PATCH") {
      const fields = validatePatch(await readJson(request));
      const found = await deps.gateway.run(boardId, (doc) =>
        patchObject(doc, objectId, fields) ? getObject(doc, objectId) : null,
      );
      if (found) send(response, 200, found);
      else send(response, 404, { error: "Object not found" });
    } else {
      send(response, 405, { error: "Method not allowed" });
    }
  } catch (error) {
    if (error instanceof ValidationError) send(response, 400, { error: error.message });
    else {
      console.error("internal api error", error);
      send(response, 500, { error: "Internal error" });
    }
  }
  return true;
}
