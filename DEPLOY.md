# Deploying MIRRO on free tiers

Three services plus the database. No secrets are stored in GitHub: they are typed into each host's
"Environment" page.

| Part | Where | Type |
|---|---|---|
| Database | Neon (already created) | Postgres |
| API | Render | Web Service, Docker, root dir `backend` |
| Sync server | Render | Web Service, Node, root dir `sync-server` |
| Website | Render | Static Site, root dir `frontend` |

Render's free web services sleep after 15 minutes without traffic and need ~30-60 s to wake up.
An uptime pinger (UptimeRobot, free) that calls `/api/health` and the sync server's `/health` every 5 minutes
keeps them awake.

## Environment variables

API (`mirro-api`): `DB_URL` (jdbc:postgresql://... ?sslmode=require), `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`,
`INTERNAL_API_SECRET`, `CORS_ORIGINS` (the website URL), `EVAL_ENABLED=true`, `SYNC_INTERNAL_URL` (the sync server's
public https URL).

Sync server (`mirro-sync`): `DATABASE_URL` (postgresql://... ?sslmode=require), `JWT_SECRET` (same as the API),
`INTERNAL_API_SECRET` (same as the API), `CORS_ORIGINS` (the website URL, no trailing slash), `EVAL_ENABLED=true`,
`LLM_PROVIDER=gemini`, `LLM_API_KEY` (secret!), `LLM_MODEL` (exact name from AI Studio).

Website (`mirro-web`): `VITE_API_URL` (API URL), `VITE_SYNC_URL` (sync URL starting with `wss://`).
These are public by design and contain no secrets.
