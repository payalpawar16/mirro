// Stand-in for the Spring API, ONLY for browser tests in a sandbox that cannot run Maven.
// It implements just the endpoints the browser needs, with the same JSON shapes.
import http from "node:http";
import jwt from "jsonwebtoken";
import pg from "pg";
const SECRET = process.env.JWT_SECRET;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const send = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s ? JSON.parse(s) : {})); });
http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204);
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname === "/api/auth/login") {
      const { email } = await readBody(req);
      const u = (await pool.query("select id, email, display_name from users where email=$1", [email])).rows[0];
      if (!u) return send(res, 401, { message: "Invalid email or password" });
      const token = jwt.sign({ name: u.display_name, email: u.email }, SECRET, { subject: u.id, algorithm: "HS384", expiresIn: "2h" });
      return send(res, 200, { token, user: { id: u.id, email: u.email, displayName: u.display_name } });
    }
    const auth = (req.headers.authorization || "").replace("Bearer ", "");
    let uid; try { uid = jwt.verify(auth, SECRET).sub; } catch { return send(res, 401, { message: "Unauthorized" }); }
    const roleSql = `select b.id, b.workspace_id, b.title, coalesce(bm.role, wm.role) as role from boards b
      left join board_members bm on bm.board_id=b.id and bm.user_id=$1
      left join workspace_members wm on wm.workspace_id=b.workspace_id and wm.user_id=$1
      where b.deleted_at is null and coalesce(bm.role, wm.role) is not null`;
    const dto = (r) => ({ id: r.id, workspaceId: r.workspace_id, title: r.title, role: r.role });
    if (url.pathname === "/api/workspaces") return send(res, 200, [{ id: "00000000-0000-0000-0000-000000000001", name: "x", role: "OWNER" }]);
    if (url.pathname === "/api/boards") return send(res, 200, (await pool.query(roleSql, [uid])).rows.map(dto));
    const m = url.pathname.match(/^\/api\/boards\/([0-9a-f-]{36})$/);
    if (m) {
      const r = (await pool.query(roleSql + " and b.id=$2", [uid, m[1]])).rows[0];
      return r ? send(res, 200, dto(r)) : send(res, 404, { message: "Board not found" });
    }
    send(res, 404, { message: "not in mock" });
  } catch (e) { console.error(e); send(res, 500, { message: String(e) }); }
}).listen(8080, () => console.log("mock api on 8080"));
