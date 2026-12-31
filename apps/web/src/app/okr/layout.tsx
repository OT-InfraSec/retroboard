import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { OkrShell } from "@/okr/Shell";
import { OkrProvider } from "@/okr/store";
import "./okr.css";

export const metadata: Metadata = { title: "Goals & Progress" };

export default function OkrLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p className="center muted">Loading…</p>}>
      <OkrProvider>
        <OkrShell>{children}</OkrShell>
      </OkrProvider>
    </Suspense>
  );
}
