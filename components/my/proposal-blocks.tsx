"use client";

// Shared, controlled editor blocks for proposals and templates: the sections
// list and the priced line-item table with live one-time / recurring totals.
// Pure presentational state — the parent owns persistence.

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Repeat, Check, SquareCheck, PenLine, RotateCcw, Sparkles, Undo2, Loader2 } from "lucide-react";
import { polishSectionAction } from "@/app/(internal)/my/proposals/actions";
import { computeTotals, money } from "@/lib/proposals/totals";
import { parseBody } from "@/lib/proposals/richtext";
import { renderInline } from "@/components/proposals/inline-text";
import { RichTextEditor } from "@/components/proposals/rich-text-editor";
import { statementOfWork, mixedStatementOfWork, inferKindFromTerms, inferKindFromItems, serviceTermLine, RETAINER_VARIANTS, type RetainerVariant, type ContractKind } from "@/lib/proposals/contract-terms";
import { brandTheme } from "@/lib/proposals/branding";
import type { ProposalContent, ProposalLineItem, ProposalSection, ProposalStatus, ProposalTab } from "@/lib/proposals/types";
import { cn } from "@/lib/utils";

export const inputCls =
  "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/45";

function uid(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8)}`;
}

/** Create a fresh empty tab (used by the editor's "Add tab"). */
export function newTab(label: string): ProposalTab {
  return { id: uid("tab"), label, sections: [], lineItems: [] };
}

// ── Tabs ────────────────────────────────────────────────────────────────────
// The editor's tab bar: select / rename / reorder / remove tabs. The active
// tab's scope + line items are edited below it. Removing is disabled at one tab.
export function TabsBar({
  tabs,
  active,
  onActive,
  onChange,
  onAdd,
}: {
  tabs: ProposalTab[];
  active: number;
  onActive: (i: number) => void;
  onChange: (next: ProposalTab[]) => void;
  onAdd: () => void;
}) {
  const rename = (i: number, label: string) => onChange(tabs.map((t, j) => (j === i ? { ...t, label } : t)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= tabs.length) return;
    const next = tabs.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    onActive(j);
  };
  const remove = (i: number) => {
    if (tabs.length <= 1) return;
    onChange(tabs.filter((_, j) => j !== i));
    onActive(Math.max(0, i - 1));
  };
  const mini = "flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground";
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5">
      {tabs.map((t, i) =>
        i === active ? (
          <div key={t.id} className="inline-flex items-center gap-0.5 rounded-lg border border-accent/50 bg-accent-soft px-1 py-0.5">
            <button type="button" aria-label="Move tab left" disabled={i === 0} onClick={() => move(i, -1)} className={mini}>
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <input
              value={t.label}
              onChange={(e) => rename(i, e.target.value)}
              placeholder={`Tab ${i + 1}`}
              className="w-32 bg-transparent px-1 text-[13px] font-semibold text-accent-foreground outline-none"
            />
            <button type="button" aria-label="Move tab right" disabled={i === tabs.length - 1} onClick={() => move(i, 1)} className={mini}>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button type="button" aria-label="Remove tab" disabled={tabs.length <= 1} onClick={() => remove(i)} className={cn(mini, "hover:text-rose-500")}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            key={t.id}
            type="button"
            onClick={() => onActive(i)}
            className="rounded-lg border border-border bg-panel px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
          >
            {t.label || `Tab ${i + 1}`}
          </button>
        ),
      )}
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex items-center gap-1 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
      >
        <Plus className="h-3.5 w-3.5" /> Add tab
      </button>
    </div>
  );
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

// ── Contract terms ──────────────────────────────────────────────────────────────
// Standard terms by default. A rep can switch the retainer term variant or edit the
// legal copy for the ~10% of deals that need it; either marks the proposal as custom
// (flagged here and logged to the deal on send). Terms are part of the frozen content.
export function TermsEditor({
  content,
  clientName,
  brand,
  onChange,
}: {
  content: ProposalContent;
  clientName: string | null;
  brand: string | null;
  onChange: (next: ProposalContent) => void;
}) {
  const [editing, setEditing] = useState(false);
  const tabs = content.tabs && content.tabs.length ? content.tabs : null;
  const kind: ContractKind = (content.termsKind as ContractKind) || inferKindFromTerms(content.terms);
  const variant = (content.termsVariant as RetainerVariant) || "standard";
  const custom = !!content.termsCustom;

  const [addr, setAddr] = useState(content.clientAddress ?? "");

  // A tab's effective contract kind: its explicit override, else inferred from its
  // line items (any recurring item → retainer). Drives the composed mixed terms.
  const tabKind = (t: ProposalTab): ContractKind => (t.termsKind as ContractKind) || inferKindFromItems(t.lineItems);
  const anyRetainer = tabs ? tabs.some((t) => tabKind(t) === "retainer") : kind === "retainer";
  const isMixed = tabs ? new Set(tabs.map(tabKind)).size > 1 : false;

  const fill = (text: string) => {
    const theme = brandTheme(brand);
    return text.replaceAll("{{client}}", clientName || "").replaceAll("{{brand}}", theme.name).replaceAll("{{entity}}", theme.entity);
  };

  // Compose the terms for the current shape: a mixed SOW across the tabs'
  // engagements when tabbed, else the single-kind SOW.
  const composeTerms = (v: RetainerVariant, over?: { startDate?: string; clientAddress?: string; nauticalBrandNote?: boolean }) => {
    const startDate = over && "startDate" in over ? over.startDate : content.startDate;
    const clientAddress = over && "clientAddress" in over ? over.clientAddress : content.clientAddress;
    const nauticalBrandNote = over && "nauticalBrandNote" in over ? over.nauticalBrandNote : content.nauticalBrandNote;
    const text = tabs
      ? mixedStatementOfWork(tabs.map((t) => ({ kind: tabKind(t), retainerVariant: v, startDate, label: t.label })), { clientAddress, nauticalBrandNote })
      : statementOfWork(kind, { retainerVariant: v, startDate, clientAddress, nauticalBrandNote });
    return { text: fill(text), startDate, clientAddress, nauticalBrandNote };
  };

  const regenerate = (v: RetainerVariant, over?: { startDate?: string; clientAddress?: string; nauticalBrandNote?: boolean }) => {
    const { text, startDate, clientAddress, nauticalBrandNote } = composeTerms(v, over);
    const base = { ...content, terms: text, termsVariant: v, termsCustom: false, startDate, clientAddress, nauticalBrandNote };
    // Flat: the single kind is the proposal's kind. Tabbed: the kind lives per
    // tab, so leave content.termsKind alone.
    onChange(tabs ? base : { ...base, termsKind: kind });
    setEditing(false);
  };

  // Keep a tabbed proposal's composed terms in step with its tabs' kinds + the
  // shared schedule, unless the rep has taken over with custom edits.
  const tabsSig = tabs ? tabs.map((t) => `${t.termsKind ?? ""}:${tabKind(t)}:${t.label}`).join("|") : "";
  useEffect(() => {
    if (!tabs || custom) return;
    const { text } = composeTerms(variant);
    if (text !== (content.terms ?? "")) onChange({ ...content, terms: text, termsVariant: variant });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabsSig, variant, content.startDate, content.clientAddress, content.nauticalBrandNote, clientName, brand, custom]);

  const setTabKind = (i: number, k: ContractKind) => {
    if (!tabs) return;
    onChange({ ...content, tabs: tabs.map((t, j) => (j === i ? { ...t, termsKind: k } : t)) });
  };

  // A start date rewrites the standard term clause. Custom terms are the rep's
  // own text, so there the field is only stored (and shown as the service term),
  // never regenerated over their edits.
  const setStart = (iso: string) => {
    const startDate = iso || undefined;
    if (custom) onChange({ ...content, startDate });
    else regenerate(variant, { startDate });
  };
  // Client address feeds the header's "located at ..." clause; the toggle adds the
  // "delivered under the Nautical Network brand" sentence.
  const setClientAddress = (value: string) => {
    const clientAddress = value.trim() ? value : "";
    if (custom) onChange({ ...content, clientAddress });
    else regenerate(variant, { clientAddress });
  };
  const setNauticalNote = (on: boolean) => {
    if (custom) onChange({ ...content, nauticalBrandNote: on });
    else regenerate(variant, { nauticalBrandNote: on });
  };
  const termLine = serviceTermLine({ startDate: content.startDate, variant, kind: anyRetainer ? "retainer" : kind });

  return (
    <div>
      {tabs ? (
        <div className="mb-3 rounded-lg border border-border bg-secondary/30 p-2.5">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Contract type per tab</div>
          <div className="flex flex-wrap items-center gap-2.5">
            {tabs.map((t, i) => (
              <label key={t.id} className="inline-flex items-center gap-1.5 text-[12px] text-foreground">
                <span className="font-medium">{t.label || `Tab ${i + 1}`}</span>
                <select
                  className={cn(inputCls, "w-auto py-1")}
                  value={tabKind(t)}
                  onChange={(e) => setTabKind(i, e.target.value as ContractKind)}
                  disabled={custom}
                >
                  <option value="one_time">One-time project</option>
                  <option value="retainer">Retainer</option>
                  <option value="change_order">Change order</option>
                </select>
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            {isMixed
              ? "Mixed agreement: shared clauses appear once, then engagement-specific terms per type, under one signature."
              : "All tabs share one agreement type. Defaults follow each tab's line items (a recurring item makes it a retainer)."}
          </p>
        </div>
      ) : null}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {anyRetainer ? (
          <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
            Term
            <select className={cn(inputCls, "w-auto py-1.5")} value={variant} onChange={(e) => regenerate(e.target.value as RetainerVariant)}>
              {RETAINER_VARIANTS.map((v) => (
                <option key={v.value} value={v.value}>{v.label}</option>
              ))}
            </select>
          </label>
        ) : null}
        {anyRetainer ? (
          <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
            Starts
            <input type="date" className={cn(inputCls, "w-auto py-1.5")} value={content.startDate ?? ""} onChange={(e) => setStart(e.target.value)} />
          </label>
        ) : null}
        {tabs || kind === "retainer" || kind === "one_time" ? (
          <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
            Client address
            <input
              className={cn(inputCls, "w-56 py-1.5")}
              value={addr}
              onChange={(e) => setAddr(e.target.value)}
              onBlur={() => { if ((addr.trim() ? addr : "") !== (content.clientAddress ?? "")) setClientAddress(addr); }}
              placeholder="Street, City, ST ZIP (optional)"
            />
          </label>
        ) : null}
        <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground" title="Adds a sentence noting Services may be delivered under the Nautical Network brand.">
          <input type="checkbox" className="h-3.5 w-3.5" checked={!!content.nauticalBrandNote} onChange={(e) => setNauticalNote(e.target.checked)} />
          Nautical Network brand
        </label>
        {custom ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            <PenLine className="h-3 w-3" /> Custom terms
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => setEditing((e) => !e)} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground hover:bg-secondary">
            <PenLine className="h-3.5 w-3.5" /> {editing ? "Done editing" : "Edit terms"}
          </button>
          {custom || variant !== "standard" ? (
            <button type="button" onClick={() => regenerate("standard")} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:bg-secondary">
              <RotateCcw className="h-3.5 w-3.5" /> Reset to standard
            </button>
          ) : null}
        </div>
      </div>

      {editing ? (
        <textarea
          rows={14}
          className={cn(inputCls, "font-mono text-[12px] leading-relaxed")}
          value={content.terms ?? ""}
          onChange={(e) => onChange({ ...content, terms: e.target.value, termsKind: kind, termsCustom: true })}
        />
      ) : (
        <div className="max-h-72 overflow-auto rounded-lg border border-border bg-secondary/40 p-3 text-[13px] leading-relaxed text-muted-foreground">
          {content.terms ? <p className="whitespace-pre-wrap">{content.terms}</p> : <p>No terms yet.</p>}
        </div>
      )}
      {termLine ? (
        <p className="mt-1.5 text-[12px] text-foreground">
          Service term: {termLine}
          {custom ? <span className="text-amber-700 dark:text-amber-300"> · custom terms: write the start date into the text yourself</span> : null}
        </p>
      ) : anyRetainer ? (
        <p className="mt-1.5 text-[12px] text-muted-foreground">No start date: the contract starts on an undated &ldquo;Effective Date&rdquo;. Set Starts for a renewal or a fixed start.</p>
      ) : null}
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        Standard terms apply by default. Switching the term or editing the copy flags this proposal as custom and logs it to the deal. Terms are frozen when you send.
      </p>
    </div>
  );
}

// ── Sections ──────────────────────────────────────────────────────────────────

export function SectionsEditor({ sections, onChange }: { sections: ProposalSection[]; onChange: (next: ProposalSection[]) => void }) {
  // Section id being cleaned up, and the pre-cleanup body per section so a rep
  // can undo a cleanup they don't like (keyed by id, so reordering is safe).
  const [polishing, setPolishing] = useState<string | null>(null);
  const [prevBody, setPrevBody] = useState<Record<string, string>>({});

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

  const cleanUp = async (i: number, s: ProposalSection) => {
    if (polishing || !s.body.trim()) return;
    setPolishing(s.id);
    const r = await polishSectionAction({ title: s.title, body: s.body });
    setPolishing(null);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    if (r.text.trim() === s.body.trim()) {
      toast.message("Looks clean already", { description: "No changes needed." });
      return;
    }
    setPrevBody((m) => ({ ...m, [s.id]: s.body }));
    update(i, { body: r.text });
    toast.success("Cleaned up. Review the preview, or undo.");
  };
  const undoClean = (i: number, id: string) => {
    const prev = prevBody[id];
    if (prev == null) return;
    update(i, { body: prev });
    setPrevBody((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
  };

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
          <RichTextEditor
            value={s.body}
            onChange={(body) => update(i, { body })}
            placeholder={"Write this section, or use Draft with AI.\n\nUse the • button (or Tab) for bullets and sub-points.\nA short line above bullets becomes a bold heading."}
          />
          <div className="mt-1.5 flex items-start justify-between gap-3">
            <p className="text-[11px] text-muted-foreground">
              Select text and hit <strong>B</strong> / <em>I</em> / <span className="underline">U</span> (or ⌘B/⌘I/⌘U). Use the bullet button (or Tab) for sub-points; a short line above bullets becomes a bold heading.
            </p>
            <div className="flex flex-none items-center gap-1.5">
              {prevBody[s.id] != null ? (
                <button type="button" onClick={() => undoClean(i, s.id)} className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-secondary">
                  <Undo2 className="h-3.5 w-3.5" /> Undo
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => cleanUp(i, s)}
                disabled={!!polishing || !s.body.trim()}
                title="Fix grammar, spelling, and formatting with AI. Figures, dates, and names are left unchanged."
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2 py-1 text-[11px] font-medium text-foreground hover:bg-secondary disabled:opacity-40"
              >
                {polishing === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Clean up
              </button>
            </div>
          </div>
          {s.body.trim() ? <BulletPreview body={s.body} /> : null}
        </div>
      ))}
      <button type="button" onClick={add} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground">
        <Plus className="h-4 w-4" /> Add section
      </button>
    </div>
  );
}

// Live render of how a section body will read on the client page / PDF.
function BulletPreview({ body }: { body: string }) {
  const blocks = parseBody(body);
  if (!blocks.length) return null;
  return (
    <div className="mt-2 rounded-lg border border-dashed border-border bg-secondary/20 p-3">
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Preview</div>
      <div className="space-y-1">
        {blocks.map((b, i) => {
          if (b.kind === "label") return <div key={i} className="mt-2 first:mt-0"><span className="inline-block border-b-2 border-accent pb-0.5 text-[13px] font-bold text-foreground">{renderInline(b.text)}</span></div>;
          if (b.kind === "para") return <p key={i} className="text-[13px] leading-relaxed text-foreground/80">{renderInline(b.text)}</p>;
          const sub = b.level === 1;
          return (
            <div key={i} className={cn("flex gap-2 text-[13px] text-foreground/80", sub ? "ml-5" : "ml-1")}>
              <span className="mt-[7px] h-1 w-1 flex-none rounded-full bg-foreground/50" />
              <span>{renderInline(b.text)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Line items ────────────────────────────────────────────────────────────────

export function LineItemsEditor({ items, onChange, currency = "USD" }: { items: ProposalLineItem[]; onChange: (next: ProposalLineItem[]) => void; currency?: string }) {
  const update = (i: number, patch: Partial<ProposalLineItem>) => onChange(items.map((li, j) => (j === i ? { ...li, ...patch } : li)));
  const remove = (i: number) => onChange(items.filter((_, j) => j !== i));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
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
              <div className="mt-0.5 flex flex-none flex-col">
                <button
                  type="button"
                  aria-label="Move item up"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  className="flex h-[18px] w-9 items-center justify-center rounded-t-lg border border-b-0 border-border text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label="Move item down"
                  disabled={i === items.length - 1}
                  onClick={() => move(i, 1)}
                  className="flex h-[18px] w-9 items-center justify-center rounded-b-lg border border-border text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              </div>
              <button type="button" aria-label="Remove line item" onClick={() => remove(i)} className="mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-rose-500">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2">
              <RichTextEditor
                inlineOnly
                value={li.description ?? ""}
                onChange={(description) => update(i, { description })}
                placeholder="Optional sub-header shown under the item (what's included, details)"
              />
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
            {/* Package options: let the client pick this item on the share page */}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => update(i, { selectable: !li.selectable, selected: !li.selectable ? true : undefined })}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors",
                  li.selectable ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                )}
              >
                <SquareCheck className="h-3.5 w-3.5" /> {li.selectable ? "Client chooses this" : "Always included"}
              </button>
              {li.selectable ? (
                <>
                  <button
                    type="button"
                    onClick={() => update(i, { selected: li.selected === false })}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors",
                      li.selected !== false ? "border-foreground/30 bg-secondary text-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Check className="h-3.5 w-3.5" /> {li.selected !== false ? "Checked by default" : "Unchecked by default"}
                  </button>
                  <input
                    className={cn(inputCls, "h-[32px] max-w-[200px] flex-1 text-[12px]")}
                    value={li.group ?? ""}
                    onChange={(e) => update(i, { group: e.target.value || undefined })}
                    placeholder="Group (e.g. Individual Projects)"
                  />
                </>
              ) : null}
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
