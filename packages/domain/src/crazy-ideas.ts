import { isBoardId } from "./ids";

export const CRAZY_IDEA_STATUSES = ["proposed", "in work", "done", "abandoned"] as const;
export type CrazyIdeaStatus = (typeof CRAZY_IDEA_STATUSES)[number];

export const MAX_CRAZY_IDEA_TEXT_LENGTH = 2000;
export const MAX_CRAZY_IDEA_AUTHOR_LENGTH = 100;

/** English and German letters, ASCII, line breaks and the usual typographic punctuation. */
const ALLOWED_TEXT = /^[\t\n\r\x20-\x7EäöüÄÖÜßẞ§°€„“”‚‘’–—…]*$/;
export const CRAZY_IDEA_CHARSET_HINT = "Please use English or German characters only.";

/** Composes decomposed umlauts (as pasted from some sources) into single characters. */
export const normalizeCrazyIdeaText = (text: string): string => text.normalize("NFC");
export const hasOnlyAllowedCharacters = (text: string): boolean =>
  ALLOWED_TEXT.test(normalizeCrazyIdeaText(text));

export interface CrazyIdea {
  id: string;
  ideaText: string;
  /** Display-name snapshot taken when the idea was submitted. */
  author: string;
  submittedAt: string;
  /** Null when not selected. `boardId` is null for a landing-page selection. */
  selection: { at: string; boardId: string | null } | null;
  status: CrazyIdeaStatus;
  outcome: string;
  notes: string;
  completedAt: string | null;
  deletedAt: string | null;
}

export const CRAZY_IDEA_FIELDS = ["ideaText", "status", "outcome", "notes"] as const;
export type CrazyIdeaField = (typeof CRAZY_IDEA_FIELDS)[number];

/** A patch: only the fields present are changed. */
export interface CrazyIdeaUpdate {
  ideaText?: string;
  status?: CrazyIdeaStatus;
  outcome?: string;
  notes?: string;
}

/** For each patched field, the hash of the value the editor started from. */
export type CrazyIdeaBase = Partial<Record<CrazyIdeaField, string>>;

export type CrazyIdeaErrorCode = "invalid" | "notFound" | "conflict";

export type CrazyIdeaResult<T> =
  { ok: true; value: T } | { ok: false; code: CrazyIdeaErrorCode; error: string };

const invalid = (error: string): CrazyIdeaResult<never> => ({ ok: false, code: "invalid", error });
const ok = <T>(value: T): CrazyIdeaResult<T> => ({ ok: true, value });

/**
 * 64-bit FNV-1a over UTF-16 code units. It detects concurrent edits and is not a security
 * measure; it is synchronous and also works on plain-HTTP pages, unlike `crypto.subtle`.
 */
export function crazyIdeaHash(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < value.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(i))) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

export const isTerminalStatus = (status: CrazyIdeaStatus): boolean =>
  status === "done" || status === "abandoned";

export const canSelectCrazyIdea = (idea: CrazyIdea): boolean =>
  idea.selection !== null || !isTerminalStatus(idea.status);

/** Done ideas last; before them selected ideas first; then newest first. */
export function sortCrazyIdeas(ideas: readonly CrazyIdea[]): CrazyIdea[] {
  return [...ideas].sort(
    (a, b) =>
      Number(a.status === "done") - Number(b.status === "done") ||
      Number(b.selection !== null) - Number(a.selection !== null) ||
      Date.parse(b.submittedAt) - Date.parse(a.submittedAt) ||
      a.id.localeCompare(b.id),
  );
}

function validateLongText(value: string, label: string): CrazyIdeaResult<string> {
  const text = normalizeCrazyIdeaText(value);
  if (text.length > MAX_CRAZY_IDEA_TEXT_LENGTH)
    return invalid(`${label} must be at most ${MAX_CRAZY_IDEA_TEXT_LENGTH} characters.`);
  if (!hasOnlyAllowedCharacters(text)) return invalid(CRAZY_IDEA_CHARSET_HINT);
  return ok(text);
}

export function validateCrazyIdeaText(text: string): CrazyIdeaResult<string> {
  const trimmed = text.trim();
  if (!trimmed) return invalid("Idea text must not be empty.");
  return validateLongText(trimmed, "Idea text");
}

export function validateCrazyIdeaAuthor(author: string): CrazyIdeaResult<string> {
  const trimmed = author.trim();
  if (!trimmed) return invalid("Please enter your name first.");
  if (trimmed.length > MAX_CRAZY_IDEA_AUTHOR_LENGTH)
    return invalid(`Author name must be at most ${MAX_CRAZY_IDEA_AUTHOR_LENGTH} characters.`);
  return ok(trimmed);
}

export function selectCrazyIdea(
  idea: CrazyIdea,
  at: Date,
  boardId: string | null,
): CrazyIdeaResult<CrazyIdea> {
  if (boardId !== null && !isBoardId(boardId)) return invalid("Invalid retro id.");
  if (!canSelectCrazyIdea(idea)) return invalid("Reopen this idea before selecting it.");
  return ok({ ...idea, selection: { at: at.toISOString(), boardId } });
}

export function deselectCrazyIdea(idea: CrazyIdea): CrazyIdea {
  return { ...idea, selection: null };
}

/**
 * Status and selection are independent, except that reopening a terminal idea deselects it.
 * `completedAt` is set on entering `done` and cleared only by reopening.
 */
export function changeCrazyIdeaStatus(
  idea: CrazyIdea,
  status: CrazyIdeaStatus,
  at: Date,
): CrazyIdea {
  if (idea.status === status) return idea;
  const reopening = isTerminalStatus(idea.status) && !isTerminalStatus(status);
  const next: CrazyIdea = { ...idea, status };
  if (status === "done") next.completedAt = at.toISOString();
  if (!reopening) return next;
  return deselectCrazyIdea({ ...next, completedAt: null });
}

/**
 * Applies a patch. A field is rejected as a conflict when someone else changed it since the
 * editor read it, unless both arrived at the same value. Nothing is applied on any error.
 */
export function updateCrazyIdea(
  idea: CrazyIdea,
  patch: CrazyIdeaUpdate,
  base: CrazyIdeaBase,
  at: Date,
): CrazyIdeaResult<CrazyIdea> {
  const clean: CrazyIdeaUpdate = { ...patch };
  if (patch.ideaText !== undefined) {
    const text = validateCrazyIdeaText(patch.ideaText);
    if (!text.ok) return text;
    clean.ideaText = text.value;
  }
  for (const [field, label] of [
    ["outcome", "Outcome"],
    ["notes", "Notes"],
  ] as const) {
    const value = patch[field];
    if (value === undefined) continue;
    const text = validateLongText(value, label);
    if (!text.ok) return text;
    clean[field] = text.value;
  }

  for (const field of CRAZY_IDEA_FIELDS) {
    if (clean[field] === undefined) continue;
    if (base[field] === undefined) return invalid("Missing the original value of a change.");
    if (clean[field] !== idea[field] && crazyIdeaHash(idea[field]) !== base[field])
      return {
        ok: false,
        code: "conflict",
        error: "Someone else changed this idea in the meantime. Nothing was saved.",
      };
  }

  const { status, ...texts } = clean;
  const next = status === undefined ? idea : changeCrazyIdeaStatus(idea, status, at);
  return ok({
    ...next,
    ideaText: texts.ideaText ?? next.ideaText,
    outcome: texts.outcome ?? next.outcome,
    notes: texts.notes ?? next.notes,
  });
}

export function archiveCrazyIdea(idea: CrazyIdea, at: Date): CrazyIdea {
  return { ...idea, deletedAt: at.toISOString() };
}

export function restoreCrazyIdea(idea: CrazyIdea): CrazyIdea {
  return { ...idea, deletedAt: null };
}
