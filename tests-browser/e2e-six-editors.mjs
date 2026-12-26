import puppeteer from "puppeteer-core";
import jwt from "jsonwebtoken";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
const SECRET = process.env.JWT_SECRET, INTERNAL = process.env.INTERNAL_API_SECRET;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (n, ok, e = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n} ${e}`); };
const sync = spawn("node", ["/home/claude/mirro/sync-server/dist/index.js"], { env: { ...process.env, PORT: "1234", QUIET: "1", CORS_ORIGINS: "http://localhost:4173" } });
await new Promise((res) => sync.stdout.on("data", (d) => String(d).includes("listening") && res()));
const ws = randomUUID(), board = randomUUID(), users = [];
for (let i = 0; i < 6; i++) { const id = randomUUID(); users.push({ id, email: `u${i}-${id.slice(0, 5)}@e2e.dev`, name: `User${i}` }); await pool.query("insert into users (id,email,password_hash,display_name) values ($1,$2,'x',$3)", [id, users[i].email, users[i].name]); }
await pool.query("insert into workspaces (id,name,owner_id) values ($1,'WS',$2)", [ws, users[0].id]);
await pool.query("insert into boards (id,workspace_id,title,created_by) values ($1,$2,'Six editors',$3)", [board, ws, users[0].id]);
for (let i = 0; i < 6; i++) await pool.query("insert into board_members (board_id,user_id,role) values ($1,$2,$3)", [board, users[i].id, i === 0 ? "OWNER" : "EDITOR"]);
const tok = (u) => jwt.sign({ name: u.name, email: u.email }, SECRET, { subject: u.id, algorithm: "HS384", expiresIn: "2h" });
sync.stderr.on("data", (d) => console.log("SYNC-ERR", String(d).slice(0,300)));
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const pages = [];
for (const u of users) {
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type()==="error") console.log("CONSOLE.ERROR", m.text().slice(0,200), m.location().url); }); page.on("pageerror", (e) => console.log("PAGEERROR", u.name, e.message));
  await page.setViewport({ width: 1500, height: 1000 });
  await page.evaluateOnNewDocument((s) => localStorage.setItem("mirro.session", s), JSON.stringify({ token: tok(u), user: { id: u.id, email: u.email, displayName: u.name } }));
  await page.goto(`http://localhost:4173/#/board/${board}`);
  await page.waitForSelector('[data-testid="object-count"]', { timeout: 10000 });
  pages.push(page);
}
await sleep(2000);
const count = (p) => p.$eval('[data-testid="object-count"]', (e) => parseInt(e.textContent));
const waitCount = async (p, n, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await count(p).catch(() => -1)) === n) return true; await sleep(100); } return false; };
check("every browser sees the other 5 as peers", (await Promise.all(pages.map((p) => p.$$(".peer").then((a) => a.length)))).every((n) => n === 6));
// all six edit AT THE SAME TIME
await Promise.all(pages.map(async (page, i) => {
  for (let j = 0; j < 4; j++) {
    await page.click('[data-testid="tool-sticky"]');
    await page.mouse.click(110 + i * 200, 110 + j * 170);
    await page.waitForSelector("textarea.text-editor");
    await page.keyboard.type(`u${i}-${j}`);
    await page.mouse.click(1380, 880);
    await sleep(500);
  }
}));
const all = await Promise.all(pages.map((p) => waitCount(p, 24)));
check("all 6 browsers converge on 24 objects (6 users x 4 stickies, none lost)", all.every(Boolean), JSON.stringify(await Promise.all(pages.map(count))));
await sleep(1500);
const list = (await fetch(`http://localhost:1234/internal/boards/${board}/objects`, { headers: { "x-internal-secret": INTERNAL } }).then((r) => r.json())).objects;
const texts = new Set(list.map((o) => o.text));
const missing = []; for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if (!texts.has(`u${i}-${j}`)) missing.push(`u${i}-${j}`);
check("the database has all 24 texts", list.length === 24 && missing.length === 0, "missing: " + missing.join(","));
// per-user undo: User0 presses Ctrl+Z, only User0's LAST sticky goes away
await pages[0].mouse.click(1380, 880);
await pages[0].keyboard.down("Control"); await pages[0].keyboard.press("z"); await pages[0].keyboard.up("Control");
const afterUndo = await Promise.all(pages.map((p) => waitCount(p, 23)));
check("User0's undo removes exactly one object, everywhere", afterUndo.every(Boolean), JSON.stringify(await Promise.all(pages.map(count))));
await sleep(1200);
const list2 = (await fetch(`http://localhost:1234/internal/boards/${board}/objects`, { headers: { "x-internal-secret": INTERNAL } }).then((r) => r.json())).objects;
const gone = [...texts].filter((t) => !list2.some((o) => o.text === t));
check("the removed object is User0's own last sticky (others' work untouched)", gone.length === 1 && gone[0] === "u0-3", gone.join(","));
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
await browser.close(); sync.kill("SIGTERM"); await pool.end(); process.exit(results.every(Boolean) ? 0 : 1);
