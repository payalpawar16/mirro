import jwt from "jsonwebtoken";
import type pg from "pg";

export type Role = "VIEWER" | "COMMENTER" | "EDITOR" | "OWNER";
const ORDER: Role[] = ["VIEWER", "COMMENTER", "EDITOR", "OWNER"];

export function atLeast(role: Role, minimum: Role): boolean {
  return ORDER.indexOf(role) >= ORDER.indexOf(minimum);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export interface TokenUser {
  userId: string;
  name: string;
}

/**
 * Checks a token created by the Spring API. Spring signs with HS256, HS384 or HS512
 * depending on the secret's length, so all three are accepted here (and nothing else,
 * which also blocks the "alg: none" trick).
 */
export function verifyToken(token: string | undefined, secret: string): TokenUser | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256", "HS384", "HS512"] });
    if (typeof payload === "string" || !payload.sub || !isUuid(payload.sub)) return null;
    return { userId: payload.sub, name: typeof payload.name === "string" ? payload.name : "User" };
  } catch {
    return null;
  }
}

/**
 * Same rule as BoardAccess.java in the API: a board_members row wins,
 * otherwise the workspace role applies, otherwise no access (null).
 */
export async function roleOnBoard(pool: pg.Pool, userId: string, boardId: string): Promise<Role | null> {
  if (!isUuid(boardId) || !isUuid(userId)) return null;
  const result = await pool.query(
    `SELECT COALESCE(bm.role, wm.role) AS role
       FROM boards b
       LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = $2
       LEFT JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = $2
      WHERE b.id = $1 AND b.deleted_at IS NULL`,
    [boardId, userId],
  );
  const role = result.rows[0]?.role as string | null | undefined;
  return role && (ORDER as string[]).includes(role) ? (role as Role) : null;
}

export async function boardExists(pool: pg.Pool, boardId: string): Promise<boolean> {
  if (!isUuid(boardId)) return false;
  const result = await pool.query("SELECT 1 FROM boards WHERE id = $1 AND deleted_at IS NULL", [boardId]);
  return result.rowCount === 1;
}
