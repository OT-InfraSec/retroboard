const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const num = (n: number | null | undefined): string =>
  n == null || Number.isNaN(n) ? "–" : n.toLocaleString("en-GB");

export const pctText = (p: number | null): string => (p == null ? "–" : `${Math.round(p * 100)}%`);

/** Local calendar date of an ISO timestamp, e.g. "11 Dec 2026". */
export function dateText(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Local date and time of an ISO timestamp, e.g. "11 Dec 2026, 14:05". */
export function dateTimeText(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${dateText(iso)}, ${hh}:${mm}`;
}

export const nKR = (n: number): string => `${n} ${n === 1 ? "Key Result" : "Key Results"}`;

export const TRAFFIC_LABEL = { green: "On track", yellow: "At risk", red: "Critical" } as const;
