"use client";

// Full-screen player for drone clips: scrub a clip to decide if you like it,
// arrow-key through the set, Exclude from here. It plays the DJI .LRF proxy
// (8-bit H.264, decodes in the browser); the full 4K original is what uploads.

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Star, X } from "lucide-react";
import type { ScannedFile, FilePick } from "@/lib/creator/plan";
import { formatBytes } from "@/lib/creator/plan";
import type { FsFileHandle } from "../_lib/scan";
import { CommentField } from "./comment-field";
import { Kbd, ShortcutLegend } from "./kbd";
import { cn } from "@/lib/utils";

async function proxyObjectUrl(handles: Map<string, FsFileHandle>, file: ScannedFile): Promise<string | null> {
  const p = file.proxyRelativePath;
  const h = p ? handles.get(p) : null;
  if (!h) return null;
  try {
    const f = await h.getFile();
    // .LRF has no video MIME by extension; re-type the blob (a slice, no copy).
    return URL.createObjectURL(f.slice(0, f.size, "video/mp4"));
  } catch {
    return null;
  }
}

export function DroneVideoLightbox({
  clips,
  startIndex,
  handles,
  picks,
  onPick,
  stars,
  onStar,
  comments,
  onComment,
  onClose,
}: {
  clips: ScannedFile[];
  startIndex: number;
  handles: Map<string, FsFileHandle>;
  picks: Record<string, FilePick>;
  onPick: (relativePath: string, pick: FilePick) => void;
  stars: Record<string, boolean>;
  onStar: (relativePath: string) => void;
  comments: Record<string, string>;
  onComment: (relativePath: string, text: string) => void;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [src, setSrc] = useState<string | null>(null);
  const [noProxy, setNoProxy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const clip = clips[index];

  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const next = useCallback(() => setIndex((i) => Math.min(clips.length - 1, i + 1)), [clips.length]);

  // Load the current clip's proxy into the player.
  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    setSrc(null);
    setNoProxy(false);
    if (clip) {
      proxyObjectUrl(handles, clip).then((u) => {
        if (cancelled) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        if (u) {
          revoked = u;
          setSrc(u);
        } else {
          setNoProxy(true);
        }
      });
    }
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [index, clip, handles]);

  const excluded = clip ? (picks[clip.relativePath] ?? "none") === "ng" : false;
  const toggle = useCallback(() => {
    if (clip) onPick(clip.relativePath, excluded ? "none" : "ng");
  }, [clip, excluded, onPick]);
  const starred = clip ? !!stars[clip.relativePath] : false;
  const toggleStar = useCallback(() => {
    if (clip) onStar(clip.relativePath);
  }, [clip, onStar]);

  // Keyboard: arrows move between clips, x excludes, Escape closes. Space is left
  // to the video element (play/pause) when it has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Don't fire shortcuts while typing a note.
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "Escape") onClose();
      else if (e.key === "x" || e.key === "X") toggle();
      else if (e.key === "s" || e.key === "S") toggleStar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onClose, toggle, toggleStar]);

  if (!clip) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/95" onClick={onClose}>
      {/* Top bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0 truncate text-[13px] text-white/70">
          {index + 1} of {clips.length} · <span className="text-white/90">{clip.name}</span> · {formatBytes(clip.sizeBytes)}
        </div>
        <button type="button" onClick={onClose} className="flex-shrink-0 rounded-full p-1.5 text-white/80 hover:bg-white/10" aria-label="Close">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Player + arrows */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={prev} disabled={index === 0} className="absolute left-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Previous clip">
          <ChevronLeft className="h-6 w-6" />
        </button>
        {src ? (
          // key forces a fresh element per clip so controls/scrubber reset.
          <video ref={videoRef} key={src} src={src} controls autoPlay muted playsInline className="max-h-full max-w-full rounded-lg" />
        ) : noProxy ? (
          <div className="max-w-sm text-center text-[13px] text-white/60">No preview proxy for this clip. It still uploads in full.</div>
        ) : (
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/40 border-t-transparent" />
        )}
        <button type="button" onClick={next} disabled={index === clips.length - 1} className="absolute right-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Next clip">
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>

      {/* Footer: note, star, exclude */}
      <div className="flex flex-col items-center gap-2 px-4 py-3" onClick={(e) => e.stopPropagation()}>
        <div className="w-full max-w-xl">
          <CommentField value={comments[clip.relativePath] ?? ""} onChange={(t) => onComment(clip.relativePath, t)} dark placeholder="Add a note for the editor (saved beside this clip in Dropbox)" />
        </div>
        <div className="flex items-center justify-center gap-3 text-white">
          <button
            type="button"
            onClick={toggleStar}
            className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium", starred ? "bg-amber-500 text-black" : "bg-white/15 text-white hover:bg-white/25")}
          >
            <Star className={cn("h-4 w-4", starred && "fill-current")} /> {starred ? "Starred" : "Star"} <Kbd>S</Kbd>
          </button>
          <button
            type="button"
            onClick={toggle}
            className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium", excluded ? "bg-rose-600 text-white" : "bg-white/15 text-white hover:bg-white/25")}
          >
            <X className="h-4 w-4" /> {excluded ? "Excluded (click to keep)" : "Exclude"} <Kbd>X</Kbd>
          </button>
        </div>
        <ShortcutLegend>
          <span><Kbd>←</Kbd> <Kbd>→</Kbd> move</span>
          <span><Kbd>S</Kbd> star</span>
          <span><Kbd>X</Kbd> exclude</span>
          <span><Kbd>Esc</Kbd> close</span>
          <span className="text-white/35">— proxy preview; the 4K clip uploads</span>
        </ShortcutLegend>
      </div>
    </div>
  );
}
