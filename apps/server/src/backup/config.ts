export interface BackupConfig {
  databaseUrl: string;
  dir: string;
}

/** Reads what the backup job needs from the environment. BACKUP_DIR defaults to ./backups. */
export function loadBackupConfig(env: Record<string, string | undefined>): BackupConfig {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const dir = env.BACKUP_DIR?.trim() || "backups";
  return { databaseUrl, dir };
}
