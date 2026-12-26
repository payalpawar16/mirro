import { randomUUID } from "node:crypto";
import type pg from "pg";
import { HttpError } from "./http.js";

export interface CommentDto {
  id: string;
  objectId: string;
  parentId: string | null;
  authorId: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface MemberDto {
  id: string;
  displayName: string;
}

const MAX_BODY = 2000;

/** Everyone who can open the board: explicit members plus members of its workspace. */
export async function boardMembers(pool: pg.Pool, boardId: string): Promise<MemberDto[]> {
  const result = await pool.query(
    `SELECT DISTINCT u.id, u.display_name
       FROM users u
      WHERE u.id IN (SELECT user_id FROM board_members WHERE board_id = $1)
         OR u.id IN (SELECT wm.user_id FROM workspace_members wm JOIN boards b ON b.workspace_id = wm.workspace_id WHERE b.id = $1)
      ORDER BY u.display_name`,
    [boardId],
  );
  return result.rows.map((r) => ({ id: r.id, displayName: r.display_name }));
}

export async function listComments(pool: pg.Pool, boardId: string, objectId: string | null): Promise<CommentDto[]> {
  const result = await pool.query(
    `SELECT c.id, c.object_id, c.parent_id, c.author_id, c.body, c.created_at, u.display_name
       FROM comments c JOIN users u ON u.id = c.author_id
      WHERE c.board_id = $1 AND ($2::text IS NULL OR c.object_id = $2)
      ORDER BY c.created_at, c.id LIMIT 500`,
    [boardId, objectId],
  );
  return result.rows.map((r) => ({
    id: r.id,
    objectId: r.object_id,
    parentId: r.parent_id,
    authorId: r.author_id,
    author: r.display_name,
    body: r.body,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** "@Name" in the text mentions that board member. Longest names are matched first ("Ann Lee" before "Ann"). */
export function findMentions(body: string, members: MemberDto[]): MemberDto[] {
  const lower = body.toLowerCase();
  const found = new Map<string, MemberDto>();
  for (const member of [...members].sort((a, b) => b.displayName.length - a.displayName.length)) {
    const needle = `@${member.displayName.toLowerCase()}`;
    let from = 0;
    while (true) {
      const at = lower.indexOf(needle, from);
      if (at === -1) break;
      const after = lower[at + needle.length];
      const before = at === 0 ? " " : lower[at - 1];
      if ((!after || !/[\p{L}\p{N}_]/u.test(after)) && !/[\p{L}\p{N}_]/u.test(before)) found.set(member.id, member);
      from = at + needle.length;
    }
  }
  return Array.from(found.values());
}

export async function addComment(
  pool: pg.Pool,
  boardId: string,
  authorId: string,
  input: { objectId?: unknown; body?: unknown; parentId?: unknown },
): Promise<CommentDto> {
  if (typeof input.body !== "string" || !input.body.trim()) throw new HttpError(400, "Write something first");
  if (input.body.length > MAX_BODY) throw new HttpError(400, `Comments can have at most ${MAX_BODY} characters`);
  if (typeof input.objectId !== "string" || !input.objectId || input.objectId.length > 100) {
    throw new HttpError(400, "objectId is required");
  }
  const body = input.body.trim();
  let parentAuthor: string | null = null;
  let parentId: string | null = null;
  if (input.parentId !== undefined && input.parentId !== null) {
    if (typeof input.parentId !== "string") throw new HttpError(400, "parentId must be a string");
    const parent = await pool.query("SELECT author_id, object_id FROM comments WHERE id::text = $1 AND board_id = $2", [
      input.parentId,
      boardId,
    ]);
    if (!parent.rows[0]) throw new HttpError(404, "The comment you reply to was not found");
    parentId = input.parentId;
    parentAuthor = parent.rows[0].author_id;
  }
  const id = randomUUID();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO comments (id, board_id, object_id, parent_id, author_id, body) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, boardId, input.objectId, parentId, authorId, body],
    );
    const members = await boardMembers(pool, boardId);
    const notify = new Map<string, string>();
    for (const m of findMentions(body, members)) if (m.id !== authorId) notify.set(m.id, "MENTION");
    if (parentAuthor && parentAuthor !== authorId && !notify.has(parentAuthor)) notify.set(parentAuthor, "REPLY");
    for (const [userId, type] of notify) {
      await client.query("INSERT INTO notifications (id, user_id, type, comment_id) VALUES ($1,$2,$3,$4)", [
        randomUUID(),
        userId,
        type,
        id,
      ]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  const author = await pool.query("SELECT u.display_name, c.created_at FROM users u, comments c WHERE u.id = $1 AND c.id = $2", [
    authorId,
    id,
  ]);
  return {
    id,
    objectId: input.objectId,
    parentId,
    authorId,
    author: author.rows[0].display_name,
    body,
    createdAt: new Date(author.rows[0].created_at).toISOString(),
  };
}

export interface NotificationDto {
  id: string;
  type: string;
  boardId: string;
  boardTitle: string;
  objectId: string;
  author: string;
  excerpt: string;
  createdAt: string;
  read: boolean;
}

export async function listNotifications(pool: pg.Pool, userId: string): Promise<NotificationDto[]> {
  const result = await pool.query(
    `SELECT n.id, n.type, n.created_at, n.read_at, c.board_id, c.object_id, c.body, b.title, u.display_name
       FROM notifications n
       JOIN comments c ON c.id = n.comment_id
       JOIN boards b ON b.id = c.board_id AND b.deleted_at IS NULL
       JOIN users u ON u.id = c.author_id
      WHERE n.user_id = $1 ORDER BY n.created_at DESC LIMIT 30`,
    [userId],
  );
  return result.rows.map((r) => ({
    id: r.id,
    type: r.type,
    boardId: r.board_id,
    boardTitle: r.title,
    objectId: r.object_id,
    author: r.display_name,
    excerpt: String(r.body).slice(0, 140),
    createdAt: new Date(r.created_at).toISOString(),
    read: r.read_at !== null,
  }));
}

export async function markNotificationsRead(pool: pg.Pool, userId: string): Promise<void> {
  await pool.query("UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND read_at IS NULL", [userId]);
}
