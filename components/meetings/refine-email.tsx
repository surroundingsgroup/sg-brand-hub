"use client";

// "Refine this email" under the drafted follow-up: say how it should change
// ("shorter", "mention the Dec 8 renewal", "warmer opener") and the draft is
// rewritten in place, in the same voice and format. Each rewrite can be undone.

import { useRef, useState } from "react";
import { Loader2, Sparkles, Undo2, X } from "lucide-react";
import { toast } from "sonner";

const QUICK = ["Shorter", "Warmer", "More formal", "Tighter bullets", "Add dates to next steps"];

type Version = { subject: string; body: string };

export function RefineEmail({
  brandId,
  subject,
  body,
  rawNotes,
  clientName,
  pocName,
  onApply,
}: {
  brandId: string;
  subject: string;
  body: string;
  rawNotes: string;
  clientName: string;
  pocName: string | null;
  onApply: (next: Version) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ before: Version; said: string }[]>([]);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  async function refine(instruction: string) {
    const said = instruction.trim();
    if (!said || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/brand/${brandId}/meeting-notes/refine`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, body, instruction: said, raw_notes: rawNotes, client_name: clientName, poc_name: pocName }),
      });
      const json = (await res.json().catch(() => null)) as { subject?: string; body?: string; error?: string } | null;
      if (!res.ok || !json?.body) {
        toast.error(json?.error ?? "The rewrite didn't go through. Try again.");
        return;
      }
      setHistory((h) => [...h, { before: { subject, body }, said }]);
      onApply({ subject: json.subject ?? subject, body: json.body });
      setText("");
      setOpen(false);
    } catch {
      toast.error("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    onApply(last.before);
    setHistory((h) => h.slice(0, -1));
  }

  const last = history[history.length - 1];

  return (
    <div className="flex flex-col gap-2">
      {last && !open ? (
        <div className="flex items-center gap-2 rounded-lg bg-secondary/60 px-3 py-2 text-[12px] text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 flex-shrink-0 text-foreground/60" />
          <span className="min-w-0 flex-1 truncate">
            Refined: <span className="text-foreground">{last.said}</span>
          </span>
          <button type="button" onClick={undo} className="inline-flex items-center gap-1 font-semibold text-foreground hover:underline">
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
        </div>
      ) : null}

      {open ? (
        <div className="rounded-xl border border-border/80 bg-background p-3">
          <div className="mb-2 flex items-center justify-between">
            <label htmlFor="refine-email-input" className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              How should it change?
            </label>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <textarea
            id="refine-email-input"
            ref={boxRef}
            autoFocus
            rows={2}
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void refine(text);
              }
            }}
            placeholder="e.g. Shorter, lead with the shoot date, and ask Alex to confirm the location by Friday"
            className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70"
          />
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                disabled={busy}
                onClick={() => void refine(q)}
                className="h-6 rounded-full border border-border px-2.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground disabled:opacity-50"
              >
                {q}
              </button>
            ))}
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={() => void refine(text)}
              className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-full bg-foreground px-3 text-[12px] font-semibold text-background transition-opacity disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {busy ? "Rewriting" : "Refine"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-8 w-fit items-center gap-1.5 rounded-full border border-border px-3 text-[12px] font-semibold text-foreground transition-colors hover:border-foreground/40"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Refine this email
        </button>
      )}
    </div>
  );
}
