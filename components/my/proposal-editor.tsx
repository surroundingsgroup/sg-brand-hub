"use client";

// Internal proposal editor. Loads with the proposal built from a deal, lets the
// rep edit every part, draft narrative with AI, and send it (which ties back to
// the Monday deal). The client-facing page reads the same record by share token.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Sparkles, Save, Send, Trash2, ExternalLink, Copy, Check, FileText, Eye, Clock, CheckCircle2, Loader2 } from "lucide-react";
import { SectionsEditor, LineItemsEditor, TotalsBar, StatusBadge, inputCls } from "@/components/my/proposal-blocks";
import { BRAND_THEMES, brandTheme } from "@/lib/proposals/branding";
import type { Proposal, ProposalContent } from "@/lib/proposals/types";
import { saveProposalAction, aiDraftAction, markSentAction, deleteProposalAction } from "@/app/(internal)/my/proposals/actions";
import { cn } from "@/lib/utils";

const BRAND_OPTIONS = Object.values(BRAND_THEMES).map((t) => t.legalName);

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function ProposalEditor({ initial, appUrl }: { initial: Proposal; appUrl: string }) {
  const router = useRouter();
  const [p, setP] = useState<Proposal>(initial);
  const [content, setContent] = useState<ProposalContent>(initial.content);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl = `${appUrl}/share/proposal/${p.share_token}`;
  const pdfUrl = `${appUrl}/api/share/proposal/${p.share_token}/pdf`;
  const theme = useMemo(() => brandTheme(p.brand), [p.brand]);

  function patch<K extends keyof Proposal>(key: K, value: Proposal[K]) {
    setP((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  }
  function patchContent(next: ProposalContent) {
    setContent(next);
    setDirty(true);
  }

  async function save(): Promise<Proposal | null> {
    setSaving(true);
    const r = await saveProposalAction(p.id, {
      title: p.title,
      brand: p.brand,
      accent_color: p.accent_color,
      client_name: p.client_name,
      client_contact_name: p.client_contact_name,
      client_contact_email: p.client_contact_email,
      content,
      discount: p.discount,
    });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      return null;
    }
    setP(r.proposal);
    setContent(r.proposal.content);
    setDirty(false);
    toast.success("Saved");
    return r.proposal;
  }

  async function draft() {
    if (dirty) {
      const saved = await save();
      if (!saved) return;
    }
    setDrafting(true);
    const r = await aiDraftAction(p.id);
    setDrafting(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setP(r.proposal);
    setContent(r.proposal.content);
    setDirty(false);
    if (r.usedAi) toast.success("Drafted with AI");
    else toast.message("AI draft unavailable", { description: r.reason });
  }

  async function send() {
    if (dirty) {
      const saved = await save();
      if (!saved) return;
    }
    if (!window.confirm("Mark this proposal as sent? This advances the deal to Proposal Sent and logs it on the deal.")) return;
    setSending(true);
    const r = await markSentAction(p.id);
    setSending(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setP(r.proposal);
    toast.success(r.stageAdvanced ? "Sent. Deal moved to Proposal Sent." : "Marked as sent");
  }

  async function remove() {
    if (!window.confirm("Delete this proposal? This cannot be undone.")) return;
    const r = await deleteProposalAction(p.id);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success("Deleted");
    router.push("/my/proposals");
  }

  function copyLink() {
    navigator.clipboard.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  function setBrand(brand: string) {
    const t = brandTheme(brand);
    setP((prev) => ({ ...prev, brand, accent_color: t.accent }));
    setDirty(true);
  }

  return (
    <div className="mx-auto max-w-3xl">
      {/* Header */}
      <div className="mb-5 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <StatusBadge status={p.status} />
          <span className="h-3 w-3 rounded-full" style={{ background: theme.accent }} title={theme.name} />
          <span className="text-[12px] text-muted-foreground">{theme.name}</span>
        </div>
        <input
          className={cn(inputCls, "text-lg font-semibold")}
          value={p.title}
          onChange={(e) => patch("title", e.target.value)}
          placeholder="Proposal title"
        />
      </div>

      {/* Action bar */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={saving || !dirty} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[13px] font-medium text-background disabled:opacity-40">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {dirty ? "Save" : "Saved"}
        </button>
        <button type="button" onClick={draft} disabled={drafting} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
          {drafting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Draft with AI
        </button>
        <button type="button" onClick={send} disabled={sending} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Mark as sent
        </button>
        <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary">
          <ExternalLink className="h-4 w-4" /> Client page
        </a>
        <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary">
          <FileText className="h-4 w-4" /> PDF
        </a>
        <button type="button" onClick={remove} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-rose-500">
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      </div>

      {/* Share link + tracking */}
      <div className="mb-6 rounded-xl border border-border bg-panel p-3">
        <div className="flex items-center gap-2">
          <input readOnly value={shareUrl} className={cn(inputCls, "flex-1 text-muted-foreground")} />
          <button type="button" onClick={copyLink} className="inline-flex flex-none items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary">
            {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy link"}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><Eye className="h-3.5 w-3.5" /> {p.view_count} {p.view_count === 1 ? "open" : "opens"}</span>
          {p.first_viewed_at ? <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> First opened {fmtDate(p.first_viewed_at)}</span> : <span>Not opened yet</span>}
          {p.last_viewed_at && p.last_viewed_at !== p.first_viewed_at ? <span>Last {fmtDate(p.last_viewed_at)}</span> : null}
          {p.accepted_at ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> Accepted by {p.accepted_by_name} {fmtDate(p.accepted_at)}
            </span>
          ) : null}
        </div>
      </div>

      {/* Deal + client meta */}
      <Block title="Proposal details">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Labeled label="Brand (delivering)">
            <select className={inputCls} value={p.brand ?? ""} onChange={(e) => setBrand(e.target.value)}>
              {!p.brand || BRAND_OPTIONS.includes(p.brand) ? null : <option value={p.brand}>{p.brand}</option>}
              {BRAND_OPTIONS.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Client name">
            <input className={inputCls} value={p.client_name ?? ""} onChange={(e) => patch("client_name", e.target.value)} />
          </Labeled>
          <Labeled label="Contact name">
            <input className={inputCls} value={p.client_contact_name ?? ""} onChange={(e) => patch("client_contact_name", e.target.value)} placeholder="Who receives this" />
          </Labeled>
          <Labeled label="Contact email">
            <input className={inputCls} type="email" value={p.client_contact_email ?? ""} onChange={(e) => patch("client_contact_email", e.target.value)} placeholder="name@company.com" />
          </Labeled>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Pulled from Monday deal {p.deal_id}. Monday stays the source of truth for the deal value.</p>
      </Block>

      {/* Intro */}
      <Block title="Intro">
        <textarea rows={3} className={cn(inputCls, "resize-y leading-relaxed")} value={content.intro ?? ""} onChange={(e) => patchContent({ ...content, intro: e.target.value })} placeholder="A short opening paragraph." />
      </Block>

      {/* Sections */}
      <Block title="Sections">
        <SectionsEditor sections={content.sections} onChange={(sections) => patchContent({ ...content, sections })} />
      </Block>

      {/* Investment */}
      <Block title="Investment">
        <LineItemsEditor items={content.lineItems} onChange={(lineItems) => patchContent({ ...content, lineItems })} currency={p.currency} />
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Labeled label="Discount (one-time)">
            <input type="number" min={0} className={inputCls} value={p.discount} onChange={(e) => patch("discount", Number(e.target.value))} />
          </Labeled>
          <div className="sm:pt-5">
            <TotalsBar content={content} discount={p.discount} currency={p.currency} />
          </div>
        </div>
      </Block>

      {/* Terms */}
      <Block title="Terms">
        <textarea rows={4} className={cn(inputCls, "resize-y leading-relaxed")} value={content.terms ?? ""} onChange={(e) => patchContent({ ...content, terms: e.target.value })} placeholder="Payment terms, validity, and what signed acceptance authorizes." />
      </Block>

      <div className="h-10" />
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
