import { mkdir, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { backupFileName, backupsToRemove } from "./retention";
import { buildBackup, type BackupSources } from "./snapshot";

export interface RunBackupOptions extends BackupSources {
  /** Directory the backups are written to (created if missing). */
  dir: string;
  now: Date;
}

export interface RunBackupResult {
  file: string;
  removed: string[];
}

/**
 * Writes today's backup and then applies the retention rules. The payload is built before the
 * directory is touched, and old files are only removed after the new one is safely in place, so
 * a failed run never deletes anything.
 */
export async function runBackup(opts: RunBackupOptions): Promise<RunBackupResult> {
  const payload = await buildBackup(opts, opts.now);
  const today = opts.now.toISOString().slice(0, 10);
  const name = backupFileName(today);
  const target = join(opts.dir, name);
  // Dot-prefixed temp names never match the backup pattern, so retention cannot see them.
  const tmp = join(opts.dir, `.${name}.${process.pid}.tmp`);

  await mkdir(opts.dir, { recursive: true, mode: 0o700 });
  try {
    // Backups contain session ids and board contents, so they are readable by the owner only.
    await writeFile(tmp, JSON.stringify(payload), { mode: 0o600 });
    await rename(tmp, target);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }

  const removed = backupsToRemove(await readdir(opts.dir), today);
  for (const n of removed) await unlink(join(opts.dir, n));
  return { file: target, removed };
}
