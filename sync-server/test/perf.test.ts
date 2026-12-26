import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { board, connect, newPool, seedBoard, startServer, tokenFor, waitFor, api, type Fixture } from "./helpers.js";
import { objectsMap } from "../src/objects.js";

let pool: pg.Pool;
let fx: Fixture;
let server: Awaited<ReturnType<typeof startServer>>;

before(async () => {
  pool = newPool();
  fx = await seedBoard(pool);
  server = await startServer(pool);
});
after(async () => {
  await server.sync.close();
  await pool.end();
});

describe("a 2,000-object board (measured on this machine, server and client on localhost)", () => {
  it("only the owner can seed, and only when the evaluation flag is on", async () => {
    assert.equal((await board(server.http, tokenFor(fx.editor), "POST", `/boards/${fx.boardId}/dev/seed`, { count: 5 })).status, 403);
    const off = await startServer(pool, { evalEnabled: false });
    assert.equal((await board(off.http, tokenFor(fx.owner), "POST", `/boards/${fx.boardId}/dev/seed`, { count: 5 })).status, 404);
    await off.sync.close();
  });

  it("loads from the database and reaches a new browser in under 2 seconds", async () => {
    const seeded = await board(server.http, tokenFor(fx.owner), "POST", `/boards/${fx.boardId}/dev/seed`, { count: 2000 });
    assert.equal(seeded.status, 200);
    await waitFor(async () => Number((await pool.query("SELECT COUNT(*) FROM board_updates WHERE board_id=$1", [fx.boardId])).rows[0].count) > 0, 8000, "stored");
    // a cold start: restart the server so nothing is cached in memory
    await server.sync.close();
    server = await startServer(pool);

    const t0 = performance.now();
    const client = connect(server.port, fx.boardId, tokenFor(fx.viewer));
    await client.synced;
    const ms = Math.round(performance.now() - t0);
    console.log(`MEASURED: cold board with 2000 objects reached the client in ${ms} ms (WebSocket sync)`);
    assert.equal(objectsMap(client.doc).size, 2000);
    assert.ok(ms < 2000, `took ${ms} ms`);
    client.close();

    const t1 = performance.now();
    const list = await api(server.http, fx.boardId, "GET");
    const listMs = Math.round(performance.now() - t1);
    console.log(`MEASURED: GET objects (2000) answered in ${listMs} ms`);
    assert.equal(list.json.objects.length, 2000);
    assert.ok(listMs < 2000);
  });
});
