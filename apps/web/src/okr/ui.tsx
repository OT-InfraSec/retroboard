"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { TrafficLight } from "@retroboard/okr-domain";
import { TRAFFIC_LABEL } from "./format";
import { useOkr } from "./store";

export function TrafficDot({ light }: { light: TrafficLight }) {
  return <span className={`tl-dot tl-${light}`} aria-hidden="true" />;
}

export function TrafficLabel({ light }: { light: TrafficLight }) {
  return (
    <span className={`tl-label tl-t-${light}`}>
      <TrafficDot light={light} />
      {TRAFFIC_LABEL[light]}
    </span>
  );
}

export function PeriodSelect() {
  const { period, periodOptions, setPeriod } = useOkr();
  return (
    <label className="qsel" htmlFor="psel">
      Period{" "}
      <select id="psel" value={period} onChange={(e) => setPeriod(e.target.value)}>
        {periodOptions.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Modal form dialog. `onSubmit` returns an error message to keep the dialog open, or nothing to
 * close it.
 */
export function OkrDialog(props: {
  title: string;
  sub?: string;
  submitLabel?: string;
  danger?: boolean;
  onClose: () => void;
  onSubmit: () => Promise<string | void> | string | void;
  /** Extra actions on the left of the button row (e.g. a delete button). */
  leftActions?: ReactNode;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const first = d?.querySelector<HTMLElement>(
      "input:not([type=hidden]):not([type=radio]),textarea,select",
    );
    first?.focus();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const err = await props.onSubmit();
      if (err) setError(err);
      else props.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Saving failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
    >
      <form className="okr-form" onSubmit={submit}>
        <h2>{props.title}</h2>
        {props.sub && <p className="dlg-sub">{props.sub}</p>}
        {props.children}
        <p className="form-err" role="alert">
          {error}
        </p>
        <div className="dlg-actions">
          {props.leftActions}
          <button type="button" className="btn ghost" onClick={props.onClose}>
            Cancel
          </button>
          <button className={props.danger ? "btn danger-solid" : "btn"} disabled={busy}>
            {props.submitLabel ?? "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function ConfirmDialog(props: {
  message: string;
  label: string;
  onConfirm: () => Promise<string | void> | string | void;
  onClose: () => void;
}) {
  return (
    <OkrDialog
      title="Really delete?"
      sub={props.message}
      submitLabel={props.label}
      danger
      onClose={props.onClose}
      onSubmit={props.onConfirm}
    />
  );
}
