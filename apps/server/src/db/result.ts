/** Helpers shared by the repositories that answer with a result value instead of throwing. */
export const done = <T>(value: T) => ({ ok: true as const, value });
export const err = <C extends string>(code: C, error: string) => ({
  ok: false as const,
  code,
  error,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);
