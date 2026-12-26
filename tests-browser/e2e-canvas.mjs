import puppeteer from "puppeteer-core";
import jwt from "jsonwebtoken";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

const SECRET = process.env.JWT_SECRET, INTERNAL = process.env.INTERNAL_API_SECRET;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`); };

let sync;
const startSyncProc = () => new Promise((res) => {
  sync = spawn("node", ["/home/claude/mirro/sync-server/dist/index.js"], { env: { ...process.env, PORT: "1234", QUIET: "1" } });
  sync.stdout.on("data", (d) => { if (String(d).includes("listening")) res(); });
  sync.stderr.on("data", (d) => console.log("SYNC-ERR", String(d).slice(0, 200)));
});
globalThis.stopSync = async () => { sync.kill("SIGTERM"); await new Promise((r) => sync.once("exit", r)); };
globalThis.startSync = startSyncProc;
await startSyncProc();
// ---- seed ----
const ws = randomUUID(), board = randomUUID();
const users = {};
for (const who of ["owner", "editor", "viewer"]) {
  const id = randomUUID();
  users[who] = { id, email: `${who}-${id.slice(0, 6)}@e2e.dev`, name: `${who[0].toUpperCase()}${who.slice(1)}` };
  await pool.query("insert into users (id,email,password_hash,display_name) values ($1,$2,'x',$3)", [id, users[who].email, users[who].name]);
}
await pool.query("insert into workspaces (id,name,owner_id) values ($1,'WS',$2)", [ws, users.owner.id]);
await pool.query("insert into boards (id,workspace_id,title,created_by) values ($1,$2,'E2E board',$3)", [board, ws, users.owner.id]);
for (const [who, role] of [["owner", "OWNER"], ["editor", "EDITOR"], ["viewer", "VIEWER"]])
  await pool.query("insert into board_members (board_id,user_id,role) values ($1,$2,$3)", [board, users[who].id, role]);
const tokenOf = (u) => jwt.sign({ name: u.name, email: u.email }, SECRET, { subject: u.id, algorithm: "HS384", expiresIn: "2h" });
const session = (u) => JSON.stringify({ token: tokenOf(u), user: { id: u.id, email: u.email, displayName: u.name } });

const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
async function openAs(u, { fresh = true } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR", u.name, e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE.ERROR", u.name, m.text().slice(0, 200)); });
  await page.setViewport({ width: 1100, height: 700 });
  await page.evaluateOnNewDocument((s) => localStorage.setItem("mirro.session", s), session(u));
  await page.goto(`http://localhost:4173/#/board/${board}`);
  return { page, ctx };
}
const count = (page) => page.$eval('[data-testid="object-count"]', (e) => parseInt(e.textContent));
const waitCount = async (page, n, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await count(page).catch(() => -1)) === n) return true; await sleep(100); } return false; };
const statusText = (page) => page.$eval('[data-testid="status"]', (e) => e.textContent);
const internal = (path = "", method = "GET", body) => fetch(`http://localhost:1234/internal/boards/${board}/objects${path}`, { method, headers: { "x-internal-secret": INTERNAL, "content-type": "application/json" }, body: body && JSON.stringify(body) }).then((r) => r.json());

// ---- login screen (UI) ----
{
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 760 });
  await page.goto("http://localhost:4173/");
  await page.screenshot({ path: "/tmp/e2e/login-screen.png" });
  await page.type('input[type="email"]', users.editor.email); await page.type('input[type="password"]', "whatever123");
  await page.click("button.primary");
  await page.waitForSelector(".board-card", { timeout: 8000 }).catch(() => {});
  const body = await page.$eval("body", (b) => b.innerText);
  check("login form works and the board list shows the board", body.includes("E2E board") && body.includes("EDITOR"));
  await page.screenshot({ path: "/tmp/e2e/boards-screen.png" });
  await ctx.close();
}

const a = await openAs(users.editor);
const v = await openAs(users.viewer);
await sleep(1500);
check("editor sees the editing toolbar", !!(await a.page.$('[data-testid="tool-sticky"]')));
check("viewer sees NO editing tools (view only)", !(await v.page.$('[data-testid="tool-sticky"]')) && (await v.page.$eval("body", (b) => b.innerText)).includes("View only"));
check("status shows Live", (await statusText(a.page)).includes("Live"), await statusText(a.page));
check("each side sees the other as a peer", (await a.page.$$(".peer")).length === 2 && (await v.page.$$(".peer")).length === 2);

// ---- create a sticky with the mouse, type text, commit ----
await a.page.click('[data-testid="tool-sticky"]');
await a.page.mouse.click(500, 350);
await a.page.waitForSelector("textarea.text-editor");
await a.page.keyboard.type("Hello from the browser");
await a.page.mouse.click(800, 600); // click on empty canvas to blur
check("editor's count goes to 1", await waitCount(a.page, 1));
check("viewer sees the sticky live", await waitCount(v.page, 1));
await sleep(800);
let list = (await internal()).objects;
check("sticky text was saved on the server", list.length === 1 && list[0].text === "Hello from the browser" && list[0].type === "sticky", JSON.stringify(list[0]));

// ---- shapes + connector ----
for (const [tool, x, y] of [["rect", 300, 200], ["ellipse", 700, 200]]) {
  await a.page.click(`[data-testid="tool-${tool}"]`); await a.page.mouse.click(x, y);
  await a.page.waitForSelector("textarea.text-editor"); await a.page.keyboard.type(tool); await a.page.mouse.click(900, 640);
}
check("rect and ellipse created", await waitCount(a.page, 3) && await waitCount(v.page, 3));
await a.page.click('[data-testid="tool-connector"]'); await a.page.mouse.click(300, 200); await a.page.mouse.click(700, 200);
check("connector between two shapes created", await waitCount(a.page, 4) && await waitCount(v.page, 4));
list = (await internal()).objects;
const conn = list.find((o) => o.type === "connector");
check("connector stores fromId and toId", !!conn?.fromId && !!conn?.toId && conn.fromId !== conn.toId);

// ---- text, frame, zoom ----
for (const [tool, x, y, txt] of [["text", 250, 450, "A label"], ["frame", 750, 480, "Plan"]]) {
  await a.page.click(`[data-testid="tool-${tool}"]`); await a.page.mouse.click(x, y);
  await a.page.waitForSelector("textarea.text-editor"); await a.page.keyboard.type(txt); await a.page.mouse.click(1000, 80);
}
check("text and frame created", await waitCount(a.page, 6) && await waitCount(v.page, 6));
const kinds = (await internal()).objects.map((o) => o.type).sort().join(",");
check("all object kinds stored", kinds === "connector,ellipse,frame,rect,sticky,text", kinds);
// ---- drag moves object for everyone ----
await sleep(700);
const before = (await internal()).objects.find((o) => o.type === "rect");
await a.page.mouse.move(300, 200); await a.page.mouse.down(); await a.page.mouse.move(340, 260, { steps: 8 }); await a.page.mouse.up();
await sleep(900);
const after = (await internal()).objects.find((o) => o.type === "rect");
check("dragging a shape changes its saved position", after.x > before.x && after.y > before.y, `${before.x},${before.y} -> ${after.x},${after.y}`);

// ---- undo only own change ----
await a.page.keyboard.down("Control"); await a.page.keyboard.press("z"); await a.page.keyboard.up("Control");
await sleep(700);
const undone = (await internal()).objects.find((o) => o.type === "rect");
check("Ctrl+Z reverts my last move", undone.x === before.x && undone.y === before.y, `${undone.x},${undone.y}`);

// ---- delete key ----
await a.page.mouse.click(700, 200); await sleep(200);
await a.page.keyboard.press("Delete");
check("Delete removes the ellipse and its connector", await waitCount(a.page, 4) && await waitCount(v.page, 4));

// ---- viewer cannot edit even by forcing the doc ----
await sleep(300);
await v.page.keyboard.down("Control"); await v.page.keyboard.press("z"); await v.page.keyboard.up("Control");
check("viewer's board unchanged", (await internal()).objects.length === 4);

// ---- offline: stop the sync server, edit, reload, restart ----
console.log("-- offline test: killing the sync server");
globalThis.stopSync && await globalThis.stopSync();
await sleep(2500);
const off = await statusText(a.page);
check("editor shows Offline when the server is down", off.includes("Offline") || off.includes("Connecting"), off);
await a.page.click('[data-testid="tool-sticky"]'); await a.page.mouse.click(450, 480);
await a.page.waitForSelector("textarea.text-editor"); await a.page.keyboard.type("made offline"); await a.page.mouse.click(900, 640);
check("offline edit shows up locally", await waitCount(a.page, 5));
const st = await statusText(a.page);
check("UI tells the user changes are waiting to sync", /waiting to sync/.test(st), st);
await a.page.reload(); await sleep(1500);
check("offline edit survives a page reload (IndexedDB)", await waitCount(a.page, 5));
process.stdout.write("");
globalThis.startSync && await globalThis.startSync();
check("after the server returns, the viewer receives the offline edit", await waitCount(v.page, 5, 20000));
await sleep(1000);
list = (await internal()).objects;
check("server has the offline edit saved", list.some((o) => o.text === "made offline"), `${list.length} objects`);
check("editor status is Live again", (await statusText(a.page)).includes("Live"), await statusText(a.page));

const z0 = await a.page.$eval('[data-testid="zoom"]', (e) => parseInt(e.textContent));
await a.page.mouse.move(600, 400); await a.page.mouse.wheel({ deltaY: -300 });
await sleep(300);
const z1 = await a.page.$eval('[data-testid="zoom"]', (e) => parseInt(e.textContent));
check("mouse wheel zooms in", z1 > z0, `${z0}% -> ${z1}%`);
await a.page.click(".zoom-bar button:last-child"); await sleep(300);
await a.page.screenshot({ path: "/tmp/e2e/board.png" });
const z2 = await a.page.$eval('[data-testid="zoom"]', (e) => parseInt(e.textContent));
check("Fit changes the view to show everything", z2 !== z1, `${z1}% -> ${z2}%`);
await a.page.screenshot({ path: "/tmp/e2e/board-fit.png" });

await browser.close(); await globalThis.stopSync(); await pool.end();
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
