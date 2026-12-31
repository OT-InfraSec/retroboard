"use client";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  allQuarters,
  countOutsidePlan,
  countOwnedKeyResults,
  isQuarter,
  quarterLabel,
  sortPeople,
  validateObjective,
  validatePerson,
  validatePlanStart,
  type Objective,
  type Person,
  type TrafficLight,
} from "@retroboard/okr-domain";
import { useOptionalName } from "@/lib/me";
import { num, TRAFFIC_LABEL } from "./format";
import { useOkr } from "./store";
import { RequestError } from "@/lib/request-socket";
import { ConfirmDialog, OkrDialog, TrafficDot } from "./ui";

const optTag = <span className="opt"> (optional)</span>;

/** Turns a failed request into the text shown in the dialog. */
const message = (e: unknown): string =>
  e instanceof RequestError ? e.message : "Saving failed. Please try again.";

/* ------------------------------ Person ------------------------------ */

export function PersonDialog(props: {
  person?: Person;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const { send } = useOkr();
  const [name, setName] = useState(props.person?.name ?? "");
  const [role, setRole] = useState(props.person?.role ?? "");
  return (
    <OkrDialog
      title={props.person ? "Edit person" : "Add person"}
      onClose={props.onClose}
      leftActions={
        props.person && props.onDelete ? (
          <button type="button" className="btn ghost danger left" onClick={props.onDelete}>
            Delete person
          </button>
        ) : undefined
      }
      onSubmit={async () => {
        const v = validatePerson({ name, role });
        if (!v.ok) return v.error;
        try {
          await send({ type: "savePerson", id: props.person?.id, ...v.value });
        } catch (e) {
          return message(e);
        }
      }}
    >
      <label htmlFor="f-name">Name</label>
      <input
        id="f-name"
        required
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <label htmlFor="f-role">Role{optTag}</label>
      <input
        id="f-role"
        maxLength={80}
        value={role}
        placeholder="e.g. engineering, sales, finance"
        onChange={(e) => setRole(e.target.value)}
      />
    </OkrDialog>
  );
}

export function DeletePersonDialog(props: {
  person: Person;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { snapshot, send } = useOkr();
  const n = countOwnedKeyResults(snapshot!.objectives, props.person.id);
  return (
    <ConfirmDialog
      message={`Remove ${props.person.name} from the team?${
        n
          ? ` ${n} key ${n === 1 ? "result" : "results"} will lose their owner and show as “No owner”.`
          : ""
      }`}
      label="Delete person"
      onClose={props.onClose}
      onConfirm={async () => {
        try {
          await send({ type: "deletePerson", id: props.person.id });
        } catch (e) {
          return message(e);
        }
        props.onDeleted();
      }}
    />
  );
}

/* ------------------------------ Objective ------------------------------ */

interface KrRow {
  key: string;
  id?: string;
  title: string;
  ownerId: string;
  due: string;
  start: string;
  target: string;
  unit: string;
  interim: { key: string; quarter: string; value: string }[];
}

let rowCounter = 0;
const rowKey = () => `r${++rowCounter}`;

export function ObjectiveDialog(props: {
  objective?: Objective;
  presetOwner?: string;
  onClose: () => void;
}) {
  const { snapshot, send, period } = useOkr();
  const { planStart, objectives } = snapshot!;
  const people = sortPeople(snapshot!.people);
  const quarters = allQuarters(planStart, objectives);
  const defaultDue = isQuarter(period) ? period : planStart;
  const o = props.objective;
  // The version the editor saw when opened; the server rejects the save if it has moved on.
  const [openedVersion] = useState(o?.version);

  const blank = (): KrRow => ({
    key: rowKey(),
    title: "",
    ownerId: props.presetOwner ?? "",
    due: defaultDue,
    start: "0",
    target: "",
    unit: "",
    interim: [],
  });
  const [code, setCode] = useState(o?.code ?? "");
  const [title, setTitle] = useState(o?.title ?? "");
  const [area, setArea] = useState(o?.area ?? "");
  const [rows, setRows] = useState<KrRow[]>(
    o
      ? o.keyResults.map((k) => ({
          key: rowKey(),
          id: k.id,
          title: k.title,
          ownerId: k.ownerId ?? "",
          due: k.due,
          start: String(k.start),
          target: String(k.target),
          unit: k.unit,
          interim: k.interimTargets.map((z) => ({
            key: rowKey(),
            quarter: z.quarter,
            value: String(z.value),
          })),
        }))
      : [blank()],
  );
  const [rowError, setRowError] = useState("");

  const patch = (key: string, p: Partial<KrRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  return (
    <OkrDialog
      title={o ? "Edit objective" : "Add objective"}
      onClose={props.onClose}
      onSubmit={async () => {
        const keyResults = rows.map((r) => ({
          id: r.id,
          title: r.title,
          ownerId: r.ownerId || null,
          due: r.due,
          start: r.start.trim() === "" ? 0 : parseFloat(r.start),
          target: r.target.trim() === "" ? Number.NaN : parseFloat(r.target),
          unit: r.unit,
          interimTargets: r.interim.map((z) => ({
            quarter: z.quarter,
            value: parseFloat(z.value),
          })),
        }));
        const v = validateObjective({ code, title, area, keyResults });
        if (!v.ok) return v.error;
        try {
          await send({ type: "saveObjective", id: o?.id, version: openedVersion, ...v.value });
        } catch (e) {
          return message(e);
        }
      }}
    >
      <div className="two">
        <div>
          <label htmlFor="f-code">
            Code <span className="opt">(opt.)</span>
          </label>
          <input
            id="f-code"
            maxLength={8}
            value={code}
            placeholder="O7"
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="f-title">Objective</label>
          <input
            id="f-title"
            required
            maxLength={200}
            value={title}
            placeholder="What do we want to achieve?"
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
      </div>
      <label htmlFor="f-area">Area{optTag}</label>
      <input
        id="f-area"
        maxLength={60}
        value={area}
        placeholder="e.g. market research"
        onChange={(e) => setArea(e.target.value)}
      />
      <fieldset>
        <legend>Key Results</legend>
        <div>
          {rows.map((r) => (
            <div className="kr-row" key={r.key}>
              <input
                aria-label="Key Result"
                placeholder="Measurable outcome"
                maxLength={200}
                value={r.title}
                onChange={(e) => patch(r.key, { title: e.target.value })}
              />
              <button
                type="button"
                className="icon"
                aria-label="Remove key result"
                onClick={() => {
                  if (rows.length > 1) setRows((rs) => rs.filter((x) => x.key !== r.key));
                  else setRowError("An objective needs at least one key result.");
                }}
              >
                ×
              </button>
              <div className="mini" aria-hidden="true">
                <span>Owner</span>
                <span>Due</span>
                <span>Start</span>
                <span>Target</span>
                <span>Unit</span>
              </div>
              <select
                aria-label="Owner"
                value={r.ownerId}
                onChange={(e) => patch(r.key, { ownerId: e.target.value })}
              >
                <option value="">No owner</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Due"
                value={r.due}
                onChange={(e) => patch(r.key, { due: e.target.value })}
              >
                {(quarters.includes(r.due) ? quarters : [...quarters, r.due]).map((q) => (
                  <option key={q} value={q}>
                    due {quarterLabel(q)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="any"
                aria-label="Start value"
                placeholder="Start"
                value={r.start}
                onChange={(e) => patch(r.key, { start: e.target.value })}
              />
              <input
                type="number"
                step="any"
                aria-label="Target value"
                placeholder="Target"
                value={r.target}
                onChange={(e) => patch(r.key, { target: e.target.value })}
              />
              <input
                aria-label="Unit"
                placeholder="Unit"
                maxLength={30}
                value={r.unit}
                onChange={(e) => patch(r.key, { unit: e.target.value })}
              />
              <div className="interim">
                {r.interim.map((z) => (
                  <div className="interim-row" key={z.key}>
                    <select
                      aria-label="Interim target quarter"
                      value={z.quarter}
                      onChange={(e) =>
                        patch(r.key, {
                          interim: r.interim.map((x) =>
                            x.key === z.key ? { ...x, quarter: e.target.value } : x,
                          ),
                        })
                      }
                    >
                      {quarters.map((q) => (
                        <option key={q} value={q}>
                          Interim target {quarterLabel(q)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="any"
                      aria-label="Interim target value"
                      placeholder="Value"
                      value={z.value}
                      onChange={(e) =>
                        patch(r.key, {
                          interim: r.interim.map((x) =>
                            x.key === z.key ? { ...x, value: e.target.value } : x,
                          ),
                        })
                      }
                    />
                    <button
                      type="button"
                      className="icon"
                      aria-label="Remove interim target"
                      onClick={() =>
                        patch(r.key, { interim: r.interim.filter((x) => x.key !== z.key) })
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
                <div>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => {
                      const used = new Set(r.interim.map((z) => z.quarter));
                      const quarter = quarters.find((q) => !used.has(q)) ?? r.due;
                      patch(r.key, {
                        interim: [...r.interim, { key: rowKey(), quarter, value: "" }],
                      });
                    }}
                  >
                    Add interim target
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            setRowError("");
            setRows((rs) => [...rs, blank()]);
          }}
        >
          Add key result
        </button>
        {rowError && (
          <p className="form-err" role="alert">
            {rowError}
          </p>
        )}
      </fieldset>
    </OkrDialog>
  );
}

/* ------------------------------ Check-in ------------------------------ */

export function CheckInDialog(props: { objective: Objective; onClose: () => void }) {
  const o = props.objective;
  const { snapshot, send, whenOpen } = useOkr();
  const { name: sessionName, setName: saveName } = useOptionalName();
  const people = new Map(snapshot!.people.map((p) => [p.id, p]));
  const [values, setValues] = useState(() =>
    Object.fromEntries(o.keyResults.map((k) => [k.id, String(k.current)])),
  );
  const [light, setLight] = useState<TrafficLight>(o.trafficLight);
  const [comment, setComment] = useState("");
  const [name, setName] = useState("");

  return (
    <OkrDialog
      title="Check-in"
      sub={`${o.code ? `${o.code}: ` : ""}${o.title}`}
      onClose={props.onClose}
      onSubmit={async () => {
        const list: { keyResultId: string; value: number }[] = [];
        for (const k of o.keyResults) {
          const v = parseFloat(values[k.id] ?? "");
          if (!Number.isNaN(v)) list.push({ keyResultId: k.id, value: v });
        }
        let author = sessionName;
        if (!author) {
          if (!name.trim()) return "Please enter your name.";
          try {
            author = await saveName(name.trim());
            await whenOpen(author);
          } catch {
            return "Could not save your name. Please try again.";
          }
        }
        try {
          await send({
            type: "postCheckIn",
            objectiveId: o.id,
            values: list,
            trafficLight: light,
            comment,
          });
        } catch (e) {
          return message(e);
        }
      }}
    >
      {o.keyResults.map((k) => {
        const owner = k.ownerId ? people.get(k.ownerId)?.name : undefined;
        return (
          <div className="ck-kr" key={k.id}>
            <label htmlFor={`v-${k.id}`}>
              {k.title}
              <small>
                {owner ?? "No owner"}, due {quarterLabel(k.due)}, target {num(k.target)}
                {k.unit ? ` ${k.unit}` : ""}
              </small>
            </label>
            <input
              id={`v-${k.id}`}
              type="number"
              step="any"
              value={values[k.id] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [k.id]: e.target.value }))}
            />
          </div>
        );
      })}
      <fieldset>
        <legend>How is the objective doing?</legend>
        <div className="tl-opts">
          {(["green", "yellow", "red"] as const).map((t) => (
            <label key={t}>
              <input
                type="radio"
                name="traffic-light"
                value={t}
                checked={light === t}
                onChange={() => setLight(t)}
              />
              <TrafficDot light={t} />
              {TRAFFIC_LABEL[t]}
            </label>
          ))}
        </div>
      </fieldset>
      <label htmlFor="f-comment">Comment{optTag}</label>
      <textarea
        id="f-comment"
        rows={3}
        maxLength={500}
        placeholder="What moved? Where are we stuck?"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      {!sessionName && (
        <>
          <label htmlFor="f-author">Your name</label>
          <input
            id="f-author"
            required
            maxLength={50}
            value={name}
            placeholder="Shown with this check-in"
            onChange={(e) => setName(e.target.value)}
          />
        </>
      )}
    </OkrDialog>
  );
}

/* ------------------------------ Plan start ------------------------------ */

export function PlanStartDialog(props: { onClose: () => void }) {
  const { snapshot, send } = useOkr();
  const [cy, cq] = snapshot!.planStart.split("-") as [string, string];
  const [q, setQ] = useState(cq);
  const [year, setYear] = useState(cy);
  const candidate = `${parseInt(year, 10)}-${q}`;
  const valid = validatePlanStart(candidate).ok;
  const outside = valid ? countOutsidePlan(snapshot!.objectives, candidate) : 0;
  return (
    <OkrDialog
      title="Planning start"
      sub="The first quarter of the roadmap. Year 1 covers the four quarters from here; years 2 and 3 follow automatically."
      onClose={props.onClose}
      onSubmit={async () => {
        const v = validatePlanStart(candidate);
        if (!v.ok) return v.error;
        try {
          await send({ type: "setPlanStart", planStart: v.value });
        } catch (e) {
          return message(e);
        }
      }}
    >
      <div className="three">
        <div>
          <label htmlFor="f-sq">Quarter</label>
          <select id="f-sq" value={q} onChange={(e) => setQ(e.target.value)}>
            {["Q1", "Q2", "Q3", "Q4"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-sj">Year</label>
          <input
            id="f-sj"
            type="number"
            min={2020}
            max={2100}
            required
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
        </div>
      </div>
      <p className="dlg-sub" role="status">
        {outside > 0
          ? `${outside} key ${outside === 1 ? "result falls" : "results fall"} outside the 12 planned quarters from ${quarterLabel(candidate)}. They are kept, but shown as outside the plan.`
          : ""}
      </p>
    </OkrDialog>
  );
}

/* ------------------------------ Objective actions ------------------------------ */

type DialogState =
  { kind: "add"; presetOwner?: string } | { kind: "edit" | "checkin" | "delete"; id: string };

/** Shared by the Overview and Person pages: opens the objective dialogs and renders them. */
export function useObjectiveDialogs(): {
  node: ReactNode;
  add: (presetOwner?: string) => void;
  edit: (id: string) => void;
  checkIn: (id: string) => void;
  remove: (id: string) => void;
} {
  const { snapshot, send, toast, href } = useOkr();
  const router = useRouter();
  const [state, setState] = useState<DialogState | null>(null);
  const close = () => setState(null);
  const find = (id: string) => snapshot?.objectives.find((x) => x.id === id);

  let node: ReactNode = null;
  if (state?.kind === "add")
    node = <ObjectiveDialog presetOwner={state.presetOwner} onClose={close} />;
  else if (state) {
    const o = find(state.id);
    if (o && state.kind === "edit")
      node = <ObjectiveDialog key={o.id} objective={o} onClose={close} />;
    else if (o && state.kind === "checkin") node = <CheckInDialog objective={o} onClose={close} />;
    else if (o && state.kind === "delete")
      node = (
        <ConfirmDialog
          message={`Delete objective “${o.code ? `${o.code}: ` : ""}${o.title}” with all key results and check-ins? This cannot be undone.`}
          label="Delete objective"
          onClose={close}
          onConfirm={async () => {
            try {
              await send({ type: "deleteObjective", id: o.id });
            } catch (e) {
              return message(e);
            }
          }}
        />
      );
  }

  return {
    node,
    add: (presetOwner) => {
      if (!snapshot?.people.length) {
        router.push(href("/okr/team"));
        toast("Set up the team first.");
      } else setState({ kind: "add", presetOwner });
    },
    edit: (id) => setState({ kind: "edit", id }),
    checkIn: (id) => setState({ kind: "checkin", id }),
    remove: (id) => setState({ kind: "delete", id }),
  };
}
