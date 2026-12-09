"use client";

// Expanded gallery view for photo selection, like Finder's gallery: a big
// preview, left/right to move through the shots, Select/Skip from the big view
// or the keyboard (S select, X skip — each also jumps to the next shot so you
// can cull in a run; re-press the same key to clear in place), and a filmstrip
// at the bottom. Opens when a photo tile is clicked in the grid.

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Layers, X } from "lucide-react";
import type { ScannedFile, FilePick } from "@/lib/creator/plan";
import { photoPreviewUrl, orientationTransform } from "../_lib/raw-preview";
import type { FsFileHandle } from "../_lib/scan";
import { CommentField } from "./comment-field";
import { cn } from "@/lib/utils";

// One selectable item: a single photo, or an HDR stack (files = its frames).
export type LightboxItem = { id: string; files: ScannedFile[]; isStack: boolean };
type Picks = Record<string, FilePick>;

// The frame to show for an item: the first frame of a stack (the well-exposed
// base shot; the bracket's other frames are the darker/brighter exposures).
function repOf(item: LightboxItem): ScannedFile {
  return item.files[0];
}

async function loadPreview(handles: Map<string, FsFileHandle>, file: ScannedFile) {
  const h = handles.get(file.relativePath);
  if (!h) return null;
  return photoPreviewUrl(await h.getFile());
}

// Draw an image onto a canvas with its EXIF orientation applied, so the big
// view is upright and correctly proportioned (CSS rotate would overflow here).
function OrientedCanvas({ url, orientation, className }: { url: string; orientation: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const canvas = ref.current;
      if (!canvas) return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const rot = orientation >= 5 && orientation <= 8;
      canvas.width = rot ? h : w;
      canvas.height = rot ? w : h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      switch (orientation) {
        case 2: ctx.transform(-1, 0, 0, 1, w, 0); break;
        case 3: ctx.transform(-1, 0, 0, -1, w, h); break;
        case 4: ctx.transform(1, 0, 0, -1, 0, h); break;
        case 5: ctx.transform(0, 1, 1, 0, 0, 0); break;
        case 6: ctx.transform(0, 1, -1, 0, h, 0); break;
        case 7: ctx.transform(0, -1, -1, 0, h, w); break;
        case 8: ctx.transform(0, -1, 1, 0, 0, w); break;
        default: break;
      }
      ctx.drawImage(img, 0, 0);
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [url, orientation]);
  return <canvas ref={ref} className={className} />;
}

export function PhotoLightbox({
  items,
  startIndex,
  handles,
  picks,
  onPick,
  comments,
  onComment,
  onClose,
}: {
  items: LightboxItem[];
  startIndex: number;
  handles: Map<string, FsFileHandle>;
  picks: Picks;
  onPick: (relativePath: string, pick: FilePick) => void;
  comments: Record<string, string>;
  onComment: (relativePath: string, text: string) => void;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [preview, setPreview] = useState<{ url: string; orientation: number } | null>(null);
  const item = items[index];

  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const next = useCallback(() => setIndex((i) => Math.min(items.length - 1, i + 1)), [items.length]);

  // Load the big preview for the current item.
  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    setPreview(null);
    if (item) {
      loadPreview(handles, repOf(item)).then((r) => {
        if (cancelled) {
          if (r?.url) URL.revokeObjectURL(r.url);
          return;
        }
        if (r?.url) {
          revoked = r.url;
          setPreview({ url: r.url, orientation: r.orientation });
        }
      });
    }
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [index, item, handles]);

  const pickOf = (it: LightboxItem): FilePick => {
    const states = it.files.map((f) => picks[f.relativePath] ?? "none");
    return states.every((s) => s === "select") ? "select" : states.every((s) => s === "skip") ? "skip" : "none";
  };
  const setPick = useCallback(
    (it: LightboxItem, p: FilePick) => {
      const cur = pickOf(it);
      const nextPick: FilePick = cur === p ? "none" : p;
      it.files.forEach((f) => onPick(f.relativePath, nextPick));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picks, onPick]
  );

  // Tag from the keyboard: set the pick and jump to the next shot, so a run of
  // photos can be culled without reaching for the mouse. Re-pressing the same
  // key clears the pick in place (no jump), to fix a mistake. Clicking the
  // on-screen Select/Skip buttons stays put (setPick), for deliberate edits.
  const tagFromKey = useCallback(
    (it: LightboxItem, p: FilePick) => {
      const states = it.files.map((f) => picks[f.relativePath] ?? "none");
      const cur: FilePick = states.every((s) => s === "select") ? "select" : states.every((s) => s === "skip") ? "skip" : "none";
      if (cur === p) {
        it.files.forEach((f) => onPick(f.relativePath, "none"));
      } else {
        it.files.forEach((f) => onPick(f.relativePath, p));
        next();
      }
    },
    [picks, onPick, next]
  );

  // Keyboard: arrows to move, S select / X skip (each jumps to the next shot),
  // Escape to close.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Don't fire shortcuts while typing a note.
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable)) return;
      if (e.key === "ArrowLeft") prev();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "Escape") onClose();
      else if ((e.key === "s" || e.key === "S") && item) tagFromKey(item, "select");
      else if ((e.key === "x" || e.key === "X") && item) tagFromKey(item, "skip");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onClose, tagFromKey, item]);

  if (!item) return null;
  const rep = repOf(item);
  const pick = pickOf(item);

  // Windowed filmstrip around the current item.
  const from = Math.max(0, index - 10);
  const strip = items.slice(from, index + 11);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/95" onClick={onClose}>
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="text-[13px] text-white/70">
          {index + 1} of {items.length}
          {item.isStack ? <span className="ml-2 inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 text-[11px]"><Layers className="h-3 w-3" /> HDR x{item.files.length}</span> : null}
        </div>
        <button type="button" onClick={onClose} className="rounded-full p-1.5 text-white/80 hover:bg-white/10" aria-label="Close">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Big preview + arrows */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={prev} disabled={index === 0} className="absolute left-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Previous">
          <ChevronLeft className="h-6 w-6" />
        </button>
        {preview ? (
          <OrientedCanvas url={preview.url} orientation={preview.orientation} className="max-h-full max-w-full object-contain" />
        ) : (
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/40 border-t-transparent" />
        )}
        <button type="button" onClick={next} disabled={index === items.length - 1} className="absolute right-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Next">
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>

      {/* Note + filename + Select/Skip */}
      <div className="flex flex-col items-center gap-2 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="w-full max-w-xl">
          <CommentField value={comments[rep.relativePath] ?? ""} onChange={(t) => onComment(rep.relativePath, t)} dark placeholder="Add a note for the editor (saved beside this photo in Dropbox)" />
        </div>
        <div className="flex items-center justify-center gap-3">
          <span className="truncate text-[13px] text-white/70" title={item.files.map((f) => f.name).join(", ")}>
            {rep.name}
            {item.isStack ? ` +${item.files.length - 1}` : ""}
          </span>
          <button type="button" onClick={() => setPick(item, "select")} className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium", pick === "select" ? "bg-emerald-600 text-white" : "bg-white/15 text-white hover:bg-white/25")}>
            <Check className="h-4 w-4" /> Select <Kbd>S</Kbd>
          </button>
          <button type="button" onClick={() => setPick(item, "skip")} className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium", pick === "skip" ? "bg-rose-600 text-white" : "bg-white/15 text-white hover:bg-white/25")}>
            <X className="h-4 w-4" /> Skip <Kbd>X</Kbd>
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-white/45">
          <span><Kbd>S</Kbd> select</span>
          <span><Kbd>X</Kbd> skip</span>
          <span className="text-white/35">— each jumps to the next; re-press to clear</span>
          <span><Kbd>←</Kbd> <Kbd>→</Kbd> move</span>
          <span><Kbd>Esc</Kbd> close</span>
        </div>
      </div>

      {/* Filmstrip */}
      <div className="flex items-center gap-1.5 overflow-x-auto px-4 pb-4 pt-1" onClick={(e) => e.stopPropagation()}>
        {strip.map((it, k) => {
          const i = from + k;
          return <FilmThumb key={it.id} item={it} handles={handles} active={i === index} picked={pickOf(it)} onClick={() => setIndex(i)} />;
        })}
      </div>
    </div>
  );
}

// A small keycap badge, so the viewer's shortcuts are visible instead of hidden.
function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.25rem] items-center justify-center rounded border border-white/25 bg-white/10 px-1 py-0.5 font-sans text-[11px] font-semibold leading-none text-white/80">
      {children}
    </kbd>
  );
}

function FilmThumb({ item, handles, active, picked, onClick }: { item: LightboxItem; handles: Map<string, FsFileHandle>; active: boolean; picked: FilePick; onClick: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [orientation, setOrientation] = useState(1);
  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    loadPreview(handles, repOf(item)).then((r) => {
      if (cancelled) {
        if (r?.url) URL.revokeObjectURL(r.url);
        return;
      }
      if (r?.url) {
        revoked = r.url;
        setUrl(r.url);
        setOrientation(r.orientation);
      }
    });
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [item, handles]);
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative h-14 w-14 flex-shrink-0 overflow-hidden rounded border-2",
        active ? "border-white" : "border-transparent opacity-70 hover:opacity-100",
        picked === "select" && "ring-2 ring-emerald-500",
        picked === "skip" && "ring-2 ring-rose-500"
      )}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" style={orientation !== 1 ? ({ transform: orientationTransform(orientation), imageOrientation: "none" } as React.CSSProperties) : undefined} />
      ) : (
        <div className="h-full w-full bg-white/10" />
      )}
      {item.isStack ? <span className="absolute right-0.5 top-0.5 rounded bg-black/70 px-1 text-[8px] font-semibold text-white">x{item.files.length}</span> : null}
    </button>
  );
}
