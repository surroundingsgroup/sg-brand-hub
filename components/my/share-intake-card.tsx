"use client";

// A forms-grid card on My Surroundings: send a client their brand intake.
// Opens the picker (choose the client or deal first) instead of copying the
// old general /intake link, so every answer lands on the right record.

import { useState } from "react";
import { Send } from "lucide-react";
import { BrandFormPickerDialog } from "@/components/brand-form/brand-form-picker";

export function ShareIntakeCard() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tile-glow group flex items-center gap-3 rounded-2xl border border-border/60 bg-panel p-3.5 text-left shadow-[0_1px_2px_rgba(16,10,0,0.04),0_8px_24px_-16px_rgba(16,10,0,0.08)] hover:border-foreground/25 md:p-4"
      >
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
          <Send className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-bold text-foreground">Brand intake</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">Send it to a client or deal</span>
        </span>
      </button>
      <BrandFormPickerDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
