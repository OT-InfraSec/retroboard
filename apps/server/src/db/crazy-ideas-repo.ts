import { randomUUID } from "node:crypto";
import {
  archiveCrazyIdea,
  deselectCrazyIdea,
  restoreCrazyIdea,
  selectCrazyIdea,
  sortCrazyIdeas,
  updateCrazyIdea,
  validateCrazyIdeaAuthor,
  validateCrazyIdeaText,
  type CrazyIdea,
  type CrazyIdeaBase,
  type CrazyIdeaResult,
  type CrazyIdeaStatus,
  type CrazyIdeaUpdate,
} from "@retroboard/domain";
import type { Db, Queryable } from "./db";
import { done, err, isUuid } from "./result";

export interface CrazyIdeasRepoOptions {
  now?: () => Date;
  newId?: () => string;
}

export interface CrazyIdeasRepo {
  list(): Promise<CrazyIdea[]>;
  create(input: { ideaText: string; author: string }): Promise<CrazyIdeaResult<{ id: string }>>;
  update(
    id: string,
    patch: CrazyIdeaUpdate,
    base: CrazyIdeaBase,
  ): Promise<CrazyIdeaResult<CrazyIdea>>;
  setSelected(
    id: string,
    selected: boolean,
    boardId: string | null,
  ): Promise<CrazyIdeaResult<CrazyIdea>>;
  setArchived(id: string, archived: boolean): Promise<CrazyIdeaResult<CrazyIdea>>;
}

type DbTimestamp = string | number;

interface CrazyIdeaRow {
  id: string;
  idea_text: string;
  author: string;
  submitted_at: DbTimestamp;
  selected_at: DbTimestamp | null;
  selected_in_retro: string | null;
  status: CrazyIdeaStatus;
  outcome: string;
  notes: string;
  completed_at: DbTimestamp | null;
  deleted_at: DbTimestamp | null;
}

const COLUMNS =
  "id, idea_text, author, submitted_at, selected_at, selected_in_retro, status, outcome, notes, completed_at, deleted_at";
const iso = (value: DbTimestamp | null): string | null =>
  value === null ? null : new Date(Number(value)).toISOString();
const millis = (value: string | null): number | null => (value === null ? null : Date.parse(value));

const notFound = () => err("notFound", "This crazy idea no longer exists.");

function fromRow(row: CrazyIdeaRow): CrazyIdea {
  return {
    id: row.id,
    ideaText: row.idea_text,
    author: row.author,
    submittedAt: iso(row.submitted_at)!,
    selection:
      row.selected_at === null
        ? null
        : { at: iso(row.selected_at)!, boardId: row.selected_in_retro },
    status: row.status,
    outcome: row.outcome,
    notes: row.notes,
    completedAt: iso(row.completed_at),
    deletedAt: iso(row.deleted_at),
  };
}

/** Writes every mutable column, so all changes share one write path. */
async function write(q: Queryable, idea: CrazyIdea): Promise<void> {
  await q.query(
    `UPDATE crazy_ideas
     SET idea_text = $2, status = $3, outcome = $4, notes = $5,
         selected_at = $6, selected_in_retro = $7, completed_at = $8, deleted_at = $9
     WHERE id = $1`,
    [
      idea.id,
      idea.ideaText,
      idea.status,
      idea.outcome,
      idea.notes,
      millis(idea.selection?.at ?? null),
      idea.selection?.boardId ?? null,
      millis(idea.completedAt),
      millis(idea.deletedAt),
    ],
  );
}

export function crazyIdeasRepo(db: Db, opts: CrazyIdeasRepoOptions = {}): CrazyIdeasRepo {
  const now = opts.now ?? (() => new Date());
  const newId = opts.newId ?? randomUUID;

  /** Locks the row, applies a domain change and stores the result, all in one transaction. */
  async function change(
    id: string,
    apply: (idea: CrazyIdea, q: Queryable) => Promise<CrazyIdeaResult<CrazyIdea>>,
  ): Promise<CrazyIdeaResult<CrazyIdea>> {
    if (!isUuid(id)) return notFound();
    return db.transaction(async (q) => {
      const result = await q.query<CrazyIdeaRow>(
        `SELECT ${COLUMNS} FROM crazy_ideas WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!result.rows[0]) return notFound();
      const changed = await apply(fromRow(result.rows[0]), q);
      if (changed.ok) await write(q, changed.value);
      return changed;
    });
  }

  return {
    async list() {
      const result = await db.query<CrazyIdeaRow>(`SELECT ${COLUMNS} FROM crazy_ideas`);
      return sortCrazyIdeas(result.rows.map(fromRow));
    },

    async create(input) {
      const text = validateCrazyIdeaText(input.ideaText);
      if (!text.ok) return text;
      const author = validateCrazyIdeaAuthor(input.author);
      if (!author.ok) return author;
      const id = newId();
      await db.query(
        `INSERT INTO crazy_ideas (id, idea_text, author, submitted_at)
         VALUES ($1, $2, $3, $4)`,
        [id, text.value, author.value, now().getTime()],
      );
      return done({ id });
    },

    update: (id, patch, base) =>
      change(id, async (idea) => updateCrazyIdea(idea, patch, base, now())),

    setSelected: (id, selected, boardId) =>
      change(id, async (idea, q) => {
        if (!selected) return done(deselectCrazyIdea(idea));
        const result = selectCrazyIdea(idea, now(), boardId);
        if (!result.ok || boardId === null) return result;
        const board = await q.query("SELECT 1 FROM boards WHERE id = $1", [boardId]);
        return board.rows.length ? result : err("invalid", "This retro no longer exists.");
      }),

    setArchived: (id, archived) =>
      change(id, async (idea) =>
        done(archived ? archiveCrazyIdea(idea, now()) : restoreCrazyIdea(idea)),
      ),
  };
}
