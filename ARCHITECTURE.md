# MIRRO architecture

Status: in progress. Sections are filled in as modules are built and tested.

## Services

| Service | Tech | Responsibility |
|---|---|---|
| frontend | React, TypeScript, Vite, React Konva, Zustand, Tailwind | Canvas, auth screens, comments, AI buttons |
| backend (API) | Spring Boot, Spring Security, JWT, JPA, Flyway | Users, workspaces, boards, roles, share links, comments, notifications, AI job intake, evaluation endpoints |
| sync-server | Node.js, Hocuspocus, Yjs | One live Y.Doc per board, WebSocket sync, presence, persistence, internal HTTP API |
| ai-worker | Node.js, TypeScript | Claims AI jobs, calls the LLM, validates JSON, applies result through the sync-server |
| database | PostgreSQL (Neon free plan) | Relational data plus Yjs updates and snapshots (bytea) |

## Key decisions (see sections below as they are written)

- Board id (UUID) in `boards` is also the Yjs document name.
- The Yjs document is the only source of truth for board objects. There is no separate objects table.
- The API never edits objects itself: eval and AI edits go through the sync-server so browsers see them live.
- The sync-server runs as a single instance (no Redis scaling bonus).

## Sync server (Module 3)

**Data model.** One Yjs document per board. Inside it a single shared map `objects` holds `id -> Y.Map` of fields
(`id, type, x, y, w, h, text, color, createdAt, ...`). Each object is its own small map, so edits to different
fields or different objects merge cleanly.

**Conflict behaviour (what really happens).**
- Different fields or different objects edited at the same time: both changes survive.
- The same field edited at the same time: one value wins, chosen by Yjs in a deterministic way, and every client converges on the same one.
- One user edits an object while another deletes it: the delete wins and the edit disappears with the object.
- Object text is a plain string (last writer wins per object), not a character-level shared text. Two people typing into the same sticky at the same moment can overwrite each other. This is a deliberate time trade-off.

**Connecting.** The browser opens a WebSocket to the sync server with its JWT. `onAuthenticate` verifies the token
(HS256/384/512 with the same secret as the API), then looks up the role with the same rule as `BoardAccess.java`
(board_members row, else workspace role, else no access). No access or unknown board gives the same "Forbidden".
OWNER and EDITOR get read-write. COMMENTER and VIEWER get read-only: they receive all changes and can share cursors,
but the server ignores any edit they send.

**Persistence.** Every change is appended to `board_updates`. When a board is first opened the server loads the newest
row of `board_snapshots` plus all updates after it. After `COMPACT_EVERY` (default 200) updates a board is compacted:
the whole state is written to a new snapshot, the merged updates are deleted, and older snapshots are removed unless
a saved version (`board_versions`) still points to them. Writes for one board go through a queue, so compaction and
appends never overlap. Compaction runs inside a database transaction.

**Server-side edits.** `/internal/boards/:id/objects` (GET, POST, PATCH) is guarded by `x-internal-secret`. It opens the
board as a silent direct connection, so each change is a normal Yjs update: connected browsers see it live and it is saved
like any other edit. Calls for one board run one after another. This is what the Spring evaluation endpoints and the AI worker will call.

**Limitations (honest list).**
- One sync-server instance only. There is no Redis, so two instances would not see each other's edits.
- Neon scales to zero after 5 minutes idle, so the first request after a pause is slower.
- Browser-side behaviour (cursors, offline merge in a real browser) is not covered by the server tests.

## Frontend (Module 4)

React + TypeScript + Vite. React Konva draws the canvas. Zustand holds only the login session. Plain CSS (no Tailwind: less setup risk for the time available).
- `board/useBoardSession.ts` opens one Yjs document per board and connects it to the sync server with the user's JWT. It also keeps a copy in the browser's IndexedDB (y-indexeddb), so edits made offline survive a page reload and merge when the connection returns.
- Remote changes are collected in a cache keyed by object id and given to React at most once per animation frame, so a burst of changes causes one redraw.
- Every edit this user makes is a Yjs transaction with one fixed origin. The undo manager only tracks that origin, so Ctrl+Z only reverts this user's own changes, never someone else's.
- Dragging sends at most one position update every 50 ms, plus the final position.
- The UI hides editing tools for COMMENTER and VIEWER, but that is only a convenience: the sync server refuses their edits.
- Connectors store `fromId` and `toId`; their end points are calculated from the shapes, so moving a shape moves the arrow. Deleting a shape also deletes its connectors.

## Version history, comments and AI (Module 5)

All three live in the sync service because they read or change the live Yjs document. The browser calls
them with the same JWT as the WebSocket; each route checks the role in the database (404 if the user cannot
see the board, 403 if the role is too weak).

- **Versions.** A version is a row in `board_versions` pointing at a row in `board_snapshots` (the whole document).
  Compaction never deletes a snapshot a version points at. A CRDT cannot rewind, so *restore* loads the saved
  snapshot into a temporary document and then edits the live board until it matches: objects removed, added back,
  fields changed. Everyone sees it as a normal edit. A safety version ("Before restoring ...") is saved first.
- **Comments.** Rows in `comments`; `@Name` matches board members (longest name first); mentions and replies
  create `notifications` rows. The browser refreshes by polling (6 s comments, 20 s bell), not by push.
- **AI.** A request inserts a row in `ai_jobs` and returns 202 at once. A worker loop inside the sync process
  claims jobs with `FOR UPDATE SKIP LOCKED`, calls the model (Gemini or any OpenAI-compatible API), validates the
  JSON strictly (unknown ids, duplicates, sizes), and applies the result in ONE Yjs transaction through the board
  gateway. What it created and moved is stored with the job, so any editor can undo it (a new edit that syncs to
  everyone). Board text is sent to the model inside `<board_data>` tags and the system prompt says to treat it as data.
  Jobs stuck RUNNING after a crash are re-queued (max 3 tries). **Deviation:** the brief suggests a separate worker
  service; I run it in the same process to fit the free tier and the deadline. The code is isolated in `src/ai/`.
- **Limits, honestly:** object text is one string per object (last writer wins), the AI is checked against a
  fake provider in tests, and polling means comments can take a few seconds to appear.

## To be written

## Authentication

Spring Boot issues a signed JWT (HS384, 2 h) at register/login; passwords are BCrypt-hashed. The sync server verifies the same token with the same secret (it never sees passwords). Share links carry a role and add the visitor as a board member with that role.

## Database schema overview

users, workspaces, workspace_members, boards, board_members (Spring/Flyway); board_updates, board_snapshots, board_versions, comments, notifications, ai_jobs (sync service). Board objects live ONLY in the Yjs document, persisted as updates plus snapshots.

## Failure recovery

- Sync server restart: clients reconnect; Yjs merges their local state, nothing is lost.
- Server crash mid-compaction: a snapshot is only used if written completely; updates remain until a snapshot covers them.
- AI worker crash: jobs stuck in RUNNING are re-queued (max 3 tries).
- Free-tier sleep: first request takes 30-60 s; an uptime pinger keeps the services warm.

## Known limitations

Single sync instance (no Redis); comments/notifications are polled, not pushed; object text is last-writer-wins; AI worker runs inside the sync process; Tailwind not used (plain CSS).
