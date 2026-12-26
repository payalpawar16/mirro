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
