"use client";

// Shared, controlled editor blocks for proposals and templates: the sections
// list and the priced line-item table with live one-time / recurring totals.
// Pure presentational state — the parent owns persistence.

import { Plus, Trash2, ArrowUp, ArrowDown, Repeat } from "lucide-react";
import { computeTotals, money } from "@/lib/proposals/totals";
import type { ProposalContent, ProposalLineItem, ProposalSection, ProposalStatus } from "@/lib/proposals/types";
import { cn } from "@/lib/utils";

export const inputCls =
  "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/45";

function uid(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8)}`;
}

export const PROPOSAL_STATUS_STYLE: Record<ProposalStatus, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-secondary text-muted-foreground" },
  sent: { label: "Sent", cls: "bg-blue-500/15 text-blue-700 dark:text-blue-300" },
  viewed: { label: "Viewed", cls: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300" },
  accepted: { label: "Accepted", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  declined: { label: "Declined", cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300" },
};

export function StatusBadge({ status }: { status: ProposalStatus }) {
  const s = PROPOSAL_STATUS_STYLE[status];
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide", s.cls)}>{s.label}</span>;
}

// ── Sections ──────────────────────────────────────────────────────────────────

export function SectionsEditor({ sections, onChange }: { sections: ProposalSection[]; onChange: (next: ProposalSection[]) => void }) {
  const update = (i: number, patch: Partial<ProposalSection>) => onChange(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const remove = (i: number) => onChange(sections.filter((_, j) => j !== i));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = () => onChange([...sections, { id: uid("s"), title: "New section", body: "" }]);

  return (
    <div className="space-y-3">
      {sections.map((s, i) => (
        <div key={s.id} className="rounded-xl border border-border bg-panel p-3">
          <div className="mb-2 flex items-center gap-2">
            <input
              className={cn(inputCls, "font-semibold")}
              value={s.title}
              onChange={(e) => update(i, { title: e.target.value })}
              placeholder="Section title"
            />
            <div className="flex flex-none items-center gap-1">
              <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === 0}>
                <ArrowUp className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === sections.length - 1}>
                <ArrowDown className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Remove section" onClick={() => remove(i)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-rose-500">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
          <textarea
            rows={4}
            className={cn(inputCls, "resize-y leading-relaxed")}
            value={s.body}
            onChange={(e) => update(i, { body: e.target.value })}
            placeholder="Write this section, or use Draft with AI to fill it from the deal."
          />
        </div>
      ))}
      <button type="button" onClick={add} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground">
        <Plus className="h-4 w-4" /> Add section
      </button>
    </div>
  );
}

// ── Line items ────────────────────────────────────────────────────────────────

export function LineItemsEditor({ items, onChange, currency = "USD" }: { items: ProposalLineItem[]; onChange: (next: ProposalLineItem[]) => void; currency?: string }) {
  const update = (i: number, patch: Partial<ProposalLineItem>) => onChange(items.map((li, j) => (j === i ? { ...li, ...patch } : li)));
  const remove = (i: number) => onChange(items.filter((_, j) => j !== i));
  const add = (recurring: boolean) =>
    onChange([...items, { id: uid("li"), label: "", description: "", qty: 1, unitPrice: 0, recurring, cadence: recurring ? "per month" : undefined }]);

  return (
    <div className="space-y-2">
      {items.length === 0 ? <p className="text-[13px] text-muted-foreground">No line items yet. Add one below.</p> : null}
      {items.map((li, i) => {
        const lineTotal = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
        return (
          <div key={li.id} className="rounded-xl border border-border bg-panel p-3">
            <div className="flex items-start gap-2">
              <input className={cn(inputCls, "flex-1")} value={li.label} onChange={(e) => update(i, { label: e.target.value })} placeholder="Line item (e.g. Social media management)" />
              <button type="button" aria-label="Remove line item" onClick={() => remove(i)} className="mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-rose-500">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="text-[11px] text-muted-foreground">
                Qty
                <input type="number" min={0} className={cn(inputCls, "mt-0.5")} value={li.qty} onChange={(e) => update(i, { qty: Number(e.target.value) })} />
              </label>
              <label className="text-[11px] text-muted-foreground">
                Unit price
                <input type="number" min={0} className={cn(inputCls, "mt-0.5")} value={li.unitPrice} onChange={(e) => update(i, { unitPrice: Number(e.target.value) })} />
              </label>
              <label className="flex flex-col text-[11px] text-muted-foreground">
                Billing
                <button
                  type="button"
                  onClick={() => update(i, { recurring: !li.recurring, cadence: !li.recurring ? "per month" : undefined })}
                  className={cn(
                    "mt-0.5 inline-flex h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2 text-[12px] font-medium transition-colors",
                    li.recurring ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Repeat className="h-3.5 w-3.5" /> {li.recurring ? "Recurring" : "One time"}
                </button>
              </label>
              <div className="flex flex-col text-[11px] text-muted-foreground">
                Line total
                <div className="mt-0.5 flex h-[38px] items-center justify-end rounded-lg bg-secondary/50 px-2 text-[13px] font-semibold text-foreground">
                  {money(lineTotal, currency)}
                  {li.recurring ? <span className="ml-1 text-[10px] font-normal text-muted-foreground">/mo</span> : null}
                </div>
              </div>
            </div>
          </div>
        );
      })}
      <div className="flex gap-2">
        <button type="button" onClick={() => add(false)} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground">
          <Plus className="h-4 w-4" /> One-time item
        </button>
        <button type="button" onClick={() => add(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground">
          <Repeat className="h-4 w-4" /> Recurring item
        </button>
      </div>
    </div>
  );
}

export function TotalsBar({ content, discount = 0, currency = "USD" }: { content: ProposalContent; discount?: number; currency?: string }) {
  const t = computeTotals(content, discount);
  return (
    <div className="rounded-xl border border-border bg-secondary/30 p-3 text-[13px]">
      <div className="flex items-center justify-between py-0.5">
        <span className="text-muted-foreground">One-time subtotal</span>
        <span className="font-medium text-foreground">{money(t.subtotal, currency)}</span>
      </div>
      {t.discount > 0 ? (
        <div className="flex items-center justify-between py-0.5">
          <span className="text-muted-foreground">Discount</span>
          <span className="font-medium text-foreground">-{money(t.discount, currency)}</span>
        </div>
      ) : null}
      <div className="mt-1 flex items-center justify-between border-t border-border pt-1.5">
        <span className="font-semibold text-foreground">One-time total</span>
        <span className="text-[15px] font-bold text-foreground">{money(t.total, currency)}</span>
      </div>
      {t.recurring > 0 ? (
        <div className="mt-1 flex items-center justify-between border-t border-border pt-1.5">
          <span className="font-semibold text-foreground">Recurring</span>
          <span className="text-[15px] font-bold text-foreground">
            {money(t.recurring, currency)}
            <span className="ml-1 text-[11px] font-normal text-muted-foreground">/mo</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
