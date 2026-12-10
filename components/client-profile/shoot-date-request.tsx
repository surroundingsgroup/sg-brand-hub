"use client";
// The shoot date on a Projects row. Account managers don't move or cancel the
// Monday shoot themselves (that's the project coordinator's call) — clicking
// the date opens a short request popover: move the date, or request a cancel.
// Submitting posts the request to Monday, raises the board's AM-Request flag,
// and notifies Justin (coordinator) + Austin (creative lead).

import { useRef, useState, useTransition } from "react";
import { CalendarClock, Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatShoot } from "./project-date-editor";
import { requestProjectChangeAction } from "@/app/(internal)/client/[id]/project-actions";

export function ShootDateRequest({
  brandId,
  projectId,
  projectName,
  iso,
}: {
  brandId: string;
  projectId: string;
  projectName: string;
  iso: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"date" | "cancel">("date");
  const [date, setDate] = useState(iso ? iso.slice(0, 10) : "");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const dateRef = useRef<HTMLInputElement>(null);

  function submit() {
    const r = reason.trim();
    if (!r || pending) return;
    startTransition(async () => {
      const res = await requestProjectChangeAction({
        brandId,
        projectId,
        projectName,
        kind,
        requestedDate: kind === "date" ? date : undefined,
        reason: r,
      });
      if (!res.ok) {
        toast.error(`Couldn't send the request: ${res.error}`);
        return;
      }
      toast.success(
        kind === "cancel"
          ? "Cancellation request sent — Justin and Austin notified"
          : "Date-change request sent — Justin and Austin notified"
      );
      setReason("");
      setOpen(false);
      setKind("date");
    });
  }

  return (
    // stopPropagation (not preventDefault) keeps a click inside the popover from
    // toggling the project's <details> row, while leaving the native date
    // picker and the inputs working.
    <span
      className="relative inline-block"
      onMouseDown={(e) => open && e.stopPropagation()}
      onClick={(e) => open && e.stopPropagation()}
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title="Request a date change or cancellation (the coordinator makes it on Monday)"
        className="group/date inline-flex items-center gap-1 whitespace-nowrap border-b border-dashed border-transparent transition-colors hover:border-foreground/30 hover:text-foreground"
      >
        {iso ? formatShoot(iso) : "No date set"}
        <CalendarClock className="hidden h-3 w-3 opacity-0 transition-opacity group-hover/date:opacity-60 [@media(hover:hover)]:block" />
      </button>

      {open ? (
        <div className="absolute left-0 top-full z-20 mt-1 w-72 max-w-[80vw] rounded-lg border border-border/80 bg-background p-2.5 text-left shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Request a change</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* What kind of request */}
          <div className="mb-2.5 inline-flex rounded-lg border border-border bg-secondary/40 p-0.5 text-[11px] font-medium">
            {(["date", "cancel"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn(
                  "rounded-md px-2.5 py-1 transition-colors",
                  kind === k ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {k === "date" ? "Move date" : "Cancel shoot"}
              </button>
            ))}
          </div>

          {kind === "date" ? (
            <>
              <label className="mb-1 block text-[11px] text-muted-foreground">
                New date <span className="opacity-70">(optional)</span>
              </label>
              <input
                ref={dateRef}
                type="date"
                value={date}
                disabled={pending}
                onChange={(e) => setDate(e.target.value)}
                onClick={() => dateRef.current?.showPicker?.()}
                className="mb-2 w-full cursor-pointer rounded-md border border-border bg-panel px-2 py-1.5 text-[13px] text-foreground outline-none focus:border-foreground/40"
              />
            </>
          ) : null}

          <label className="mb-1 block text-[11px] text-muted-foreground">
            {kind === "cancel" ? "Why is it being cancelled?" : "Reason / client context"}
          </label>
          <textarea
            autoFocus
            rows={3}
            value={reason}
            disabled={pending}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={
              kind === "cancel"
                ? "e.g. Client cancelled the shoot — no longer running this activation."
                : "e.g. Client asked to push to the following week — weather on their end."
            }
            className="w-full resize-none rounded-md border border-border bg-panel px-2 py-1.5 text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-foreground/40"
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[10px] leading-tight text-muted-foreground/80">Justin &amp; Austin get tagged and notified.</span>
            <button
              type="button"
              disabled={pending || !reason.trim()}
              onClick={submit}
              className="inline-flex h-7 flex-shrink-0 items-center gap-1.5 rounded-full bg-foreground px-3 text-[12px] font-semibold text-background transition-opacity disabled:opacity-40"
            >
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {pending ? "Sending" : kind === "cancel" ? "Request cancel" : "Send request"}
            </button>
          </div>
        </div>
      ) : null}
    </span>
  );
}
