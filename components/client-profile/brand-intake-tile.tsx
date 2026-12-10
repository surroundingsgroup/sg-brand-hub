"use client";

// Brand intake tile on the client page: "did this client get the brand form,
// and did they fill it in?" Shown for new clients until their intake is in,
// and for any client it was sent to (SI Yachts was sold 2026-12-07 and sat
// with no form sent for days because nobody could see it).
//
//   • Not sent yet       — Send it (from you, you're copied) or copy the link.
//   • Sent, waiting      — when and to whom, Resend, Copy link.
//   • Submitted          — the client filled it in; review the brand.
//
// The same state shows on the deal (deal drawer → Brand intake), since it's
// the same record and the same link.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, Copy, Loader2, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { Tile } from "./tile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Props = {
  brandId: string;
  brandName: string;
  /** The client submitted and the record is waiting for review. */
  submitted: boolean;
  pocName: string | null;
  pocEmail: string | null;
  intakeSentAt: string | null;
  intakeSentTo: string | null;
  intakeUrl: string;
  subject: string;
  defaultNote: string;
};

function formatSent(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

export function BrandIntakeTile(props: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [to, setTo] = useState(props.pocEmail ?? props.intakeSentTo ?? "");
  const [note, setNote] = useState(props.defaultNote);

  const wasSent = !!props.intakeSentAt;
  const waitingDays = props.intakeSentAt
    ? Math.max(0, Math.floor((Date.now() - new Date(props.intakeSentAt).getTime()) / 86400000))
    : 0;

  async function copy() {
    try {
      await navigator.clipboard.writeText(props.intakeUrl);
      toast.success("Intake link copied");
    } catch {
      toast.error("Couldn't copy. Open the form and copy its address.");
      return;
    }
    // The first copy counts as sending it.
    if (!wasSent) {
      await fetch(`/api/brand/${props.brandId}/send-intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ copied: true }),
      }).catch(() => {});
      startTransition(() => router.refresh());
    }
  }

  async function send() {
    if (!to.trim()) {
      toast.error("Add the client's email address.");
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/brand/${props.brandId}/send-intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: to.trim(), note }),
      });
      if (!res.ok) {
        const { error } = (await res.json().catch(() => ({ error: "Send failed." }))) as { error?: string };
        toast.error(error ?? "Couldn't send the brand intake.");
        return;
      }
      toast.success(`Brand intake sent to ${to.trim()}`);
      setOpen(false);
      startTransition(() => router.refresh());
    } catch {
      toast.error("Network error. Try again.");
    } finally {
      setSending(false);
    }
  }

  const chip = props.submitted ? (
    <StatusChip tone="emerald" icon={<CheckCircle2 className="h-3 w-3" />}>
      Submitted · ready for review
    </StatusChip>
  ) : wasSent ? (
    <StatusChip tone="neutral" icon={<Clock className="h-3 w-3" />}>
      {props.intakeSentTo ? "Sent" : "Link copied"} {formatSent(props.intakeSentAt!)}
      {waitingDays > 0 ? ` · waiting ${waitingDays}d` : ""}
    </StatusChip>
  ) : (
    <StatusChip tone="amber-dashed">Not sent yet</StatusChip>
  );

  return (
    <>
      <Tile
        label="Brand intake"
        icon={<Mail className="h-3.5 w-3.5" />}
        sublabel={wasSent && props.intakeSentTo && !props.submitted ? `Sent to ${props.intakeSentTo}` : undefined}
      >
        <div className="flex flex-col gap-3">
          <div>{chip}</div>

          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            {props.submitted
              ? "The client filled in the form. Open the brand to review it and approve."
              : wasSent
                ? "Waiting on the client to submit. Resend if they say they haven't seen it."
                : "The client's logos, colors, fonts, voice and audience. Send it now; their answers land on this record."}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {props.submitted ? (
              <Button asChild className="gap-1.5">
                <a href={`/brand/${props.brandId}?from=client`}>Review the brand</a>
              </Button>
            ) : (
              <Button type="button" variant={wasSent ? "outline" : "default"} onClick={() => setOpen(true)} className="gap-1.5">
                <Send className="h-3.5 w-3.5" />
                {wasSent ? "Resend" : "Send brand intake"}
              </Button>
            )}
            {!props.submitted ? (
              <button
                type="button"
                onClick={copy}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                title={props.intakeUrl}
              >
                <Copy className="h-3 w-3" />
                Copy link
              </button>
            ) : null}
          </div>
        </div>
      </Tile>

      <Dialog open={open} onOpenChange={(v) => !sending && setOpen(v)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-xl p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>
              {wasSent ? "Resend" : "Send"} the brand intake to {props.brandName}
            </DialogTitle>
            <DialogDescription>
              Goes out from you, and you&apos;re copied. Their answers and logos land on this client record, never a new one.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <Field label="To">
              <Input
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="client@company.com"
                disabled={sending}
              />
              {props.pocName ? (
                <p className="text-[11px] text-muted-foreground">
                  Contact on file: <span className="text-foreground">{props.pocName}</span>
                </p>
              ) : null}
            </Field>

            <Field label="Note" helper={`Subject: ${props.subject}. An Open the brand form button goes below your note.`}>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={6} maxLength={4000} disabled={sending} />
            </Field>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={sending}>
              Cancel
            </Button>
            <Button type="button" onClick={send} disabled={sending || !note.trim()} className="gap-1.5">
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatusChip({
  tone,
  icon,
  children,
}: {
  tone: "emerald" | "neutral" | "amber-dashed";
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  const cls =
    tone === "emerald"
      ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
      : tone === "neutral"
        ? "border border-border bg-secondary text-foreground/75"
        : "border border-dashed border-amber-400/70 bg-amber-500/10 text-amber-800 dark:text-amber-300";
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${cls}`}>{icon}{children}</span>;
}

function Field({ label, helper, children }: { label: string; helper?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-[11px] font-medium text-foreground">{label}</label>
      {children}
      {helper ? <p className="text-[11px] leading-relaxed text-muted-foreground">{helper}</p> : null}
    </div>
  );
}
