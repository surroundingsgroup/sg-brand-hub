"use client";

// Brand intake block inside the deal drawer. The sales cycle is when the
// client's logos, colors and voice should come in: for the pitch, and at the
// latest when the deal is won. Email the form to the deal's contact (from
// you, you're copied) or copy the link; either way their answers land on the
// one client record for this deal, which the Won build adopts.

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ClipboardCheck, Copy, Loader2, Palette, Send, X } from "lucide-react";
import {
  loadDealIntakeAction,
  sendDealIntakeAction,
  copyDealIntakeLinkAction,
  type DealIntakeView,
} from "@/app/(internal)/my/pipeline/intake-actions";
import { cn } from "@/lib/utils";

const LATE = ["Proposal Sent", "Negotiation", "Won"];

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}
function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}
const firstName = (s: string | null) => (s || "").trim().split(/\s+/)[0] || "";

const fieldCls =
  "w-full rounded-lg border border-border bg-background px-2.5 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-60";

export function DealBrandIntake({
  dealId,
  stage,
  onChange,
}: {
  dealId: string;
  stage: string;
  /** Tell the board the card's intake state changed. */
  onChange?: (state: "none" | "sent" | "in") => void;
}) {
  const [view, setView] = useState<DealIntakeView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);

  // Reload when the stage changes too: the default note is written for the
  // pitch before Won and for kickoff after.
  useEffect(() => {
    let alive = true;
    setLoadError(null);
    loadDealIntakeAction(dealId).then((r) => {
      if (!alive) return;
      if (r.ok) setView(r.intake);
      else setLoadError(r.error);
    });
    return () => {
      alive = false;
    };
  }, [dealId, stage]);

  if (stage === "Lost") return null;

  function openCompose() {
    if (!view) return;
    setTo(view.contactEmail || view.sentTo || "");
    setNote(view.note);
    setComposing(true);
  }

  async function send() {
    if (sending) return;
    setSending(true);
    const r = await sendDealIntakeAction(dealId, { to, note });
    setSending(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setView(r.intake);
    onChange?.("sent");
    setComposing(false);
    toast.success(`Brand intake sent to ${to.trim()}`);
  }

  async function copy() {
    if (copying || !view) return;
    const done = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success("Intake link copied");
    };
    // The record (and so the link) exists: copy straight away.
    if (view.link && view.sentAt) {
      try {
        await navigator.clipboard.writeText(view.link);
        done();
      } catch {
        toast.error("Couldn't copy. Select the link below and copy it.");
      }
      return;
    }
    // First copy: the server makes the record, then we copy its link. Safari
    // only allows a delayed copy through a ClipboardItem promise.
    setCopying(true);
    const pending = copyDealIntakeLinkAction(dealId);
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": pending.then((r) => {
              if (!r.ok) throw new Error(r.error);
              return new Blob([r.url], { type: "text/plain" });
            }),
          }),
        ]);
      } else {
        const r = await pending;
        if (!r.ok) throw new Error(r.error);
        await navigator.clipboard.writeText(r.url);
      }
      done();
    } catch {
      const r = await pending;
      if (!r.ok) toast.error(r.error);
      else toast.message("Link ready. Select it below and copy it.");
    }
    const r = await pending;
    if (r.ok) {
      setView(r.intake);
      onChange?.("sent");
    }
    setCopying(false);
  }

  const header = (chip: React.ReactNode) => (
    <div className="mb-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        <Palette className="h-3.5 w-3.5" /> Brand intake
      </div>
      {chip}
    </div>
  );

  if (loadError) {
    return (
      <div className="border-t border-border pt-4">
        {header(null)}
        <p className="text-[12px] text-muted-foreground">Couldn&apos;t load the brand intake: {loadError}</p>
      </div>
    );
  }
  if (!view) {
    return (
      <div className="border-t border-border pt-4">
        {header(null)}
        <p className="py-1 text-[12px] text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const late = LATE.includes(stage);
  const sent = !!view.sentAt;
  const clientHref = view.brandId ? `/client/${view.brandId}` : null;

  // Received, or an established client whose brand is already on file.
  if (view.onFile) {
    return (
      <div className="border-t border-border pt-4">
        {header(
          view.receivedAt ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> {view.receivedVia === "team" ? "On file" : "Received"} {shortDate(view.receivedAt)}
            </span>
          ) : null
        )}
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-panel px-3 py-2.5">
          <p className="min-w-0 text-[12px] text-muted-foreground">
            {view.receivedAt
              ? view.receivedVia === "team"
                ? `${view.brandName ?? "This client"}'s brand was filled in and approved in Surroundings.`
                : `${view.brandName ?? "The client"} filled in their brand form.`
              : `${view.brandName ?? "This client"} is already a client. Their brand is on file.`}
          </p>
          {clientHref ? (
            <a href={clientHref} className="flex-none text-[12px] font-medium text-foreground underline-offset-2 hover:underline">
              Open client
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  const chip = sent ? (
    <span className="text-[11px] text-muted-foreground">
      {view.sentTo ? "Sent" : "Link copied"} {shortDate(view.sentAt!)}
      {daysSince(view.sentAt!) > 0 ? ` · waiting ${daysSince(view.sentAt!)}d` : ""}
    </span>
  ) : late ? (
    <span className="rounded-full border border-dashed border-amber-400/70 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 dark:text-amber-300">
      Not sent
    </span>
  ) : null;

  const lead = sent
    ? view.sentTo
      ? `Sent to ${view.sentTo}. Their answers land on ${view.brandName ?? "their client record"}.`
      : `Link copied for ${view.brandName ?? "the client"}. Their answers land on their client record.`
    : stage === "Won"
      ? "Won. Send the brand form now so the team has their logos, colors and voice before kickoff."
      : late
        ? "Get their logos, colors and voice now, so what you pitch already looks like them, and it's ready the day they sign."
        : "Send the brand form any time. It's worth having in by the proposal.";

  const contactFirst = firstName(view.contactName);

  return (
    <div className="border-t border-border pt-4">
      {header(chip)}
      <div
        className={cn(
          "rounded-xl border p-3",
          !sent && late ? "border-amber-400/50 bg-amber-500/[0.06]" : "border-border bg-panel"
        )}
      >
        {view.blocker ? (
          <p className="text-[12px] text-muted-foreground">{view.blocker}</p>
        ) : (
          <>
            <p className="text-[12px] leading-snug text-muted-foreground">{lead}</p>

            {!composing ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openCompose}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold transition-opacity hover:opacity-90",
                    sent ? "border border-border bg-panel text-foreground hover:bg-secondary" : "bg-foreground text-background"
                  )}
                >
                  <Send className="h-3.5 w-3.5" />
                  {sent ? "Resend" : contactFirst ? `Email it to ${contactFirst}` : "Email it"}
                </button>
                <button
                  type="button"
                  onClick={copy}
                  disabled={copying}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-secondary disabled:opacity-60"
                >
                  {copying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : copied ? (
                    <ClipboardCheck className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "Copied" : "Copy link"}
                </button>
                {clientHref && sent ? (
                  <a href={clientHref} className="ml-auto text-[12px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                    Open client
                  </a>
                ) : null}
              </div>
            ) : (
              <div className="mt-2.5 space-y-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-muted-foreground">To</span>
                  <input
                    type="email"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    placeholder="client@company.com"
                    disabled={sending}
                    className={fieldCls}
                    autoFocus={!to}
                  />
                  {!view.contactEmail ? (
                    <span className="mt-1 block text-[11px] text-muted-foreground">
                      No email on the deal&apos;s point of contact. Type it in, or add the contact below.
                    </span>
                  ) : null}
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-muted-foreground">Note</span>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={6}
                    maxLength={4000}
                    disabled={sending}
                    className={cn(fieldCls, "resize-y leading-snug")}
                  />
                </label>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Subject: {view.subject}. Sent from you with an Open the brand form button; replies come to you and you&apos;re copied.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={send}
                    disabled={sending || !to.trim() || !note.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposing(false)}
                    disabled={sending}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-[12.5px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" /> Cancel
                  </button>
                </div>
              </div>
            )}

            {view.link && sent && !composing ? (
              <input
                readOnly
                value={view.link}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Brand intake link"
                className="mt-2.5 w-full truncate rounded-md border border-border bg-background px-2 py-1.5 font-mono text-[11px] text-muted-foreground"
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
