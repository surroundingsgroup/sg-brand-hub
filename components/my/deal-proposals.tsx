"use client";

// Proposals block inside the deal drawer: the deal's existing proposals with
// status + value, and a Create proposal control that builds one from this deal
// (optionally from a chosen template) then opens the editor.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Plus, ChevronDown, Eye, Loader2 } from "lucide-react";
import { StatusBadge } from "@/components/my/proposal-blocks";
import { money } from "@/lib/proposals/totals";
import { BRAND_PICKER_THEMES } from "@/lib/proposals/branding";
import type { ProposalListItem, ProposalTemplate } from "@/lib/proposals/types";
import { listDealProposalsAction, listTemplatesAction, createProposalFromDealAction } from "@/app/(internal)/my/proposals/actions";
import { cn } from "@/lib/utils";

// A short plain-English type tag for a template, from its deal_type.
function typeTag(t: ProposalTemplate): string {
  const dt = (t.deal_type || "").toLowerCase();
  if (/retainer|recurring|mix/.test(dt)) return "Retainer";
  if (/one\s*time/.test(dt)) return "One-time";
  return "Change order";
}

export function DealProposals({ dealId }: { dealId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<ProposalListItem[] | null>(null);
  const [templates, setTemplates] = useState<ProposalTemplate[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [brief, setBrief] = useState("");

  useEffect(() => {
    let alive = true;
    listDealProposalsAction(dealId).then((r) => {
      if (alive && r.ok) setItems(r.items);
      else if (alive) setItems([]);
    });
    listTemplatesAction().then((r) => {
      if (alive && r.ok) setTemplates(r.templates);
    });
    return () => {
      alive = false;
    };
  }, [dealId]);

  async function create(templateId: string | null, brand: string | null = null) {
    if (creating) return;
    setPickerOpen(false);
    setCreating(true);
    const r = await createProposalFromDealAction(dealId, templateId, brand, brief.trim() || null);
    setCreating(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    router.push(`/my/proposals/${r.id}`);
  }

  return (
    <div className="border-t border-border pt-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <FileText className="h-3.5 w-3.5" /> Proposals
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            disabled={creating}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground hover:bg-secondary disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} New
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", pickerOpen && "rotate-180")} />
          </button>
          {pickerOpen ? (
            <>
              <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setPickerOpen(false)} />
              <div className="absolute right-0 z-20 mt-1 max-h-[75vh] w-72 overflow-auto rounded-lg border border-border bg-panel p-1 shadow-xl">
                <div className="p-1.5">
                  <textarea
                    value={brief}
                    onChange={(e) => setBrief(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Anything specific about this job? Deliverables, locations, timeline, special asks. (optional)"
                    className="w-full resize-none rounded-md border border-border bg-background px-2.5 py-2 text-[12px] leading-snug text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                  <p className="px-0.5 pt-1 text-[10px] text-muted-foreground">Feeds the AI first draft. Then pick below.</p>
                </div>
                <button type="button" onClick={() => create(null)} className="flex w-full flex-col items-start rounded-md px-2.5 py-2 text-left hover:bg-secondary">
                  <span className="text-[13px] font-medium text-foreground">Auto</span>
                  <span className="text-[11px] text-muted-foreground">Uses the deal&apos;s brand and matching type</span>
                </button>
                {BRAND_PICKER_THEMES.map((bt) => (
                  <div key={bt.key}>
                    <div className="flex items-center gap-1.5 px-2.5 pb-0.5 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      <span className="h-2 w-2 rounded-full" style={{ background: bt.accent }} /> {bt.name}
                    </div>
                    {templates.map((t) => (
                      <button key={`${bt.key}-${t.id}`} type="button" onClick={() => create(t.id, bt.legalName)} className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left hover:bg-secondary">
                        <span className="text-[13px] font-medium text-foreground">{t.name}</span>
                        <span className="line-clamp-1 text-[11px] text-muted-foreground">{typeTag(t)}{t.description ? ` · ${t.description}` : ""}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {items === null ? (
        <p className="py-2 text-center text-[12px] text-muted-foreground">Loading proposals…</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-[12px] text-muted-foreground">No proposals yet. Create one from this deal.</p>
      ) : (
        <div className="space-y-1.5">
          {items.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => router.push(`/my/proposals/${p.id}`)}
              className="flex w-full items-center gap-2.5 rounded-lg border border-border bg-panel px-3 py-2 text-left hover:bg-secondary/50"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-foreground">{p.title}</div>
                <div className="mt-0.5 inline-flex items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Eye className="h-3 w-3" /> {p.view_count}</span>
                  <span className="font-semibold text-foreground">
                    {p.recurring_total > 0 ? `${money(p.recurring_total, p.currency)}/mo` : money(p.total, p.currency)}
                  </span>
                </div>
              </div>
              <StatusBadge status={p.status} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
