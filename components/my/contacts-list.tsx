"use client";

// Contacts list — searchable people directory. Tap a row to open the drawer
// (edit inline). Lighter than the pipeline: it's the rolodex behind deals.

import { useMemo, useState } from "react";
import { Search, Mail, Phone as PhoneIcon, Briefcase, Plus } from "lucide-react";
import { ContactDrawer } from "@/components/my/contact-drawer";
import { CreateRecordDialog, type CreateField } from "@/components/my/create-record-dialog";
import { createContactRecord } from "@/app/(internal)/my/contacts/actions";
import { CONTACT_OPTIONS, type ContactRow } from "@/lib/monday/contacts";
import { cn } from "@/lib/utils";

const CREATE_FIELDS: CreateField[] = [
  { key: "name", label: "Name", type: "text", required: true, placeholder: "Full name" },
  { key: "company", label: "Company", type: "text", half: true },
  { key: "title", label: "Title", type: "text", half: true },
  { key: "email", label: "Email", type: "email", half: true },
  { key: "phone", label: "Phone", type: "phone", half: true },
  { key: "vertical", label: "Vertical", type: "select", options: CONTACT_OPTIONS.vertical, half: true, placeholder: "—" },
  { key: "type", label: "Type", type: "select", options: CONTACT_OPTIONS.type, half: true, placeholder: "—" },
  { key: "owner", label: "Owner (BD / AM)", type: "people" },
];

const VERT_TONE: Record<string, string> = {
  Marine: "bg-[hsl(203_45%_90%)] text-[hsl(203_50%_32%)] dark:bg-[hsl(203_40%_20%)] dark:text-[hsl(203_55%_78%)]",
  Multifamily: "bg-[hsl(275_40%_92%)] text-[hsl(275_40%_38%)] dark:bg-[hsl(275_35%_22%)] dark:text-[hsl(275_45%_80%)]",
  "Real Estate & Development": "bg-[hsl(150_38%_90%)] text-[hsl(150_45%_26%)] dark:bg-[hsl(150_35%_17%)] dark:text-[hsl(150_45%_72%)]",
  "Hospitality & Experiences": "bg-[hsl(45_70%_90%)] text-[hsl(40_55%_32%)] dark:bg-[hsl(42_45%_20%)] dark:text-[hsl(45_70%_74%)]",
  "Private Aviation": "bg-[hsl(205_50%_90%)] text-[hsl(205_55%_34%)] dark:bg-[hsl(205_45%_20%)] dark:text-[hsl(205_55%_78%)]",
  Automotive: "bg-secondary text-foreground/80",
  "Resorts & Travel": "bg-[hsl(320_55%_93%)] text-[hsl(320_45%_42%)] dark:bg-[hsl(320_35%_22%)] dark:text-[hsl(320_55%_82%)]",
  "Luxury Goods": "bg-[hsl(290_35%_92%)] text-[hsl(290_35%_40%)] dark:bg-[hsl(290_30%_22%)] dark:text-[hsl(290_40%_80%)]",
  Other: "bg-secondary text-muted-foreground",
};

function fmtDate(d: string | null): string {
  if (!d) return "";
  const dt = new Date(d + "T00:00:00");
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function ContactsList({ initial }: { initial: ContactRow[]; boardUrl?: string }) {
  const [rows, setRows] = useState<ContactRow[]>(initial);
  const [q, setQ] = useState("");
  const [vertical, setVertical] = useState("");
  const [open, setOpen] = useState<ContactRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (vertical && r.vertical !== vertical) return false;
      if (needle) {
        const hay = `${r.name} ${r.company} ${r.title} ${r.email} ${r.owner}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [rows, q, vertical]);

  function patchRow(id: string, patch: Partial<ContactRow>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  const withDeals = rows.filter((r) => r.dealCount > 0).length;

  return (
    <div>
      {/* Controls */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, company, title, email…"
            className="w-full rounded-lg border border-border bg-panel py-2 pl-9 pr-3 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/40"
          />
        </div>
        <select
          value={vertical}
          onChange={(e) => setVertical(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none focus:border-foreground/40 sm:flex-none"
        >
          <option value="">All verticals</option>
          {CONTACT_OPTIONS.vertical.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" /> New
        </button>
      </div>

      <div className="mb-2 text-[12px] text-muted-foreground">
        {visible.length} of {rows.length} {rows.length === 1 ? "contact" : "contacts"}
        {withDeals ? ` · ${withDeals} linked to deals` : ""}
      </div>

      {/* List */}
      {visible.length === 0 ? (
        <div className="panel p-8 text-center text-[14px] text-muted-foreground">No contacts match.</div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-panel">
          {visible.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpen(r)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-secondary/60">
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent-foreground">{initials(r.name)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14px] font-semibold text-foreground">{r.name || "Unnamed"}</span>
                    {r.dealCount > 0 ? (
                      <span className="inline-flex flex-none items-center gap-0.5 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground" title={`${r.dealCount} linked deal${r.dealCount === 1 ? "" : "s"}`}>
                        <Briefcase className="h-2.5 w-2.5" /> {r.dealCount}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
                    <span className="truncate">{[r.title, r.company].filter(Boolean).join(" · ") || "No company"}</span>
                  </div>
                </div>
                <div className="flex flex-none items-center gap-2">
                  <span className="hidden items-center gap-1 text-muted-foreground sm:flex">
                    {r.email ? <Mail className="h-3.5 w-3.5" /> : null}
                    {r.phone ? <PhoneIcon className="h-3.5 w-3.5" /> : null}
                  </span>
                  {r.vertical ? <span className={cn("hidden rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline-block", VERT_TONE[r.vertical] ?? "bg-secondary text-muted-foreground")}>{r.vertical}</span> : null}
                  {r.lastTouch ? <span className="hidden text-[11px] tabular-nums text-muted-foreground md:inline">{fmtDate(r.lastTouch)}</span> : null}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open ? <ContactDrawer contactId={open.id} initialName={open.name} onClose={() => setOpen(null)} onPatch={(id, patch) => patchRow(id, patch)} /> : null}

      {addOpen ? (
        <CreateRecordDialog
          title="New contact"
          fields={CREATE_FIELDS}
          onCreate={(v) => createContactRecord(v)}
          onClose={() => setAddOpen(false)}
          onCreated={(id, v) =>
            setRows((rs) => [
              {
                id,
                name: String(v.name ?? ""),
                company: String(v.company ?? ""),
                title: String(v.title ?? ""),
                vertical: String(v.vertical ?? ""),
                email: String(v.email ?? ""),
                phone: String(v.phone ?? ""),
                owner: "",
                lastTouch: null,
                dealCount: 0,
              },
              ...rs,
            ])
          }
        />
      ) : null}
    </div>
  );
}
