import * as Y from "yjs";
import type pg from "pg";

/**
 * Saves every change to Postgres and loads it back.
 *  - board_updates: one row per small change (cheap to write)
 *  - board_snapshots: the whole document merged into one row (cheap to load)
 * Loading = newest snapshot + every update stored after it.
 * Compaction = after N updates, merge them into a new snapshot and delete the old rows.
 * Writes for one board go through a queue so two compactions or appends never overlap.
 */
export class Persistence {
  private queues = new Map<string, Promise<unknown>>();
  private pending = new Map<string, number>();

  constructor(private pool: pg.Pool, private compactEvery: number) {}

  private enqueue<T>(boardId: string, job: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(boardId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(job);
    this.queues.set(boardId, next.catch(() => undefined));
    return next;
  }

  /** Builds the document from storage (empty document if the board is new). */
  async load(boardId: string): Promise<Y.Doc> {
    return this.enqueue(boardId, async () => {
      const client = await this.pool.connect();
      try {
        const { doc, updatesAfterSnapshot } = await this.readDoc(client, boardId, null);
        this.pending.set(boardId, updatesAfterSnapshot);
        return doc;
      } finally {
        client.release();
      }
    });
  }

  /** Reads snapshot + updates (up to maxUpdateId when given) into a fresh document. */
  private async readDoc(client: pg.PoolClient, boardId: string, maxUpdateId: string | null) {
    const doc = new Y.Doc();
    const snap = await client.query(
      "SELECT state, covers_update_id FROM board_snapshots WHERE board_id = $1 ORDER BY id DESC LIMIT 1",
      [boardId],
    );
    let covers = "0";
    if (snap.rows[0]) {
      Y.applyUpdate(doc, new Uint8Array(snap.rows[0].state));
      covers = String(snap.rows[0].covers_update_id);
    }
    const updates = await client.query(
      `SELECT update_data FROM board_updates
        WHERE board_id = $1 AND id > $2 AND ($3::bigint IS NULL OR id <= $3::bigint)
        ORDER BY id`,
      [boardId, covers, maxUpdateId],
    );
    for (const row of updates.rows) Y.applyUpdate(doc, new Uint8Array(row.update_data));
    return { doc, updatesAfterSnapshot: updates.rowCount ?? 0 };
  }

  /** Stores one change. Called for every edit that arrives, from browsers and from the API. */
  append(boardId: string, update: Uint8Array): Promise<void> {
    return this.enqueue(boardId, async () => {
      await this.pool.query("INSERT INTO board_updates (board_id, update_data) VALUES ($1, $2)", [
        boardId,
        Buffer.from(update),
      ]);
      const count = (this.pending.get(boardId) ?? 0) + 1;
      this.pending.set(boardId, count);
      if (count >= this.compactEvery) await this.compactNow(boardId);
    });
  }

  /**
   * Saves the current state of the board as a named restore point's snapshot and returns its id.
   * It runs in the same queue as appends, so every change stored before this call is included.
   * The row also works as an ordinary snapshot: loading = newest snapshot + updates after it.
   */
  snapshotNow(boardId: string): Promise<string> {
    return this.enqueue(boardId, async () => {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        const max = await client.query("SELECT MAX(id) AS id FROM board_updates WHERE board_id = $1", [boardId]);
        const prev = await client.query(
          "SELECT covers_update_id FROM board_snapshots WHERE board_id = $1 ORDER BY id DESC LIMIT 1",
          [boardId],
        );
        const covers = (max.rows[0]?.id as string | null) ?? (prev.rows[0]?.covers_update_id as string | undefined) ?? "0";
        const { doc } = await this.readDoc(client, boardId, max.rows[0]?.id ?? null);
        const inserted = await client.query(
          "INSERT INTO board_snapshots (board_id, state, covers_update_id) VALUES ($1, $2, $3) RETURNING id",
          [boardId, Buffer.from(Y.encodeStateAsUpdate(doc)), covers],
        );
        await client.query("COMMIT");
        return String(inserted.rows[0].id);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    });
  }

  /** Reads one stored snapshot into a standalone document (used to preview or restore a version). */
  async loadSnapshot(boardId: string, snapshotId: string): Promise<Y.Doc | null> {
    const result = await this.pool.query("SELECT state FROM board_snapshots WHERE id = $1 AND board_id = $2", [
      snapshotId,
      boardId,
    ]);
    if (!result.rows[0]) return null;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(result.rows[0].state));
    return doc;
  }

  compact(boardId: string): Promise<void> {
    return this.enqueue(boardId, () => this.compactNow(boardId));
  }

  private async compactNow(boardId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const max = await client.query("SELECT MAX(id) AS id FROM board_updates WHERE board_id = $1", [boardId]);
      const maxId = max.rows[0]?.id as string | null;
      if (!maxId) {
        await client.query("ROLLBACK");
        return;
      }
      const { doc } = await this.readDoc(client, boardId, maxId);
      const state = Y.encodeStateAsUpdate(doc);
      const inserted = await client.query(
        "INSERT INTO board_snapshots (board_id, state, covers_update_id) VALUES ($1, $2, $3) RETURNING id",
        [boardId, Buffer.from(state), maxId],
      );
      await client.query("DELETE FROM board_updates WHERE board_id = $1 AND id <= $2", [boardId, maxId]);
      // Older snapshots are redundant unless a saved version points at them.
      await client.query(
        `DELETE FROM board_snapshots
          WHERE board_id = $1 AND id < $2
            AND id NOT IN (SELECT snapshot_id FROM board_versions WHERE board_id = $1)`,
        [boardId, inserted.rows[0].id],
      );
      await client.query("COMMIT");
      this.pending.set(boardId, 0);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
