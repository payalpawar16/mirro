import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { IndexeddbPersistence } from "y-indexeddb";
import { SYNC_URL } from "../config";
import { colorForUser, LOCAL, objectsMap, toObject, type BoardObject } from "./model";

export interface Peer {
  clientId: number;
  name: string;
  color: string;
  cursor: { x: number; y: number } | null;
}

export interface BoardSession {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  undo: Y.UndoManager;
}

export interface BoardSessionState {
  session: BoardSession | null;
  objects: BoardObject[];
  peers: Peer[];
  status: "connecting" | "connected" | "disconnected";
  synced: boolean;
  /** number of local changes the server has not confirmed yet (grows while offline) */
  unsynced: number;
  scope: "read-write" | "readonly" | null;
  denied: boolean;
  /** milliseconds from opening the board until the server confirmed the first sync (measured, not estimated) */
  loadMs: number | null;
}

/**
 * Connects one browser tab to one board:
 *  - a Yjs document that holds every object,
 *  - IndexedDB so edits made offline survive a page reload,
 *  - a WebSocket provider that syncs with the sync server,
 *  - awareness (who is here, where their cursor is).
 * Remote changes are collected and handed to React at most once per animation frame.
 */
export function useBoardSession(boardId: string, token: string, user: { id: string; displayName: string }): BoardSessionState {
  const [state, setState] = useState<BoardSessionState>({
    session: null,
    objects: [],
    peers: [],
    status: "connecting",
    synced: false,
    unsynced: 0,
    scope: null,
    denied: false,
    loadMs: null,
  });
  const patch = useRef((p: Partial<BoardSessionState>) => setState((s) => ({ ...s, ...p })));

  useEffect(() => {
    const update = patch.current;
    const startedAt = performance.now();
    let firstSync = true;
    const doc = new Y.Doc();
    const local = new IndexeddbPersistence(`mirro-board-${boardId}`, doc);
    const provider = new HocuspocusProvider({
      url: SYNC_URL,
      name: boardId,
      document: doc,
      token,
      onStatus: ({ status }) => update({ status: status as BoardSessionState["status"] }),
      onSynced: () => {
        if (firstSync) {
          firstSync = false;
          update({ synced: true, loadMs: Math.round(performance.now() - startedAt) });
        } else update({ synced: true });
      },
      onAuthenticated: ({ scope }) => update({ scope }),
      onAuthenticationFailed: () => update({ denied: true }),
      onUnsyncedChanges: ({ number }) => update({ unsynced: number }),
    });
    const undo = new Y.UndoManager(objectsMap(doc), { trackedOrigins: new Set([LOCAL]), captureTimeout: 400 });

    // --- objects: keep a cache and only touch what changed ---
    const map = objectsMap(doc);
    const cache = new Map<string, BoardObject>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      const list = Array.from(cache.values()).sort(
        (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id),
      );
      update({ objects: list });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const rebuild = () => {
      cache.clear();
      map.forEach((m, id) => cache.set(id, toObject(m)));
      schedule();
    };
    const onObjects = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
      for (const event of events) {
        if (event.target === map) {
          for (const [id, change] of event.changes.keys) {
            const m = map.get(id);
            if (change.action === "delete" || !m) cache.delete(id);
            else cache.set(id, toObject(m));
          }
        } else {
          const id = event.path[0] as string;
          const m = map.get(id);
          if (m) cache.set(id, toObject(m));
        }
      }
      schedule();
    };
    map.observeDeep(onObjects);
    rebuild();
    local.on("synced", rebuild);

    // --- presence ---
    const awareness = provider.awareness!;
    awareness.setLocalStateField("user", { name: user.displayName, color: colorForUser(user.id) });
    let peerFrame = 0;
    const flushPeers = () => {
      peerFrame = 0;
      const peers: Peer[] = [];
      awareness.getStates().forEach((s, clientId) => {
        if (clientId === doc.clientID || !s.user) return;
        peers.push({ clientId, name: s.user.name, color: s.user.color, cursor: s.cursor ?? null });
      });
      update({ peers });
    };
    const onAwareness = () => {
      if (!peerFrame) peerFrame = requestAnimationFrame(flushPeers);
    };
    awareness.on("change", onAwareness);

    update({ session: { doc, provider, undo } });

    return () => {
      awareness.off("change", onAwareness);
      map.unobserveDeep(onObjects);
      if (frame) cancelAnimationFrame(frame);
      if (peerFrame) cancelAnimationFrame(peerFrame);
      undo.destroy();
      provider.destroy();
      void local.destroy();
      doc.destroy();
    };
  }, [boardId, token, user.id, user.displayName]);

  return state;
}
