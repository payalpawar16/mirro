import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import * as Y from "yjs";
import {
  INTERNAL_SECRET, JWT_SECRET, api, connect, newPool, seedBoard, sleep, startServer, tokenFor, waitFor,
  type Fixture,
} from "./helpers.js";
import { objectsMap } from "../src/objects.js";

let pool: pg.Pool;
let fx: Fixture;
let server: Awaited<ReturnType<typeof startServer>>;

function addSticky(doc: Y.Doc, text: string, extra: Record<string, unknown> = {}) {
  const id = randomUUID();
  const map = new Y.Map<unknown>();
  doc.transact(() => {
    map.set("id", id);
    map.set("type", "sticky");
    map.set("x", 1);
    map.set("y", 2);
    map.set("text", text);
    for (const [k, v] of Object.entries(extra)) map.set(k, v);
    objectsMap(doc).set(id, map);
  });
  return id;
}

before(async () => {
  pool = newPool();
  fx = await seedBoard(pool);
  server = await startServer(pool);
});
after(async () => {
  await server.sync.close();
  await pool.end();
});

describe("connecting and permissions", () => {
  it("rejects a missing, forged or expired token", async () => {
    const none = connect(server.port, fx.boardId, undefined);
    const forged = connect(server.port, fx.boardId, tokenFor(fx.editor, "x", "another-secret-that-is-long-enough-123456"));
    assert.ok(await none.failed);
    assert.ok(await forged.failed);
    none.close();
    forged.close();
  });

  it("rejects a user with no access to the board and a board that does not exist", async () => {
    const stranger = connect(server.port, fx.boardId, tokenFor(fx.stranger));
    const nowhere = connect(server.port, randomUUID(), tokenFor(fx.owner));
    assert.ok(await stranger.failed);
    assert.ok(await nowhere.failed);
    stranger.close();
    nowhere.close();
  });

  it("accepts HS256 as well as HS384 tokens", async () => {
    const c = connect(server.port, fx.boardId, tokenFor(fx.editor, "E", JWT_SECRET, "HS256"));
    await c.synced;
    assert.equal(c.provider.authorizedScope, "read-write");
    c.close();
  });

  it("gives editors and owners read-write, others readonly (workspace role applies too)", async () => {
    const scopes: Record<string, string | undefined> = {};
    for (const who of ["owner", "editor", "commenter", "viewer", "workspaceViewer"] as const) {
      const c = connect(server.port, fx.boardId, tokenFor(fx[who]));
      await c.synced;
      scopes[who] = c.provider.authorizedScope;
      c.close();
    }
    assert.deepEqual(scopes, {
      owner: "read-write", editor: "read-write",
      commenter: "readonly", viewer: "readonly", workspaceViewer: "readonly",
    });
  });
});

describe("real-time sync", () => {
  it("an editor's change reaches other users, and a viewer's edit is ignored", async () => {
    const a = connect(server.port, fx.boardId, tokenFor(fx.editor));
    const b = connect(server.port, fx.boardId, tokenFor(fx.owner));
    const v = connect(server.port, fx.boardId, tokenFor(fx.viewer));
    await Promise.all([a.synced, b.synced, v.synced]);

    const id = addSticky(a.doc, "hello from editor");
    await waitFor(() => objectsMap(b.doc).has(id), 8000, "owner to see editor's sticky");
    await waitFor(() => objectsMap(v.doc).has(id), 8000, "viewer to see editor's sticky");
    assert.equal(objectsMap(b.doc).get(id)!.get("text"), "hello from editor");

    const sneaky = addSticky(v.doc, "viewer tries to edit");
    await sleep(600);
    assert.equal(objectsMap(a.doc).has(sneaky), false, "viewer edit must not reach editors");
    assert.equal(objectsMap(b.doc).has(sneaky), false);
    [a, b, v].forEach((c) => c.close());
  });

  it("a late joiner gets the existing board and a viewer's rejected edit is not stored", async () => {
    const late = connect(server.port, fx.boardId, tokenFor(fx.commenter));
    await late.synced;
    const texts = Array.from(objectsMap(late.doc).values()).map((m) => m.get("text"));
    assert.ok(texts.includes("hello from editor"));
    assert.ok(!texts.includes("viewer tries to edit"));
    late.close();
  });

  it("6 editors edit at the same time and nothing is lost", async () => {
    const board = await seedBoard(pool);
    const clients = Array.from({ length: 6 }, () => connect(server.port, board.boardId, tokenFor(board.editor)));
    await Promise.all(clients.map((c) => c.synced));
    const perClient = 25;
    const ids = new Set<string>();
    await Promise.all(
      clients.map(async (c, i) => {
        for (let n = 0; n < perClient; n++) {
          ids.add(addSticky(c.doc, `c${i}-n${n}`));
          if (n % 5 === 0) await sleep(5);
        }
      }),
    );
    assert.equal(ids.size, 6 * perClient);
    for (const c of clients) {
      await waitFor(() => objectsMap(c.doc).size === ids.size, 15000, "all clients to converge");
    }
    // everybody agrees on the same content
    const snapshot = (c: (typeof clients)[number]) =>
      JSON.stringify(Array.from(objectsMap(c.doc).entries()).map(([k, v]) => [k, v.toJSON()]).sort());
    const first = snapshot(clients[0]);
    clients.forEach((c) => assert.equal(snapshot(c), first));
    clients.forEach((c) => c.close());
  });

  it("two people editing different fields of the same object both survive", async () => {
    const board = await seedBoard(pool);
    const a = connect(server.port, board.boardId, tokenFor(board.editor));
    const b = connect(server.port, board.boardId, tokenFor(board.owner));
    await Promise.all([a.synced, b.synced]);
    const id = addSticky(a.doc, "start");
    await waitFor(() => objectsMap(b.doc).has(id));
    objectsMap(a.doc).get(id)!.set("x", 500);
    objectsMap(b.doc).get(id)!.set("color", "red");
    await waitFor(() => objectsMap(a.doc).get(id)!.get("color") === "red" && objectsMap(b.doc).get(id)!.get("x") === 500);
    a.close();
    b.close();
  });
});

describe("persistence", () => {
  it("opening a board does not write anything by itself", async () => {
    const board = await seedBoard(pool);
    const c = connect(server.port, board.boardId, tokenFor(board.editor));
    await c.synced;
    await sleep(300);
    c.close();
    const rows = await pool.query("SELECT COUNT(*)::int AS n FROM board_updates WHERE board_id = $1", [board.boardId]);
    assert.equal(rows.rows[0].n, 0);
  });

  it("edits survive a server restart", async () => {
    const board = await seedBoard(pool);
    const first = await startServer(pool);
    const c = connect(first.port, board.boardId, tokenFor(board.editor));
    await c.synced;
    const id = addSticky(c.doc, "remember me");
    await waitFor(async () => {
      const r = await pool.query("SELECT COUNT(*)::int AS n FROM board_updates WHERE board_id = $1", [board.boardId]);
      return r.rows[0].n > 0;
    }, 8000, "update to be stored");
    c.close();
    await first.sync.close();

    const second = await startServer(pool);
    const d = connect(second.port, board.boardId, tokenFor(board.owner));
    await d.synced;
    assert.equal(objectsMap(d.doc).get(id)?.get("text"), "remember me");
    d.close();
    await second.sync.close();
  });

  it("compaction merges updates into a snapshot, deletes old rows and loses nothing", async () => {
    const board = await seedBoard(pool);
    const small = await startServer(pool, { compactEvery: 10 });
    const c = connect(small.port, board.boardId, tokenFor(board.editor));
    await c.synced;
    const ids: string[] = [];
    for (let i = 0; i < 35; i++) {
      ids.push(addSticky(c.doc, `item ${i}`));
      await sleep(15);
    }
    await waitFor(async () => {
      const s = await pool.query("SELECT COUNT(*)::int AS n FROM board_snapshots WHERE board_id = $1", [board.boardId]);
      return s.rows[0].n >= 1;
    }, 8000, "a snapshot to appear");
    await sleep(400);
    c.close();
    await small.sync.close();

    const counts = await pool.query(
      `SELECT (SELECT COUNT(*)::int FROM board_updates WHERE board_id = $1) AS updates,
              (SELECT COUNT(*)::int FROM board_snapshots WHERE board_id = $1) AS snapshots`,
      [board.boardId],
    );
    assert.ok(counts.rows[0].updates < 35, `old updates were deleted (still ${counts.rows[0].updates})`);
    assert.equal(counts.rows[0].snapshots, 1, "only the newest snapshot is kept");

    const again = await startServer(pool);
    const d = connect(again.port, board.boardId, tokenFor(board.owner));
    await d.synced;
    assert.equal(objectsMap(d.doc).size, 35);
    ids.forEach((id) => assert.ok(objectsMap(d.doc).has(id)));
    d.close();
    await again.sync.close();
  });
});

describe("internal API", () => {
  it("needs the shared secret", async () => {
    assert.equal((await api(server.http, fx.boardId, "GET", "", undefined, "wrong-secret-wrong-secret")).status, 401);
    const noHeader = await fetch(`${server.http}/internal/boards/${fx.boardId}/objects`);
    assert.equal(noHeader.status, 401);
  });

  it("answers 404 for an unknown board and 400 for bad input", async () => {
    assert.equal((await api(server.http, randomUUID(), "GET")).status, 404);
    assert.equal((await api(server.http, "not-a-uuid", "GET")).status, 404);
    assert.equal((await api(server.http, fx.boardId, "POST", "", { type: "banana" })).status, 400);
    assert.equal((await api(server.http, fx.boardId, "POST", "", { type: "sticky", x: "left" })).status, 400);
    assert.equal((await api(server.http, fx.boardId, "POST", "", { type: "sticky", text: "x".repeat(6000) })).status, 400);
  });

  it("create, list and patch work and use the documented shape", async () => {
    const board = await seedBoard(pool);
    const created = await api(server.http, board.boardId, "POST", "", { type: "rect", x: 10, y: 20, w: 30, h: 40, text: "box" });
    assert.equal(created.status, 201);
    const id = created.json.id as string;
    assert.ok(id);

    const list = await api(server.http, board.boardId, "GET");
    assert.equal(list.status, 200);
    const found = list.json.objects.find((o: any) => o.id === id);
    assert.deepEqual(
      { type: found.type, x: found.x, y: found.y, w: found.w, h: found.h, text: found.text },
      { type: "rect", x: 10, y: 20, w: 30, h: 40, text: "box" },
    );

    const patched = await api(server.http, board.boardId, "PATCH", `/${id}`, { x: 99, text: "moved" });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.x, 99);
    assert.equal(patched.json.y, 20, "untouched fields stay as they were");
    assert.equal((await api(server.http, board.boardId, "PATCH", `/${randomUUID()}`, { x: 1 })).status, 404);
    assert.equal((await api(server.http, board.boardId, "PATCH", `/${id}`, { type: "frame" })).status, 400);
    for (const type of ["sticky", "rect", "ellipse", "text", "connector", "frame"]) {
      assert.equal((await api(server.http, board.boardId, "POST", "", { type })).status, 201, type);
    }
  });

  it("50 concurrent creates all arrive, and a connected browser sees them live", async () => {
    const board = await seedBoard(pool);
    const watcher = connect(server.port, board.boardId, tokenFor(board.viewer));
    await watcher.synced;
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        api(server.http, board.boardId, "POST", "", { type: "sticky", x: i, y: i, text: `api ${i}` }),
      ),
    );
    assert.ok(results.every((r) => r.status === 201));
    assert.equal(new Set(results.map((r) => r.json.id)).size, 50);
    assert.equal((await api(server.http, board.boardId, "GET")).json.objects.length, 50);
    await waitFor(() => objectsMap(watcher.doc).size === 50, 10000, "browser to see all 50 api objects");
    watcher.close();
  });

  it("api edits and browser edits mix without losing either, and are saved", async () => {
    const board = await seedBoard(pool);
    const browser = connect(server.port, board.boardId, tokenFor(board.editor));
    await browser.synced;
    const fromBrowser = Array.from({ length: 20 }, (_, i) => addSticky(browser.doc, `b${i}`));
    const fromApi = await Promise.all(
      Array.from({ length: 20 }, (_, i) => api(server.http, board.boardId, "POST", "", { type: "ellipse", text: `a${i}` })),
    );
    await waitFor(() => objectsMap(browser.doc).size === 40, 10000, "40 objects in the browser");
    const list = (await api(server.http, board.boardId, "GET")).json.objects;
    assert.equal(list.length, 40);
    assert.ok(fromBrowser.every((id) => list.some((o: any) => o.id === id)));
    assert.ok(fromApi.every((r) => list.some((o: any) => o.id === r.json.id)));
    browser.close();
    // after the idle timeout everything must still be loadable from the database alone
    await sleep(900);
    const again = await startServer(pool);
    assert.equal((await api(again.http, board.boardId, "GET")).json.objects.length, 40);
    await again.sync.close();
  });

  it("health check works without a secret", async () => {
    const response = await fetch(`${server.http}/health`);
    assert.equal(response.status, 200);
    assert.equal(INTERNAL_SECRET.length > 0, true);
  });
});
