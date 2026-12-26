import { useCallback, useEffect, useRef, useState } from "react";
import { syncApi } from "../syncApi";
import { Icon } from "./Icons";
import type { Role } from "../types";

function useInterval(fn: () => void, ms: number) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

function when(iso: string) {
  return new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function PanelShell({ title, icon, onClose, children }: { title: string; icon: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <aside className="side-panel" data-testid={`panel-${icon}`}>
      <div className="panel-head">
        <strong><Icon name={icon} size={17} /> {title}</strong>
        <button className="link" onClick={onClose} aria-label="Close panel"><Icon name="close" size={16} /></button>
      </div>
      <div className="panel-body">{children}</div>
    </aside>
  );
}

// ------------------------------------------------------------------ version history

interface Version { id: string; label: string; createdAt: string; createdBy: string | null }

export function HistoryPanel({ boardId, canEdit, onClose }: { boardId: string; canEdit: boolean; onClose: () => void }) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [label, setLabel] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    syncApi<{ versions: Version[] }>(`/boards/${boardId}/versions`).then((r) => setVersions(r.versions)).catch((e: Error) => setMessage(e.message));
  }, [boardId]);
  useEffect(load, [load]);

  const save = async () => {
    setBusy(true);
    setMessage("");
    try {
      await syncApi(`/boards/${boardId}/versions`, { method: "POST", body: { label } });
      setLabel("");
      setMessage("Version saved.");
      load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const restore = async (v: Version) => {
    if (!window.confirm(`Restore "${v.label}"?\n\nThe board will be changed to match that version for everyone. The current state is saved first, so you can come back.`)) return;
    setBusy(true);
    setMessage("");
    try {
      const r = await syncApi<{ added: number; removed: number; changed: number }>(`/boards/${boardId}/versions/${v.id}/restore`, { method: "POST" });
      setMessage(`Restored. ${r.added} added back, ${r.removed} removed, ${r.changed} changed.`);
      load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PanelShell title="Version history" icon="history" onClose={onClose}>
      {canEdit ? (
        <div className="row">
          <input placeholder="Name this version" value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} data-testid="version-label" />
          <button className="primary" disabled={busy || !label.trim()} onClick={save} data-testid="save-version">Save</button>
        </div>
      ) : (
        <p className="muted">You can look at the history, but only editors can save or restore versions.</p>
      )}
      {message && <p className="note" data-testid="history-message">{message}</p>}
      <ul className="plain" data-testid="version-list">
        {versions.length === 0 && <li className="muted">No saved versions yet.</li>}
        {versions.map((v) => (
          <li key={v.id} className="item">
            <div>
              <strong>{v.label}</strong>
              <div className="muted small-text">{when(v.createdAt)}{v.createdBy ? ` · ${v.createdBy}` : ""}</div>
            </div>
            {canEdit && <button className="small" disabled={busy} onClick={() => restore(v)}>Restore</button>}
          </li>
        ))}
      </ul>
    </PanelShell>
  );
}

// ------------------------------------------------------------------ AI

interface Job {
  id: string; type: "cluster" | "diagram" | "summary"; status: "QUEUED" | "RUNNING" | "DONE" | "FAILED"; progress: number;
  error: string | null; summary: string | null; extra: { text?: string; actionItems?: string[] } | null;
  undoable: boolean; undone: boolean; createdAt: string; createdBy: string;
}
const KIND_LABEL = { cluster: "Cluster notes", diagram: "Text to diagram", summary: "Board summary" } as const;

export function AiPanel({ boardId, canEdit, onClose }: { boardId: string; canEdit: boolean; onClose: () => void }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [prompt, setPrompt] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    syncApi<{ jobs: Job[] }>(`/boards/${boardId}/ai/jobs`).then((r) => setJobs(r.jobs)).catch(() => undefined);
  }, [boardId]);
  useEffect(load, [load]);
  const active = jobs.some((j) => j.status === "QUEUED" || j.status === "RUNNING");
  useInterval(load, active ? 1500 : 8000);

  const start = async (kind: Job["type"], text = "") => {
    setBusy(true);
    setMessage("");
    try {
      await syncApi(`/boards/${boardId}/ai`, { method: "POST", body: { kind, prompt: text } });
      if (kind === "diagram") setPrompt("");
      load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const undo = async (job: Job) => {
    try {
      await syncApi(`/boards/${boardId}/ai/jobs/${job.id}/undo`, { method: "POST" });
      load();
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  return (
    <PanelShell title="AI assistant" icon="ai" onClose={onClose}>
      {!canEdit && <p className="muted">Only editors can run AI actions. You can still see the results.</p>}
      <div className="ai-actions">
        <button disabled={!canEdit || busy} onClick={() => start("cluster")} data-testid="ai-cluster">Group sticky notes by theme</button>
        <button disabled={!canEdit || busy} onClick={() => start("summary")} data-testid="ai-summary">Summarise the board</button>
        <label className="muted small-text">Describe a diagram</label>
        <textarea rows={3} placeholder="e.g. user signs up, verifies email, then sees the dashboard" value={prompt} maxLength={1000} onChange={(e) => setPrompt(e.target.value)} disabled={!canEdit} data-testid="ai-prompt" />
        <button className="primary" disabled={!canEdit || busy || prompt.trim().length < 3} onClick={() => start("diagram", prompt)} data-testid="ai-diagram">Draw diagram</button>
      </div>
      {message && <p className="error" data-testid="ai-message">{message}</p>}
      <p className="muted small-text">AI runs in the background and edits the board like any other collaborator. Every result can be undone for everybody.</p>
      <ul className="plain" data-testid="ai-jobs">
        {jobs.map((j) => (
          <li key={j.id} className="item col">
            <div className="between">
              <strong>{KIND_LABEL[j.type]}</strong>
              <span className={`pill ${j.status.toLowerCase()}`}>{j.status === "RUNNING" ? `Working ${j.progress}%` : j.status === "QUEUED" ? "Waiting" : j.status === "DONE" ? (j.undone ? "Undone" : "Done") : "Failed"}</span>
            </div>
            <div className="muted small-text">{when(j.createdAt)} · {j.createdBy}</div>
            {j.status === "FAILED" && <div className="error">{j.error}</div>}
            {j.status === "DONE" && j.summary && <div>{j.summary}</div>}
            {j.extra?.text && <div className="summary-text">{j.extra.text}</div>}
            {j.extra?.actionItems && j.extra.actionItems.length > 0 && <ul>{j.extra.actionItems.map((a, i) => <li key={i}>{a}</li>)}</ul>}
            {canEdit && j.undoable && <button className="small" onClick={() => undo(j)}>Undo this AI change</button>}
          </li>
        ))}
      </ul>
    </PanelShell>
  );
}

// ------------------------------------------------------------------ comments

interface Comment { id: string; objectId: string; parentId: string | null; author: string; body: string; createdAt: string }
interface Member { id: string; displayName: string }

export function CommentsPanel({ boardId, objectId, objectLabel, role, onClose }: { boardId: string; objectId: string; objectLabel: string; role: Role; onClose: () => void }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [message, setMessage] = useState("");
  const canComment = role !== "VIEWER";

  const load = useCallback(() => {
    syncApi<{ comments: Comment[] }>(`/boards/${boardId}/comments?objectId=${encodeURIComponent(objectId)}`).then((r) => setComments(r.comments)).catch((e: Error) => setMessage(e.message));
  }, [boardId, objectId]);
  useEffect(() => { setReplyTo(null); load(); }, [load]);
  useInterval(load, 6000);
  useEffect(() => {
    syncApi<{ members: Member[] }>(`/boards/${boardId}/members`).then((r) => setMembers(r.members)).catch(() => undefined);
  }, [boardId]);

  const send = async () => {
    setMessage("");
    try {
      await syncApi(`/boards/${boardId}/comments`, { method: "POST", body: { objectId, body: text, parentId: replyTo?.id } });
      setText("");
      setReplyTo(null);
      load();
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const roots = comments.filter((c) => !c.parentId);
  const repliesOf = (id: string) => comments.filter((c) => c.parentId === id);
  const render = (c: Comment, reply = false) => (
    <li key={c.id} className={reply ? "item col reply" : "item col"}>
      <div className="between"><strong>{c.author}</strong><span className="muted small-text">{when(c.createdAt)}</span></div>
      <div className="comment-body">{c.body}</div>
      {canComment && !reply && <button className="link small" onClick={() => setReplyTo(c)}>Reply</button>}
    </li>
  );

  return (
    <PanelShell title="Comments" icon="comment" onClose={onClose}>
      <p className="muted small-text">On: <strong>{objectLabel}</strong></p>
      <ul className="plain" data-testid="comment-list">
        {roots.length === 0 && <li className="muted">No comments yet.</li>}
        {roots.map((c) => (
          <div key={c.id}>{render(c)}{repliesOf(c.id).map((r) => render(r, true))}</div>
        ))}
      </ul>
      {message && <p className="error">{message}</p>}
      {canComment ? (
        <div className="composer">
          {replyTo && <div className="muted small-text">Replying to {replyTo.author} <button className="link small" onClick={() => setReplyTo(null)}>cancel</button></div>}
          <textarea rows={3} placeholder="Write a comment. Use @Name to mention someone." value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} data-testid="comment-input" />
          <div className="chips">
            {members.map((m) => <button key={m.id} className="small" onClick={() => setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}@${m.displayName} `)}>@{m.displayName}</button>)}
          </div>
          <button className="primary" disabled={!text.trim()} onClick={send} data-testid="comment-send">Send</button>
        </div>
      ) : (
        <p className="muted">Viewers can read comments but not write them.</p>
      )}
    </PanelShell>
  );
}

// ------------------------------------------------------------------ notifications bell

interface Notification { id: string; type: string; boardId: string; boardTitle: string; author: string; excerpt: string; createdAt: string; read: boolean }

export function Bell() {
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => {
    syncApi<{ notifications: Notification[] }>("/notifications").then((r) => setItems(r.notifications)).catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  useInterval(load, 20000);
  const unread = items.filter((n) => !n.read).length;
  const markRead = async () => {
    await syncApi("/notifications/read", { method: "POST" }).catch(() => undefined);
    load();
  };
  return (
    <div className="bell">
      <button onClick={() => { setOpen(!open); if (!open) load(); }} aria-label="Notifications" data-testid="bell">
        <Icon name="bell" size={17} />{unread > 0 && <span className="count-badge" data-testid="bell-count">{unread}</span>}
      </button>
      {open && (
        <div className="dropdown" data-testid="bell-list">
          <div className="between"><strong>Notifications</strong><button className="link small" onClick={markRead}>Mark all read</button></div>
          {items.length === 0 && <p className="muted">Nothing yet.</p>}
          {items.map((n) => (
            <a key={n.id} href={`#/board/${n.boardId}`} className={n.read ? "notif" : "notif unread"} onClick={() => setOpen(false)}>
              <strong>{n.author}</strong> {n.type === "MENTION" ? "mentioned you" : "replied to you"} on <em>{n.boardTitle}</em>
              <div className="muted small-text">{n.excerpt}</div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
