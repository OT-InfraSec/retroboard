import { describe, expect, it } from "vitest";
import { backupFileName, backupsToRemove, daysToKeep, parseBackupDay, shiftDay } from "./retention";

const file = (day: string) => backupFileName(day);

describe("backup file names", () => {
  it("round-trips a day through the file name", () => {
    expect(parseBackupDay(backupFileName("2026-12-11"))).toBe("2026-12-11");
  });

  it("ignores names that are not backups", () => {
    for (const name of [
      "notes.txt",
      "retroboard-backup-2026-12-11.json.bak",
      "retroboard-backup-2026-12-11.tmp",
      "other-2026-12-11.json",
      ".retroboard-backup-2026-12-11.json.123.tmp",
      "retroboard-backup-2026-02-30.json",
      "retroboard-backup-2026-13-01.json",
    ])
      expect(parseBackupDay(name), name).toBeNull();
  });

  it("shifts days across month and year boundaries", () => {
    expect(shiftDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2028-03-01", -1)).toBe("2028-02-29");
  });
});

describe("daysToKeep", () => {
  it("keeps every day of the last seven, today included", () => {
    const days = ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-11"];
    const keep = daysToKeep(days, "2026-12-11");
    expect([...keep].sort()).toEqual(["2026-12-05", "2026-12-11"]);
  });

  it("keeps the newest backup of the previous and the month before", () => {
    const days = [
      "2026-09-02",
      "2026-09-30", // September is older than the two kept months: removed
      "2026-10-01",
      "2026-10-15", // newest of October: previous month
      "2026-11-01",
      "2026-11-20", // newest of November: previous month
      "2026-12-11", // today
    ];
    const keep = daysToKeep(days, "2026-12-11");
    expect([...keep].sort()).toEqual(["2026-10-15", "2026-11-20", "2026-12-11"]);
  });

  it("does not keep the current month's older backups beyond the seven days", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-11"];
    const keep = daysToKeep(days, "2026-12-11");
    expect([...keep]).toEqual(["2026-12-11"]);
  });

  it("uses the correct previous months across a year boundary", () => {
    // Today is 3 Jan 2027: previous month is December 2026, the one before is November 2026.
    const days = ["2026-10-31", "2026-11-02", "2026-11-28", "2026-12-05", "2027-01-03"];
    const keep = daysToKeep(days, "2027-01-03");
    expect([...keep].sort()).toEqual(["2026-11-28", "2026-12-05", "2027-01-03"]);
  });

  it("uses the correct previous months after a February", () => {
    // Today is 2 March 2026: previous month February, the one before January.
    const days = [
      "2025-12-30",
      "2026-01-10",
      "2026-01-25",
      "2026-02-02",
      "2026-02-27",
      "2026-03-02",
    ];
    const keep = daysToKeep(days, "2026-03-02");
    expect([...keep].sort()).toEqual(["2026-01-25", "2026-02-27", "2026-03-02"]);
  });

  it("keeps files dated in the future (clock skew)", () => {
    expect(daysToKeep(["2026-12-20"], "2026-12-11").has("2026-12-20")).toBe(true);
  });

  it("keeps nothing when there are no backups", () => {
    expect(daysToKeep([], "2026-12-11").size).toBe(0);
  });
});

describe("backupsToRemove", () => {
  it("removes backups outside the window except the monthly keepers", () => {
    const names = [
      file("2026-08-15"), // August: outside both kept months -> removed
      file("2026-09-03"),
      file("2026-09-28"), // newest of September, but September is too old -> removed
      file("2026-10-02"),
      file("2026-10-20"), // newest of October (month before previous) -> kept
      file("2026-11-29"),
      file("2026-11-30"), // newest of November (previous month) -> kept
      file("2026-12-05"), // inside the seven-day window -> kept
      file("2026-12-11"), // today -> kept
    ];
    expect(backupsToRemove(names, "2026-12-11")).toEqual([
      file("2026-08-15"),
      file("2026-09-03"),
      file("2026-09-28"),
      file("2026-10-02"),
      file("2026-11-29"),
    ]);
  });

  it("never returns names that are not backups", () => {
    const names = ["notes.md", "retroboard-backup-2000-01-01.json.keep", file("2000-01-01")];
    expect(backupsToRemove(names, "2026-12-11")).toEqual([file("2000-01-01")]);
  });

  it("removes nothing when everything is within the window", () => {
    const names = [file("2026-12-05"), file("2026-12-11")];
    expect(backupsToRemove(names, "2026-12-11")).toEqual([]);
  });

  it("returns a sorted list", () => {
    const names = [file("2025-01-03"), file("2025-01-01"), file("2025-01-02")];
    expect(backupsToRemove(names, "2026-12-11")).toEqual([
      file("2025-01-01"),
      file("2025-01-02"),
      file("2025-01-03"),
    ]);
  });
});
