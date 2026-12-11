"use client";
import Link from "next/link";
import { useEffect } from "react";
import {
  krState,
  krsInPeriod,
  mean,
  objectiveProgress,
  sortObjectives,
} from "@retroboard/okr-domain";
import { nKR, pctText, TRAFFIC_LABEL } from "./format";
import { ObjectiveCard } from "./ObjectiveCard";
import { useObjectiveDialogs } from "./dialogs";
import { useOkr } from "./store";
import { PeriodSelect, TrafficDot } from "./ui";

export function jumpTo(id: string) {
  const el = document.getElementById(`obj-${id}`);
  if (!el) return false;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1400);
  return true;
}

export function Overview() {
  const { snapshot, period, periodOptions, href, setPeriod } = useOkr();
  const dialogs = useObjectiveDialogs();
  const { planStart, people } = snapshot!;
  // Deep links (`/okr?period=all#obj-<id>`, used by the roadmap) scroll to the objective.
  useEffect(() => {
    const m = /^#obj-(.+)$/.exec(window.location.hash);
    if (m) setTimeout(() => jumpTo(m[1]!), 80);
  }, []);
  const peopleById = new Map(people.map((p) => [p.id, p]));
  const all = sortObjectives(snapshot!.objectives);
  const periodLabel = periodOptions.find((o) => o.value === period)?.label ?? period;

  const tools = (
    <div className="toolbar">
      <PeriodSelect />
      <div className="tb-actions">
        <button className="btn" onClick={() => dialogs.add()}>
          Add objective
        </button>
      </div>
    </div>
  );

  if (!all.length)
    return (
      <>
        {tools}
        <section className="empty-state">
          <h2>No objectives yet</h2>
          <p>
            Add your objectives with their key results. Each key result gets an owner and a due
            quarter.
          </p>
          {people.length ? (
            <button className="btn" onClick={() => dialogs.add()}>
              Add first objective
            </button>
          ) : (
            <Link className="btn" href={href("/okr/team")}>
              Set up the team first
            </Link>
          )}
        </section>
        {dialogs.node}
      </>
    );

  const objs = all.filter((o) => krsInPeriod(o, period, planStart).length);
  if (!objs.length)
    return (
      <>
        {tools}
        <section className="empty-state">
          <h2>Nothing due in this period</h2>
          <p>No key result is due in “{periodLabel}”. Choose another period or “Entire plan”.</p>
        </section>
        {dialogs.node}
      </>
    );

  const allKrs = objs.flatMap((o) => krsInPeriod(o, period, planStart));
  const count = (s: ReturnType<typeof krState>) => allKrs.filter((k) => krState(k) === s).length;
  const done = count("done");
  const open = count("notStarted");
  const work = allKrs.length - done - open;
  const total = mean(objs.map((o) => objectiveProgress(o, period, planStart) ?? 0));
  const w = (n: number) => `${((n / allKrs.length) * 100).toFixed(2)}%`;

  const jump = (id: string) => {
    if (jumpTo(id)) return;
    // The card is filtered out by the Period: show the entire plan first.
    setPeriod("all");
    setTimeout(() => jumpTo(id), 80);
  };

  return (
    <>
      {tools}
      <section className="chart" aria-label="Progress per objective">
        <div className="chart-top">
          <div className="total">
            <b>{pctText(total)}</b>
            <span>Average of all objectives, {periodLabel}</span>
          </div>
          <div className="krmix">
            <div
              className="krmix-bar"
              role="img"
              aria-label={`${done} achieved, ${work} in progress, ${open} not started`}
            >
              <span className="k-done" style={{ width: w(done) }} />
              <span className="k-work" style={{ width: w(work) }} />
              <span className="k-open" style={{ width: w(open) }} />
            </div>
            <div className="krmix-leg">
              <span>
                <span className="tl-dot k-done" />
                {done} achieved
              </span>
              <span>
                <span className="tl-dot k-work" />
                {work} in progress
              </span>
              <span>
                <span className="tl-dot k-open" />
                {open} not started
              </span>
              <span>of {allKrs.length} Key Results</span>
            </div>
          </div>
        </div>
        <div className="axis">
          <span />
          <div>
            <span>0</span>
            <span>25</span>
            <span>50</span>
            <span>75</span>
            <span>100%</span>
          </div>
          <span />
        </div>
        <div className="orows">
          {objs.map((o) => {
            const pp = objectiveProgress(o, period, planStart);
            const n = krsInPeriod(o, period, planStart).length;
            return (
              <button
                key={o.id}
                className="orow"
                onClick={() => jump(o.id)}
                aria-label={`${o.code ? `${o.code} ` : ""}${o.title}: ${pctText(pp)}, ${TRAFFIC_LABEL[o.trafficLight]}`}
              >
                <span className="orow-l">
                  <span className="onr">{o.code || "·"}</span>
                  <span className="otx">
                    <strong>{o.area || o.title}</strong>
                    <small>
                      {nKR(n)}, {TRAFFIC_LABEL[o.trafficLight]}
                    </small>
                  </span>
                </span>
                <span className="otrack">
                  <span
                    className={`tl-${o.trafficLight}`}
                    style={{ width: `${((pp ?? 0) * 100).toFixed(1)}%` }}
                  />
                </span>
                <span className="opct">{pctText(pp)}</span>
              </button>
            );
          })}
        </div>
        <p className="legend">
          Bar colour shows the status from the last check-in:{" "}
          {(["green", "yellow", "red"] as const).map((t) => (
            <span key={t}>
              <TrafficDot light={t} />
              {TRAFFIC_LABEL[t]}
            </span>
          ))}
          . Click to jump to the objective.
        </p>
      </section>
      <div className="objs">
        {objs.map((o) => (
          <ObjectiveCard
            key={o.id}
            objective={o}
            planStart={planStart}
            period={period}
            people={peopleById}
            onCheckIn={() => dialogs.checkIn(o.id)}
            onEdit={() => dialogs.edit(o.id)}
            onDelete={() => dialogs.remove(o.id)}
          />
        ))}
      </div>
      {dialogs.node}
    </>
  );
}
