import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { Role, ShareLinkDto } from "../types";

/** Owners create and revoke share links here. A link can give EDITOR, COMMENTER or VIEWER, never OWNER. */
export function ShareDialog({ boardId, onClose }: { boardId: string; onClose(): void }) {
  const [links, setLinks] = useState<ShareLinkDto[]>([]);
  const [role, setRole] = useState<Role>("VIEWER");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    try {
      setLinks(await api<ShareLinkDto[]>(`/api/boards/${boardId}/share-links`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [boardId]);
  useEffect(() => void load(), [load]);

  const url = (token: string) => `${window.location.origin}${window.location.pathname}#/join/${token}`;

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Share this board</h3>
        <div className="row">
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="VIEWER">Can view</option>
            <option value="COMMENTER">Can comment</option>
            <option value="EDITOR">Can edit</option>
          </select>
          <button
            className="primary"
            onClick={async () => {
              try {
                setError("");
                await api(`/api/boards/${boardId}/share-links`, { method: "POST", body: { role } });
                await load();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Create link
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        <ul className="links">
          {links.filter((l) => !l.revoked).map((l) => (
            <li key={l.token}>
              <span className="badge">{l.role}</span>
              <input readOnly value={url(l.token)} onFocus={(e) => e.currentTarget.select()} />
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url(l.token));
                    setCopied(l.token);
                  } catch {
                    setError("Copy failed: select the link and press Ctrl+C");
                  }
                }}
              >
                {copied === l.token ? "Copied" : "Copy"}
              </button>
              <button
                onClick={async () => {
                  await api(`/api/boards/${boardId}/share-links/${l.token}`, { method: "DELETE" });
                  await load();
                }}
              >
                Revoke
              </button>
            </li>
          ))}
          {links.filter((l) => !l.revoked).length === 0 && <li className="muted">No active links yet.</li>}
        </ul>
        <div className="row end">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
