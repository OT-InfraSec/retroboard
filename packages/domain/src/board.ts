import { fail, ok, READ_ONLY_AFTER_MS, type Board, type Ctx, type Result } from "./types";
import { findTemplate } from "./templates";

export interface CreateBoardInput {
  templateId: string;
  name: string;
  ownerSessionId: string;
}

export function createBoard(input: CreateBoardInput, ctx: Ctx): Result<Board> {
  const template = findTemplate(input.templateId);
  if (!template) return fail("invalid", "Unknown template");
  const name = input.name.trim();
  if (!name) return fail("invalid", "Board name is required");
  return ok({
    id: ctx.newId(),
    name,
    templateId: template.id,
    ownerSessionId: input.ownerSessionId,
    phase: "write",
    readOnly: false,
    createdAt: ctx.now,
    lastChangeAt: ctx.now,
    columns: template.columns.map((n) => ({ id: ctx.newId(), name: n })),
    cards: [],
    participants: [],
    discussionOrder: [],
    currentTopicId: null,
    currentTopicStartedAt: null,
    topicStats: {},
    issues: [],
  });
}

/**
 * End (midnight UTC) of the latest retro date in a board name, written as
 * `YYYY-MM-DD` or `DD.MM.YYYY`. Impossible dates are ignored.
 */
export function retroDateEnd(name: string): number | null {
  const ends = [
    ...name.matchAll(/(?<!\d)(?:(\d{4})-(\d{2})-(\d{2})|(\d{2})\.(\d{2})\.(\d{4}))(?!\d)/g),
  ].flatMap((m) => {
    const year = Number(m[1] ?? m[6]);
    const month = Number(m[2] ?? m[5]);
    const day = Number(m[3] ?? m[4]);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    // Overflow such as 30.02. rolls into the next month.
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return [];
    date.setUTCDate(day + 1);
    return [date.getTime()];
  });
  return ends.length ? Math.max(...ends) : null;
}

/**
 * Read-only is manual, or automatic once 24h have passed since the last change
 * and the retro date, if any, has ended (SPEC §7).
 */
export function isReadOnly(board: Board, now: number, afterMs = READ_ONLY_AFTER_MS): boolean {
  if (board.readOnly) return true;
  const end = retroDateEnd(board.name);
  if (end !== null && now < end) return false;
  return now - board.lastChangeAt >= afterMs;
}

/** Registers a participant (not a change; viewing is not activity). Updates the name if known. */
export function joinBoard(board: Board, sessionId: string, name: string, ctx: Ctx): Board {
  const existing = board.participants.find((p) => p.sessionId === sessionId);
  if (existing) {
    if (existing.name === name) return board;
    return {
      ...board,
      participants: board.participants.map((p) => (p === existing ? { ...p, name } : p)),
    };
  }
  return {
    ...board,
    participants: [...board.participants, { sessionId, publicId: ctx.newId(), name }],
  };
}
