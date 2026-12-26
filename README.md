# MIRRO

A real-time collaborative whiteboard with an AI facilitator (India AI Open, Round 2).

See CHECKLIST.md for what is implemented and what was actually tested (statuses are honest; unfinished items are marked NOT STARTED).

## Services

- `frontend/` React + TypeScript + Vite + React Konva canvas
- `backend/` Spring Boot API (auth, workspaces, boards, roles, comments, evaluation endpoints)
- `sync-server/` Node.js Yjs sync server (WebSocket, presence, persistence)
- AI jobs run as an async queue inside the sync service (`sync-server/src/ai/`), stored in the `ai_jobs` table

## Setup

Requirements: Java 21, Maven, Node 20+, Git, and a PostgreSQL database (Neon free plan, or local via Docker).

1. Copy `.env.example` to `.env` and fill in the values. Never commit `.env`.
2. Run the three services in three terminals (on Windows PowerShell):

```powershell
cd backend;     .\run-local.ps1          # API on http://localhost:8080 (applies the database migration on first start)
cd sync-server; .\run-local.ps1          # real-time sync on ws://localhost:1234
cd frontend;    npm install; npm run dev  # web app on http://localhost:5173
```

3. Open http://localhost:5173, create an account, create a board. Open the same board in a second browser (or a private window with a second account and a share link) to see live editing.


## Live application

- Web app: https://mirro-web-3odl.onrender.com
- API: https://mirro-api-947g.onrender.com (health: `/api/health`)
- Sync server: https://mirro-sync-ep19.onrender.com (health: `/health`)

Hosted on Render's free plan (Singapore) with a Neon PostgreSQL database. Free services sleep after 15 minutes without traffic, so an uptime monitor pings the API and sync server every 5 minutes. If the first page load is slow or shows an error, wait about 60 seconds and reload.

## Test login details

Account for graders (a throw-away account that contains only demo data):

- Email: `grader@example.com`
- Password: `Alpha@#221`

You can also register your own account on the login page. A board called "Grader demo" is already in this account.

To try the evaluation endpoints on the live deployment (they are enabled there):

```powershell
$s = Invoke-RestMethod -Method Post https://mirro-api-947g.onrender.com/api/eval/session
Invoke-RestMethod https://mirro-api-947g.onrender.com/api/boards/$($s.board_id)/objects -Headers @{Authorization="Bearer $($s.viewer_token)"}
```

`scripts/live-check.ps1` runs a full check of them (13 checks, all passed on the deployed site).

## Evaluation endpoints

Enabled only when `EVAL_ENABLED=true`:
`POST /api/eval/session`, `GET|POST /api/boards/{board_id}/objects`, `PATCH /api/boards/{board_id}/objects/{id}`.

- `POST /api/eval/session` creates a fresh board with four throw-away users and returns
  `{board_id, owner_token, editor_token, commenter_token, viewer_token}`.
- The object calls need `Authorization: Bearer <token>`. They go through the sync server, so the edits are CRDT edits
  and appear live in every open browser. Viewer and commenter tokens can read but not write (403).
- With the flag off (the default) all four answer 404.
- The API and the sync server must share the same `INTERNAL_API_SECRET`, and `SYNC_INTERNAL_URL` must point at the sync server.

## Board features served by the sync service

Version history and restore, comments with mentions and notifications, and the AI features are plain HTTP routes
on the sync service (same JWT, same role rules as everywhere else). They change the live shared document, so they
live next to it. They are listed in `sync-server/src/boardApi.ts`.
Setup: `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` in `.env` (see `.env.example`). Without a key the AI buttons
show a clear "not configured" error. `CORS_ORIGINS` must contain the website address.

## Documentation

- ARCHITECTURE.md: design and trade-offs
- CHECKLIST.md: feature status
- AI_USAGE_LOG.md: honest log of AI assistance
- BUG_DIARY.md: problems met and how they were fixed
- WALKTHROUGH.md: study sheet

## Measured results

- 2,000-object board in the browser (live site, free Render plan): loaded in 830 ms on the first measurement. Other loads of small boards: 725 ms and 856 ms. The label "loaded in N ms" at the bottom-left of the board measures time from opening the board to the first sync. On localhost the same board loads in about 315 ms.
- `GET /api/boards/{id}/objects` for 2,021 objects over the internet took 2.4 s (includes network round trip and a sleeping-prone free server).
- Tests: 38 backend tests (`mvn clean test`), 34 sync-server tests (`npm test` in `sync-server`), browser tests in `tests-browser/` (canvas, offline, history, AI, comments, 6 simultaneous editors).

## Known limitations

Single sync-server instance (no Redis); comments and notifications are polled, not pushed; object text is last-writer-wins; the AI worker runs inside the sync process; styling is plain CSS (no Tailwind); PNG/SVG export and templates are not built; free-tier services need a warm-up after idling.
