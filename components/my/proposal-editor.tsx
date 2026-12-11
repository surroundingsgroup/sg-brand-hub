"use client";

// Internal proposal editor. Loads with the proposal built from a deal, lets the
// rep edit every part, draft narrative with AI, and send it (which ties back to
// the Monday deal). The client-facing page reads the same record by share token.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Sparkles, Save, Send, Trash2, ExternalLink, Copy, Check, X, FileText, Eye, Clock, CheckCircle2, Loader2, Lock, Mail, RotateCcw, PenLine, Plus } from "lucide-react";
import { SectionsEditor, LineItemsEditor, TotalsBar, StatusBadge, TermsEditor, TabsBar, newTab, inputCls } from "@/components/my/proposal-blocks";
import { money } from "@/lib/proposals/totals";
import { BRAND_PICKER_THEMES, brandTheme } from "@/lib/proposals/branding";
import type { EmailResult } from "@/lib/proposals/email";
import { allLineItems, proposalTabs, type Proposal, type ProposalContent, type ProposalTab, type SectionEngagement } from "@/lib/proposals/types";
import { saveProposalAction, aiDraftAction, markSentAction, emailProposalAction, reviseProposalAction, countersignProposalAction, deleteProposalAction, renameProposalWithAiAction } from "@/app/(internal)/my/proposals/actions";
import { cn } from "@/lib/utils";

const BRAND_OPTIONS = BRAND_PICKER_THEMES.map((t) => t.legalName);

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function describeEmail(email: EmailResult): string {
  if (email.sent) return "emailed to the client";
  switch (email.reason) {
    case "no_recipient":
      return "no contact email on file, so copy the link to send it";
    case "email_not_configured":
      return "email is not set up yet, so copy the link to send it";
    default:
      return "the email did not go through, so copy the link to send it";
  }
}

function fmtSecs(s: number): string {
  if (s < 60) return `${Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return r ? `${m}m ${r}s` : `${m}m`;
}

export function ProposalEditor({ initial, appUrl, engagement = [] }: { initial: Proposal; appUrl: string; engagement?: SectionEngagement[] }) {
  const router = useRouter();
  const [p, setP] = useState<Proposal>(initial);
  const [content, setContent] = useState<ProposalContent>(initial.content);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [sending, setSending] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [revising, setRevising] = useState(false);
  const [countersign, setCountersign] = useState("");
  const [countersigning, setCountersigning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [recipient, setRecipient] = useState<"signer" | "contact" | "both">("signer");
  const [activeTab, setActiveTab] = useState(0);

  const shareUrl = `${appUrl}/share/proposal/${p.share_token}`;
  const pdfUrl = `${appUrl}/api/share/proposal/${p.share_token}/pdf`;
  const theme = useMemo(() => brandTheme(p.brand), [p.brand]);
  const locked = p.status !== "draft";
  const closed = p.status === "accepted" || p.status === "declined";

  // When accepted, the optional add-ons the client did and didn't include. Null
  // when the proposal had no client-selectable items (nothing to choose).
  const acceptedChoice = useMemo(() => {
    if (p.status !== "accepted") return null;
    const opts = allLineItems(content).filter((li) => li.selectable);
    if (!opts.length) return null;
    return { opts, chosen: new Set(content.acceptedSelection ?? []) };
  }, [p.status, content]);

  const signerEmail = (p.signer_email ?? "").trim();
  const contactEmail = (p.client_contact_email ?? "").trim();
  const secondaryEmail = (p.secondary_contact_email ?? "").trim();
  const canEmail = !!(signerEmail || contactEmail || secondaryEmail);
  const showRecipientPick = !!(signerEmail && contactEmail);
  // Mirror the server's recipientsFor: the picker drives the primary recipient,
  // and the secondary contact is always added when set.
  const primaryRecipients = recipient === "contact" ? [contactEmail] : recipient === "both" ? [signerEmail, contactEmail] : [signerEmail || contactEmail];
  const recipientList = Array.from(new Set([...primaryRecipients, secondaryEmail].filter(Boolean)));
  const recipientLabel = recipientList.join(", ");

  function patch<K extends keyof Proposal>(key: K, value: Proposal[K]) {
    setP((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  }
  function patchContent(next: ProposalContent) {
    setContent(next);
    setDirty(true);
  }

  // Tabs. A proposal is tabbed only when content.tabs is non-empty; the scope +
  // line items shown below the tab bar belong to the active tab. When flat, these
  // read/write the top-level sections/lineItems exactly as before.
  const tabs = proposalTabs(content);
  const active = tabs ? Math.min(activeTab, tabs.length - 1) : 0;
  const curSections = tabs ? tabs[active].sections : content.sections;
  const curLineItems = tabs ? tabs[active].lineItems : content.lineItems;

  function setCurSections(sections: ProposalContent["sections"]) {
    if (tabs) patchContent({ ...content, tabs: tabs.map((t, i) => (i === active ? { ...t, sections } : t)) });
    else patchContent({ ...content, sections });
  }
  function setCurLineItems(lineItems: ProposalContent["lineItems"]) {
    if (tabs) patchContent({ ...content, tabs: tabs.map((t, i) => (i === active ? { ...t, lineItems } : t)) });
    else patchContent({ ...content, lineItems });
  }
  function setTabs(next: ProposalTab[]) {
    patchContent({ ...content, tabs: next.length ? next : undefined });
  }
  // First "Add tab" wraps the current flat scope + items as tab 1, then adds an
  // empty tab 2 and switches to it. After that, it just appends a new empty tab.
  function addTab() {
    if (tabs) {
      patchContent({ ...content, tabs: [...tabs, newTab(`Tab ${tabs.length + 1}`)] });
      setActiveTab(tabs.length);
    } else {
      // Tab 1 inherits the flat proposal's explicit contract kind so wrapping
      // never silently reclassifies it (the empty Tab 2 stays inferred).
      const first: ProposalTab = { id: `tab${Math.random().toString(36).slice(2, 8)}`, label: "Tab 1", sections: content.sections, lineItems: content.lineItems, termsKind: content.termsKind };
      patchContent({ ...content, tabs: [first, newTab("Tab 2")], sections: [], lineItems: [] });
      setActiveTab(1);
    }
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
      secondary_contact_name: p.secondary_contact_name,
      secondary_contact_email: p.secondary_contact_email,
      signer_name: p.signer_name,
      signer_email: p.signer_email,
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

  // AI-name the proposal in the house convention. Persists the title on its own
  // (it's internal metadata, not frozen client content) and updates only the
  // title locally so any in-progress content edits are left alone.
  async function renameWithAi() {
    setRenaming(true);
    const r = await renameProposalWithAiAction(p.id);
    setRenaming(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setP((prev) => ({ ...prev, title: r.proposal.title }));
    toast.success("Renamed");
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

  // Two ways to send, both of which freeze the content and advance the deal:
  // email the client directly, or just mark it sent and copy the link to share
  // it yourself.
  async function send(sendEmail: boolean) {
    const prompt = sendEmail
      ? `Email this proposal to ${recipientLabel || "the client"} and mark it sent? This freezes the content, advances the deal, and logs it.`
      : "Mark this proposal as sent and copy the client link? This freezes the content, advances the deal, and logs it.";
    if (!window.confirm(prompt)) return;
    // Copy-link path: write the clipboard HERE, before the save + markSent
    // round-trips below. The share URL is stable, so copying it up front is
    // safe — and it has to happen now, while the click's user activation is
    // still live. A clipboard write after those awaits is silently rejected by
    // the browser, which is why the link never actually landed.
    let didCopy = false;
    if (!sendEmail) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        didCopy = true;
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      } catch {
        // clipboard blocked/unavailable; the link is in the field above to copy by hand
      }
    }
    if (dirty) {
      const saved = await save();
      if (!saved) return;
    }
    setSending(true);
    const r = await markSentAction(p.id, { sendEmail, recipient });
    setSending(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setP(r.proposal);
    if (sendEmail) {
      toast.success(`Sent, ${describeEmail(r.email)}.${r.stageAdvanced ? " Deal moved to Proposal Sent." : ""}`);
    } else {
      const stage = r.stageAdvanced ? " Deal moved to Proposal Sent." : "";
      if (didCopy) toast.success(`Marked sent, link copied.${stage}`);
      else toast.success(`Marked sent. Copy the link from the field above.${stage}`);
    }
  }

  async function email() {
    setEmailing(true);
    const r = await emailProposalAction(p.id, { recipient });
    setEmailing(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    if (r.email.sent) toast.success(`Emailed to ${recipientLabel || "the client"}`);
    else toast.message("Email not sent", { description: describeEmail(r.email) });
  }

  async function revise() {
    if (!window.confirm("Re-open this proposal for editing? The client link shows a draft until you send it again.")) return;
    setRevising(true);
    const r = await reviseProposalAction(p.id);
    setRevising(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setP(r.proposal);
    setContent(r.proposal.content);
    setDirty(false);
    toast.success("Re-opened for editing");
  }

  async function doCountersign() {
    if (!countersign.trim()) {
      toast.error("Type your name to countersign.");
      return;
    }
    setCountersigning(true);
    const r = await countersignProposalAction(p.id, countersign.trim());
    setCountersigning(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setP(r.proposal);
    toast.success(r.dealWon ? "Countersigned — deal moved to Won" : "Countersigned");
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

  // The client page and PDF render the saved record, so persist pending edits
  // first (like send/email do) or they'd show stale content. Open the tab inside
  // the click so it isn't popup-blocked, then point it at the fresh page.
  async function openPreview(url: string) {
    if (!dirty) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    const w = window.open("about:blank", "_blank");
    const saved = await save();
    if (!saved) {
      w?.close();
      return;
    }
    if (w) w.location.href = url;
    else window.open(url, "_blank", "noopener,noreferrer");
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
        <div className="flex items-center gap-2">
          <input
            className={cn(inputCls, "text-lg font-semibold")}
            value={p.title}
            onChange={(e) => patch("title", e.target.value)}
            placeholder="Proposal title"
          />
          <button
            type="button"
            onClick={renameWithAi}
            disabled={renaming}
            title="Rename in the house convention (Client | What it is) using AI"
            className="inline-flex flex-none items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50"
          >
            {renaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span className="hidden sm:inline">Rename with AI</span>
          </button>
        </div>
      </div>

      {/* Action bar */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {!locked ? (
          <>
            <button type="button" onClick={save} disabled={saving || !dirty} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[13px] font-medium text-background disabled:opacity-40">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {dirty ? "Save" : "Saved"}
            </button>
            <button type="button" onClick={draft} disabled={drafting} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
              {drafting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Draft with AI
            </button>
            {showRecipientPick ? (
              <select value={recipient} onChange={(e) => setRecipient(e.target.value as "signer" | "contact" | "both")} className="rounded-lg border border-border bg-panel px-2 py-2 text-[13px] text-foreground" title="Who gets the email">
                <option value="signer">To signer</option>
                <option value="contact">To contact</option>
                <option value="both">To both</option>
              </select>
            ) : null}
            {canEmail ? (
              <button type="button" onClick={() => send(true)} disabled={sending} title={`Email to ${recipientLabel}`} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Email to client
              </button>
            ) : null}
            <button type="button" onClick={() => send(false)} disabled={sending} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />} Copy link &amp; mark sent
            </button>
          </>
        ) : !closed ? (
          <>
            <button type="button" onClick={revise} disabled={revising} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[13px] font-medium text-background disabled:opacity-50">
              {revising ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Revise
            </button>
            {showRecipientPick ? (
              <select value={recipient} onChange={(e) => setRecipient(e.target.value as "signer" | "contact" | "both")} className="rounded-lg border border-border bg-panel px-2 py-2 text-[13px] text-foreground" title="Who gets the email">
                <option value="signer">To signer</option>
                <option value="contact">To contact</option>
                <option value="both">To both</option>
              </select>
            ) : null}
            {canEmail ? (
              <button type="button" onClick={email} disabled={emailing} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
                {emailing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Email client
              </button>
            ) : null}
          </>
        ) : null}
        <button type="button" onClick={() => openPreview(shareUrl)} disabled={saving} title={dirty ? "Saves your changes, then opens the client page" : "Open the client page"} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
          <ExternalLink className="h-4 w-4" /> Client page
        </button>
        <button type="button" onClick={() => openPreview(pdfUrl)} disabled={saving} title={dirty ? "Saves your changes, then opens the PDF" : "Open the PDF"} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground hover:bg-secondary disabled:opacity-50">
          <FileText className="h-4 w-4" /> PDF
        </button>
        <button type="button" onClick={remove} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-rose-500">
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      </div>

      {locked ? (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-border bg-secondary/40 px-3.5 py-3 text-[13px] text-muted-foreground">
          <Lock className="mt-0.5 h-4 w-4 flex-none" />
          <span>
            {closed
              ? `This proposal is ${p.status} and read only.`
              : "Sent and locked so it matches what the client sees. Choose Revise to edit, which reopens it as a draft until you send again."}
          </span>
        </div>
      ) : null}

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
        {engagement.length ? (
          <div className="mt-3 border-t border-border pt-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> Time on sections
            </div>
            <div className="space-y-1">
              {engagement.map((e) => (
                <div key={e.sectionId} className="flex items-center justify-between text-[12px]">
                  <span className="truncate pr-3 text-foreground/80">{e.title || e.sectionId}</span>
                  <span className="flex-none font-medium text-foreground">{fmtSecs(e.seconds)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* What the client included — the optional add-ons chosen at acceptance.
          The Investment section below shows the offered config; this shows the
          accepted package, so there's no ambiguity about what was actually bought. */}
      {acceptedChoice ? (
        <div className="mb-6 rounded-xl border border-border bg-secondary/30 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5" /> What the client included
          </div>
          <ul className="mt-2.5 space-y-1.5">
            {acceptedChoice.opts.map((li) => {
              const inc = acceptedChoice.chosen.has(li.id);
              const amt = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
              return (
                <li key={li.id} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className={cn("inline-flex min-w-0 items-center gap-1.5", inc ? "text-foreground" : "text-muted-foreground")}>
                    {inc ? <Check className="h-3.5 w-3.5 flex-none text-emerald-600 dark:text-emerald-400" /> : <X className="h-3.5 w-3.5 flex-none text-muted-foreground" />}
                    <span className={cn("truncate", !inc && "line-through")}>{li.label || "Option"}</span>
                  </span>
                  <span className={cn("flex-none", inc ? "font-medium text-foreground" : "text-muted-foreground")}>
                    {inc ? `${money(amt, p.currency)}${li.recurring ? "/mo" : ""}` : "Not added"}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-2.5 flex items-center justify-between border-t border-border pt-2.5 text-[13px]">
            <span className="font-semibold text-foreground">Accepted total</span>
            <span className="font-bold text-foreground">
              {money(p.total, p.currency)}
              {p.recurring_total > 0 ? ` + ${money(p.recurring_total, p.currency)}/mo` : ""}
            </span>
          </div>
        </div>
      ) : null}

      {/* Agency countersignature (after the client accepts) */}
      {p.status === "accepted" ? (
        <div className="mb-6 rounded-xl border border-emerald-500/40 bg-emerald-500/[0.06] p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-emerald-700 dark:text-emerald-300">
            <PenLine className="h-3.5 w-3.5" /> Agency countersignature
          </div>
          {p.countersigned_at ? (
            <p className="mt-2 text-[13px] text-foreground">
              Countersigned by <span className="font-semibold">{p.countersigned_by_name}</span> on {fmtDate(p.countersigned_at)}. This proposal is fully executed.
            </p>
          ) : (
            <>
              <p className="mt-1 text-[12px] text-muted-foreground">The client accepted on {fmtDate(p.accepted_at)}. Countersign to finalize.</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  className={cn(inputCls, "max-w-xs flex-1")}
                  style={{ fontFamily: "Georgia, serif", fontStyle: "italic" }}
                  value={countersign}
                  onChange={(e) => setCountersign(e.target.value)}
                  placeholder="Type your name to sign"
                />
                <button type="button" onClick={doCountersign} disabled={countersigning} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-medium text-white disabled:opacity-50">
                  {countersigning ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />} Countersign
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0 disabled:opacity-80">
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
          <Labeled label="Second contact name (optional)">
            <input className={inputCls} value={p.secondary_contact_name ?? ""} onChange={(e) => patch("secondary_contact_name", e.target.value)} placeholder="Also emailed this proposal" />
          </Labeled>
          <Labeled label="Second contact email (optional)">
            <input className={inputCls} type="email" value={p.secondary_contact_email ?? ""} onChange={(e) => patch("secondary_contact_email", e.target.value)} placeholder="second@company.com" />
          </Labeled>
          <Labeled label="Signer name (if different)">
            <input className={inputCls} value={p.signer_name ?? ""} onChange={(e) => patch("signer_name", e.target.value)} placeholder="Who signs, if not the contact" />
          </Labeled>
          <Labeled label="Signer email (if different)">
            <input className={inputCls} type="email" value={p.signer_email ?? ""} onChange={(e) => patch("signer_email", e.target.value)} placeholder="signer@company.com" />
          </Labeled>
          <Labeled label="Offer valid through (optional)">
            <input
              className={inputCls}
              type="date"
              value={content.validUntil ?? ""}
              onChange={(e) => patchContent({ ...content, validUntil: e.target.value || undefined })}
            />
          </Labeled>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Pulled from Monday deal {p.deal_id}. Monday stays the source of truth for the deal value. Add a second contact to email the proposal to two people at once — they receive it but don't sign. Set a signer when the point of contact is not the one who signs; the sign page is pre-filled with them, and you can email the signer, the contact, or both.</p>
      </Block>

      {/* Tabs — optional. One agreement, but each tab is its own offering with its
          own scope + investment. Added here; the client sees them as tabs on the
          share page. "Add tab" on a flat proposal wraps its current content as the
          first tab. */}
      {tabs ? (
        <section className="mb-4">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Tabs</h2>
          <TabsBar tabs={tabs} active={active} onActive={setActiveTab} onChange={setTabs} onAdd={addTab} />
          <p className="text-[11px] text-muted-foreground">Each tab is a separate offering (its own scope + investment) under one contract and one signature. Totals below are the combined total across all tabs.</p>
        </section>
      ) : null}

      {/* Sections — of the active tab when tabbed, else the whole proposal. */}
      <Block title={tabs ? `${tabs[active].label || `Tab ${active + 1}`} — Sections` : "Sections"}>
        <SectionsEditor sections={curSections} onChange={setCurSections} />
      </Block>

      {/* Investment — of the active tab when tabbed. The discount + totals below are
          always the combined grand total across every tab. */}
      <Block title={tabs ? `${tabs[active].label || `Tab ${active + 1}`} — Investment` : "Investment"}>
        <LineItemsEditor items={curLineItems} onChange={setCurLineItems} currency={p.currency} />
        {!tabs ? (
          <button type="button" onClick={addTab} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground">
            <Plus className="h-4 w-4" /> Organize into tabs
          </button>
        ) : null}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Labeled label="Discount (one-time)">
            <input type="number" min={0} className={inputCls} value={p.discount} onChange={(e) => patch("discount", Number(e.target.value))} />
          </Labeled>
          <div className="sm:pt-5">
            <TotalsBar content={content} discount={p.discount} currency={p.currency} />
          </div>
        </div>
      </Block>

      {/* Terms — standard by default; switch the variant or edit the copy for exceptions */}
      <Block title="Contract terms">
        <TermsEditor content={content} clientName={p.client_name} brand={p.brand} onChange={patchContent} />
      </Block>
      </fieldset>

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
