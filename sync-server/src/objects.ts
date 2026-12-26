import * as Y from "yjs";
import { randomUUID } from "node:crypto";

/**
 * Board objects live in ONE shared Yjs map called "objects":
 *     objects: Y.Map<id, Y.Map<field, value>>
 * Each object is its own small map, so two people changing different fields
 * (or different objects) at the same time never overwrite each other.
 */
export const OBJECT_TYPES = ["sticky", "rect", "ellipse", "text", "connector", "frame"] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

const DEFAULT_SIZE: Record<ObjectType, [number, number]> = {
  sticky: [160, 160],
  rect: [160, 100],
  ellipse: [160, 100],
  text: [200, 40],
  connector: [100, 0],
  frame: [400, 300],
};

const NUMBER_FIELDS = ["x", "y", "w", "h"] as const;
const STRING_FIELDS = ["text", "color", "fromId", "toId", "frameId"] as const;
/** Fields a client may change after creation (type and id are fixed). */
export const PATCHABLE = [...NUMBER_FIELDS, ...STRING_FIELDS] as const;
const MAX_TEXT = 5000;

export class ValidationError extends Error {}

export interface BoardObject {
  id: string;
  type: ObjectType;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  [key: string]: unknown;
}

export function objectsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap("objects") as Y.Map<Y.Map<unknown>>;
}

function checkNumber(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e7) {
    throw new ValidationError(`${name} must be a finite number`);
  }
  return value;
}

function checkString(name: string, value: unknown): string {
  if (typeof value !== "string") throw new ValidationError(`${name} must be a string`);
  if (value.length > MAX_TEXT) throw new ValidationError(`${name} is too long (max ${MAX_TEXT})`);
  return value;
}

/** Validates a create request and returns the fields to store (without id/createdAt). */
export function validateCreate(input: unknown): { type: ObjectType; fields: Record<string, unknown> } {
  if (typeof input !== "object" || input === null) throw new ValidationError("Body must be a JSON object");
  const body = input as Record<string, unknown>;
  if (!OBJECT_TYPES.includes(body.type as ObjectType)) {
    throw new ValidationError(`type must be one of ${OBJECT_TYPES.join(", ")}`);
  }
  const type = body.type as ObjectType;
  const [defaultW, defaultH] = DEFAULT_SIZE[type];
  const fields: Record<string, unknown> = {
    x: body.x === undefined ? 0 : checkNumber("x", body.x),
    y: body.y === undefined ? 0 : checkNumber("y", body.y),
    w: body.w === undefined ? defaultW : checkNumber("w", body.w),
    h: body.h === undefined ? defaultH : checkNumber("h", body.h),
    text: body.text === undefined ? "" : checkString("text", body.text),
  };
  for (const name of ["color", "fromId", "toId", "frameId"] as const) {
    if (body[name] !== undefined) fields[name] = checkString(name, body[name]);
  }
  return { type, fields };
}

/** Validates a patch request. Unknown fields are rejected, not silently ignored. */
export function validatePatch(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError("Body must be a JSON object");
  }
  const body = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if ((NUMBER_FIELDS as readonly string[]).includes(key)) out[key] = checkNumber(key, value);
    else if ((STRING_FIELDS as readonly string[]).includes(key)) out[key] = checkString(key, value);
    else throw new ValidationError(`Field '${key}' cannot be changed`);
  }
  if (Object.keys(out).length === 0) throw new ValidationError("Nothing to update");
  return out;
}

export function createObject(doc: Y.Doc, type: ObjectType, fields: Record<string, unknown>): string {
  const id = randomUUID();
  const map = new Y.Map<unknown>();
  doc.transact(() => {
    map.set("id", id);
    map.set("type", type);
    map.set("createdAt", Date.now());
    for (const [key, value] of Object.entries(fields)) map.set(key, value);
    objectsMap(doc).set(id, map);
  });
  return id;
}

/** Returns false when the object does not exist (it may have been deleted by someone else). */
export function patchObject(doc: Y.Doc, id: string, fields: Record<string, unknown>): boolean {
  const map = objectsMap(doc).get(id);
  if (!map) return false;
  doc.transact(() => {
    for (const [key, value] of Object.entries(fields)) map.set(key, value);
  });
  return true;
}

export function getObject(doc: Y.Doc, id: string): BoardObject | null {
  const map = objectsMap(doc).get(id);
  return map ? (map.toJSON() as BoardObject) : null;
}

export function listObjects(doc: Y.Doc): BoardObject[] {
  const all = Array.from(objectsMap(doc).values()).map((m) => m.toJSON() as BoardObject);
  return all.sort(
    (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || a.id.localeCompare(b.id),
  );
}
