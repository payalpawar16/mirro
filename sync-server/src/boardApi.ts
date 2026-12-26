import type { IncomingMessage, ServerResponse } from "node:http";
import * as Y from "yjs";
import type pg from "pg";
import type { Config } from "./config.js";
import type { Persistence } from "./persistence.js";
import type { BoardGateway } from "./gateway.js";
import type { AiService } from "./ai/jobs.js";
import { isUuid } from "./auth.js";
import { asHttpError, corsHeaders, HttpError, readJsonBody, requireRole, requireUser, sendJson } from "./http.js";
import { createVersion, listVersions, restoreVersion } from "./versions.js";
import { addComment, boardMembers, listComments, listNotifications, markNotificationsRead } from "./comments.js";
import { objectsMap } from "./objects.js";

/** Fills a board with sticky notes in a grid (used to measure loading time of a big board). */
function seedObjects(doc: Y.Doc, count: number) {
  const objects = objectsMap(doc);
  const base = Date.now();
  doc.transact(() => {
    for (let i = 0; i < count; i++) {
      const map = new Y.Map<unknown>();
      const id = `seed-${base}-${i}`;
      map.set("id", id);
      map.set("type", i % 5 === 0 ? "rect" : "sticky");
      map.set("createdAt", base + i);
      map.set("x", (i % 50) * 190);
      map.set("y", Math.floor(i / 50) * 190);
      map.set("w", 160);
      map.set("h", 160);
      map.set("text", `Seed note ${i}`);
      objects.set(id, map);
    }
  });
}

export interface BoardApiDeps {
  pool: pg.Pool;
  persistence: Persistence;
  gateway: BoardGateway;
  ai: AiService;
  config: Config;
}

/**
 * HTTP routes used by the web app for features that change the LIVE board (history, AI)
 * or that live next to it (comments). The browser sends the same JWT it uses for the WebSocket;
 * the role is checked here against the database, exactly like the WebSocket and the Spring API do.
 *
 *   GET  /boards/:id/versions                  VIEWER+
 *   POST /boards/:id/versions {label}          EDITOR+
 *   POST /boards/:id/versions/:vid/restore     EDITOR+
 *   GET  /boards/:id/members                   VIEWER+
 *   GET  /boards/:id/comments?objectId=        VIEWER+
 *   POST /boards/:id/comments                  COMMENTER+
 *   POST /boards/:id/ai {kind,prompt}          EDITOR+   -> 202 {jobId}
 *   GET  /boards/:id/ai/jobs                   VIEWER+
 *   POST /boards/:id/ai/jobs/:jobId/undo       EDITOR+
 *   POST /boards/:id/dev/seed {count}          OWNER, only when EVAL_ENABLED=true (performance test)
 *   GET  /notifications, POST /notifications/read
 */
export async function handleBoardApi(request: IncomingMessage, response: ServerResponse, deps: BoardApiDeps): Promise<boolean> {
  const url = new URL(request.url ?? "/", "http://localhost");
  const method = request.method ?? "GET";
  const path = url.pathname;
  const isOurs = /^\/boards\/[^/]+\/(versions|members|comments|ai|dev)(\/|$)/.test(path) || /^\/notifications(\/|$)/.test(path);
  if (!isOurs) return false;

  const cors = corsHeaders(request, deps.config.corsOrigins);
  if (method === "OPTIONS") {
    response.writeHead(204, cors);
    response.end();
    return true;
  }
  const reply = (status: number, body: unknown) => sendJson(response, status, body, cors);

  try {
    const user = requireUser(request, deps.config.jwtSecret);

    if (path === "/notifications" && method === "GET") {
      reply(200, { notifications: await listNotifications(deps.pool, user.userId) });
      return true;
    }
    if (path === "/notifications/read" && method === "POST") {
      await markNotificationsRead(deps.pool, user.userId);
      reply(200, { ok: true });
      return true;
    }

    const parts = path.split("/").filter(Boolean); // ["boards", id, area, ...rest]
    const boardId = parts[1] ?? "";
    const area = parts[2];
    const rest = parts.slice(3);
    if (parts[0] !== "boards" || !isUuid(boardId)) throw new HttpError(404, "Board not found");
    const { pool, persistence, gateway, ai } = deps;

    if (area === "versions") {
      if (rest.length === 0 && method === "GET") {
        await requireRole(pool, user.userId, boardId, "VIEWER");
        reply(200, { versions: await listVersions(pool, boardId) });
      } else if (rest.length === 0 && method === "POST") {
        await requireRole(pool, user.userId, boardId, "EDITOR");
        const body = await readJsonBody(request);
        const label = typeof body.label === "string" ? body.label.trim().slice(0, 200) : "";
        if (!label) throw new HttpError(400, "Give the version a name");
        reply(201, await createVersion(pool, persistence, boardId, user.userId, label));
      } else if (rest.length === 2 && rest[1] === "restore" && method === "POST") {
        await requireRole(pool, user.userId, boardId, "EDITOR");
        if (!isUuid(rest[0])) throw new HttpError(404, "Version not found");
        reply(200, await restoreVersion(pool, persistence, gateway, boardId, user.userId, rest[0]));
      } else throw new HttpError(404, "Not found");
      return true;
    }

    if (area === "members" && rest.length === 0 && method === "GET") {
      await requireRole(pool, user.userId, boardId, "VIEWER");
      reply(200, { members: await boardMembers(pool, boardId) });
      return true;
    }

    if (area === "comments" && rest.length === 0) {
      if (method === "GET") {
        await requireRole(pool, user.userId, boardId, "VIEWER");
        reply(200, { comments: await listComments(pool, boardId, url.searchParams.get("objectId")) });
      } else if (method === "POST") {
        await requireRole(pool, user.userId, boardId, "COMMENTER");
        reply(201, await addComment(pool, boardId, user.userId, await readJsonBody(request)));
      } else throw new HttpError(405, "Method not allowed");
      return true;
    }

    if (area === "ai") {
      if (rest.length === 0 && method === "POST") {
        await requireRole(pool, user.userId, boardId, "EDITOR");
        reply(202, { jobId: await ai.enqueue(boardId, user.userId, await readJsonBody(request)) });
      } else if (rest.length === 1 && rest[0] === "jobs" && method === "GET") {
        await requireRole(pool, user.userId, boardId, "VIEWER");
        reply(200, { jobs: await ai.list(boardId) });
      } else if (rest.length === 3 && rest[0] === "jobs" && rest[2] === "undo" && method === "POST") {
        await requireRole(pool, user.userId, boardId, "EDITOR");
        if (!isUuid(rest[1])) throw new HttpError(404, "AI job not found");
        reply(200, await ai.undo(boardId, rest[1]));
      } else throw new HttpError(404, "Not found");
      return true;
    }

    if (area === "dev" && rest[0] === "seed" && method === "POST") {
      if (!deps.config.evalEnabled) throw new HttpError(404, "Not found");
      await requireRole(pool, user.userId, boardId, "OWNER");
      const body = await readJsonBody(request);
      const count = Math.min(5000, Math.max(1, Math.floor(Number(body.count) || 0)));
      await gateway.run(boardId, (doc) => seedObjects(doc, count));
      reply(200, { created: count });
      return true;
    }

    throw new HttpError(404, "Not found");
  } catch (error) {
    const e = asHttpError(error);
    sendJson(response, e.status, { error: e.message }, cors);
    return true;
  }
}
