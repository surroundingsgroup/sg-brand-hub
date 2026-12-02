"use client";

import { useState } from "react";
import { ExternalLink, Link2, Copy, Check, HardDrive, Cloud } from "lucide-react";
import { requestFootageLink } from "../actions";
import type { FootageResult, FootageLocation } from "@/lib/footage/types";

export function FootageResults({ results }: { results: FootageResult[] }) {
  return (
    <div className="space-y-4">
      {results.map((r) => (
        <ResultCard key={r.key} result={r} />
      ))}
    </div>
  );
}

function ResultCard({ result }: { result: FootageResult }) {
  return (
    <div className="rounded-2xl border border-border/70 bg-panel p-5 shadow-[0_1px_2px_rgba(16,10,0,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <span>{result.client}</span>
            {result.year ? <span className="text-muted-foreground/70">{result.year}</span> : null}
            <StatusBadge status={result.status} />
          </div>
          <h3 className="mt-1 text-[15px] font-semibold leading-snug text-foreground">{result.project}</h3>
          {result.createdOn ? <p className="mt-0.5 text-[12px] text-muted-foreground">Created {result.createdOn}</p> : null}
        </div>
        {result.mondayUrl ? (
          <a
            href={result.mondayUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-border/70 px-2.5 py-1 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Monday <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>

      <div className="mt-4 space-y-2 border-t border-border/60 pt-3">
        {result.locations.map((loc) => (
          <LocationRow key={loc.id} loc={loc} />
        ))}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const inactive = status === "inactive";
  return (
    <span
      className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
        inactive ? "bg-secondary text-muted-foreground" : "bg-accent-soft text-accent-foreground"
      }`}
    >
      {inactive ? "Inactive" : "Active"}
    </span>
  );
}

function LocationRow({ loc }: { loc: FootageLocation }) {
  const [loading, setLoading] = useState(false);
  const [clientFacing, setClientFacing] = useState(false);
  const [link, setLink] = useState<{ url: string; password?: string; reused: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isNas = loc.source === "nas";

  async function makeLink() {
    setLoading(true);
    setError(null);
    try {
      const res = await requestFootageLink({ source: loc.source, path: loc.path, clientFacing: isNas && clientFacing });
      if (!res.ok) {
        setError(res.error);
      } else {
        setLink({ url: res.url, password: res.password, reused: res.reused });
        if (!isNas) window.open(res.url, "_blank", "noopener,noreferrer");
      }
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked; the link is visible to copy by hand
    }
  }

  return (
    <div className="rounded-xl bg-background/40 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-foreground">
          {isNas ? <HardDrive className="h-3.5 w-3.5 text-muted-foreground" /> : <Cloud className="h-3.5 w-3.5 text-muted-foreground" />}
          {loc.locationLabel}
        </div>
        <div className="flex items-center gap-2">
          {isNas ? (
            <label className="flex items-center gap-1 text-[11.5px] text-muted-foreground">
              <input type="checkbox" checked={clientFacing} onChange={(e) => setClientFacing(e.target.checked)} className="h-3.5 w-3.5 rounded border-border" />
              For a client
            </label>
          ) : null}
          <button
            onClick={makeLink}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-2.5 py-1.5 text-[12px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {isNas ? <Link2 className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
            {loading ? "Working..." : isNas ? "Get NAS link" : "Open in Dropbox"}
          </button>
        </div>
      </div>

      <p className="mt-1 truncate text-[11px] text-muted-foreground/80" title={loc.path}>
        {loc.path}
      </p>

      {error ? <p className="mt-1.5 text-[12px] text-red-600">{error}</p> : null}

      {link ? (
        <div className="mt-2 rounded-lg border border-border/70 bg-panel px-2.5 py-2">
          <div className="flex items-center gap-2">
            <a href={link.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-[12px] font-medium text-accent-foreground underline">
              {link.url}
            </a>
            <button onClick={() => copy(link.url)} className="rounded-md p-1 text-muted-foreground hover:text-foreground" title="Copy link">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
          {link.password ? (
            <p className="mt-1.5 text-[12px] text-foreground">
              Password (shown once): <span className="font-mono font-semibold">{link.password}</span>
            </p>
          ) : null}
          <p className="mt-1 text-[11px] text-muted-foreground">
            {isNas ? "Expires in 7 days." : "Dropbox folder link."} {link.reused ? "Reused your earlier link." : ""}
          </p>
        </div>
      ) : null}
    </div>
  );
}
