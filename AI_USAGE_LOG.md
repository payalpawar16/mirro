# AI usage log

Honest record of where AI tools helped. Update it after every work session.

| Date | Tool | What AI did | What I did / changed / tested myself |
|---|---|---|---|
| 2026-12-22 | Claude | Proposed architecture, schedule, folder structure, docs skeletons | Reviewed the plan, chose free hosting, created the repository |
| 2026-12-24 | Claude | Wrote Module 1 (schema, register/login/JWT, security config, tests) and Module 2 (workspaces, boards, roles, share links, tests); validated the SQL on PostgreSQL 16 | Installed Java/Maven/Git, created the GitHub repo and Neon database, ran `mvn test`, found and fixed the CORS bean bug using the surefire report |
| 2026-12-25 | Claude | Wrote Module 3 (sync server: auth on connect, persistence, compaction, internal API) and its 17 tests; ran them against PostgreSQL 16 in its own sandbox | Fixed my own `.env` (the password had `<` `>` brackets around it), ran Module 2 against my Neon database, pushed to GitHub. Still to do: run the sync server myself and read the code |
| 2026-12-25 | Claude | Wrote the React frontend (login, boards list, canvas with Konva, sync, presence, offline, share dialog) and a browser test script using Chrome with a stand-in API | Ran the sync server on my PC against Neon; still to do: run the web app and try it myself |
| 2026-12-26 | Claude | Redesigned the UI (colour palette, icons, login hero, board cards, tool colours) and re-ran the browser tests | Will review the look in my own browser and report anything odd |
| 2026-12-26 | Claude | Wrote the four evaluation endpoints (session, list, create, patch objects) in Spring, the sync-server client, and their tests with a fake sync server | Will run `mvn test` and try the endpoints with curl on my PC before relying on them |
| 2026-12-26 | Claude | Wrote version history/restore, comments with mentions and notifications, the AI worker (cluster, diagram, summary, undo) with a fake-provider test suite, the History/AI/Comments panels and the bell, plus deployment files | I created the Gemini key, put it only in my `.env`, deployed the sync server on Render, and will check the live AI call myself. Still to do: read the code of each new module |
