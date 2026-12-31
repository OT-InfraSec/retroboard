// Nightly export job: `pnpm run backup`. Meant to be run by cron once a day.
import { pgDb } from "../db/db";
import { crazyIdeasRepo } from "../db/crazy-ideas-repo";
import { okrRepo } from "../db/okr-repo";
import { boardRepo } from "../db/repo";
import { loadBackupConfig } from "./config";
import { runBackup } from "./run";

async function main() {
  const config = loadBackupConfig(process.env);
  const db = pgDb(config.databaseUrl);
  try {
    const result = await runBackup({
      dir: config.dir,
      now: new Date(),
      boards: boardRepo(db),
      okr: okrRepo(db),
      crazyIdeas: crazyIdeasRepo(db),
    });
    console.log(`Backup written: ${result.file}`);
    if (result.removed.length)
      console.log(`Removed ${result.removed.length} old backup(s): ${result.removed.join(", ")}`);
  } finally {
    await db.close();
  }
}

main().catch((err: unknown) => {
  console.error("Backup failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
