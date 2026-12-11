const QUARTER = /^(\d{4})-Q([1-4])$/;

export const isQuarter = (q: unknown): q is string => typeof q === "string" && QUARTER.test(q);

/** `year * 4 + (n - 1)`; quarters compare by this index. */
export function quarterIndex(q: string): number {
  const m = QUARTER.exec(q);
  if (!m) throw new Error(`Invalid quarter: ${q}`);
  return Number(m[1]) * 4 + Number(m[2]) - 1;
}

export const quarterFromIndex = (i: number): string => `${Math.floor(i / 4)}-Q${(i % 4) + 1}`;

export const compareQuarters = (a: string, b: string): number => quarterIndex(a) - quarterIndex(b);

/** The quarter containing `date`, in the date's local time. */
export const quarterOf = (date: Date): string =>
  `${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`;

/** The quarter containing `date`, in UTC (used by the server). */
export const quarterOfUtc = (date: Date): string =>
  `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;

export function quarterLabel(q: string | null | undefined): string {
  if (!q || !isQuarter(q)) return "no due date";
  const [y, n] = q.split("-");
  return `${n} ${y}`;
}

export const rangeLabel = (fromIndex: number, toIndex: number): string =>
  `${quarterLabel(quarterFromIndex(fromIndex))} – ${quarterLabel(quarterFromIndex(toIndex))}`;

export const PLAN_QUARTERS = 12;
export const MIN_PLAN_YEAR = 2020;
export const MAX_PLAN_YEAR = 2100;

export const isValidPlanStart = (q: unknown): q is string => {
  if (!isQuarter(q)) return false;
  const y = Number(q.slice(0, 4));
  return y >= MIN_PLAN_YEAR && y <= MAX_PLAN_YEAR;
};
