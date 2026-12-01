"use client";

// Client picker for a deal's Company field. Type-ahead over the existing client
// database (brands), so a deal ties back to the real client by its exact name
// instead of loose free text — and it flags "existing vs. new client" so a new
// logo is intentional, not a typo that spawns a duplicate on Won.

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Building2 } from "lucide-react";
import { loadClientNames } from "@/app/(internal)/my/pipeline/actions";
import { cn } from "@/lib/utils";

type ClientOption = { name: string; type: string };

// Module-level cache so the list loads once and every picker reuses it. Only a
// non-empty result is cached — a transient failure or empty load retries next
// time instead of blanking the picker for the rest of the session.
let _cache: ClientOption[] | null = null;
let _inflight: Promise<ClientOption[]> | null = null;
async function getClients(): Promise<ClientOption[]> {
  if (_cache && _cache.length) return _cache;
  if (!_inflight) {
    _inflight = loadClientNames()
      .then((r) => {
        const list = r.ok ? r.clients : [];
        if (list.length) _cache = list;
        _inflight = null;
        return list;
      })
      .catch(() => {
        _inflight = null;
        return [] as ClientOption[];
      });
  }
  return _inflight;
}

export function ClientCombo({
  value,
  onCommit,
  saveOn = "change",
  className,
  placeholder,
}: {
  value: string;
  onCommit: (name: string) => void;
  // "change" updates the parent on every keystroke (create form); "blur" only
  // commits on pick or when focus leaves (so the drawer saves to Monday once).
  saveOn?: "change" | "blur";
  className?: string;
  placeholder?: string;
}) {
  const [clients, setClients] = useState<ClientOption[]>(_cache ?? []);
  const [q, setQ] = useState(value ?? "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let on = true;
    getClients().then((c) => {
      if (on) setClients(c);
    });
    return () => {
      on = false;
    };
  }, []);
  useEffect(() => {
    setQ(value ?? "");
  }, [value]);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? clients.filter((c) => c.name.toLowerCase().includes(t)) : clients;
    return list.slice(0, 8);
  }, [q, clients]);
  const exact = !!q.trim() && clients.some((c) => c.name.toLowerCase() === q.trim().toLowerCase());
  const isNew = !!q.trim() && clients.length > 0 && !exact;

  function change(v: string) {
    setQ(v);
    setOpen(true);
    if (saveOn === "change") onCommit(v);
  }
  function pick(name: string) {
    setQ(name);
    setOpen(false);
    onCommit(name);
  }
  function handleBlur() {
    // Delay so a click on a suggestion lands before we close.
    window.setTimeout(() => {
      setOpen(false);
      if (saveOn === "blur" && q !== value) onCommit(q);
    }, 130);
  }

  return (
    <div className="relative">
      <input
        className={className}
        value={q}
        placeholder={placeholder ?? "Search your clients…"}
        onChange={(e) => change(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={handleBlur}
        autoComplete="off"
      />
      {q.trim() ? (
        <span
          className={cn(
            "mt-1 inline-flex items-center gap-1 text-[10.5px] font-medium",
            exact ? "text-emerald-600 dark:text-emerald-400" : isNew ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
          )}
        >
          {exact ? (
            <>
              <Check className="h-3 w-3" /> Existing client — linked
            </>
          ) : isNew ? (
            <>New client — not in your database yet</>
          ) : null}
        </span>
      ) : null}
      {open && matches.length ? (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 max-h-56 overflow-auto rounded-lg border border-border bg-panel shadow-panel-hover">
          {matches.map((c) => (
            <button
              key={c.name}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c.name);
              }}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-secondary"
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <Building2 className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                <span className="truncate">{c.name}</span>
              </span>
              {c.type ? <span className="flex-none text-[10.5px] capitalize text-muted-foreground">{c.type}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
