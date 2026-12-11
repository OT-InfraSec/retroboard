"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  krProgress,
  krsInPeriod,
  mean,
  sortObjectives,
  sortPeople,
  type Person,
} from "@retroboard/okr-domain";
import { DeletePersonDialog, PersonDialog, useObjectiveDialogs } from "./dialogs";
import { nKR, pctText } from "./format";
import { ObjectiveCard } from "./ObjectiveCard";
import { useOkr } from "./store";
import { PeriodSelect } from "./ui";

export function TeamPage() {
  const { snapshot, period, periodOptions, href } = useOkr();
  const [adding, setAdding] = useState(false);
  const { planStart, objectives } = snapshot!;
  const people = sortPeople(snapshot!.people);
  const periodLabel = periodOptions.find((o) => o.value === period)?.label ?? period;
  const addButton = (
    <button className="btn" onClick={() => setAdding(true)}>
      Add person
    </button>
  );
  return (
    <>
      <div className="toolbar">
        <div>
          <h2 className="h2">Team</h2>
          <p className="muted">Key results per person, {periodLabel}.</p>
        </div>
        <div className="tb-actions">
          <PeriodSelect />
          {addButton}
        </div>
      </div>
      {people.length ? (
        <div className="people">
          {people.map((p) => {
            const ks = objectives.flatMap((o) =>
              krsInPeriod(o, period, planStart).filter((k) => k.ownerId === p.id),
            );
            const pp = mean(ks.map(krProgress));
            return (
              <Link className="pcard" key={p.id} href={href(`/okr/team/${p.id}`)}>
                <strong>{p.name}</strong>
                <small>{p.role}</small>
                <div className="bar">
                  <span style={{ width: `${((pp ?? 0) * 100).toFixed(1)}%` }} />
                </div>
                <div className="pnum">
                  <span>{nKR(ks.length)}</span>
                  <span>{pctText(pp)}</span>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <section className="empty-state">
          <h2>No team set up yet</h2>
          <p>Add your team members so you can assign key results.</p>
          <button className="btn" onClick={() => setAdding(true)}>
            Add first person
          </button>
        </section>
      )}
      {adding && <PersonDialog onClose={() => setAdding(false)} />}
    </>
  );
}

export function PersonPage({ personId }: { personId: string }) {
  const { snapshot, period, periodOptions, href } = useOkr();
  const router = useRouter();
  const dialogs = useObjectiveDialogs();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const { planStart, objectives } = snapshot!;
  const person: Person | undefined = snapshot!.people.find((p) => p.id === personId);
  if (!person)
    return (
      <section className="empty-state">
        <h2>Person not found</h2>
        <p>This person was removed or the link is out of date.</p>
        <Link className="btn ghost" href={href("/okr/team")}>
          Back to team
        </Link>
      </section>
    );
  const periodLabel = periodOptions.find((o) => o.value === period)?.label ?? period;
  const peopleById = new Map(snapshot!.people.map((p) => [p.id, p]));
  const mine = sortObjectives(objectives).filter((o) =>
    krsInPeriod(o, period, planStart).some((k) => k.ownerId === personId),
  );
  const ks = mine.flatMap((o) =>
    krsInPeriod(o, period, planStart).filter((k) => k.ownerId === personId),
  );
  const pp = mean(ks.map(krProgress));
  return (
    <>
      <Link className="back" href={href("/okr/team")}>
        Back to team
      </Link>
      <div className="person-head">
        <div>
          <h2 className="h2">{person.name}</h2>
          {person.role && <p className="muted">{person.role}</p>}
        </div>
        <div className="person-pct">
          <span className="big">{pctText(pp)}</span>
          <span className="muted">
            {nKR(ks.length)}, {periodLabel}
          </span>
        </div>
      </div>
      <div className="toolbar">
        <PeriodSelect />
        <div className="tb-actions">
          <button className="btn ghost" onClick={() => setDialog("edit")}>
            Edit person
          </button>
          <button className="btn" onClick={() => dialogs.add(personId)}>
            Add objective
          </button>
        </div>
      </div>
      {mine.length ? (
        <div className="objs">
          {mine.map((o) => (
            <ObjectiveCard
              key={o.id}
              objective={o}
              planStart={planStart}
              period={period}
              people={peopleById}
              onlyOwner={personId}
              onCheckIn={() => dialogs.checkIn(o.id)}
              onEdit={() => dialogs.edit(o.id)}
              onDelete={() => dialogs.remove(o.id)}
            />
          ))}
        </div>
      ) : (
        <section className="empty-state">
          <h2>No key results</h2>
          <p>
            {person.name} has no key results due in “{periodLabel}”.
          </p>
        </section>
      )}
      {dialog === "edit" && (
        <PersonDialog
          person={person}
          onClose={() => setDialog(null)}
          onDelete={() => setDialog("delete")}
        />
      )}
      {dialog === "delete" && (
        <DeletePersonDialog
          person={person}
          onClose={() => setDialog(null)}
          onDeleted={() => router.push(href("/okr/team"))}
        />
      )}
      {dialogs.node}
    </>
  );
}
