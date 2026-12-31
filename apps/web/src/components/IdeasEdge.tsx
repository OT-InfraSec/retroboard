"use client";
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** Where the upper edge of the crazy ideas sits, as % of the window height (SPEC §13). */
const STORAGE_KEY = "retroboard.crazyIdeasTop";
const MIN = 0;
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

/** Gives the board area back its default size. */
function release(body: HTMLElement) {
  Object.assign(body.style, {
    flex: "",
    height: "",
    overflow: "",
    paddingBlock: "",
    gridAutoRows: "",
  });
}

/**
 * Drag handle on the line above the crazy ideas. It sizes the board area in `body`, which scrolls
 * what no longer fits; dragged to the top, the board is hidden.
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
    const height = Math.max(0, (top / 100) * window.innerHeight - m.top - m.gap);
    // Padding alone would keep a strip of the board visible.
    el.style.paddingBlock = "";
    const padding = Number.parseFloat(getComputedStyle(el).paddingTop) * 2;
    Object.assign(el.style, {
      flex: "none",
      height: `${height}px`,
      overflow: "auto",
      paddingBlock: height < padding ? "0px" : "",
      gridAutoRows: "max-content",
    });
  });

  // Back to the default layout when the handle goes away (crazy ideas view) or is reset.
  useLayoutEffect(() => {
    const el = body.current;
    return () => {
      if (el) release(el);
    };
  }, [body, top === null]);

  const currentEdge = () => {
    const el = body.current!;
    const { gap } = measure(el);
    return el.getBoundingClientRect().bottom + window.scrollY + gap;
  };

  /** Saves only a position that can be seen: never above the header. */
  const moveTo = (percent: number) => {
    const m = measure(body.current!);
    const floor = ((m.top + m.gap) / window.innerHeight) * 100;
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
