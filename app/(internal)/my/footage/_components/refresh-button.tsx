"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { refreshFootageIndex } from "../actions";

export function RefreshButton() {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    setLoading(true);
    setMsg(null);
    try {
      const r = await refreshFootageIndex();
      if (!r.ok) setMsg(r.error ?? "Could not refresh.");
      else setMsg(r.done ? `Index refreshed. ${r.upserted ?? 0} folders this run.` : `Indexing continues (${r.upserted ?? 0} folders this run). Click again to keep going.`);
    } catch {
      setMsg("Could not refresh.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        onClick={run}
        disabled={loading}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 px-3 py-1.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        {loading ? "Refreshing..." : "Refresh index"}
      </button>
      {msg ? <p className="max-w-xs text-right text-[11px] text-muted-foreground">{msg}</p> : null}
    </div>
  );
}
