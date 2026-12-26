import * as Y from "yjs";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Persistence } from "./persistence.js";
import type { BoardGateway } from "./gateway.js";
import { objectsMap } from "./objects.js";
import { HttpError } from "./http.js";

export interface VersionDto {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string | null;
}

export async function listVersions(pool: pg.Pool, boardId: string): Promise<VersionDto[]> {
  const result = await pool.query(
    `SELECT v.id, v.label, v.created_at, u.display_name
       FROM board_versions v LEFT JOIN users u ON u.id = v.created_by
      WHERE v.board_id = $1 ORDER BY v.created_at DESC LIMIT 100`,
    [boardId],
  );
  return result.rows.map((r) => ({
    id: r.id,
    label: r.label,
    createdAt: new Date(r.created_at).toISOString(),
    createdBy: r.display_name ?? null,
  }));
}

export async function createVersion(
  pool: pg.Pool,
  persistence: Persistence,
  boardId: string,
  userId: string | null,
  label: string,
): Promise<VersionDto> {
  const snapshotId = await persistence.snapshotNow(boardId);
  const id = randomUUID();
  const result = await pool.query(
    `INSERT INTO board_versions (id, board_id, label, snapshot_id, created_by) VALUES ($1,$2,$3,$4,$5)
     RETURNING created_at`,
    [id, boardId, label, snapshotId, userId],
  );
  return { id, label, createdAt: new Date(result.rows[0].created_at).toISOString(), createdBy: null };
}

/**
 * A CRDT can not "go back in time", so a restore is a NEW edit: it changes the live board until it
 * equals the saved version. Everyone connected sees it as an ordinary change, and it is saved like one.
 * Returns how many objects were added, removed and changed.
 */
export function applyVersionToLive(live: Y.Doc, saved: Y.Doc) {
  const stats = { added: 0, removed: 0, changed: 0 };
  live.transact(() => {
    const current = objectsMap(live);
    const target = objectsMap(saved);
    for (const id of Array.from(current.keys())) {
      if (!target.has(id)) {
        current.delete(id);
        stats.removed++;
      }
    }
    target.forEach((savedObject, id) => {
      const existing = current.get(id);
      if (!existing) {
        const copy = new Y.Map<unknown>();
        savedObject.forEach((value, key) => copy.set(key, value));
        current.set(id, copy);
        stats.added++;
        return;
      }
      let touched = false;
      savedObject.forEach((value, key) => {
        if (existing.get(key) !== value) {
          existing.set(key, value);
          touched = true;
        }
      });
      for (const key of Array.from(existing.keys())) {
        if (!savedObject.has(key)) {
          existing.delete(key);
          touched = true;
        }
      }
      if (touched) stats.changed++;
    });
  });
  return stats;
}

export async function restoreVersion(
  pool: pg.Pool,
  persistence: Persistence,
  gateway: BoardGateway,
  boardId: string,
  userId: string,
  versionId: string,
) {
  const row = await pool.query("SELECT label, snapshot_id FROM board_versions WHERE id = $1 AND board_id = $2", [
    versionId,
    boardId,
  ]);
  if (!row.rows[0]) throw new HttpError(404, "Version not found");
  const saved = await persistence.loadSnapshot(boardId, String(row.rows[0].snapshot_id));
  if (!saved) throw new HttpError(404, "The saved data for this version is gone");
  // Safety net: save the board as it is right now, so the restore itself can be reverted.
  await createVersion(pool, persistence, boardId, userId, `Before restoring "${row.rows[0].label}"`.slice(0, 200));
  return gateway.run(boardId, (live) => applyVersionToLive(live, saved));
}
