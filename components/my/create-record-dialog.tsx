"use client";

// Shared "new record" dialog — a schema-driven form used by Deals, Prospects,
// and Contacts to create a Monday item from the hub.

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { X, Loader2, Users, ChevronDown, Check, Plus } from "lucide-react";
import { loadTeamMembers } from "@/app/(internal)/my/pipeline/actions";
import { cn } from "@/lib/utils";
import { ClientCombo } from "@/components/my/client-combo";

export type CreateField = {
  key: string;
  label: string;
  type: "text" | "select" | "date" | "number" | "email" | "phone" | "people" | "client";
  options?: readonly string[];
  required?: boolean;
  placeholder?: string;
  half?: boolean;
  prefix?: string;
};

const inputCls = "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/45";

export function CreateRecordDialog({
  title,
  submitLabel = "Create",
  fields,
  defaults,
  note,
  onCreate,
  onClose,
  onCreated,
}: {
  title: string;
  submitLabel?: string;
  fields: CreateField[];
  defaults?: Record<string, unknown>;
  note?: string;
  onCreate: (values: Record<string, unknown>) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  onClose: () => void;
  onCreated?: (id: string, values: Record<string, unknown>) => void;
}) {
  const [values, setValues] = useState<Record<string, unknown>>(() => ({ ...defaults }));
  const [team, setTeam] = useState<Array<{ id: string; name: string }>>([]);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const hasPeople = useMemo(() => fields.some((f) => f.type === "people"), [fields]);

  useEffect(() => {
    let alive = true;
    if (hasPeople) loadTeamMembers().then((r) => alive && r.ok && setTeam(r.members));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [hasPeople, onClose, busy]);

  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));

  const requiredMissing = fields.filter((f) => f.required).some((f) => !String(values[f.key] ?? "").trim());

  async function submit() {
    if (busy || requiredMissing) return;
    setBusy(true);
    const payload: Record<string, unknown> = {};
    for (const f of fields) {
      const v = values[f.key];
      if (v === undefined || v === null || v === "") continue;
      if (Array.isArray(v) && v.length === 0) continue;
      payload[f.key] = f.type === "number" ? Number(v) || 0 : v;
    }
    const r = await onCreate(payload);
    if (!r.ok) {
      setBusy(false);
      toast.error(r.error);
      return;
    }
    toast.success(`${title.replace(/^New /, "")} created`);
    onCreated?.(r.id, payload);
    onClose();
  }

  const ownerIds = Array.isArray(values.owner) ? (values.owner as string[]) : [];
  const ownerNames = team.filter((m) => ownerIds.includes(m.id)).map((m) => m.name);

  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" onClick={() => !busy && onClose()} className="absolute inset-0 bg-black/50 animate-in fade-in duration-150" />
      <div
        className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-panel shadow-[0_-8px_48px_rgba(0,0,0,0.4)] animate-in fade-in slide-in-from-bottom-6 duration-200 sm:max-w-[460px] sm:rounded-2xl sm:border sm:border-border sm:slide-in-from-bottom-2"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-panel/95 px-5 py-4 backdrop-blur">
          <div className="text-[15px] font-semibold text-foreground">{title}</div>
          <button type="button" onClick={() => !busy && onClose()} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-muted-foreground active:opacity-70">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 p-5">
          {fields.map((f) => {
            const v = values[f.key];
            if (f.type === "people") {
              return (
                <div key={f.key} className="col-span-2">
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{f.label}</label>
                  <div className="relative">
                    <button type="button" onClick={() => setOwnerOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground transition-colors hover:border-foreground/30">
                      <span className="flex min-w-0 items-center gap-2">
                        <Users className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                        <span className="truncate">{ownerNames.length ? ownerNames.join(", ") : <span className="text-muted-foreground">Unassigned</span>}</span>
                      </span>
                      <ChevronDown className={cn("h-4 w-4 flex-none text-muted-foreground transition-transform", ownerOpen && "rotate-180")} />
                    </button>
                    {ownerOpen ? (
                      <>
                        <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setOwnerOpen(false)} />
                        <div className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-panel p-1 shadow-xl">
                          {team.length === 0 ? (
                            <p className="px-2 py-3 text-center text-[12px] text-muted-foreground">Loading team…</p>
                          ) : (
                            team.map((m) => {
                              const on = ownerIds.includes(m.id);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => set("owner", on ? ownerIds.filter((x) => x !== m.id) : [...ownerIds, m.id])}
                                  className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-secondary"
                                >
                                  <span className={cn("flex h-4 w-4 flex-none items-center justify-center rounded border", on ? "border-accent bg-accent" : "border-border")}>{on ? <Check className="h-3 w-3 text-background" /> : null}</span>
                                  {m.name}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            }
            return (
              <div key={f.key} className={f.half ? "col-span-1" : "col-span-2"}>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {f.label}
                  {f.required ? <span className="text-accent-foreground"> *</span> : null}
                </label>
                {f.type === "client" ? (
                  <ClientCombo value={String(v ?? "")} onCommit={(name) => set(f.key, name)} saveOn="change" className={inputCls} placeholder={f.placeholder ?? "Search your clients…"} />
                ) : f.type === "select" ? (
                  <select className={inputCls} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value)}>
                    <option value="">{f.placeholder ?? "—"}</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : f.prefix ? (
                  <div className="flex items-center rounded-lg border border-border bg-panel focus-within:border-foreground/45">
                    <span className="pl-3 text-[13px] text-muted-foreground">{f.prefix}</span>
                    <input className="w-full bg-transparent px-2 py-2 text-[13px] text-foreground outline-none" type={f.type === "number" ? "number" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={String(v ?? "")} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
                  </div>
                ) : (
                  <input className={inputCls} type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "email" ? "email" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={String(v ?? "")} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
                )}
              </div>
            );
          })}
        </div>

        <div className="sticky bottom-0 z-10 border-t border-border bg-panel/95 px-5 py-4 backdrop-blur">
          {note ? <p className="mb-2.5 text-[11px] leading-snug text-muted-foreground">{note}</p> : null}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => !busy && onClose()} className="rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground transition-colors hover:bg-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy || requiredMissing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-2 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {submitLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
