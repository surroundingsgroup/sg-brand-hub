"use client";

// Point-of-contact picker for a deal. Type-ahead over the Contacts directory;
// picking one links it as the deal's Primary Contact (a board relation). The
// list is large (~1.5k), so it loads lazily on first focus and is cached.

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, User, X } from "lucide-react";
import { loadContactOptions } from "@/app/(internal)/my/pipeline/actions";
import { cn } from "@/lib/utils";

type ContactOption = { id: string; name: string; company: string };

let _cache: ContactOption[] | null = null;
let _inflight: Promise<ContactOption[]> | null = null;
async function getContacts(): Promise<ContactOption[]> {
  if (_cache && _cache.length) return _cache;
  if (!_inflight) {
    _inflight = loadContactOptions()
      .then((r) => {
        const list = r.ok ? r.contacts : [];
        if (list.length) _cache = list;
        _inflight = null;
        return list;
      })
      .catch(() => {
        _inflight = null;
        return [] as ContactOption[];
      });
  }
  return _inflight;
}

export function ContactCombo({
  value,
  onCommit,
  className,
  placeholder,
}: {
  value: { id: string; name: string } | null;
  onCommit: (c: { id: string; name: string } | null) => void;
  className?: string;
  placeholder?: string;
}) {
  const [contacts, setContacts] = useState<ContactOption[]>(_cache ?? []);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState(value?.name ?? "");
  const [open, setOpen] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    setQ(value?.name ?? "");
  }, [value?.name]);

  function ensureLoaded() {
    if (loadedRef.current) return;
    loadedRef.current = true;
    if (_cache) {
      setContacts(_cache);
      return;
    }
    setLoading(true);
    getContacts().then((c) => {
      setContacts(c);
      setLoading(false);
    });
  }

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? contacts.filter((c) => c.name.toLowerCase().includes(t) || c.company.toLowerCase().includes(t)) : contacts;
    return list.slice(0, 10);
  }, [q, contacts]);

  function pick(c: ContactOption) {
    setQ(c.name);
    setOpen(false);
    onCommit({ id: c.id, name: c.name });
  }
  function clear() {
    setQ("");
    setOpen(false);
    onCommit(null);
  }

  return (
    <div className="relative">
      <div className="relative">
        <input
          className={className}
          value={q}
          placeholder={placeholder ?? "Search contacts…"}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            ensureLoaded();
            setOpen(true);
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 140)}
          autoComplete="off"
        />
        {value || q ? (
          <button
            type="button"
            aria-label="Clear contact"
            onMouseDown={(e) => {
              e.preventDefault();
              clear();
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 max-h-60 overflow-auto rounded-lg border border-border bg-panel shadow-panel-hover">
          {loading ? (
            <div className="flex items-center gap-2 px-3 py-2.5 text-[12px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading contacts…
            </div>
          ) : matches.length ? (
            matches.map((c) => (
              <button
                key={c.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(c);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-secondary"
              >
                <User className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-foreground">{c.name}</span>
                  {c.company ? <span className="block truncate text-[11px] text-muted-foreground">{c.company}</span> : null}
                </span>
              </button>
            ))
          ) : (
            <div className="px-3 py-2.5 text-[12px] text-muted-foreground">No matching contacts.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}
