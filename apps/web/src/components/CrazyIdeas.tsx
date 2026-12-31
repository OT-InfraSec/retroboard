"use client";
import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import {
  canSelectCrazyIdea,
  CRAZY_IDEA_CHARSET_HINT,
  CRAZY_IDEA_STATUSES,
  crazyIdeaHash,
  hasOnlyAllowedCharacters,
  isTerminalStatus,
  MAX_CRAZY_IDEA_TEXT_LENGTH,
  type CrazyIdea,
  type CrazyIdeaStatus,
} from "@retroboard/domain";
import type { CrazyIdeasClientMessage } from "@retroboard/protocol";
import { useCrazyIdeas } from "@/lib/crazy-ideas";
import { useOptionalName } from "@/lib/me";

const STATUS_LABELS: Record<CrazyIdeaStatus, string> = {
  proposed: "Proposed",
  "in work": "In work",
  done: "Done",
  abandoned: "Abandoned",
};

type Run = (message: CrazyIdeasClientMessage) => Promise<boolean>;

const TEXT_FIELDS = [
  ["ideaText", "Idea", "crazy-text"],
  ["outcome", "Outcome", "crazy-outcome"],
  ["notes", "Notes", "crazy-notes"],
] as const;
type TextField = (typeof TEXT_FIELDS)[number][0];
/** Only fields the user typed into; `original` is the value they started from. */
type Edits = Partial<Record<TextField, { value: string; original: string }>>;

/** `showList={false}` leaves only the heading and the form for a new idea. */
export function CrazyIdeas({ showList = true }: { showList?: boolean }) {
  const { ideas, status, error, clearError, send } = useCrazyIdeas();
  const { name } = useOptionalName();
  const [newIdea, setNewIdea] = useState("");
  const [creating, setCreating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const run = useCallback<Run>(
    async (message) => {
      try {
        await send(message);
        return true;
      } catch (cause) {
        setLocalError(cause instanceof Error ? cause.message : "Could not save your change");
        return false;
      }
    },
    [send],
  );

  const shownError = localError ?? error;
  useEffect(() => {
    if (!shownError) return;
    const timer = setTimeout(() => {
      setLocalError(null);
      clearError();
    }, 5000);
    return () => clearTimeout(timer);
  }, [shownError, clearError]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!newIdea.trim() || !allowed || !name?.trim() || creating) return;
    setCreating(true);
    const saved = await run({ type: "create", ideaText: newIdea });
    if (saved) setNewIdea("");
    setCreating(false);
  };

  // The server sends the list already ordered.
  const active = (ideas ?? []).filter((idea) => !idea.deletedAt);
  const archived = (ideas ?? []).filter((idea) => idea.deletedAt);
  const connectionOpen = status === "open";
  const allowed = hasOnlyAllowedCharacters(newIdea);

  return (
    <section className="crazy-ideas" aria-labelledby="crazy-ideas-title">
      <div className="crazy-head">
        <div>
          <h2 id="crazy-ideas-title">Crazy idea of the month</h2>
          <p className="muted small">
            One list shared by everyone. Select any ideas to carry into the next retro.
          </p>
        </div>
        <span className="crazy-connection" role="status">
          {ideas === null ? "Loading…" : connectionOpen ? "Live and shared" : "Reconnecting…"}
        </span>
      </div>

      <form className="crazy-form" onSubmit={submit}>
        <label htmlFor="new-crazy-idea">Add a crazy idea</label>
        <textarea
          id="new-crazy-idea"
          value={newIdea}
          maxLength={MAX_CRAZY_IDEA_TEXT_LENGTH}
          placeholder="What should we try?"
          onChange={(event) => setNewIdea(event.target.value)}
        />
        {!allowed && (
          <p className="error" role="alert">
            {CRAZY_IDEA_CHARSET_HINT}
          </p>
        )}
        <div className="row end">
          <button
            type="submit"
            className="primary"
            disabled={!connectionOpen || !name?.trim() || creating || !newIdea.trim() || !allowed}
          >
            {creating ? "Adding…" : "Add idea"}
          </button>
        </div>
        {!name?.trim() && <p className="small muted">Set your display name to add an idea.</p>}
      </form>

      {shownError && (
        <p
          className="error"
          role="alert"
          onClick={() => {
            setLocalError(null);
            clearError();
          }}
        >
          {shownError}
        </p>
      )}

      {/* Hidden rather than removed, so unsaved edits survive switching views. */}
      <div className="crazy-lists" hidden={!showList}>
        {ideas === null ? (
          <p className="muted">Loading crazy ideas…</p>
        ) : active.length === 0 ? (
          <p className="muted crazy-empty">No crazy ideas yet. Add the first one above.</p>
        ) : (
          <ul className="crazy-list">
            {active.map((idea) => (
              <CrazyIdeaCard
                key={idea.id}
                idea={idea}
                run={run}
                connectionOpen={connectionOpen}
                archived={false}
              />
            ))}
          </ul>
        )}

        {archived.length > 0 && (
          <details className="crazy-archived">
            <summary>Archived ideas ({archived.length})</summary>
            <ul className="crazy-list">
              {archived.map((idea) => (
                <CrazyIdeaCard
                  key={idea.id}
                  idea={idea}
                  run={run}
                  connectionOpen={connectionOpen}
                  archived
                />
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

interface CardProps {
  idea: CrazyIdea;
  run: Run;
  connectionOpen: boolean;
  archived: boolean;
}

function CrazyIdeaCard({ idea, run, connectionOpen, archived }: CardProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [edits, setEdits] = useState<Edits>({});
  const selected = idea.selection !== null;

  const act = async (message: CrazyIdeasClientMessage, after?: () => void) => {
    setSaving(true);
    const saved = await run(message);
    if (saved) after?.();
    setSaving(false);
  };

  const valueOf = (field: TextField) => edits[field]?.value ?? idea[field];
  const edit = (field: TextField, value: string) =>
    setEdits({ ...edits, [field]: { value, original: edits[field]?.original ?? idea[field] } });
  const conflictsWith = (field: TextField) => {
    const own = edits[field];
    return !!own && idea[field] !== own.original && idea[field] !== own.value;
  };
  const allowed = TEXT_FIELDS.every(([field]) => hasOnlyAllowedCharacters(valueOf(field)));

  const startEditing = () => {
    setEdits({});
    setEditing(true);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const changed = TEXT_FIELDS.flatMap(([field]) => {
      const own = edits[field];
      return own && own.value !== own.original ? [{ field, ...own }] : [];
    });
    if (!changed.length) return setEditing(false);
    await act(
      {
        type: "update",
        id: idea.id,
        ...Object.fromEntries(changed.map((c) => [c.field, c.value])),
        base: Object.fromEntries(changed.map((c) => [c.field, crazyIdeaHash(c.original)])),
      },
      () => setEditing(false),
    );
  };

  return (
    <li
      className={`crazy-card${selected ? " selected" : ""}${archived ? " archived" : ""}${idea.status === "done" ? " done" : ""}`}
    >
      <div className="crazy-card-head">
        <div className="crazy-meta">
          {selected && <span className="crazy-badge">Selected</span>}
          <span>
            {idea.author} · {idea.submittedAt.slice(0, 10)}
          </span>
        </div>
        <button
          type="button"
          className="link"
          onClick={editing ? () => setEditing(false) : startEditing}
        >
          {editing ? "Cancel" : "Edit"}
        </button>
      </div>

      {editing ? (
        <form className="crazy-edit" onSubmit={save}>
          {TEXT_FIELDS.map(([field, label, prefix]) => (
            <Fragment key={field}>
              <label htmlFor={`${prefix}-${idea.id}`}>{label}</label>
              <textarea
                id={`${prefix}-${idea.id}`}
                value={valueOf(field)}
                maxLength={MAX_CRAZY_IDEA_TEXT_LENGTH}
                onChange={(event) => edit(field, event.target.value)}
              />
              {conflictsWith(field) && (
                <div className="error" role="alert">
                  <p>
                    Changed by someone else while you were editing. Current {label.toLowerCase()}:{" "}
                    {idea[field] || "(empty)"}
                  </p>
                  <div className="row wrap">
                    <button
                      type="button"
                      onClick={() =>
                        setEdits({
                          ...edits,
                          [field]: { value: valueOf(field), original: idea[field] },
                        })
                      }
                    >
                      Keep mine
                    </button>
                    <button
                      type="button"
                      onClick={() => setEdits({ ...edits, [field]: undefined })}
                    >
                      Use theirs
                    </button>
                  </div>
                </div>
              )}
            </Fragment>
          ))}
          {!allowed && (
            <p className="error" role="alert">
              {CRAZY_IDEA_CHARSET_HINT}
            </p>
          )}
          <div className="row end">
            <button
              type="submit"
              className="primary"
              disabled={!connectionOpen || saving || !valueOf("ideaText").trim() || !allowed}
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="crazy-text">{idea.ideaText}</p>
          {(idea.outcome || idea.notes) && (
            <div className="crazy-outcome">
              {idea.outcome && (
                <p>
                  <strong>Outcome:</strong> {idea.outcome}
                </p>
              )}
              {idea.notes && (
                <p>
                  <strong>Notes:</strong> {idea.notes}
                </p>
              )}
            </div>
          )}
        </>
      )}

      <div className="crazy-actions">
        <label className="crazy-status-label" htmlFor={`crazy-status-${idea.id}`}>
          Status
          <select
            id={`crazy-status-${idea.id}`}
            value={idea.status}
            disabled={!connectionOpen || saving}
            onChange={(event) =>
              void act({
                type: "update",
                id: idea.id,
                status: event.target.value as CrazyIdeaStatus,
                base: { status: crazyIdeaHash(idea.status) },
              })
            }
          >
            {CRAZY_IDEA_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <div className="row wrap">
          <button
            type="button"
            className={selected ? "" : "primary"}
            disabled={!connectionOpen || saving || !canSelectCrazyIdea(idea)}
            title={canSelectCrazyIdea(idea) ? undefined : "Reopen this idea before selecting it"}
            onClick={() => void act({ type: selected ? "deselect" : "select", id: idea.id })}
          >
            {selected
              ? "Deselect"
              : isTerminalStatus(idea.status)
                ? "Reopen to select"
                : "Select for next retro"}
          </button>
          <button
            type="button"
            disabled={!connectionOpen || saving}
            onClick={() => void act({ type: archived ? "restore" : "archive", id: idea.id })}
          >
            {archived ? "Restore" : "Archive"}
          </button>
        </div>
      </div>
    </li>
  );
}
