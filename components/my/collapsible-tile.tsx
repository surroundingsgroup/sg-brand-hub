"use client";

// A Tile that stays collapsed to a single button row until you open it — used
// to keep long inline forms (new deal, case study) from stretching the page,
// especially on mobile. Matches the look of <Tile>.

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export function CollapsibleTile({
  label,
  icon,
  sublabel,
  cta,
  defaultOpen = false,
  className,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  sublabel?: string;
  cta?: string;
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      className={cn(
        "group/tile tile-glow relative flex flex-col rounded-2xl border border-border/60 bg-panel p-4 md:p-6",
        "shadow-[0_1px_2px_rgba(16,10,0,0.04),0_8px_24px_-16px_rgba(16,10,0,0.08)] transition-all duration-200 hover:border-foreground/25",
        className
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn("flex items-start justify-between gap-3 text-left", open && "mb-4 border-b border-border/50 pb-3.5")}
      >
        <div className="flex min-w-0 items-start gap-3">
          {icon ? (
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-foreground transition-colors group-hover/tile:bg-accent/30">
              <span className="[&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>
            </span>
          ) : null}
          <div className="min-w-0 pt-0.5">
            <div className="text-[12.5px] font-extrabold uppercase tracking-[0.13em] text-foreground">{label}</div>
            {sublabel ? <div className="mt-0.5 text-[10.5px] text-muted-foreground">{sublabel}</div> : null}
          </div>
        </div>
        <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          {open ? "Close" : cta ?? "Open"}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open ? <div className="flex-1">{children}</div> : null}
    </section>
  );
}
