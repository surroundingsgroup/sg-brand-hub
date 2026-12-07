"use client";

// Contact detail drawer — edit a contact inline (saves to Monday). The contact's
// name is the Monday item name. Linked deals shown read-only.

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { X, ArrowUpRight, Loader2, Users, ChevronDown, Check, Mail, Phone as PhoneIcon, Briefcase } from "lucide-react";
import { loadContactDetail, saveContactField } from "@/app/(internal)/my/contacts/actions";
import { loadTeamMembers } from "@/app/(internal)/my/pipeline/actions";
import { CONTACT_OPTIONS, type ContactDetail, type ContactField } from "@/lib/monday/contacts";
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
type SaveProps = { saving: ContactField | null; save: (field: ContactField, value: unknown, patch: Partial<ContactDetail>) => void | Promise<void> };

function SelectField({ label, field, value, placeholder = "—", saving, save }: { label: string; field: ContactField; value: string; placeholder?: string } & SaveProps) {
  return (
    <Field label={label} saving={saving === field}>
      <select className={inputCls} value={value} onChange={(e) => save(field, e.target.value, { [field]: e.target.value } as Partial<ContactDetail>)}>
        {value ? null : <option value="">{placeholder}</option>}
        {withCurrent((CONTACT_OPTIONS as Record<string, readonly string[]>)[field] ?? [], value).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  );
}

function TextField({ label, field, value, type = "text", icon, saving, save }: { label: string; field: ContactField; value: string; type?: string; icon?: React.ReactNode } & SaveProps) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    const t = v.trim();
    if (field === "name" && !t) {
      setV(value);
      return;
    }
    if (t !== value) save(field, t, { [field]: t } as Partial<ContactDetail>);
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

export function ContactDrawer({ contactId, initialName, onClose, onPatch }: { contactId: string; initialName?: string; onClose: () => void; onPatch?: (id: string, patch: { name?: string; company?: string; vertical?: string }) => void }) {
  const [c, setC] = useState<ContactDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState<ContactField | null>(null);
  const [team, setTeam] = useState<Array<{ id: string; name: string }>>([]);
  const [ownerOpen, setOwnerOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    loadContactDetail(contactId).then((r) => {
      if (!alive) return;
      if (r.ok) setC(r.contact);
      else setErr(r.error);
    });
    loadTeamMembers().then((r) => {
      if (alive && r.ok) setTeam(r.members);
    });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [contactId, onClose]);

  async function save(field: ContactField, value: unknown, patch: Partial<ContactDetail>) {
    if (!c) return;
    const prev = c;
    const nextC = { ...c, ...patch };
    setC(nextC);
    setSaving(field);
    const r = await saveContactField(contactId, field, value);
    setSaving(null);
    if (!r.ok) {
      setC(prev);
      toast.error(r.error);
      return;
    }
    if (field === "name" || field === "company" || field === "vertical") {
      onPatch?.(contactId, { name: nextC.name, company: nextC.company, vertical: nextC.vertical });
    }
    toast.success("Saved to Monday");
  }

  const header = c?.name || initialName || "Contact";

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Contact detail">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/45 animate-in fade-in duration-150" />
      <div
        className="absolute inset-x-0 bottom-0 max-h-[92vh] overflow-y-auto rounded-t-3xl bg-panel shadow-[0_-8px_48px_rgba(0,0,0,0.35)] animate-in fade-in slide-in-from-bottom-6 duration-200 sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[440px] sm:rounded-none sm:border-l sm:border-border sm:slide-in-from-right-6"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-panel/95 px-5 py-4 backdrop-blur">
          <div className="min-w-0">
            <div className="truncate text-[16px] font-semibold text-foreground">{header}</div>
            <div className="mt-0.5 text-[12px] text-muted-foreground">{c ? [c.title, c.company].filter(Boolean).join(" · ") || "Contact" : "Contact"}</div>
          </div>
          <div className="flex flex-none items-center gap-1.5">
            {c ? (
              <a href={c.url} target="_blank" rel="noopener noreferrer" aria-label="Open on Monday" title="Open on Monday" className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:text-foreground">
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
        ) : !c ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-11 animate-pulse rounded-lg bg-secondary" />
            ))}
          </div>
        ) : (
          <div className="space-y-4 p-5">
            {/* Quick actions */}
            {c.email || c.phone ? (
              <div className="flex gap-2">
                {c.email ? (
                  <a href={`mailto:${c.email}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-secondary">
                    <Mail className="h-3.5 w-3.5" /> Email
                  </a>
                ) : null}
                {c.phone ? (
                  <a href={`tel:${c.phone}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-secondary">
                    <PhoneIcon className="h-3.5 w-3.5" /> Call
                  </a>
                ) : null}
              </div>
            ) : null}

            <TextField label="Name" field="name" value={c.name} saving={saving} save={save} />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Company" field="company" value={c.company} saving={saving} save={save} />
              <TextField label="Title" field="title" value={c.title} saving={saving} save={save} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Email" field="email" value={c.email} type="email" icon={<Mail className="h-3.5 w-3.5" />} saving={saving} save={save} />
              <TextField label="Phone" field="phone" value={c.phone} icon={<PhoneIcon className="h-3.5 w-3.5" />} saving={saving} save={save} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <SelectField label="Vertical" field="vertical" value={c.vertical} saving={saving} save={save} />
              <Field label="Last touch" saving={saving === "lastTouch"}>
                <input className={inputCls} type="date" value={c.lastTouch ?? ""} onChange={(e) => save("lastTouch", e.target.value, { lastTouch: e.target.value || null })} />
              </Field>
            </div>
            <SelectField label="Type" field="type" value={c.type} placeholder="Choose a type" saving={saving} save={save} />

            {/* Owner picker */}
            <Field label="Owner (BD / AM)" saving={saving === "owner"}>
              <div className="relative">
                <button type="button" onClick={() => setOwnerOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground transition-colors hover:border-foreground/30">
                  <span className="flex min-w-0 items-center gap-2">
                    <Users className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                    <span className="truncate">{c.ownerNames.length ? c.ownerNames.join(", ") : <span className="text-muted-foreground">Unassigned</span>}</span>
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
                          const on = c.ownerIds.includes(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                const nextIds = on ? c.ownerIds.filter((x) => x !== m.id) : [...c.ownerIds, m.id];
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

            {/* Linked deals (read-only) */}
            {c.deals.length > 0 ? (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  <Briefcase className="h-3 w-3" /> Deals ({c.deals.length})
                </div>
                <ul className="space-y-1">
                  {c.deals.map((d) => (
                    <li key={d.id}>
                      <a href={d.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[12.5px] text-foreground transition-colors hover:bg-secondary">
                        <span className="truncate">{d.name}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <p className="pt-1 text-[11px] text-muted-foreground">Every change saves to the Monday Contacts board instantly.</p>
          </div>
        )}
      </div>
    </div>
  );
}
