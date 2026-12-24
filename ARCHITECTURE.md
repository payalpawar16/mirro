# MIRRO architecture

Status: skeleton. Sections are filled in as modules are built and tested.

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

## To be written

CRDT design and conflict behaviour, persistence and compaction, authentication and permissions,
AI flow and undo, database schema, failure recovery, trade-offs and limitations.
