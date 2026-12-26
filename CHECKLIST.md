# Implementation checklist

Statuses: NOT STARTED, IN PROGRESS, TESTED, COMPLETED.
A status changes only after the feature has been run and checked.

| ID | Requirement | Points | Status |
|---|---|---|---|
| P1 | Repo, folders, docs skeleton, local DB | - | IN PROGRESS |
| M1.1 | Register, login, JWT | 10 | TESTED (15 automated tests pass; run against Neon pending) |
| M1.2 | Workspaces, boards, membership | | TESTED (automated permission tests pass on my PC) |
| M1.3 | Share links | | TESTED (automated tests pass on my PC); share dialog and join page built, browser test pending |
| M1.4 | Four roles enforced server-side (REST and WebSocket) | | TESTED (REST: 12 tests on my PC; WebSocket: 17 sync-server tests in the sandbox, not yet re-run on my PC) |
| M2.1 | Infinite pan and zoom | 15 | IN PROGRESS (wheel zoom and Fit tested in Chrome; drag-to-pan built, not tested) |
| M2.2 | Sticky, rect, ellipse, text, frame | | TESTED in Chrome (sticky, rect, ellipse, text, frame created, edited and saved) |
| M2.3 | Connectors | | TESTED in Chrome (connector between two shapes, removed with its shape) |
| M2.4 | Select, move, resize | | IN PROGRESS (select, move and delete tested; resize handles built, not tested) |
| M2.5 | Undo/redo per user | | TESTED for one user (Ctrl+Z undid my move); two-user isolation is by design, not yet tested |
| M3.1 | Yjs doc + WebSocket sync | 20 | IN PROGRESS (server TESTED against real Postgres with real WebSocket clients; browser client not built yet) |
| M3.2 | Live cursors and names | | IN PROGRESS (presence avatars tested; cursor drawing built, not yet checked by eye) |
| M3.3 | 6-10 concurrent editors, no lost edits | | TESTED (server test with 6 clients; plus a browser test with 6 separate Chrome sessions each adding 4 stickies at the same time: all 24 objects present in every browser and in the database; run on localhost, tests-browser/e2e-six-editors.mjs) |
| M3.4 | Reconnect, offline edits merge | | TESTED once in Chrome (server stopped, edit made, page reloaded, server back: edit synced to the other user) |
| M4.1 | Incremental updates + snapshots in Postgres | 12 | TESTED (sync-server tests, real Postgres) |
| M4.2 | Snapshot compaction | | TESTED (sync-server tests: updates merged into a snapshot, old rows deleted, nothing lost) |
| M4.3 | Version history and restore | | TESTED (6 automated tests + browser test: save, list, restore as a new edit seen live by others, auto safety version, survives compaction) |
| M4.4 | 2,000 objects load < 2 s (measured) | 8 | TESTED locally: 2,000 objects reached a new client in ~180 ms (server test) and ~315 ms in Chrome, both on localhost. Live-site number still to be measured by the load-ms label |
| M5 | Comments, mentions, notifications | 5 | TESTED (automated + browser: comments per object, replies, @mentions, notification bell, viewers read-only). Notifications refresh by polling, not live push |
| M6.1 | AI clustering | 20 | TESTED with a FAKE provider (automated + browser). Real Gemini call not yet verified from my key |
| M6.2 | AI text-to-diagram | | TESTED with a FAKE provider (automated + browser). Real Gemini call not yet verified |
| M6.3 | AI summary and action items | | TESTED with a FAKE provider (automated + browser). Real Gemini call not yet verified |
| M6.4 | Async jobs, progress, validation, undoable for everyone | | TESTED (async job table, progress, strict JSON validation, retries, undo for everyone, failure leaves board untouched) |
| E1 | POST /api/eval/session | | TESTED (8 automated tests with a fake sync server pass on my PC; manual call returned a board id). Object calls against the real sync server: to confirm |
| E2 | GET /api/boards/{id}/objects | | TESTED (8 automated tests with a fake sync server pass on my PC; manual call returned a board id). Object calls against the real sync server: to confirm |
| E3 | POST /api/boards/{id}/objects | | TESTED (8 automated tests with a fake sync server pass on my PC; manual call returned a board id). Object calls against the real sync server: to confirm |
| E4 | PATCH /api/boards/{id}/objects/{id} | | TESTED (8 automated tests with a fake sync server pass on my PC; manual call returned a board id). Object calls against the real sync server: to confirm |
| ENG | Automated tests, deployment, docs | 10 | NOT STARTED |
| G1 | Export PNG/SVG/PDF, templates (good to have) | | NOT STARTED |
| B | Bonus features | up to 30 | NOT STARTED |
