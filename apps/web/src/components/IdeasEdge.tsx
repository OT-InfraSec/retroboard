"use client";
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** Where the upper edge of the crazy ideas sits, as % of the window height (SPEC §13). */
const STORAGE_KEY = "retroboard.crazyIdeasTop";
const MIN = 20;
const MAX = 90;
const KEY_STEP = 2;

const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v));

function load(): number | null {
  try {
    const value = Number.parseFloat(localStorage.getItem(STORAGE_KEY) ?? "");
    return Number.isFinite(value) ? clamp(value) : null;
  } catch {
    return null; // storage blocked: keep the default layout
  }
}

function store(value: number | null) {
  try {
    if (value === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, String(value));
  } catch {
    // storage blocked: the position lasts until reload
  }
}

/** Page position of the board area's top, and the space between it and the edge below it. */
function measure(body: HTMLElement) {
  const ideas = body.parentElement!.querySelector<HTMLElement>(".crazy-ideas")!;
  return {
    top: body.getBoundingClientRect().top + window.scrollY,
    gap: Number.parseFloat(getComputedStyle(ideas).marginTop),
  };
}

/** The edge position the cards alone would give, i.e. the highest the edge can go. */
function contentEdge(body: HTMLElement): number {
  const { flex, minHeight } = body.style;
  body.style.flex = "none";
  body.style.minHeight = "";
  const { top, gap } = measure(body);
  const edge = top + body.offsetHeight + gap;
  Object.assign(body.style, { flex, minHeight });
  return (edge / window.innerHeight) * 100;
}

/**
 * Drag handle on the line above the crazy ideas. It sizes the board area in `body`, so cards that
 * need more room still push the ideas further down.
 */
export function IdeasEdge({ body }: { body: RefObject<HTMLDivElement | null> }) {
  const [top, setTop] = useState<number | null>(null);
  const [, setResizes] = useState(0);

  useEffect(() => {
    setTop(load());
    const onResize = () => setResizes((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // No dependencies: the header and banners above the board area change its position.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || top === null) return;
    const m = measure(el);
    el.style.flex = "none";
    el.style.minHeight = `${Math.max(0, (top / 100) * window.innerHeight - m.top - m.gap)}px`;
  });

  // Back to the default layout when the handle goes away (crazy ideas view) or is reset.
  useLayoutEffect(() => {
    const el = body.current;
    return () => {
      if (el) Object.assign(el.style, { flex: "", minHeight: "" });
    };
  }, [body, top === null]);

  const currentEdge = () => {
    const el = body.current!;
    const { gap } = measure(el);
    return el.getBoundingClientRect().bottom + window.scrollY + gap;
  };

  /** Saves only a position that can be seen: never above the cards. */
  const moveTo = (percent: number) => {
    const floor = contentEdge(body.current!);
    if (floor > MAX) return;
    const next = Math.round(clamp(Math.max(percent, floor)) * 10) / 10;
    setTop(next);
    store(next);
  };

  const reset = () => {
    setTop(null);
    store(null);
  };

  return (
    <div
      className="ideas-edge"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Position of the crazy ideas"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={Math.round(top ?? MAX)}
      aria-valuetext={top === null ? "Default position" : `${Math.round(top)}% of the window`}
      tabIndex={0}
      title="Drag to move the crazy ideas. Double-click to reset."
      onDoubleClick={reset}
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace") return reset();
        const step = e.key === "ArrowUp" ? -KEY_STEP : e.key === "ArrowDown" ? KEY_STEP : 0;
        if (!step) return;
        e.preventDefault();
        moveTo((currentEdge() / window.innerHeight) * 100 + step);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const handle = e.currentTarget;
        const start = e.clientY + window.scrollY;
        const grab = start - currentEdge();
        const move = (ev: PointerEvent) => {
          const y = ev.clientY + window.scrollY;
          // A click or double-click must not save a position.
          if (Math.abs(y - start) < 3) return;
          moveTo(((y - grab) / window.innerHeight) * 100);
        };
        const stop = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("lostpointercapture", stop);
        };
        handle.setPointerCapture(e.pointerId);
        handle.addEventListener("pointermove", move);
        handle.addEventListener("lostpointercapture", stop);
      }}
    />
  );
}
