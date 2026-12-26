# Walkthrough study sheet

For each module: what it does, why this technology, how it works, key files, what can go wrong,
how it was tested, trade-offs, and likely questions. Filled in as each module is finished.

Questions the brief says they will ask:
1. How does your CRDT resolve a conflict?
2. How are snapshots and incremental updates stored?
3. How does an AI edit stay undoable for everyone?

(sections are added per module)

## Module 1: authentication
- Passwords are stored as BCrypt hashes. Login returns a JWT signed with JWT_SECRET (HS256/384/512 depending on the key length; a 48-character secret gives HS384). The API keeps no session.
- JwtAuthFilter reads "Authorization: Bearer <token>" on every request, and Spring Security answers 401 for protected URLs without a valid token.
- Same error message for unknown email and wrong password, so emails cannot be discovered.
- Duplicate emails: existsByEmail check plus a UNIQUE constraint, with a handler that turns a race into 409.
- Bug story: two CorsConfigurationSource beans made injection ambiguous; fixed with @Qualifier.

## Module 2: workspaces, boards, roles, share links
- BoardAccess is the single place that decides a user's role on a board: board_members row first, else workspace role, else no access.
- 404 when the user cannot see a board at all (we do not reveal that it exists), 403 when they can see it but the role is too weak.
- Roles are an ordered enum (VIEWER < COMMENTER < EDITOR < OWNER), so "at least EDITOR" is a simple comparison.
- A board always keeps at least one OWNER. Share links never grant OWNER, never lower existing access, and revoked/expired/unknown links all give the same 404.
- Deleting a board is a soft delete (deleted_at).
- Likely questions: Where are permissions enforced? What stops a viewer editing through the API? How do share links work and what can go wrong?

## Module 3: sync server
- Hocuspocus (Yjs server) in Node. One Yjs document per board, the board id is the document name.
- Auth happens in `onAuthenticate`: verify the JWT, look up the role in Postgres, reject unknown users and boards, mark COMMENTER and VIEWER connections read-only. The server ignores edits from read-only connections, so hiding buttons in the UI is not the protection.
- Persistence: every update goes into `board_updates`; compaction merges them into `board_snapshots` after N updates; loading = newest snapshot + later updates. The queue per board prevents overlaps.
- Server-side edits (eval API, later AI) use a direct connection to the same document, so they are normal CRDT edits.
- Tests: 17 tests with real Postgres and real WebSocket clients: forged/expired/stranger tokens, role scopes, viewer edits dropped, 6 simultaneous editors converge, restart keeps data, compaction keeps data, 50 concurrent API creates with no loss.
- Likely questions: What happens if two users edit the same sticky? What does a viewer's connection do if they try to edit? How do you avoid loading thousands of updates? Why a snapshot? What if the server crashes in the middle of compaction (answer: it runs in one transaction)?

---

# Side by side: what they ask, what you answer, where it is in the code

Practise saying the middle column out loud, then open the file in the right column while you talk.
Only things that are built and tested are listed. Add rows as new modules are finished.

| They ask | You answer (in your own words) | Open this file |
|---|---|---|
| How does login work? | Passwords are stored as BCrypt hashes. Login returns a JWT signed with a secret only the servers know. The API keeps no session: every request carries the token, and a filter checks it. | `backend/.../auth/AuthService.java`, `JwtService.java`, `JwtAuthFilter.java` |
| Why do unknown email and wrong password give the same message? | So nobody can use the login form to find out which emails are registered. | `AuthService.java` |
| Where are permissions decided? | In one place, `BoardAccess`: a board_members row wins, otherwise the workspace role applies, otherwise no access. The sync server uses the same rule in SQL. | `backend/.../permission/BoardAccess.java`, `sync-server/src/auth.ts` (`roleOnBoard`) |
| What is the difference between 403 and 404? | 404 if you cannot see the board at all, so we do not reveal it exists. 403 if you can see it but your role is too weak. | `BoardAccess.require` |
| What stops a viewer editing? | Not the hidden buttons. The sync server marks viewer and commenter connections read-only and ignores any edit they send. My test sends one anyway and checks it never reaches other users or the database. | `sync-server/src/server.ts` (`onAuthenticate`), test "viewer's edit is ignored" |
| How do share links work? | Random 32-byte token. The owner creates it with a role (never owner). Joining gives that role but never lowers someone's existing access. Revoked, expired and unknown links give the same 404. | `backend/.../board/ShareLinkService.java` |
| Why Yjs / a CRDT? | Every browser keeps its own copy and edits merge automatically, even after being offline, without a central lock. | `sync-server/src/objects.ts` |
| How is a board stored? | One Yjs document per board. A shared map `objects`, and each object is its own small map of fields. So changing different fields of one object, or different objects, never overwrites anything. | `sync-server/src/objects.ts` |
| What happens if two people edit the same thing at the same time? | Different fields or objects: both survive. Same field: one value wins by a fixed rule and everyone ends up with the same value. Edit versus delete: the delete wins. Text is one plain string per object, so two people typing in the same sticky at the same moment can overwrite each other. I chose that to save time and I say so. | `ARCHITECTURE.md` section "Sync server" |
| How is data saved? | Every change is appended to `board_updates`. Opening a board loads the newest snapshot plus the updates after it. | `sync-server/src/persistence.ts` |
| What is compaction and why? | After 200 updates they are merged into one snapshot and the old rows are deleted, so loading stays fast. It runs in one database transaction, and a queue per board stops it overlapping with writes. If the server crashes mid-way the transaction rolls back and nothing is lost. | `persistence.ts` (`compactNow`) |
| How do you know no edits are lost? | Tests: 6 clients edit at once and all end identical; 50 simultaneous API creates all arrive; restart and compaction keep all data. These ran against real Postgres. | `sync-server/test/sync.test.ts` |
| How do the evaluation endpoints edit the board? | They call a small internal HTTP API on the sync server, protected by a shared secret. It joins the board as a silent user, so the change is a normal CRDT edit that browsers see live and that is saved like any other. | `sync-server/src/internalApi.ts`, `gateway.ts` |
| Where are the secrets? | Only in environment variables on my PC and on the hosting site. `.env` is ignored by Git. Nothing secret is in the repo or in frontend variables. | `.gitignore`, `.env.example` |
| What broke and how did you fix it? | See the bug diary: ambiguous CORS bean (found in the surefire report), a hand-edit that broke a Java file, and a `< >` around the database password. Each row has symptom, cause, fix and how I checked. | `BUG_DIARY.md` |
| Where did AI help? | Writing code and tests, which I then ran; I also installed tools, ran the tests, fixed my own config and read the logs. Honest details are in the log. | `AI_USAGE_LOG.md` |
| What would you do with more time? | Character-level shared text, run more than one sync server (needs Redis or similar), a proper load test with real browsers. | `ARCHITECTURE.md` limitations |

## Things you must be able to say without notes
1. The request path: browser, then JWT, then role check, then the Yjs document, then Postgres.
2. Why a CRDT merges without a central lock, in two sentences.
3. One bug you fixed and how you found its real cause.
4. One thing you chose not to build and why.


## Module 4: frontend (add rows to the table above after you have run it yourself)
- Yjs document in the browser, synced by Hocuspocus; objects are in one shared map. React gets changes batched per animation frame.
- Undo only reverts my own changes because the undo manager tracks only my transaction origin.
- Offline: edits go into IndexedDB and are sent when the connection returns. I tested it by stopping the sync server, editing, reloading, restarting.
- Connectors are stored as ids, so they follow their shapes; the end point is computed on the shape's outline.
- Bug story: connectors were drawn on top of shapes and started at the centre, so clicking a shape's middle grabbed the arrow and panned the canvas. Found by a browser test that dragged a shape; fixed by drawing connectors underneath and ending them at the outline.

## Module 5: history, comments, AI (what to be ready to explain)

| They may ask | You answer | Open |
|---|---|---|
| How does restore work if a CRDT cannot go back? | It does not go back. It loads the saved snapshot into a temporary doc and edits the live board until it matches, as a new edit everybody receives. A safety version is saved first. | `sync-server/src/versions.ts` |
| Why can compaction not delete old snapshots? | A saved version points at one; the delete skips snapshots referenced by `board_versions`. | `persistence.ts` (`compactNow`) |
| How does AI stay async and safe? | Request writes an `ai_jobs` row and returns 202. A worker claims rows with SKIP LOCKED, calls the model, validates the JSON strictly, applies ONE transaction, stores an undo batch. Board text is sent as data inside tags. | `sync-server/src/ai/` |
| How is AI undone for everyone? | The job stores created ids and old positions; undo is another edit that deletes/restores them, so it syncs. | `ai/actions.ts` (`undoBatch`) |
| What if the model returns garbage? | The job fails with a readable message and the board is untouched (tested). | `features.test.ts` |
| Where do roles apply to these routes? | `requireRole` in `http.ts`, same database rule as the WebSocket and Spring. | `http.ts`, `boardApi.ts` |
| Why is this in the sync service and not in Spring? | These calls change the live document, which only the sync service holds; keeping them there avoids a second path that could diverge. | `ARCHITECTURE.md` |


## Modules 4-6: versions, comments, AI (served by the sync service)
- Why the sync service: these features change the live CRDT document, and the Java API cannot edit it. They use the same Bearer JWT and the same role rule (shared SQL in roleOnBoard).
- Version restore: a CRDT cannot be rewound. Restore loads the saved snapshot into a temporary doc and edits the live board to match, as a new edit everyone sees. A safety version "Before restoring..." is saved first.
- Comments: @Name matches board members; mentions and replies create notifications; the browser polls (comments 6 s, bell 20 s).
- AI: the request returns 202 with a job id; the job runs from the ai_jobs table (QUEUED, RUNNING, DONE, FAILED), claimed with FOR UPDATE SKIP LOCKED. Board text is wrapped in <board_data> tags with an instruction to treat it as data (prompt-injection defence). Output is validated strictly (unknown ids, sizes) and applied in ONE Yjs transaction. The undo batch (created ids, old values) is stored in result_json; undo is a new edit, so it syncs to everyone.
- Likely questions: How does an AI edit stay undoable for everyone? What if the model returns garbage? What stops a viewer running AI (EDITOR+ only)? Why in-process, and what would you change at scale (separate worker, Redis)?

## Deployment and what broke (tell these stories)
- Render API failed three times with 'url must start with jdbc': DB_URL was wrong. I read the "Caused by" line, fixed the value and added docker-entrypoint.sh that cleans and converts it.
- Sync server showed Bad Gateway: free service was asleep; added UptimeRobot.
- API returned 502 for a while on free 512 MB RAM; restart fixed it; JVM memory is limited in the Dockerfile.
- Eval endpoint returned 404 live: EVAL_ENABLED was not set; setting it on both services fixed it.
