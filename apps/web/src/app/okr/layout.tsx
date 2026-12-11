import type { Metadata } from "next";
import localFont from "next/font/local";
import { Suspense, type ReactNode } from "react";
import { OkrShell } from "@/okr/Shell";
import { OkrProvider } from "@/okr/store";
import "./okr.css";

// Archivo variable (width + weight axes), vendored locally: no requests to Google Fonts.
const archivo = localFont({
  src: "./fonts/Archivo-latin-wdth.woff2",
  variable: "--font-archivo",
  display: "swap",
  weight: "100 900",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});

export const metadata: Metadata = { title: "Goals & Progress" };

export default function OkrLayout({ children }: { children: ReactNode }) {
  return (
    <div className={archivo.variable}>
      <Suspense fallback={<p className="center muted">Loading…</p>}>
        <OkrProvider>
          <OkrShell>{children}</OkrShell>
        </OkrProvider>
      </Suspense>
    </div>
  );
}
