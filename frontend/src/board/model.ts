import * as Y from "yjs";

/** Transactions made by this user carry this origin, so undo/redo only touches OUR edits. */
export const LOCAL = "local-edit";

export type ObjectType = "sticky" | "rect" | "ellipse" | "text" | "connector" | "frame";

export interface BoardObject {
  id: string;
  type: ObjectType;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color?: string;
  fromId?: string;
  toId?: string;
  frameId?: string;
  createdAt?: number;
}

export const SIZES: Record<ObjectType, [number, number]> = {
  sticky: [160, 160],
  rect: [180, 110],
  ellipse: [180, 110],
  text: [220, 40],
  connector: [100, 0],
  frame: [420, 300],
};

export function objectsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap("objects") as Y.Map<Y.Map<unknown>>;
}

export function toObject(map: Y.Map<unknown>): BoardObject {
  return map.toJSON() as BoardObject;
}

export function addObject(doc: Y.Doc, fields: Omit<BoardObject, "id" | "createdAt">): string {
  const id = crypto.randomUUID();
  const map = new Y.Map<unknown>();
  doc.transact(() => {
    map.set("id", id);
    map.set("createdAt", Date.now());
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) map.set(key, value);
    objectsMap(doc).set(id, map);
  }, LOCAL);
  return id;
}

export function updateObject(doc: Y.Doc, id: string, fields: Partial<BoardObject>): void {
  doc.transact(() => {
    const map = objectsMap(doc).get(id);
    if (!map) return; // someone else deleted it meanwhile: nothing to update
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) map.set(key, value);
  }, LOCAL);
}

/** Removes an object and every connector that was attached to it. */
export function removeObject(doc: Y.Doc, id: string): void {
  doc.transact(() => {
    const objects = objectsMap(doc);
    for (const [otherId, map] of Array.from(objects.entries())) {
      if (map.get("type") === "connector" && (map.get("fromId") === id || map.get("toId") === id)) {
        objects.delete(otherId);
      }
    }
    objects.delete(id);
  }, LOCAL);
}

export function center(o: BoardObject): [number, number] {
  return [o.x + o.w / 2, o.y + o.h / 2];
}

/** Point where the line from this shape's centre towards (tx, ty) leaves the shape's outline. */
function edgePoint(o: BoardObject, tx: number, ty: number): [number, number] {
  const [cx, cy] = center(o);
  const dx = tx - cx;
  const dy = ty - cy;
  const hw = Math.max(1, Math.abs(o.w) / 2);
  const hh = Math.max(1, Math.abs(o.h) / 2);
  if (dx === 0 && dy === 0) return [cx, cy];
  const t =
    o.type === "ellipse"
      ? 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2)
      : Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return [cx + dx * t, cy + dy * t];
}

/**
 * Where a connector starts and ends. Attached ends sit on the outline of their shape
 * (so the arrow head is visible and the shape's middle stays clickable);
 * a free end uses the connector's own box.
 */
export function connectorPoints(c: BoardObject, byId: Map<string, BoardObject>): [number, number, number, number] {
  const from = c.fromId ? byId.get(c.fromId) : undefined;
  const to = c.toId ? byId.get(c.toId) : undefined;
  const freeStart: [number, number] = [c.x, c.y];
  const freeEnd: [number, number] = [c.x + c.w, c.y + c.h];
  const startTarget = to ? center(to) : freeEnd;
  const endTarget = from ? center(from) : freeStart;
  const [x1, y1] = from ? edgePoint(from, startTarget[0], startTarget[1]) : freeStart;
  const [x2, y2] = to ? edgePoint(to, endTarget[0], endTarget[1]) : freeEnd;
  return [x1, y1, x2, y2];
}

export const COLORS = ["#ffe066", "#ffa8c5", "#8ce99a", "#74c0fc", "#d0bfff", "#ffc078", "#ffffff"];
export const USER_COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4d7c0f"];

export function colorForUser(id: string): string {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return USER_COLORS[hash % USER_COLORS.length];
}
