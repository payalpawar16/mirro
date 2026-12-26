import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { canEdit, type BoardDto } from "../types";
import { Canvas, type Tool, type View } from "../board/Canvas";
import { COLORS, removeObject, updateObject, type BoardObject } from "../board/model";
import { useBoardSession } from "../board/useBoardSession";
import { ShareDialog } from "../board/ShareDialog";
import { Icon, Logo } from "../board/Icons";
import { AiPanel, Bell, CommentsPanel, HistoryPanel } from "../board/Panels";

export function BoardPage({ boardId }: { boardId: string }) {
  const [board, setBoard] = useState<BoardDto | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<BoardDto>(`/api/boards/${boardId}`)
      .then(setBoard)
      .catch((e: ApiError) => setError(e.status === 404 ? "Board not found, or you have no access to it." : e.message));
  }, [boardId]);

  if (error) {
    return (
      <div className="center-page">
        <p className="error">{error}</p>
        <a href="#/">Back to my boards</a>
      </div>
    );
  }
  if (!board) return <div className="center-page">Loading board...</div>;
  return <BoardView key={board.id} board={board} />;
}

const TOOLS: { id: Tool; label: string; color: string }[] = [
  { id: "select", label: "Select and move (drag empty space to pan)", color: "#6d5efc" },
  { id: "sticky", label: "Sticky note", color: "#f5b800" },
  { id: "rect", label: "Rectangle", color: "#3b82f6" },
  { id: "ellipse", label: "Ellipse", color: "#ec4899" },
  { id: "text", label: "Text", color: "#475569" },
  { id: "frame", label: "Frame", color: "#14b8a6" },
  { id: "connector", label: "Connector (click two shapes)", color: "#f97316" },
];

function BoardView({ board }: { board: BoardDto }) {
  const token = useAuth((s) => s.token)!;
  const user = useAuth((s) => s.user)!;
  const state = useBoardSession(board.id, token, user);
  const { session, objects, peers, status, synced, unsynced, scope, denied, loadMs } = state;

  const [tool, setTool] = useState<Tool>("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [showShare, setShowShare] = useState(false);
  const [panel, setPanel] = useState<null | "history" | "ai" | "comments">(null);
  const togglePanel = (p: "history" | "ai" | "comments") => setPanel((cur) => (cur === p ? null : p));
  const holder = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });

  const editable = canEdit(board.role) && scope !== "readonly";

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    setSize({ width: el.clientWidth, height: el.clientHeight });
    return () => observer.disconnect();
  }, []);

  // undo / redo only change what THIS user did
  useEffect(() => {
    if (!session) return;
    const onKey = (event: KeyboardEvent) => {
      const t = event.target as HTMLElement;
      if (t.tagName === "TEXTAREA" || t.tagName === "INPUT") return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) session.undo.redo();
        else session.undo.undo();
      } else if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        session.undo.redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session]);

  const selected: BoardObject | undefined = useMemo(
    () => objects.find((o) => o.id === selectedId),
    [objects, selectedId],
  );
  useEffect(() => {
    if (selectedId && !selected) setSelectedId(null); // deleted by someone else
  }, [selectedId, selected]);

  const zoomBy = (factor: number) => {
    const scale = Math.min(5, Math.max(0.05, view.scale * factor));
    const cx = size.width / 2;
    const cy = size.height / 2;
    const wx = (cx - view.x) / view.scale;
    const wy = (cy - view.y) / view.scale;
    setView({ scale, x: cx - wx * scale, y: cy - wy * scale });
  };
  const fit = () => {
    if (objects.length === 0) return setView({ x: 0, y: 0, scale: 1 });
    const minX = Math.min(...objects.map((o) => Math.min(o.x, o.x + o.w)));
    const minY = Math.min(...objects.map((o) => Math.min(o.y, o.y + o.h)));
    const maxX = Math.max(...objects.map((o) => Math.max(o.x, o.x + o.w)));
    const maxY = Math.max(...objects.map((o) => Math.max(o.y, o.y + o.h)));
    const scale = Math.min(2, Math.max(0.05, Math.min(size.width / (maxX - minX + 120), size.height / (maxY - minY + 120))));
    setView({ scale, x: size.width / 2 - ((minX + maxX) / 2) * scale, y: size.height / 2 - ((minY + maxY) / 2) * scale });
  };

  if (denied) {
    return (
      <div className="center-page">
        <p className="error">The sync server refused the connection (no access or expired login).</p>
        <a href="#/">Back to my boards</a>
      </div>
    );
  }

  const statusText =
    status === "connected" ? (synced ? "Live" : "Syncing...") : status === "connecting" ? "Connecting..." : "Offline";

  return (
    <div className="board-page">
      <header className="topbar">
        <a href="#/" className="back" title="All boards"><Icon name="back" size={16} /> <Logo size={24} /></a>
        <strong className="title">{board.title}</strong>
        <span className={`badge role-${board.role}`}>{board.role}</span>
        <span className={`status ${status === "connected" ? "ok" : "bad"}`} data-testid="status">
          <i className="dot" /> {statusText}
          {unsynced > 0 ? ` (${unsynced} change${unsynced > 1 ? "s" : ""} waiting to sync)` : ""}
        </span>
        <span className="spacer" />
        <div className="peers" title="People on this board">
          <span className="peer" style={{ background: "#334155" }} title={`${user.displayName} (you)`}>
            {user.displayName.slice(0, 1).toUpperCase()}
          </span>
          {peers.map((p) => (
            <span key={p.clientId} className="peer" style={{ background: p.color }} title={p.name}>
              {p.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
        </div>
        {editable && session && (
          <>
            <button onClick={() => session.undo.undo()} title="Undo (Ctrl+Z): only your own changes"><Icon name="undo" size={16} /> Undo</button>
            <button onClick={() => session.undo.redo()} title="Redo (Ctrl+Shift+Z)"><Icon name="redo" size={16} /> Redo</button>
          </>
        )}
        <button className={panel === "history" ? "active-btn" : ""} onClick={() => togglePanel("history")} data-testid="open-history"><Icon name="history" size={16} /> History</button>
        <button className={panel === "ai" ? "active-btn" : ""} onClick={() => togglePanel("ai")} data-testid="open-ai"><Icon name="ai" size={16} /> AI</button>
        <button className={panel === "comments" ? "active-btn" : ""} onClick={() => togglePanel("comments")} data-testid="open-comments"><Icon name="comment" size={16} /> Comments</button>
        <Bell />
        {board.role === "OWNER" && <button className="primary" onClick={() => setShowShare(true)}><Icon name="share" size={16} /> Share</button>}
      </header>

      <div className="workarea">
        <aside className="toolbar">
          {editable ? (
            TOOLS.map((t) => (
              <button
                key={t.id}
                className={tool === t.id ? "tool active" : "tool"}
                style={{ ["--tool" as string]: t.color }}
                title={t.label}
                aria-label={t.label}
                data-testid={`tool-${t.id}`}
                onClick={() => setTool(t.id)}
              >
                <Icon name={t.id} size={20} />
              </button>
            ))
          ) : (
            <div className="readonly-note">View only</div>
          )}
        </aside>

        <div className="canvas-holder" ref={holder}>
          {session && (
            <Canvas
              doc={session.doc}
              awareness={session.provider.awareness!}
              objects={objects}
              peers={peers}
              editable={editable}
              tool={tool}
              setTool={setTool}
              selectedId={selectedId}
              setSelectedId={setSelectedId}
              view={view}
              setView={setView}
              size={size}
            />
          )}
          {selected && editable && session && (
            <div className="selection-bar">
              {selected.type !== "connector" &&
                COLORS.map((c) => (
                  <button
                    key={c}
                    className="swatch"
                    style={{ background: c }}
                    aria-label={`Colour ${c}`}
                    onClick={() => updateObject(session.doc, selected.id, { color: c })}
                  />
                ))}
              <button
                className="danger"
                onClick={() => {
                  removeObject(session.doc, selected.id);
                  setSelectedId(null);
                }}
              >
                <Icon name="trash" size={15} /> Delete
              </button>
            </div>
          )}
          <div className="zoom-bar">
            <button onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out"><Icon name="minus" size={16} /></button>
            <span data-testid="zoom">{Math.round(view.scale * 100)}%</span>
            <button onClick={() => zoomBy(1.25)} aria-label="Zoom in"><Icon name="plus" size={16} /></button>
            <button onClick={fit} title="Fit everything on screen"><Icon name="fit" size={16} /> Fit</button>
          </div>
          <div className="count"><span data-testid="object-count">{objects.length} objects</span>{loadMs !== null && <span data-testid="load-ms"> · loaded in {loadMs} ms</span>}</div>
        </div>
        {panel === "history" && <HistoryPanel boardId={board.id} canEdit={canEdit(board.role)} onClose={() => setPanel(null)} />}
        {panel === "ai" && <AiPanel boardId={board.id} canEdit={canEdit(board.role)} onClose={() => setPanel(null)} />}
        {panel === "comments" && (
          <CommentsPanel
            boardId={board.id}
            objectId={selected ? selected.id : "board"}
            objectLabel={selected ? `${selected.type}${selected.text ? `: ${selected.text.slice(0, 40)}` : ""}` : "the whole board (select a shape to comment on it)"}
            role={board.role}
            onClose={() => setPanel(null)}
          />
        )}
      </div>
      {showShare && <ShareDialog boardId={board.id} onClose={() => setShowShare(false)} />}
    </div>
  );
}
