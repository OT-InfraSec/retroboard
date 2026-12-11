"use client";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  columnOfQuarter,
  isReached,
  krProgress,
  objectiveProgress,
  quarterIndex,
  quarterLabel,
  rangeLabel,
  roadmapColumns,
  sortObjectives,
  type KeyResult,
} from "@retroboard/okr-domain";
import { PlanStartDialog } from "./dialogs";
import { num, pctText } from "./format";
import { useOkr } from "./store";

export function Roadmap() {
  const { snapshot, currentQuarter } = useOkr();
  const router = useRouter();
  const [planDialog, setPlanDialog] = useState(false);
  const { planStart } = snapshot!;
  const st = quarterIndex(planStart);
  const cols = roadmapColumns(planStart);
  const nowCol = columnOfQuarter(currentQuarter, planStart);
  const objs = sortObjectives(snapshot!.objectives);
  const nRows = 2 + objs.length;

  const cells: ReactNode[] = [];
  cols.forEach((c) =>
    cells.push(
      <div
        key={`bg-${c.key}`}
        className={`colbg y${c.year}${c.index === nowCol ? " now" : ""}`}
        style={{ gridColumn: c.index + 2 }}
      />,
    ),
  );
  cells.push(<div key="rl1" className="rl" style={{ gridRow: 1, gridColumn: 1 }} />);
  (
    [
      [1, "2 / span 4", "by quarter"],
      [2, "6 / span 2", "by half-year"],
      [3, "8", "rough"],
    ] as const
  ).forEach(([year, span, text]) =>
    cells.push(
      <div key={`yr${year}`} className={`yr y${year}`} style={{ gridRow: 1, gridColumn: span }}>
        <b>Year {year}</b>
        <small>
          {rangeLabel(st + (year - 1) * 4, st + year * 4 - 1)}, {text}
        </small>
      </div>,
    ),
  );
  cells.push(<div key="rl2" className="rl" style={{ gridRow: 2, gridColumn: 1 }} />);
  cols.forEach((c) =>
    cells.push(
      <div key={`ph-${c.key}`} className="ph" style={{ gridRow: 2, gridColumn: c.index + 2 }}>
        <span>{c.label}</span>
        {c.index === nowCol && <span className="now-tag">current</span>}
      </div>,
    ),
  );

  let outside = 0;
  objs.forEach((o, i) => {
    const row = i + 3;
    const byCol = new Map<number, KeyResult[]>();
    const zCol = new Map<number, { k: KeyResult; quarter: string; value: number }[]>();
    for (const k of o.keyResults) {
      const c = columnOfQuarter(k.due, planStart);
      if (c === null) outside++;
      else byCol.set(c, [...(byCol.get(c) ?? []), k]);
      for (const z of k.interimTargets) {
        const zc = columnOfQuarter(z.quarter, planStart);
        if (zc !== null) zCol.set(zc, [...(zCol.get(zc) ?? []), { k, ...z }]);
      }
    }
    const used = [...new Set([...byCol.keys(), ...zCol.keys()])].sort((a, b) => a - b);
    const pct = objectiveProgress(o, "all", planStart);
    cells.push(
      <div key={`rl-${o.id}`} className="rl" style={{ gridRow: row, gridColumn: 1 }}>
        <span>
          <span className="onr">{o.code}</span> <small>{pctText(pct)}</small>
        </span>
        <strong title={o.title}>{o.area || o.title}</strong>
      </div>,
    );
    if (!used.length) return;
    const a = used[0]!;
    const b = used[used.length - 1]!;
    const inner: ReactNode[] = [];
    for (let c = a; c <= b; c++)
      inner.push(
        <div key={c}>
          {(zCol.get(c) ?? []).map(({ k, quarter, value }) => (
            <span
              key={`${k.id}-${quarter}`}
              className={`zdot${isReached(k, value) ? " ok" : ""}`}
              title={`Interim target ${quarterLabel(quarter)}: ${num(value)}${k.unit ? ` ${k.unit}` : ""} – ${k.title}`}
            />
          ))}
          {(byCol.get(c) ?? []).map((k) => {
            const p = krProgress(k);
            return (
              <span
                key={k.id}
                className={`kdot${p >= 1 ? " done" : p > 0 ? " part" : ""}`}
                title={`${k.title} (${pctText(p)})`}
              />
            );
          })}
        </div>,
      );
    cells.push(
      <button
        key={`span-${o.id}`}
        className="span"
        onClick={() => router.push(`/okr?period=all#obj-${o.id}`)}
        style={{
          gridRow: row,
          gridColumn: `${a + 2} / ${b + 3}`,
          gridTemplateColumns: `repeat(${b - a + 1}, 1fr)`,
        }}
        aria-label={`${o.code ? `${o.code} ` : ""}${o.title}, interim targets and key results from ${cols[a]!.full} to ${cols[b]!.full}`}
      >
        {inner}
      </button>,
    );
  });

  return (
    <>
      <div className="toolbar">
        <div>
          <h2 className="h2">Roadmap {rangeLabel(st, st + 11)}</h2>
          <p className="muted">Year 1 by quarter, year 2 by half-year, year 3 as a whole.</p>
        </div>
        <div className="tb-actions">
          <button className="btn ghost" onClick={() => setPlanDialog(true)}>
            Planning start
          </button>
        </div>
      </div>
      {!objs.length && <p className="hint">No objectives yet.</p>}
      <div className="road-scroll">
        <div className="road" style={{ gridTemplateRows: `repeat(${nRows}, auto)` }}>
          {cells}
        </div>
      </div>
      <p className="road-leg">
        <span>
          Each bar runs from the first interim target or key result to the last key result due for
          an objective.
        </span>
        <span>
          <span className="kdot" />
          KR not started
        </span>
        <span>
          <span className="kdot part" />
          KR in progress
        </span>
        <span>
          <span className="kdot done" />
          KR achieved
        </span>
        <span>
          <span className="zdot" />
          Interim target open
        </span>
        <span>
          <span className="zdot ok" />
          Interim target achieved
        </span>
        {outside > 0 && (
          <span>
            {outside} key {outside === 1 ? "result falls" : "results fall"} outside the planning
            period.
          </span>
        )}
      </p>
      {planDialog && <PlanStartDialog onClose={() => setPlanDialog(false)} />}
    </>
  );
}
