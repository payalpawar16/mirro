# MIRRO

A real-time collaborative whiteboard with an AI facilitator (India AI Open, Round 2).

Status: work in progress. See CHECKLIST.md for what is actually implemented and tested.

## Services

- `frontend/` React + TypeScript + Vite + React Konva canvas
- `backend/` Spring Boot API (auth, workspaces, boards, roles, comments, evaluation endpoints)
- `sync-server/` Node.js Yjs sync server (WebSocket, presence, persistence)
- `ai-worker/` Node.js AI worker (async jobs)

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

The AI worker is added in a later module.

## Live application

URL: (added after deployment)

## Test login details

(added after deployment)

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
