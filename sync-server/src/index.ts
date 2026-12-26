import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { createSyncServer } from "./server.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const sync = createSyncServer(config, pool);

await sync.server.listen();
console.log(`Mirro sync server listening on port ${config.port}`);

async function shutdown() {
  console.log("shutting down...");
  await sync.close();
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
