import type * as Y from "yjs";
import type { Hocuspocus, DirectConnection } from "@hocuspocus/server";

/**
 * How server-side code (the eval API, later the AI worker) edits a board.
 * It joins the board like one more silent user, so every change goes through the
 * same Yjs document the browsers use: they see it live and it is saved the same way.
 *
 * Calls for one board run one after another (a queue), and the connection is kept
 * open for a while so repeated calls do not reload the board from the database.
 */
export class BoardGateway {
  private connections = new Map<string, Promise<DirectConnection>>();
  private timers = new Map<string, NodeJS.Timeout>();
  private queues = new Map<string, Promise<unknown>>();

  constructor(private hocuspocus: Hocuspocus, private idleMs: number) {}

  private connect(boardId: string): Promise<DirectConnection> {
    let connection = this.connections.get(boardId);
    if (!connection) {
      connection = this.hocuspocus.openDirectConnection(boardId, { internal: true });
      this.connections.set(boardId, connection);
      connection.catch(() => this.connections.delete(boardId));
    }
    return connection;
  }

  private touch(boardId: string) {
    clearTimeout(this.timers.get(boardId));
    const timer = setTimeout(() => void this.release(boardId), this.idleMs);
    timer.unref();
    this.timers.set(boardId, timer);
  }

  private async release(boardId: string) {
    const pending = this.connections.get(boardId);
    this.connections.delete(boardId);
    this.timers.delete(boardId);
    if (pending) (await pending.catch(() => null))?.disconnect();
  }

  /** Runs fn with the live document of the board; calls for the same board never overlap. */
  run<T>(boardId: string, fn: (doc: Y.Doc) => T): Promise<T> {
    const previous = this.queues.get(boardId) ?? Promise.resolve();
    const job = previous.catch(() => undefined).then(async () => {
      const connection = await this.connect(boardId);
      let result!: T;
      await connection.transact((doc) => {
        result = fn(doc as unknown as Y.Doc);
      });
      this.touch(boardId);
      return result;
    });
    this.queues.set(boardId, job.catch(() => undefined));
    return job;
  }

  async closeAll() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    await Promise.all(Array.from(this.connections.keys()).map((id) => this.release(id)));
  }
}
