"use client";

import { useEffect, useRef, useState } from "react";
import { Info } from "lucide-react";

type Align = "center" | "left" | "right";

/** Little ⓘ that explains a metric. Opens on hover (desktop) AND tap (mobile),
 *  and on tap it shifts so the bubble stays on-screen near the edges. */
export function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<Align>("center");
  const ref = useRef<HTMLSpanElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const vw = window.innerWidth;
      setAlign(r.left < 110 ? "left" : vw - r.right < 110 ? "right" : "center");
    }
    setOpen((o) => !o);
  }

  const openStyle: React.CSSProperties = {
    opacity: 1,
    left: align === "right" ? "auto" : align === "left" ? "0px" : "50%",
    right: align === "right" ? "0px" : "auto",
    transform: align === "center" ? "translateX(-50%)" : "none",
  };

  return (
    <span ref={ref} className="group/i relative inline-flex align-middle">
      <button ref={btnRef} type="button" aria-label="What's this?" onClick={toggle} className="inline-flex">
        <Info className="h-3 w-3 text-muted-foreground/50 transition-colors hover:text-muted-foreground" />
      </button>
      <span
        className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 w-48 max-w-[72vw] -translate-x-1/2 rounded-lg border border-border bg-popover px-2.5 py-2 text-[11.5px] font-normal normal-case leading-snug tracking-normal text-popover-foreground opacity-0 shadow-xl transition-opacity duration-150 group-hover/i:opacity-100"
        style={open ? openStyle : undefined}
      >
        {text}
      </span>
    </span>
  );
}
