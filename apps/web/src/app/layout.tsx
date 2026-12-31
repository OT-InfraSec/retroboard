import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { CrazyIdeasProvider } from "@/lib/crazy-ideas";
import { MeProvider } from "@/lib/me";
import "./globals.css";

// Archivo variable (width + weight axes), vendored locally: no requests to Google Fonts.
const archivo = localFont({
  src: "./okr/fonts/Archivo-latin-wdth.woff2",
  variable: "--font-archivo",
  display: "swap",
  weight: "100 900",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});

export const metadata: Metadata = { title: "Retroboard", description: "Team retrospectives" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <body>
        <MeProvider>
          <CrazyIdeasProvider>{children}</CrazyIdeasProvider>
        </MeProvider>
      </body>
    </html>
  );
}
