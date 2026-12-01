"use client";

// Phone-only "jump to a section" bar for the My Surroundings home. A sticky row
// of chips under the top bar; tapping one smooth-scrolls to that section so you
// don't thumb through the whole page. The Chat chip is lit as a quick shortcut.

import { cn } from "@/lib/utils";

export type JumpItem = { label: string; href: string; chat?: boolean };

export function MobileJumpBar({ items }: { items: JumpItem[] }) {
  function jump(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    const id = href.replace(/^#/, "");
    const el = typeof document !== "undefined" ? document.getElementById(id) : null;
    if (el) {
      e.preventDefault();
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      try {
        history.replaceState(null, "", href);
      } catch {
        /* ignore */
      }
    }
  }

  if (!items.length) return null;

  return (
    <nav
      aria-label="Jump to a section"
      className="sticky top-[calc(3rem+env(safe-area-inset-top))] z-30 -mx-4 mb-5 border-b border-border/70 bg-background/90 px-4 py-2 backdrop-blur md:hidden"
    >
      <div className="flex gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((it) => (
          <a
            key={it.href}
            href={it.href}
            onClick={(e) => jump(e, it.href)}
            className={cn(
              "tap-target flex-none whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
              it.chat
                ? "border-accent/50 bg-accent-soft text-accent-foreground"
                : "border-border bg-panel text-foreground active:bg-secondary"
            )}
          >
            {it.label}
          </a>
        ))}
      </div>
    </nav>
  );
}
