import type { IncomingMessage, ServerResponse } from "node:http";
import type pg from "pg";
import { atLeast, roleOnBoard, verifyToken, type Role, type TokenUser } from "./auth.js";
import { ValidationError } from "./objects.js";

/** Thrown inside a route to answer with a given status. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const MAX_BODY_BYTES = 256 * 1024;

export function corsHeaders(request: IncomingMessage, allowed: string[]): Record<string, string> {
  const origin = request.headers.origin;
  if (typeof origin !== "string" || !allowed.includes(origin.replace(/\/$/, ""))) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function sendJson(response: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) {
  response.writeHead(status, { "Content-Type": "application/json", ...extra });
  response.end(JSON.stringify(body));
}

export async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request body too large");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body must be a JSON object");
  }
}

/** Reads "Authorization: Bearer <jwt>" and checks it (same token the browser uses for the WebSocket). */
export function requireUser(request: IncomingMessage, jwtSecret: string): TokenUser {
  const header = request.headers.authorization;
  const token = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : undefined;
  const user = verifyToken(token, jwtSecret);
  if (!user) throw new HttpError(401, "Please log in again");
  return user;
}

/** 404 if the user cannot see the board at all, 403 if their role is too weak. */
export async function requireRole(pool: pg.Pool, userId: string, boardId: string, minimum: Role): Promise<Role> {
  const role = await roleOnBoard(pool, userId, boardId);
  if (!role) throw new HttpError(404, "Board not found");
  if (!atLeast(role, minimum)) throw new HttpError(403, `This needs the ${minimum} role or higher`);
  return role;
}

export function asHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  if (error instanceof ValidationError) return new HttpError(400, error.message);
  console.error("board api error", error);
  return new HttpError(500, "Internal error");
}
