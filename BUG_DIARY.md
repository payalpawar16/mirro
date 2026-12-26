# Bug diary

One entry per real problem: what I saw, the cause, the fix, how I verified it.
The walkthrough asks "what broke and how did you fix it", so keep this honest and specific.

| Date | Symptom | Cause | Fix | Verified by |
|---|---|---|---|---|
| 2026-12-24 | `mvn test`: 10 Spring tests errored with "ApplicationContext failure threshold exceeded" | Two beans of type `CorsConfigurationSource` existed (mine and Spring MVC's `mvcHandlerMappingIntrospector`), so injecting by type was ambiguous. The real cause was only visible in the deepest "Caused by" line of target/surefire-reports | Added `@Qualifier("corsConfigurationSource")` to the parameter in SecurityConfig | `mvn test`: 15 tests, 0 errors |
| 2026-12-24 | After the fix: compile error `';' expected` in SecurityConfig.java | A typing slip while editing the file by hand | Replaced the whole file with a known-good copy | `mvn test` BUILD SUCCESS |
| 2026-12-24 | Zip files from the chat were "not found" in Downloads | They had never been downloaded to the PC | Downloaded one combined zip and checked the path with `dir` | Files appeared in C:\projects\mirro |
| 2026-12-25 | Zip of Module 2 gave 22 context errors, same CORS ambiguity again | My local SecurityConfig.java did not have the `@Qualifier` fix (hand-edited copy) | Replaced the whole file with the known-good version | `mvn clean test`: 30 tests, 0 errors |
| 2026-12-25 | Hand edit of SecurityConfig.java again produced `';' expected` | Manual line edits in a Java file | Pasted the whole file instead of editing lines | Compile OK |
| 2026-12-25 | App failed to start against Neon: `password authentication failed for user 'neondb_owner'` (SQL state 28P01) | In `.env` the password was written inside `< >` from the template, so the literal brackets were sent | Removed the brackets and the quotes | Log showed `Started MirroApplication` and Flyway at version 1 |
| 2026-12-25 | Browser test: dragging a rectangle did not move it, the whole canvas panned instead | Connectors were drawn above the shapes and began at the shape centre, so a press in the middle hit the arrow, which is not draggable | Draw frames, then connectors, then other shapes; end connectors on the shape outline | Browser test: position changed by the drag; 26 of 26 checks pass |
| 2026-12-26 | `/api/eval/session` answered 401 although the new code was extracted | The API process that was running was still the old version, and my zip had been extracted into `C:\\projects` instead of `C:\\projects\\mirro` (the zip had no top folder) | Extracted into the right folder, stopped the old process on port 8080, restarted | Session endpoint returned a board id; `mvn test` 38 tests, 0 errors |
| 2026-12-26 | Comment API test: `column reference "created_at" is ambiguous` | A query joined two tables that both have `created_at` | Prefixed the column with its table alias | Automated test passes |
| 2026-12-26 | AI cluster test failed: wrong note in the wrong group | The fake model answered by position, but the server lists notes sorted by id when timestamps tie | Made the fake find ids by note text | 15 feature tests pass |
| 2026-12-26 | Test process never exited after the AI tests | The fake provider's keep-alive HTTP connections kept the event loop open | `closeAllConnections()` before closing the fake server | Test run exits cleanly |
| 2026-12-26 | Render: sync server showed 502 hours after a successful deploy | The free instance had gone to sleep; the first request arrives while it wakes (up to ~1 minute) | Retry after a minute; an uptime pinger keeps it awake | `/health` returns ok after waking |
| 2026-12-26 | Render API deploy failed three times with `'url' must start with "jdbc"` | The `DB_URL` value stored on the host was not a JDBC address (copy-paste slip) | Added `backend/docker-entrypoint.sh`: it trims quotes/spaces, accepts a `postgresql://` address and converts it, refuses to start with a clear message otherwise, and prints the database host (never the password) | Entrypoint tested with 6 inputs in a shell; deploy result in the next entry |

## Render deploy: API failed with `'url' must start with "jdbc"`
Symptom: mirro-api failed to start three times. Cause: DB_URL on Render held a value that was not a JDBC URL. Fix: set it to `jdbc:postgresql://<host>/neondb?sslmode=require` and added docker-entrypoint.sh that cleans quotes/spaces and converts postgresql:// URLs. Lesson: read the log's "Caused by" line first.

## Render sync service showed "Bad Gateway"
Cause: free service was asleep. Fix: wait ~60 s; added uptime pinger.
