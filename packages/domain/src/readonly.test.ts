import { describe, expect, it } from "vitest";
import { isReadOnly, retroDateEnd } from "./board";
import { ALICE, newState } from "./testing";

const DAY = 24 * 60 * 60 * 1000;

describe("read-only", () => {
  it("becomes read-only 24h after the last change", () => {
    const s = newState();
    s.advance(DAY - 1);
    expect(isReadOnly(s.board, s.ctx.now)).toBe(false);
    expect(
      s.do({ type: "createCard", columnId: s.cols()[0]!, text: "x", authorName: "a" }, ALICE).ok,
    ).toBe(true);
    s.advance(DAY);
    expect(isReadOnly(s.board, s.ctx.now)).toBe(true);
    const r = s.do(
      { type: "createCard", columnId: s.cols()[0]!, text: "x", authorName: "a" },
      ALICE,
    );
    expect(!r.ok && r.error.code).toBe("read_only");
    expect(s.do({ type: "changePhase", phase: "group" }).ok).toBe(false);
  });

  it("owner can set read-only manually and reopen; reopening resets the window", () => {
    const s = newState();
    s.must({ type: "setReadOnly", readOnly: true });
    expect(s.do({ type: "renameBoard", name: "x" }).ok).toBe(false);
    expect(s.do({ type: "setReadOnly", readOnly: false }, ALICE).ok).toBe(false);
    s.must({ type: "setReadOnly", readOnly: false });
    expect(s.do({ type: "renameBoard", name: "x" }).ok).toBe(true);
  });

  it("an auto read-only board can be reopened", () => {
    const s = newState();
    s.advance(DAY * 3);
    s.must({ type: "setReadOnly", readOnly: false });
    expect(isReadOnly(s.board, s.ctx.now)).toBe(false);
  });

  it("setting read-only stops the discussion timer", () => {
    const s = newState();
    const a = s.card("a");
    s.must({ type: "changePhase", phase: "discuss" });
    s.advance(1000);
    s.must({ type: "setReadOnly", readOnly: true });
    expect(s.board.topicStats[a.id]!.timeMs).toBe(1000);
  });
});

describe("retro date", () => {
  const at = (iso: string) => Date.parse(iso);

  it("is read from the name in ISO or German notation, latest first", () => {
    expect(retroDateEnd("Core Retro – 2027-01-14")).toBe(at("2027-01-15T00:00:00Z"));
    expect(retroDateEnd("Retro 31.12.2026")).toBe(at("2027-01-01T00:00:00Z"));
    expect(retroDateEnd("2027-01-14 moved to 21.01.2027")).toBe(at("2027-01-22T00:00:00Z"));
  });

  it("ignores missing, impossible and loosely written dates", () => {
    for (const name of ["Retro", "30.02.2027", "2027-13-01", "1.2.2027", "12027-01-14"])
      expect(retroDateEnd(name)).toBeNull();
  });

  it("holds off automatic read-only until the date has ended", () => {
    const { board } = newState();
    const end = at("2027-01-15T00:00:00Z");
    const dated = { ...board, name: "Retro 2027-01-14", lastChangeAt: end - 7 * DAY };
    expect(isReadOnly(dated, end - 1)).toBe(false);
    expect(isReadOnly(dated, end)).toBe(true);
  });

  it("keeps the 24h window for changes made on the retro date", () => {
    const { board } = newState();
    const change = at("2027-01-14T18:00:00Z");
    const dated = { ...board, name: "Retro 2027-01-14", lastChangeAt: change };
    expect(isReadOnly(dated, change + DAY - 1)).toBe(false);
    expect(isReadOnly(dated, change + DAY)).toBe(true);
  });

  it("does not override manual read-only", () => {
    const { board } = newState();
    const dated = { ...board, name: "Retro 2099-01-01", readOnly: true };
    expect(isReadOnly(dated, board.lastChangeAt)).toBe(true);
  });
});
