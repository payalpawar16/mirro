import puppeteer from "puppeteer-core";
import jwt from "jsonwebtoken";
import pg from "pg";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

const SECRET = process.env.JWT_SECRET;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`); };

// fake AI provider
let llmAnswer = () => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: "Browser test summary.", actionItems: ["Ship it"] }) }] } }] } });
const llm = http.createServer(async (req, res) => {
  for await (const _ of req);
  const a = llmAnswer(); res.writeHead(a.status, { "content-type": "application/json" }); res.end(JSON.stringify(a.body));
});
await new Promise((r) => llm.listen(9911, "127.0.0.1", r));
const sync = spawn("node", ["/home/claude/mirro/sync-server/dist/index.js"], { env: { ...process.env, PORT: "1234", QUIET: "1", CORS_ORIGINS: "http://localhost:4173", EVAL_ENABLED: "true", LLM_PROVIDER: "gemini", LLM_API_KEY: "k", LLM_MODEL: "fake", LLM_BASE_URL: "http://127.0.0.1:9911/v1beta" } });
await new Promise((res) => { sync.stdout.on("data", (d) => String(d).includes("listening") && res()); });
sync.stderr.on("data", (d) => console.log("SYNC-ERR", String(d).slice(0, 300)));

const ws = randomUUID(), board = randomUUID(), users = {};
for (const who of ["owner", "editor", "viewer"]) {
  const id = randomUUID();
  users[who] = { id, email: `${who}-${id.slice(0, 6)}@e2e.dev`, name: `${who[0].toUpperCase()}${who.slice(1)}` };
  await pool.query("insert into users (id,email,password_hash,display_name) values ($1,$2,'x',$3)", [id, users[who].email, users[who].name]);
}
await pool.query("insert into workspaces (id,name,owner_id) values ($1,'WS',$2)", [ws, users.owner.id]);
await pool.query("insert into boards (id,workspace_id,title,created_by) values ($1,$2,'Panels board',$3)", [board, ws, users.owner.id]);
for (const [who, role] of [["owner", "OWNER"], ["editor", "EDITOR"], ["viewer", "VIEWER"]]) await pool.query("insert into board_members (board_id,user_id,role) values ($1,$2,$3)", [board, users[who].id, role]);
const tokenOf = (u) => jwt.sign({ name: u.name, email: u.email }, SECRET, { subject: u.id, algorithm: "HS384", expiresIn: "2h" });
const session = (u) => JSON.stringify({ token: tokenOf(u), user: { id: u.id, email: u.email, displayName: u.name } });
const INTERNAL = process.env.INTERNAL_API_SECRET;
const addObj = (body) => fetch(`http://localhost:1234/internal/boards/${board}/objects`, { method: "POST", headers: { "x-internal-secret": INTERNAL, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
async function openAs(u) {
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR", u.name, e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE.ERROR", u.name, m.text().slice(0, 200)); });
  await page.setViewport({ width: 1300, height: 760 });
  await page.evaluateOnNewDocument((s) => localStorage.setItem("mirro.session", s), session(u));
  await page.goto(`http://localhost:4173/#/board/${board}`);
  await page.waitForSelector('[data-testid="object-count"]', { timeout: 10000 });
  return { page, ctx };
}
const count = (p) => p.$eval('[data-testid="object-count"]', (e) => parseInt(e.textContent));
const waitCount = async (p, n, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await count(p).catch(() => -1)) === n) return true; await sleep(100); } return false; };
const waitText = async (p, sel, re, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await p.$eval(sel, (e) => e.innerText).catch(() => ""); if (re.test(s)) return true; await sleep(150); } return false; };

const a = await openAs(users.editor);
const v = await openAs(users.viewer);
const o = await openAs(users.owner);
await sleep(1500);

// ---- history ----
await addObj({ type: "sticky", x: 10, y: 10, text: "one" }); await addObj({ type: "sticky", x: 250, y: 10, text: "two" });
check("2 objects arrive", await waitCount(a.page, 2));
await a.page.click('[data-testid="open-history"]');
await a.page.waitForSelector('[data-testid="version-label"]');
await a.page.type('[data-testid="version-label"]', "Before the mess");
await a.page.click('[data-testid="save-version"]');
check("version appears in the list", await waitText(a.page, '[data-testid="version-list"]', /Before the mess/));
await addObj({ type: "rect", x: 10, y: 300, text: "mess" });
check("a third object arrives", await waitCount(a.page, 3));
a.page.once("dialog", (d) => d.accept());
const restoreBtn = await a.page.$('[data-testid="version-list"] button');
await restoreBtn.click();
check("restore removes the object for the editor", await waitCount(a.page, 2));
check("... and for the viewer, live", await waitCount(v.page, 2));
check("restore message is shown", await waitText(a.page, '[data-testid="history-message"]', /1 removed/));
await a.page.screenshot({ path: "/tmp/e2e/panel-history.png" });
check("viewer sees history but no save/restore controls", await (async () => { await v.page.click('[data-testid="open-history"]'); await sleep(800); return !(await v.page.$('[data-testid="save-version"]')) && (await v.page.$eval('[data-testid="version-list"]', (e) => e.innerText)).includes("Before the mess"); })());

// ---- AI ----
await a.page.click('[data-testid="open-ai"]');
await a.page.waitForSelector('[data-testid="ai-summary"]');
await a.page.click('[data-testid="ai-summary"]');
check("AI summary job finishes and shows the text", await waitText(a.page, '[data-testid="ai-jobs"]', /Browser test summary/));
check("summary note appears on the board for everyone", await waitCount(v.page, 3));
await a.page.screenshot({ path: "/tmp/e2e/panel-ai.png" });
const undoBtn = await a.page.evaluateHandle(() => [...document.querySelectorAll('[data-testid="ai-jobs"] button')].find((b) => b.textContent.includes("Undo this AI change")));
await undoBtn.click();
check("Undo AI change removes the note for everyone", (await waitCount(a.page, 2)) && (await waitCount(v.page, 2)));
llmAnswer = () => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ nodes: [{ key: "a", label: "Sign up", shape: "ellipse" }, { key: "b", label: "Verify email" }, { key: "c", label: "Dashboard" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }] }) }] } }] } });
await a.page.type('[data-testid="ai-prompt"]', "signup flow");
await a.page.click('[data-testid="ai-diagram"]');
check("diagram appears: 3 boxes + 2 arrows = 5 new objects", await waitCount(a.page, 7));
await a.page.screenshot({ path: "/tmp/e2e/panel-ai-diagram.png" });
llmAnswer = () => ({ status: 404, body: { error: { message: "model not found" } } });
await a.page.click('[data-testid="ai-summary"]');
check("a provider error is shown to the user, not hidden", await waitText(a.page, '[data-testid="ai-jobs"]', /answered 404/));
check("viewer cannot start AI jobs (buttons disabled)", await (async () => { await v.page.click('[data-testid="open-ai"]'); await sleep(500); return v.page.$eval('[data-testid="ai-summary"]', (b) => b.disabled); })());

// ---- comments + mentions + bell ----
await a.page.click('[data-testid="open-comments"]');
await a.page.waitForSelector('[data-testid="comment-input"]');
await a.page.type('[data-testid="comment-input"]', "Looks good @Owner");
await a.page.click('[data-testid="comment-send"]');
check("comment appears in the list", await waitText(a.page, '[data-testid="comment-list"]', /Looks good @Owner/));
await o.page.waitForSelector('[data-testid="bell"]');
await sleep(500); await o.page.reload(); await o.page.waitForSelector('[data-testid="bell"]');
check("mentioned owner sees 1 unread notification on the bell", await waitText(o.page, '[data-testid="bell"]', /1/));
await o.page.click('[data-testid="bell"]');
check("the notification names the author", await waitText(o.page, '[data-testid="bell-list"]', /Editor mentioned you/));
await o.page.screenshot({ path: "/tmp/e2e/panel-bell.png" });
await v.page.click('[data-testid="open-comments"]');
await sleep(800);
check("viewer can read comments but has no input box", !(await v.page.$('[data-testid="comment-input"]')) && (await v.page.$eval('[data-testid="comment-list"]', (e) => e.innerText)).includes("Looks good"));

// ---- 2000 objects: measured in a real browser ----
const ownerToken = tokenOf(users.owner);
const seeded = await fetch(`http://localhost:1234/boards/${board}/dev/seed`, { method: "POST", headers: { authorization: `Bearer ${ownerToken}`, "content-type": "application/json", origin: "http://localhost:4173" }, body: JSON.stringify({ count: 2000 }) });
check("seeding 2000 objects works for the owner", seeded.status === 200);
await sleep(1500);
const fresh = await openAs(users.viewer);
check("a new browser shows all 2002+ objects", await (async () => { const t = Date.now(); while (Date.now() - t < 15000) { if ((await count(fresh.page).catch(() => 0)) >= 2000) return true; await sleep(100); } return false; })());
const loadMs = await fresh.page.$eval('[data-testid="load-ms"]', (e) => e.textContent);
console.log("MEASURED in Chrome (localhost):", loadMs, "| objects:", await count(fresh.page));
const ms = parseInt(loadMs.match(/(\d+) ms/)[1]);
check("server confirmed first sync in under 2000 ms", ms < 2000, `${ms} ms`);
await fresh.page.screenshot({ path: "/tmp/e2e/board-2000.png" });

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
await browser.close(); sync.kill("SIGTERM"); llm.close(); await pool.end(); process.exit(results.every(Boolean) ? 0 : 1);
