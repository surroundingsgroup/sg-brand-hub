"use client";

// Manage reusable proposal templates (One Time, Retainer, and any others the
// team adds). Each template seeds a new proposal's intro, sections, line items,
// and terms; the AI draft step then tailors the narrative to the deal.

import { useState } from "react";
import { toast } from "sonner";
import { Plus, ChevronLeft, Save, Loader2, LayoutTemplate } from "lucide-react";
import { SectionsEditor, LineItemsEditor, inputCls } from "@/components/my/proposal-blocks";
import type { ProposalContent, ProposalTemplate } from "@/lib/proposals/types";
import { saveTemplateAction } from "@/app/(internal)/my/proposals/actions";
import { cn } from "@/lib/utils";

const DEAL_TYPES = ["One Time", "Retainer", "Mix (One time + Recurring)", "Renewal", "Retainer Upsell"];
const BRANDS = ["Surroundings Group", "Nautical Network", "Hive Digital Marketing"];

type Draft = {
  id?: string;
  name: string;
  deal_type: string | null;
  brand: string | null;
  description: string | null;
  is_active: boolean;
  sort: number;
  content: ProposalContent;
};

function blankDraft(): Draft {
  return {
    name: "",
    deal_type: null,
    brand: null,
    description: "",
    is_active: true,
    sort: 0,
    content: { intro: "", sections: [], lineItems: [], terms: "" },
  };
}

function toDraft(t: ProposalTemplate): Draft {
  return { id: t.id, name: t.name, deal_type: t.deal_type, brand: t.brand, description: t.description, is_active: t.is_active, sort: t.sort, content: t.content };
}

export function ProposalTemplatesManager({ initial }: { initial: ProposalTemplate[] }) {
  const [templates, setTemplates] = useState<ProposalTemplate[]>(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!draft) return;
    if (!draft.name.trim()) {
      toast.error("Give the template a name.");
      return;
    }
    setSaving(true);
    const r = await saveTemplateAction({
      id: draft.id,
      name: draft.name.trim(),
      deal_type: draft.deal_type,
      brand: draft.brand,
      description: draft.description,
      content: draft.content,
      is_active: draft.is_active,
      sort: draft.sort,
    });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === r.template.id);
      return exists ? prev.map((t) => (t.id === r.template.id ? r.template : t)) : [...prev, r.template];
    });
    setDraft(null);
    toast.success("Template saved");
  }

  if (draft) {
    return (
      <div className="mx-auto max-w-3xl">
        <button type="button" onClick={() => setDraft(null)} className="mb-4 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4" /> All templates
        </button>

        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <L label="Template name">
            <input className={inputCls} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Monthly Retainer" />
          </L>
          <L label="Deal type">
            <select className={inputCls} value={draft.deal_type ?? ""} onChange={(e) => setDraft({ ...draft, deal_type: e.target.value || null })}>
              <option value="">Any</option>
              {DEAL_TYPES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </L>
          <L label="Brand">
            <select className={inputCls} value={draft.brand ?? ""} onChange={(e) => setDraft({ ...draft, brand: e.target.value || null })}>
              <option value="">Any</option>
              {BRANDS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </L>
          <L label="Active">
            <button
              type="button"
              onClick={() => setDraft({ ...draft, is_active: !draft.is_active })}
              className={cn("inline-flex h-[38px] items-center rounded-lg border px-3 text-[13px] font-medium", draft.is_active ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground")}
            >
              {draft.is_active ? "Active" : "Hidden"}
            </button>
          </L>
          <div className="sm:col-span-2">
            <L label="Description">
              <input className={inputCls} value={draft.description ?? ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="Short note shown when picking a template" />
            </L>
          </div>
        </div>

        <Section title="Intro">
          <textarea rows={3} className={cn(inputCls, "resize-y")} value={draft.content.intro ?? ""} onChange={(e) => setDraft({ ...draft, content: { ...draft.content, intro: e.target.value } })} />
        </Section>
        <Section title="Sections">
          <SectionsEditor sections={draft.content.sections} onChange={(sections) => setDraft({ ...draft, content: { ...draft.content, sections } })} />
        </Section>
        <Section title="Default line items (optional)">
          <LineItemsEditor items={draft.content.lineItems} onChange={(lineItems) => setDraft({ ...draft, content: { ...draft.content, lineItems } })} />
        </Section>
        <Section title="Terms">
          <textarea rows={4} className={cn(inputCls, "resize-y")} value={draft.content.terms ?? ""} onChange={(e) => setDraft({ ...draft, content: { ...draft.content, terms: e.target.value } })} />
        </Section>

        <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-4 py-2 text-[13px] font-medium text-background disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save template
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex justify-end">
        <button type="button" onClick={() => setDraft(blankDraft())} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[13px] font-medium text-background">
          <Plus className="h-4 w-4" /> New template
        </button>
      </div>
      {templates.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-panel p-8 text-center">
          <LayoutTemplate className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-[14px] font-medium text-foreground">No templates yet</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Create a reusable starting point for your proposals.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-panel">
          {templates.map((t, i) => (
            <button key={t.id} type="button" onClick={() => setDraft(toDraft(t))} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/50", i > 0 && "border-t border-border")}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-medium text-foreground">{t.name}</span>
                  {!t.is_active ? <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">Hidden</span> : null}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12px] text-muted-foreground">
                  {t.deal_type ? <span>{t.deal_type}</span> : <span>Any deal type</span>}
                  {t.brand ? <span>{t.brand}</span> : null}
                  <span>{t.content.sections.length} sections</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
