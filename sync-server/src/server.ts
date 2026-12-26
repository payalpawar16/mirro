import { Server } from "@hocuspocus/server";
import type pg from "pg";
import type { Config } from "./config.js";
import { roleOnBoard, verifyToken, atLeast } from "./auth.js";
import { Persistence } from "./persistence.js";
import { BoardGateway } from "./gateway.js";
import { handleInternalRequest } from "./internalApi.js";
import { handleBoardApi } from "./boardApi.js";
import { AiService } from "./ai/jobs.js";

export interface SyncServer {
  server: Server;
  persistence: Persistence;
  gateway: BoardGateway;
  port: number;
  ai: AiService;
  close(): Promise<void>;
}

export function createSyncServer(config: Config, pool: pg.Pool): SyncServer {
  const persistence = new Persistence(pool, config.compactEvery);
  let gateway: BoardGateway;
  let ai: AiService;

  const server = new Server({
    port: config.port,
    stopOnSignals: false,
    quiet: process.env.QUIET === "1",
    websocketOptions: { maxPayload: 32 * 1024 * 1024 },

    // Runs for every browser that connects. Throwing here rejects the connection.
    async onAuthenticate({ token, documentName, connectionConfig }) {
      const user = verifyToken(token, config.jwtSecret);
      if (!user) throw new Error("Unauthorized");
      const role = await roleOnBoard(pool, user.userId, documentName);
      if (!role) throw new Error("Forbidden"); // also used for unknown boards: we do not reveal which exist
      // Viewers and commenters may watch (and share cursors) but their edits are ignored.
      connectionConfig.readOnly = !atLeast(role, "EDITOR");
      return { userId: user.userId, name: user.name, role };
    },

    async onLoadDocument({ documentName }) {
      return persistence.load(documentName);
    },

    // Every change from any editor is appended to the database.
    async onChange({ documentName, update }) {
      try {
        await persistence.append(documentName, update);
      } catch (error) {
        console.error(`failed to save update for board ${documentName}`, error);
      }
    },

    async onRequest({ request, response }) {
      const handled = await handleInternalRequest(request, response, {
        pool,
        gateway,
        internalSecret: config.internalSecret,
      });
      if (handled) throw null; // tells Hocuspocus we already answered
      const answered = await handleBoardApi(request, response, { pool, persistence, gateway, ai, config });
      if (answered) throw null;
    },
  });

  gateway = new BoardGateway(server.hocuspocus, config.idleMs);
  ai = new AiService(pool, gateway, config.llm);
  ai.start();

  return {
    server,
    persistence,
    get gateway() {
      return gateway;
    },
    port: config.port,
    ai,
    async close() {
      ai.stop();
      await gateway.closeAll();
      await server.destroy();
    },
  };
}
