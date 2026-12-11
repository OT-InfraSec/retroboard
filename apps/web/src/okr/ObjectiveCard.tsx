"use client";
import Link from "next/link";
import {
  isReached,
  krProgress,
  krPosition,
  krsInPeriod,
  mean,
  nextInterimTarget,
  quarterLabel,
  type KeyResult,
  type Objective,
  type Person,
} from "@retroboard/okr-domain";
import { dateText, dateTimeText, num, pctText, TRAFFIC_LABEL } from "./format";
import { useOkr } from "./store";
import { TrafficDot, TrafficLabel } from "./ui";

function KeyResultItem({ kr, people }: { kr: KeyResult; people: Map<string, Person> }) {
  const { currentQuarter, href } = useOkr();
  const owner = kr.ownerId ? people.get(kr.ownerId) : undefined;
  const next = nextInterimTarget(kr, currentQuarter);
  const p = krProgress(kr);
  const unit = kr.unit ? ` ${kr.unit}` : "";
  return (
    <li>
      <div className="kr-top">
        <span>{kr.title}</span>
        <span className="kr-val">
          {num(kr.current)} / {num(kr.target)}
          {unit}
        </span>
      </div>
      <div className="kr-sub">
        {owner ? (
          <Link className="who" href={href(`/okr/team/${owner.id}`)}>
            {owner.name}
          </Link>
        ) : (
          <span className="who none">No owner</span>
        )}
        <span>due {quarterLabel(kr.due)}</span>
        {next && (
          <span>
            Interim target {quarterLabel(next.quarter)}: {num(next.value)}
            {next.status === "achieved"
              ? " (achieved)"
              : next.status === "missed"
                ? " (missed)"
                : ""}
          </span>
        )}
      </div>
      <div className="kr-vis">
        <div
          className="bar"
          role="progressbar"
          aria-label={kr.title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(p * 100)}
        >
          <span style={{ width: `${(p * 100).toFixed(1)}%` }} />
          {kr.interimTargets.map((z) => (
            <i
              key={z.quarter}
              className={`tick${isReached(kr, z.value) ? " ok" : ""}`}
              style={{ left: `calc(${(krPosition(kr, z.value) * 100).toFixed(1)}% - 1.5px)` }}
              title={`Interim target ${quarterLabel(z.quarter)}: ${num(z.value)}`}
            />
          ))}
        </div>
      </div>
    </li>
  );
}

export function ObjectiveCard(props: {
  objective: Objective;
  planStart: string;
  period: string;
  people: Map<string, Person>;
  /** Show only this person's key results (Person page). */
  onlyOwner?: string;
  onCheckIn: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const o = props.objective;
  let krs = krsInPeriod(o, props.period, props.planStart);
  if (props.onlyOwner) krs = krs.filter((k) => k.ownerId === props.onlyOwner);
  const hidden = o.keyResults.length - krs.length;
  const last = o.checkIns.at(-1);
  const pp = mean(krs.map(krProgress));
  const hiddenText =
    hidden > 0
      ? `${hidden} more key ${hidden === 1 ? "result" : "results"}${
          props.onlyOwner ? " belong to other people or are" : ""
        } outside the selected period.`
      : "";
  return (
    <article className={`obj obj-${o.trafficLight}`} id={`obj-${o.id}`}>
      <header className="obj-h">
        {o.code ? <span className="onr">{o.code}</span> : <span />}
        <h3>{o.title}</h3>
        <span className="obj-pct">{pctText(pp)}</span>
      </header>
      <p className="obj-meta">
        {o.area && <span>{o.area}</span>}
        <TrafficLabel light={o.trafficLight} />
      </p>
      <ul className="krs">
        {krs.map((k) => (
          <KeyResultItem key={k.id} kr={k} people={props.people} />
        ))}
      </ul>
      {hiddenText && <p className="hidden-note">{hiddenText}</p>}
      {last ? (
        <p className="last">
          Last check-in on {dateText(last.at)}
          {last.comment ? `: ${last.comment}` : "."}
        </p>
      ) : (
        <p className="last muted">No check-in yet.</p>
      )}
      {o.checkIns.length > 1 && (
        <details>
          <summary>All check-ins ({o.checkIns.length})</summary>
          <ol className="hist">
            {o.checkIns
              .slice()
              .reverse()
              .map((c) => (
                <li key={c.id}>
                  <TrafficDot light={c.trafficLight} />
                  <span className="sr-only">{TRAFFIC_LABEL[c.trafficLight]}: </span>
                  <span>
                    {dateTimeText(c.at)} · {c.author}
                    {c.comment ? `: ${c.comment}` : ""}
                  </span>
                </li>
              ))}
          </ol>
        </details>
      )}
      <div className="obj-actions">
        <button className="btn small" onClick={props.onCheckIn}>
          Check-in
        </button>
        <button className="btn ghost small" onClick={props.onEdit}>
          Edit
        </button>
        <button className="btn ghost small danger" onClick={props.onDelete}>
          Delete
        </button>
      </div>
    </article>
  );
}
