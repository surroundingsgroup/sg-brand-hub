"use client";

// A forms-grid card that shares the brand intake link — the share/copy action
// that used to live in the Create (+) menu. Styled to match the other action
// cards on My Surroundings.

import { Send } from "lucide-react";
import { toast } from "sonner";

export function ShareIntakeCard() {
  async function share() {
    const url = `${window.location.origin}/intake`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Brand intake — Surroundings Group", url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Intake form link copied");
      }
    } catch {
      /* share sheet dismissed */
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      className="tile-glow group flex items-center gap-3 rounded-2xl border border-border/60 bg-panel p-3.5 text-left shadow-[0_1px_2px_rgba(16,10,0,0.04),0_8px_24px_-16px_rgba(16,10,0,0.08)] hover:border-foreground/25 md:p-4"
    >
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
        <Send className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold text-foreground">Share intake</span>
        <span className="block truncate text-[11.5px] text-muted-foreground">Send a client the brand link</span>
      </span>
    </button>
  );
}
