import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import type { BoardDto, WorkspaceDto } from "../types";
import { Bell } from "../board/Panels";
import { Icon, Logo } from "../board/Icons";

const GRADIENTS = [
  "linear-gradient(135deg,#7c6bff,#ff6b9a)",
  "linear-gradient(135deg,#19c3a6,#4f9cff)",
  "linear-gradient(135deg,#ffb020,#ff6b6b)",
  "linear-gradient(135deg,#8b5cf6,#22d3ee)",
  "linear-gradient(135deg,#f472b6,#fb923c)",
  "linear-gradient(135deg,#34d399,#a3e635)",
];
function gradientFor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

export function BoardsPage() {
  const user = useAuth((s) => s.user)!;
  const logout = useAuth((s) => s.logout);
  const [boards, setBoards] = useState<BoardDto[] | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceDto[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      let ws = await api<WorkspaceDto[]>("/api/workspaces");
      if (ws.length === 0) {
        ws = [await api<WorkspaceDto>("/api/workspaces", { method: "POST", body: { name: "My workspace" } })];
      }
      setWorkspaces(ws);
      setBoards(await api<BoardDto[]>("/api/boards"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const workspace = workspaces.find((w) => w.role === "OWNER" || w.role === "EDITOR");
    if (!workspace || !title.trim()) return;
    try {
      const board = await api<BoardDto>(`/api/workspaces/${workspace.id}/boards`, {
        method: "POST",
        body: { title: title.trim() },
      });
      window.location.hash = `#/board/${board.id}`;
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <span className="brand-sm"><Logo size={28} /> MIRRO</span>
        <span className="spacer" />
        <span className="user-chip"><i>{user.displayName.slice(0, 1).toUpperCase()}</i>{user.displayName}</span>
        <Bell />
        <button onClick={logout}><Icon name="logout" size={16} /> Log out</button>
      </header>
      <main className="content">
        <div className="hero-row">
          <div>
            <h2>My boards</h2>
            <p className="muted">Pick up where you left off, or start something new.</p>
          </div>
          <form className="row new-board" onSubmit={create}>
            <input placeholder="Name your new board..." value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            <button className="primary" disabled={!title.trim()}>Create board</button>
          </form>
        </div>
        {error && <p className="error">{error}</p>}
        {boards === null && !error && <p className="muted">Loading...</p>}
        {boards?.length === 0 && (
          <div className="empty">
            <Icon name="board" size={42} />
            <p>No boards yet. Name your first one above and start sketching.</p>
          </div>
        )}
        <ul className="board-grid">
          {boards?.map((b) => (
            <li key={b.id} className="board-card">
              <a href={`#/board/${b.id}`} className="thumb" style={{ background: gradientFor(b.id) }} aria-label={`Open ${b.title}`}>
                <span className="thumb-shape s1" /><span className="thumb-shape s2" /><span className="thumb-shape s3" />
              </a>
              <div className="card-body">
                <a href={`#/board/${b.id}`} className="card-title">{b.title}</a>
                <div className="row">
                  <span className={`badge role-${b.role}`}>{b.role}</span>
                  <span className="spacer" />
                  {b.role === "OWNER" && (
                    <button
                      className="danger small"
                      onClick={async () => {
                        if (!window.confirm(`Delete board "${b.title}"?`)) return;
                        await api(`/api/boards/${b.id}`, { method: "DELETE" });
                        await load();
                      }}
                    >
                      <Icon name="trash" size={14} /> Delete
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
