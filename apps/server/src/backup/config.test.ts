import { describe, expect, it } from "vitest";
import { loadBackupConfig } from "./config";

describe("loadBackupConfig", () => {
  it("requires DATABASE_URL", () => {
    expect(() => loadBackupConfig({})).toThrow("DATABASE_URL is required");
    expect(() => loadBackupConfig({ DATABASE_URL: "  " })).toThrow("DATABASE_URL is required");
  });

  it("defaults the backup directory to ./backups", () => {
    expect(loadBackupConfig({ DATABASE_URL: "postgres://x" })).toEqual({
      databaseUrl: "postgres://x",
      dir: "backups",
    });
  });

  it("uses BACKUP_DIR when set and trims whitespace", () => {
    expect(
      loadBackupConfig({ DATABASE_URL: " postgres://x ", BACKUP_DIR: " /var/backups/rb " }),
    ).toEqual({ databaseUrl: "postgres://x", dir: "/var/backups/rb" });
  });
});
