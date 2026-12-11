/**
 * Which nightly backups to keep. Backups are one file per UTC day, named
 * `retroboard-backup-YYYY-MM-DD.json`. Kept:
 *  - every backup from the last 7 days (today and the 6 days before),
 *  - the newest backup of the previous calendar month,
 *  - the newest backup of the calendar month before that.
 * Everything else is removed. Files whose names do not match are never touched.
 */

export const DAILY_DAYS = 7;
export const MONTHLY_MONTHS = 2;

const NAME = /^retroboard-backup-(\d{4}-\d{2}-\d{2})\.json$/;

export function backupFileName(day: string): string {
  return `retroboard-backup-${day}.json`;
}

/** Returns the `YYYY-MM-DD` day of a backup file name, or null if the name is not a backup. */
export function parseBackupDay(name: string): string | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const day = m[1]!;
  return shiftDay(day, 0) === day ? day : null;
}

/** Adds `n` days to a `YYYY-MM-DD` day (UTC calendar arithmetic). */
export function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Adds `n` months to a `YYYY-MM` month. */
function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Days (of the given set) that must be kept, given today's UTC day. */
export function daysToKeep(days: readonly string[], today: string): Set<string> {
  const keep = new Set<string>();
  const dailyFrom = shiftDay(today, -(DAILY_DAYS - 1));
  // Days in the future (clock skew) are treated as recent and kept.
  for (const d of days) if (d >= dailyFrom) keep.add(d);

  const thisMonth = today.slice(0, 7);
  for (let i = 1; i <= MONTHLY_MONTHS; i++) {
    const month = shiftMonth(thisMonth, -i);
    const newest = days
      .filter((d) => d.startsWith(`${month}-`))
      .sort()
      .at(-1);
    if (newest) keep.add(newest);
  }
  return keep;
}

/** The backup file names that the retention rules say to delete, sorted. */
export function backupsToRemove(names: readonly string[], today: string): string[] {
  const byDay = new Map<string, string>();
  for (const name of names) {
    const day = parseBackupDay(name);
    if (day) byDay.set(day, name);
  }
  const keep = daysToKeep([...byDay.keys()], today);
  return [...byDay]
    .filter(([day]) => !keep.has(day))
    .map(([, name]) => name)
    .sort();
}
