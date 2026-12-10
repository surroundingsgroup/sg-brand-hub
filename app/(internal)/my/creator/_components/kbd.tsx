// Keyboard-shortcut UI shared by the dark lightboxes (photo, clip, drone), so a
// creator can see the shortcuts on screen instead of discovering them by luck.
// One variant: a light keycap on the black lightbox background.

import type { ReactNode } from "react";

// A small keycap badge, e.g. <Kbd>S</Kbd>.
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.25rem] items-center justify-center rounded border border-white/25 bg-white/10 px-1 py-0.5 font-sans text-[11px] font-semibold leading-none text-white/80">
      {children}
    </kbd>
  );
}

// The legend row that holds a set of shortcut hints; wraps on narrow screens so
// the hints are always visible, never tucked behind a breakpoint.
export function ShortcutLegend({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-white/45">{children}</div>;
}
