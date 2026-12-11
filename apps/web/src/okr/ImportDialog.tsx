"use client";
import { useState } from "react";
import { useOkr } from "./store";
import { OkrDialog } from "./ui";

/** Replaces the whole plan with the contents of an exported JSON file. */
export function ImportDialog(props: { onClose: () => void }) {
  const { toast } = useOkr();
  const [file, setFile] = useState<File | null>(null);
  return (
    <OkrDialog
      title="Import plan from JSON"
      sub="This replaces everyone, every objective, all check-ins and the plan start with the contents of the file. Export a copy first if you might need the current data."
      submitLabel="Replace all data"
      danger
      onClose={props.onClose}
      onSubmit={async () => {
        if (!file) return "Please choose a JSON file first.";
        let body: string;
        try {
          body = await file.text();
          JSON.parse(body);
        } catch {
          return "The file is not valid JSON.";
        }
        const res = await fetch("/api/okr/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          people?: number;
          objectives?: number;
        };
        if (!res.ok) return data.error ?? "Import failed. Please try again.";
        toast(`Imported ${data.people ?? 0} people and ${data.objectives ?? 0} objectives.`);
      }}
    >
      <label htmlFor="f-import">JSON file</label>
      <input
        id="f-import"
        type="file"
        accept="application/json,.json"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
    </OkrDialog>
  );
}
