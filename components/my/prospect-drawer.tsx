"use client";

// Prospect detail drawer — edit a prospect inline (saves to Monday), keep its
// next step and touch history (Activity = the item's Monday updates), and
// convert it into a deal.

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { X, ArrowUpRight, Loader2, Users, ChevronDown, Check, Mail, Phone as PhoneIcon, Handshake } from "lucide-react";
import { loadProspectDetail, saveProspectField, convertProspect, loadProspectActivity, logProspectTouch } from "@/app/(internal)/my/prospects/actions";
import { loadTeamMembers } from "@/app/(internal)/my/pipeline/actions";
import { PROSPECT_OPTIONS, type ProspectDetail, type ProspectField } from "@/lib/monday/prospects";
import type { ActivityKind, DealActivity } from "@/lib/monday/pipeline-board";
import { ActivityFeed, NextStepCard } from "@/components/my/activity-feed";
import { cn } from "@/lib/utils";

const inputCls = "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/45";

function Field({ label, saving, children }: { label: string; saving?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {label}
        {saving ? <Loader2 className="h-3 w-3 animate-spin text-accent" /> : null}
      </div>
      {children}
    </div>
  );
}

function withCurrent(options: readonly string[], current: string): string[] {
  return current && !options.includes(current) ? [current, ...options] : [...options];
}

// Fields live out here, not inside the drawer: a component declared inside
// another is a new component on every render, so a save finishing while you
// type in the next field would rebuild it and drop focus and the text.
type SaveProps = { saving: ProspectField | null; save: (field: ProspectField, value: unknown, patch: Partial<ProspectDetail>) => void | Promise<void> };

function SelectField({ label, field, value, saving, save }: { label: string; field: ProspectField; value: string } & SaveProps) {
  return (
    <Field label={label} saving={saving === field}>
      <select className={inputCls} value={value} onChange={(e) => save(field, e.target.value, { [field]: e.target.value } as Partial<ProspectDetail>)}>
        {value ? null : <option value="">—</option>}
        {withCurrent((PROSPECT_OPTIONS as Record<string, readonly string[]>)[field] ?? [], value).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  );
}

function TextField({ label, field, value, type = "text", icon, saving, save }: { label: string; field: ProspectField; value: string; type?: string; icon?: React.ReactNode } & SaveProps) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    if (v.trim() !== value) save(field, v.trim(), { [field]: v.trim() } as Partial<ProspectDetail>);
  };
  return (
    <Field label={label} saving={saving === field}>
      <div className="relative">
        {icon ? <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">{icon}</span> : null}
        <input className={cn(inputCls, icon && "pl-8")} type={type} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      </div>
    </Field>
  );
}

export function ProspectDrawer({ prospectId, initialName, onClose, onConverted }: { prospectId: string; initialName?: string; onClose: () => void; onConverted?: (id: string) => void }) {
  const [p, setP] = useState<ProspectDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState<ProspectField | null>(null);
  const [team, setTeam] = useState<Array<{ id: string; name: string }>>([]);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [converting, setConverting] = useState(false);
  const [activity, setActivity] = useState<DealActivity[] | null>(null);

  useEffect(() => {
    let alive = true;
    loadProspectDetail(prospectId).then((r) => {
      if (!alive) return;
      if (r.ok) setP(r.prospect);
      else setErr(r.error);
    });
    loadTeamMembers().then((r) => {
      if (alive && r.ok) setTeam(r.members);
    });
    loadProspectActivity(prospectId).then((r) => {
      if (alive) setActivity(r.ok ? r.activity : []);
    });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [prospectId, onClose]);

  async function save(field: ProspectField, value: unknown, patch: Partial<ProspectDetail>) {
    if (!p) return;
    const prev = p;
    setP({ ...p, ...patch });
    setSaving(field);
    const r = await saveProspectField(prospectId, field, value);
    setSaving(null);
    if (!r.ok) {
      setP(prev);
      toast.error(r.error);
      return;
    }
    toast.success("Saved to Monday");
  }

  async function logTouch(kind: ActivityKind, note: string): Promise<boolean> {
    const r = await logProspectTouch(prospectId, kind, note);
    if (!r.ok) {
      toast.error(r.error);
      return false;
    }
    setActivity((prev) => [r.entry, ...(prev ?? [])]);
    if (r.lastTouch) setP((cur) => (cur ? { ...cur, lastTouch: r.lastTouch } : cur));
    toast.success(kind === "Note" ? "Update saved to Monday" : `${kind} logged`);
    return true;
  }

  async function convert() {
    if (!p || converting) return;
    setConverting(true);
    const r = await convertProspect(prospectId);
    setConverting(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success("Converting to a deal — it'll appear on the Deals board shortly.");
    setP({ ...p, converted: true });
    onConverted?.(prospectId);
  }

  const header = p?.company || initialName || "Prospect";

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Prospect detail">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/45 animate-in fade-in duration-150" />
      <div
        className="absolute inset-x-0 bottom-0 max-h-[92vh] overflow-y-auto rounded-t-3xl bg-panel shadow-[0_-8px_48px_rgba(0,0,0,0.35)] animate-in fade-in slide-in-from-bottom-6 duration-200 sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[440px] sm:rounded-none sm:border-l sm:border-border sm:slide-in-from-right-6"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-panel/95 px-5 py-4 backdrop-blur">
          <div className="min-w-0">
            <div className="truncate text-[16px] font-semibold text-foreground">{header}</div>
            <div className="mt-0.5 text-[12px] text-muted-foreground">{p ? `${p.status || "Prospect"}${p.contactName ? ` · ${p.contactName}` : ""}` : "Prospect"}</div>
          </div>
          <div className="flex flex-none items-center gap-1.5">
            {p ? (
              <a href={p.url} target="_blank" rel="noopener noreferrer" aria-label="Open on Monday" title="Open on Monday" className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:text-foreground">
                <ArrowUpRight className="h-4 w-4" />
              </a>
            ) : null}
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-muted-foreground active:opacity-70">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {err ? (
          <p className="px-5 py-10 text-center text-[13px] text-muted-foreground">{err}</p>
        ) : !p ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="h-11 animate-pulse rounded-lg bg-secondary" />
            ))}
          </div>
        ) : (
          <div className="space-y-4 p-5">
            {/* Convert */}
            {p.converted ? (
              <div className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent-soft px-3 py-2.5 text-[12.5px] text-accent-foreground">
                <Check className="h-4 w-4 flex-none" /> Converted to a deal.
                {p.dealLink ? (
                  <a href={p.dealLink} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 font-medium underline">
                    Open deal <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </div>
            ) : (
              <button type="button" onClick={convert} disabled={converting} className="flex w-full items-center justify-center gap-2 rounded-lg bg-foreground px-3 py-2.5 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60">
                {converting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Handshake className="h-4 w-4" />} Convert to deal
              </button>
            )}

            <NextStepCard
              step={p.nextStep}
              date={p.nextStepDate}
              open={!p.converted && !["Unqualified", "CLOSED"].includes(p.status)}
              saving={saving === "nextStep" || saving === "nextStepDate"}
              onSaveStep={(v) => save("nextStep", v, { nextStep: v })}
              onSaveDate={(v) => save("nextStepDate", v ?? "", { nextStepDate: v })}
            />
            <ActivityFeed activity={activity} onLog={logTouch} defaultOpen emptyText="No updates yet. Add the first one above." />

            <div className="grid grid-cols-2 gap-3">
              <SelectField label="Status" field="status" value={p.status} saving={saving} save={save} />
              <Field label="Last touch" saving={saving === "lastTouch"}>
                <input className={inputCls} type="date" value={p.lastTouch ?? ""} onChange={(e) => save("lastTouch", e.target.value, { lastTouch: e.target.value || null })} />
              </Field>
              <SelectField label="Touch" field="touch" value={p.touch} saving={saving} save={save} />
              <SelectField label="Initial touch" field="initialTouch" value={p.initialTouch} saving={saving} save={save} />
              <SelectField label="Lead source" field="leadSource" value={p.leadSource} saving={saving} save={save} />
              <SelectField label="Type" field="type" value={p.type} saving={saving} save={save} />
              <SelectField label="Vertical" field="vertical" value={p.vertical} saving={saving} save={save} />
            </div>

            <TextField label="Contact name" field="contactName" value={p.contactName} saving={saving} save={save} />
            <TextField label="Title" field="title" value={p.title} saving={saving} save={save} />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Email" field="email" value={p.email} type="email" icon={<Mail className="h-3.5 w-3.5" />} saving={saving} save={save} />
              <TextField label="Phone" field="phone" value={p.phone} icon={<PhoneIcon className="h-3.5 w-3.5" />} saving={saving} save={save} />
            </div>

            {/* Owner picker */}
            <Field label="Owner (BD / AM)" saving={saving === "owner"}>
              <div className="relative">
                <button type="button" onClick={() => setOwnerOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground transition-colors hover:border-foreground/30">
                  <span className="flex min-w-0 items-center gap-2">
                    <Users className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                    <span className="truncate">{p.ownerNames.length ? p.ownerNames.join(", ") : <span className="text-muted-foreground">Unassigned</span>}</span>
                  </span>
                  <ChevronDown className={cn("h-4 w-4 flex-none text-muted-foreground transition-transform", ownerOpen && "rotate-180")} />
                </button>
                {ownerOpen ? (
                  <>
                    <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setOwnerOpen(false)} />
                    <div className="absolute left-0 right-0 z-20 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-panel p-1 shadow-xl">
                      {team.length === 0 ? (
                        <p className="px-2 py-3 text-center text-[12px] text-muted-foreground">Loading team…</p>
                      ) : (
                        team.map((m) => {
                          const on = p.ownerIds.includes(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                const nextIds = on ? p.ownerIds.filter((x) => x !== m.id) : [...p.ownerIds, m.id];
                                const nextNames = team.filter((x) => nextIds.includes(x.id)).map((x) => x.name);
                                save("owner", nextIds, { ownerIds: nextIds, ownerNames: nextNames });
                              }}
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
            </Field>

            <p className="pt-1 text-[11px] text-muted-foreground">Every change saves to the Monday Prospects board instantly. Updates in Activity are posted to the prospect&rsquo;s Monday updates, signed with your name, and move Last touch to today. Converting sets &ldquo;Move to deal&rdquo;, which creates the deal via your Monday automation.</p>
          </div>
        )}
      </div>
    </div>
  );
}
