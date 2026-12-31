import { describe, expect, it } from "vitest";
import {
  archiveCrazyIdea,
  canSelectCrazyIdea,
  changeCrazyIdeaStatus,
  CRAZY_IDEA_CHARSET_HINT,
  CRAZY_IDEA_STATUSES,
  crazyIdeaHash,
  deselectCrazyIdea,
  hasOnlyAllowedCharacters,
  isTerminalStatus,
  MAX_CRAZY_IDEA_AUTHOR_LENGTH,
  MAX_CRAZY_IDEA_TEXT_LENGTH,
  restoreCrazyIdea,
  selectCrazyIdea,
  sortCrazyIdeas,
  updateCrazyIdea,
  validateCrazyIdeaAuthor,
  validateCrazyIdeaText,
  type CrazyIdea,
  type CrazyIdeaBase,
  type CrazyIdeaStatus,
  type CrazyIdeaUpdate,
} from "./crazy-ideas";
import { isBoardId } from "./ids";

const idea = (overrides: Partial<CrazyIdea> = {}): CrazyIdea => ({
  id: "idea-1",
  ideaText: "Try a quiet retro",
  author: "Ada",
  submittedAt: "2026-12-01T10:00:00.000Z",
  selection: null,
  status: "proposed",
  outcome: "",
  notes: "",
  completedAt: null,
  deletedAt: null,
  ...overrides,
});

const at = new Date("2026-12-11T10:00:00.000Z");
const earlier = "2026-12-05T10:00:00.000Z";
const selection = { at: earlier, boardId: "retro-1" };
const terminal = ["done", "abandoned"] as const;
const open = ["proposed", "in work"] as const;

/** The base a client sends when it edits `original`. */
const baseOf = (original: CrazyIdea, patch: CrazyIdeaUpdate): CrazyIdeaBase =>
  Object.fromEntries(
    (Object.keys(patch) as (keyof CrazyIdeaUpdate)[]).map((field) => [
      field,
      crazyIdeaHash(original[field]),
    ]),
  );
const patched = (current: CrazyIdea, patch: CrazyIdeaUpdate, original = current) =>
  updateCrazyIdea(current, patch, baseOf(original, patch), at);

describe("selection", () => {
  it("selects and deselects without changing status", () => {
    const selected = selectCrazyIdea(idea(), at, "retro-1");
    expect(selected).toMatchObject({
      ok: true,
      value: { selection: { at: at.toISOString(), boardId: "retro-1" }, status: "proposed" },
    });
    if (!selected.ok) return;
    expect(deselectCrazyIdea(selected.value)).toMatchObject({
      selection: null,
      status: "proposed",
    });
  });

  it("records no board for a landing-page selection", () => {
    expect(selectCrazyIdea(idea(), at, null)).toMatchObject({
      ok: true,
      value: { selection: { boardId: null } },
    });
  });

  it("rejects malformed board ids", () => {
    for (const boardId of ["", "  ", "a/b", "x".repeat(101)])
      expect(selectCrazyIdea(idea(), at, boardId).ok).toBe(false);
    expect(isBoardId("retro_1-A")).toBe(true);
  });

  it.each(CRAZY_IDEA_STATUSES)("decides whether a %s idea can be selected", (status) => {
    const allowed = !isTerminalStatus(status);
    expect(canSelectCrazyIdea(idea({ status }))).toBe(allowed);
    expect(selectCrazyIdea(idea({ status }), at, null).ok).toBe(allowed);
    // An already selected idea stays selectable, whatever its status.
    expect(selectCrazyIdea(idea({ status, selection }), at, null).ok).toBe(true);
  });
});

describe("status changes", () => {
  it.each(terminal.flatMap((from) => open.map((to) => [from, to] as const)))(
    "reopening %s to %s deselects and clears completion",
    (from, to) => {
      const closed = idea({ status: from, selection, completedAt: earlier });
      const reopened = changeCrazyIdeaStatus(closed, to, at);
      expect(reopened).toMatchObject({ status: to, selection: null, completedAt: null });
      expect(selectCrazyIdea(reopened, at, null).ok).toBe(true);
    },
  );

  it.each<[CrazyIdeaStatus, CrazyIdeaStatus]>([
    ["proposed", "in work"],
    ["in work", "proposed"],
    ["proposed", "abandoned"],
    ["in work", "done"],
  ])("keeps the selection from %s to %s", (from, to) => {
    const next = changeCrazyIdeaStatus(idea({ status: from, selection }), to, at);
    expect(next.selection).toEqual(selection);
  });

  it("sets completion on entering done", () => {
    for (const from of ["proposed", "in work", "abandoned"] as const)
      expect(changeCrazyIdeaStatus(idea({ status: from }), "done", at).completedAt).toBe(
        at.toISOString(),
      );
  });

  it("keeps completion when a done idea is abandoned", () => {
    const done = idea({ status: "done", selection, completedAt: earlier });
    expect(changeCrazyIdeaStatus(done, "abandoned", at)).toMatchObject({
      status: "abandoned",
      selection,
      completedAt: earlier,
    });
  });

  it("does not invent a completion for an abandoned idea", () => {
    expect(changeCrazyIdeaStatus(idea(), "abandoned", at).completedAt).toBeNull();
  });

  it("changes nothing when the status stays the same", () => {
    const done = idea({ status: "done", completedAt: earlier });
    expect(changeCrazyIdeaStatus(done, "done", at)).toBe(done);
  });
});

describe("patches", () => {
  it("changes only the patched fields and trims the idea text", () => {
    const current = idea({ notes: "Keep me" });
    expect(patched(current, { ideaText: "  New idea  ", outcome: "Worked" })).toEqual({
      ok: true,
      value: { ...current, ideaText: "New idea", outcome: "Worked" },
    });
  });

  it("merges edits of different fields", () => {
    const original = idea();
    const current = idea({ outcome: "Grace's outcome" });
    expect(patched(current, { ideaText: "Ada's text" }, original)).toMatchObject({
      ok: true,
      value: { ideaText: "Ada's text", outcome: "Grace's outcome" },
    });
  });

  it.each<CrazyIdeaUpdate>([
    { ideaText: "Mine" },
    { status: "done" },
    { outcome: "Mine" },
    { notes: "Mine" },
  ])("rejects %o when that field changed in the meantime", (patch) => {
    const current = idea({
      ideaText: "Theirs",
      status: "in work",
      outcome: "Theirs",
      notes: "Theirs",
    });
    expect(patched(current, patch, idea())).toMatchObject({ ok: false, code: "conflict" });
  });

  it("applies nothing when one of several fields conflicts", () => {
    const current = idea({ notes: "Theirs" });
    const result = patched(current, { ideaText: "Mine", notes: "Mine" }, idea());
    expect(result).toMatchObject({ ok: false, code: "conflict" });
  });

  it("accepts a stale base when both arrived at the same value", () => {
    expect(patched(idea({ notes: "Same" }), { notes: "Same" }, idea()).ok).toBe(true);
  });

  it("requires the original value of every patched field", () => {
    expect(updateCrazyIdea(idea(), { notes: "x" }, {}, at)).toMatchObject({
      ok: false,
      code: "invalid",
    });
  });

  it.each<CrazyIdeaUpdate>([
    { ideaText: "  " },
    { outcome: "x".repeat(MAX_CRAZY_IDEA_TEXT_LENGTH + 1) },
    { notes: "Привет" },
  ])("rejects the invalid patch %o", (patch) => {
    expect(patched(idea(), patch)).toMatchObject({ ok: false, code: "invalid" });
  });
});

describe("text and author validation", () => {
  it("accepts English and German text", () => {
    const text = "Größere Übung: „Ärger“ – 5 € … ẞ § 3°\n\tisn't it?";
    expect(validateCrazyIdeaText(text)).toEqual({ ok: true, value: text });
  });

  it("composes decomposed umlauts", () => {
    expect(validateCrazyIdeaText("U\u0308bung")).toEqual({ ok: true, value: "Übung" });
  });

  it.each(["漢字", "Привет", "rocket 🚀", "façade", "a\u0000b"])("rejects %j", (text) => {
    expect(hasOnlyAllowedCharacters(text)).toBe(false);
    expect(validateCrazyIdeaText(text)).toMatchObject({
      ok: false,
      error: CRAZY_IDEA_CHARSET_HINT,
    });
  });

  it("limits the idea text length after trimming", () => {
    const longest = "x".repeat(MAX_CRAZY_IDEA_TEXT_LENGTH);
    expect(validateCrazyIdeaText(`  ${longest}  `).ok).toBe(true);
    expect(validateCrazyIdeaText(`${longest}x`).ok).toBe(false);
  });

  it("requires a trimmed author name within the limit", () => {
    expect(validateCrazyIdeaAuthor("  Ada ")).toEqual({ ok: true, value: "Ada" });
    expect(validateCrazyIdeaAuthor("   ").ok).toBe(false);
    expect(validateCrazyIdeaAuthor("x".repeat(MAX_CRAZY_IDEA_AUTHOR_LENGTH)).ok).toBe(true);
    expect(validateCrazyIdeaAuthor("x".repeat(MAX_CRAZY_IDEA_AUTHOR_LENGTH + 1)).ok).toBe(false);
  });
});

describe("ordering and archiving", () => {
  it("lists selected ideas first, then newest first, then by id", () => {
    const ideas = [
      idea({ id: "old" }),
      idea({ id: "b", submittedAt: earlier }),
      idea({ id: "a", submittedAt: earlier }),
      idea({ id: "picked", submittedAt: "2026-11-01T10:00:00.000Z", selection }),
    ];
    expect(sortCrazyIdeas(ideas).map((i) => i.id)).toEqual(["picked", "a", "b", "old"]);
    expect(ideas[0]?.id).toBe("old");
  });

  it("moves done ideas to the bottom, even when they are selected", () => {
    const ideas = [
      idea({ id: "finished", status: "done", selection }),
      idea({ id: "dropped", status: "abandoned" }),
      idea({ id: "older", submittedAt: "2026-11-01T10:00:00.000Z" }),
    ];
    expect(sortCrazyIdeas(ideas).map((i) => i.id)).toEqual(["dropped", "older", "finished"]);
  });

  it("archives and restores without touching anything else", () => {
    const original = idea({ status: "abandoned", selection, outcome: "Kept" });
    const archived = archiveCrazyIdea(original, at);
    expect(archived).toEqual({ ...original, deletedAt: at.toISOString() });
    expect(restoreCrazyIdea(archived)).toEqual(original);
  });

  it("keeps an archived idea archived when it is edited, selected or reopened", () => {
    const archived = idea({ status: "done", deletedAt: earlier });
    const edited = patched(archived, { notes: "Still editable", status: "in work" });
    expect(edited.ok && edited.value.deletedAt).toBe(earlier);
    if (!edited.ok) return;
    const selected = selectCrazyIdea(edited.value, at, null);
    expect(selected.ok && selected.value.deletedAt).toBe(earlier);
  });
});
