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
2. Instructions for each service are added here as the module is finished.

## Live application

URL: (added after deployment)

## Test login details

(added after deployment)

## Evaluation endpoints

Enabled only when `EVAL_ENABLED=true`:
`POST /api/eval/session`, `GET|POST /api/boards/{board_id}/objects`, `PATCH /api/boards/{board_id}/objects/{id}`.

## Documentation

- ARCHITECTURE.md: design and trade-offs
- CHECKLIST.md: feature status
- AI_USAGE_LOG.md: honest log of AI assistance
- BUG_DIARY.md: problems met and how they were fixed
- WALKTHROUGH.md: study sheet
