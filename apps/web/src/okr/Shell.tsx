"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ImportDialog } from "./ImportDialog";
import { useOkr } from "./store";

const NAV = [
  { path: "/okr", label: "Overview" },
  { path: "/okr/team", label: "Team" },
  { path: "/okr/roadmap", label: "Roadmap" },
];

export function OkrShell({ children }: { children: ReactNode }) {
  const { href, snapshot, status, toastMessage } = useOkr();
  const pathname = usePathname();
  const [importing, setImporting] = useState(false);
  const current = (path: string) =>
    path === "/okr" ? pathname === "/okr" : pathname === path || pathname.startsWith(`${path}/`);
  const statusText = !snapshot
    ? "Loading data…"
    : status === "open"
      ? "Saved together and visible to the whole team."
      : "Connection lost. Reconnecting…";
  return (
    <div className="okr-app">
      <div className="wrap">
        <header className="top">
          <div>
            <h1>Goals & Progress</h1>
            <p className="okr-status" role="status">
              {statusText}
            </p>
          </div>
          <div className="top-r">
            <nav aria-label="Sections">
              <Link href="/" aria-label="Retro boards">
                Retro boards
              </Link>
              {NAV.map((n) => (
                <Link
                  key={n.path}
                  href={href(n.path)}
                  aria-current={current(n.path) ? "page" : undefined}
                >
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="top-data">
              <a className="btn ghost" href="/api/okr/export" download>
                Export JSON
              </a>
              <button type="button" className="btn ghost" onClick={() => setImporting(true)}>
                Import JSON
              </button>
            </div>
          </div>
        </header>
        <main>{snapshot ? children : <p className="loading">Loading data…</p>}</main>
      </div>
      <div className={`okr-toast${toastMessage ? " show" : ""}`} role="status" aria-live="polite">
        {toastMessage}
      </div>
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </div>
  );
}
