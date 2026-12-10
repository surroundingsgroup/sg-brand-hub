"use client";
// "Feedback" on a project: copy the client survey link to send yourself, or
// email it to the client from you in one click. The survey's thank-you screen
// then asks them for a Google review (sg-website app/feedback).

import { useState, useTransition } from "react";
import { Check, Copy, Loader2, MessageSquareHeart, Send } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { feedbackLinkCopiedAction, requestFeedbackAction } from "@/app/(internal)/client/[id]/feedback-actions";
import { defaultFeedbackNote, feedbackLink, firstName, projectTitle, type FeedbackAsk } from "@/lib/feedback/link";

function shortDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

const inputCls =
  "h-9 w-full rounded-md border border-input bg-panel px-2.5 text-[13px] text-foreground outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

export function FeedbackRequest({
  brandId,
  brandName,
  projectId,
  projectName,
  shootDate,
  projectAm,
  contactName,
  contactEmail,
  asked,
  ready,
  compact = false,
}: {
  brandId: string;
  brandName: string;
  projectId: string;
  projectName: string;
  shootDate: string | null;
  projectAm: string | null;
  contactName: string | null;
  contactEmail: string | null;
  asked: FeedbackAsk | null;
  // The project has wrapped: the button stands out until someone asks.
  ready: boolean;
  compact?: boolean;
}) {
  const project = projectTitle(projectName, brandName);
  const link = feedbackLink({ company: brandName, project, name: contactName, date: shootDate });
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(contactEmail ?? "");
  const [hi, setHi] = useState(firstName(contactName));
  const [note, setNote] = useState(defaultFeedbackNote(project));
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const base = { brandId, projectId, projectName, shootDate, projectAm };

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success("Link copied");
      void feedbackLinkCopiedAction(base);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it.");
    }
  }

  function send() {
    if (pending) return;
    startTransition(async () => {
      const res = await requestFeedbackAction({ ...base, to, greetingName: hi, note });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Feedback request sent to ${to.trim()}`);
      setOpen(false);
    });
  }

  const askedShort = asked ? `${asked.via === "email" ? "Asked" : "Link copied"} ${shortDate(asked.at)}` : null;
  const askedText = asked ? `${askedShort}${asked.by ? ` by ${firstName(asked.by)}` : ""}` : null;

  // On a phone the button leaves off who asked, so it fits beside Edit brief
  // and Comment; the dialog still says it.
  const trigger = asked ? (
    <span className="inline-flex items-center gap-1">
      <MessageSquareHeart className="h-3 w-3" />
      {compact ? (
        "Feedback"
      ) : (
        <>
          <span className="sm:hidden">{askedShort}</span>
          <span className="hidden sm:inline">{askedText}</span>
        </>
      )}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1">
      <MessageSquareHeart className="h-3 w-3" />
      {ready ? "Ask for feedback" : "Feedback"}
    </span>
  );

  const triggerCls = asked
    ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400"
    : ready
      ? "border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500"
      : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground";

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          // Inside a project row's <summary>: don't open or close the row.
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        title={asked ? `${askedText}${asked.to ? ` (to ${asked.to})` : ""}. Click to send again or copy the link.` : "Send the client the feedback survey"}
        className={`tap-target inline-flex flex-shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide transition-colors ${triggerCls}`}
      >
        {trigger}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-xl p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>Ask {brandName} for feedback</DialogTitle>
            <DialogDescription>
              {project}. They fill in a short survey for the team, then get asked for a Google review.
            </DialogDescription>
          </DialogHeader>

          {asked ? (
            <p className="rounded-md bg-secondary/60 px-3 py-2 text-[12.5px] text-foreground">
              {askedText}
              {asked.via === "email" && asked.to ? `, emailed to ${asked.to}` : ""}.
            </p>
          ) : null}

          <div>
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Send it yourself</div>
            <div className="flex gap-2">
              <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className={`${inputCls} font-mono text-[11.5px]`} />
              <button
                type="button"
                onClick={copy}
                className="inline-flex h-9 flex-shrink-0 items-center gap-1.5 rounded-md border border-border bg-panel px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-secondary"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Or email it from you</div>
            <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
              <label className="block">
                <span className="mb-1 block text-[12px] text-muted-foreground">To</span>
                <input value={to} onChange={(e) => setTo(e.target.value)} type="email" placeholder="client@company.com" className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] text-muted-foreground">Hi</span>
                <input value={hi} onChange={(e) => setHi(e.target.value)} placeholder="First name" className={inputCls} />
              </label>
            </div>
            <label className="mt-2 block">
              <span className="mb-1 block text-[12px] text-muted-foreground">Your note</span>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={2000} className={`${inputCls} h-auto py-2 leading-relaxed`} />
            </label>
            <p className="mt-1.5 text-[12px] text-muted-foreground">
              A &ldquo;Share your feedback&rdquo; button and your name go under the note. It comes from you at Surroundings Group, replies come to you, and you get a copy.
            </p>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={send}
                disabled={pending || !to.trim()}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-foreground px-4 text-[13px] font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                {pending ? "Sending…" : asked?.via === "email" ? "Send again" : "Send"}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
