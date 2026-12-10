"use client";

// The selection step of Drop footage. The creator marks clips (On-Camera /
// B-Roll / NG) and photos (Select / Skip). Everything defaults to unflagged and
// still uploads; picking only promotes or excludes. There is no camera flag to
// read (verified: A7 III / A7S III / FX3 do not write one), so this is where
// selects come from.
//
// Photos: thumbnails come from the ARW's embedded preview, shown upright using
// the raw's EXIF orientation. HDR bracket sets (3 to 5 frames in a burst) are
// grouped into one tile so you pick the whole stack at once.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Film, Image as ImageIcon, Layers, MessageSquare, Plane, Play, Scissors, Star, X } from "lucide-react";
import type { ScannedFile, FilePick } from "@/lib/creator/plan";
import { cameraLabel, formatBytes, photoHdrGroups } from "@/lib/creator/plan";
import { thumbnailUrl, type FsFileHandle } from "../_lib/scan";
import { photoPreviewUrl, orientationTransform } from "../_lib/raw-preview";
import { videoPosterUrl } from "../_lib/video-preview";
import { DroneVideoLightbox } from "./drone-video-lightbox";
import { PhotoLightbox, type LightboxItem } from "./photo-lightbox";
import { CommentField } from "./comment-field";
import { Kbd, ShortcutLegend } from "./kbd";
import { cn } from "@/lib/utils";

// A small badge shown on a tile that carries a creator note. Bottom-left so it
// clears the pick tag (top-left) and the star (top-right).
function CommentDot() {
  return (
    <span className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white" title="Has a note">
      <MessageSquare className="h-3 w-3" />
    </span>
  );
}

type Picks = Record<string, FilePick>;
type Loaded = { url: string; orientation?: number };

// Lazy-load a preview (object URL + orientation) when the element scrolls into
// view; revoke on unmount.
function useInViewUrl(load: () => Promise<Loaded | null>) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ url: string; orientation: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    let made: string | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          load().then((r) => {
            if (cancelled) {
              if (r?.url) URL.revokeObjectURL(r.url);
              return;
            }
            if (r?.url) {
              made = r.url;
              setState({ url: r.url, orientation: r.orientation ?? 1 });
            }
          });
        }
      },
      { rootMargin: "300px" }
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
    // Load once when first in view; the loader closes over stable inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { ref, url: state?.url ?? null, orientation: state?.orientation ?? 1 };
}

// An <img> that shows the preview upright for its EXIF orientation.
function PreviewImg({ url, orientation, alt }: { url: string; orientation: number; alt: string }) {
  const style = orientation !== 1 ? ({ transform: orientationTransform(orientation), imageOrientation: "none" } as React.CSSProperties) : undefined;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className="h-full w-full object-cover" style={style} />;
}

export function SelectionGrid({
  files,
  handles,
  picks,
  onPick,
  stars,
  onStar,
  comments,
  onComment,
  customFolders,
  onAddFolder,
  onRemoveFolder,
  destinations,
  onDestination,
  onBulkPhotos,
}: {
  files: ScannedFile[];
  handles: Map<string, FsFileHandle>;
  picks: Picks;
  onPick: (relativePath: string, pick: FilePick) => void;
  stars: Record<string, boolean>;
  onStar: (relativePath: string) => void;
  comments: Record<string, string>;
  onComment: (relativePath: string, text: string) => void;
  customFolders: string[];
  onAddFolder: (name: string) => void;
  onRemoveFolder: (name: string) => void;
  destinations: Record<string, string>;
  onDestination: (relativePath: string, folder: string) => void;
  onBulkPhotos: (pick: FilePick) => void;
}) {
  const cameraVideos = files.filter((f) => f.kind === "video" && !f.isDrone);
  const droneVideos = files.filter((f) => f.kind === "video" && f.isDrone);
  // Camera and drone photos both go through the select flow (same tiles,
  // Select / Skip, HDR stacks); routing sends them to their own Photos folders.
  const photos = files.filter((f) => f.kind === "photo");

  return (
    <div className="flex flex-col gap-8">
      {cameraVideos.length > 0 && (
        <section>
          <SectionHead icon={<Film className="h-4 w-4" />} title="Clips" count={cameraVideos.length} hint="Set up the folders for this shoot, then send each clip to one. Anything left goes to General. With Proxy Recording on, hover a clip to scrub or click to play." />
          {cameraVideos.every((f) => !f.thumbnailRelativePath && !f.proxyRelativePath) && (
            <p className="mb-3 rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-200">
              No clip previews found on this card. Sony keeps stills in a <span className="font-medium">THMBNL</span> folder and (with Proxy Recording on) scrubbable proxies in a <span className="font-medium">SUB</span> folder, both next to <span className="font-medium">CLIP</span> — re-pick the whole card so they come through. Uploading works either way.
            </p>
          )}
          <VideoFolders customFolders={customFolders} onAddFolder={onAddFolder} onRemoveFolder={onRemoveFolder} />
          <ClipGrid clips={cameraVideos} handles={handles} destinations={destinations} onDestination={onDestination} customFolders={customFolders} stars={stars} onStar={onStar} comments={comments} onComment={onComment} />
        </section>
      )}

      {photos.length > 0 && (
        <section>
          <SectionHead icon={<ImageIcon className="h-4 w-4" />} title="Photos" count={photos.length} hint="Camera and drone photos. Selects go to Photo Selects; unflagged photos go to Photos; skip leaves them out. HDR bracket sets are grouped into one tile." />
          <div className="mb-3 flex flex-wrap gap-2">
            <BulkButton onClick={() => onBulkPhotos("select")}>Mark all as selects</BulkButton>
            <BulkButton onClick={() => onBulkPhotos("skip")}>Skip all</BulkButton>
            <BulkButton onClick={() => onBulkPhotos("none")}>Clear</BulkButton>
          </div>
          <PhotoList photos={photos} handles={handles} picks={picks} onPick={onPick} comments={comments} onComment={onComment} />
        </section>
      )}

      {droneVideos.length > 0 && (
        <section>
          <SectionHead icon={<Plane className="h-4 w-4" />} title="Drone video" count={droneVideos.length} hint="Drone clips into RAW/Video/Drone. Click a clip to play and scrub it; Exclude anything you do not want uploaded. (Drone photos are in Photos above.)" />
          <DroneVideoGrid clips={droneVideos} handles={handles} picks={picks} onPick={onPick} stars={stars} onStar={onStar} comments={comments} onComment={onComment} />
        </section>
      )}
    </div>
  );
}

function SectionHead({ icon, title, count, hint }: { icon: React.ReactNode; title: string; count: number; hint: string }) {
  return (
    <div className="mb-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        {icon}
        {title}
        <span className="text-muted-foreground">({count})</span>
      </div>
      <p className="mt-0.5 text-[12px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function StarButton({ starred, onClick }: { starred: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={starred ? "Unstar clip" : "Star clip"}
      title={starred ? "Starred - also copies to Favorites" : "Star this clip (copies to Favorites)"}
      className="absolute right-1.5 top-1.5 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 transition hover:bg-black/70"
    >
      <Star className={cn("h-4 w-4", starred ? "fill-amber-400 text-amber-400" : "text-white/90")} />
    </button>
  );
}

// The default folders a camera clip can file into under RAW/Video (plus any
// custom folders the creator adds, plus "NG" to skip).
const DEFAULT_VIDEO_FOLDERS = ["General", "On-Camera", "B-Roll"];

// Manage the per-shoot folders: the defaults are shown, and the creator adds
// their own (sections, camera angles) which then appear in every clip's picker.
function VideoFolders({ customFolders, onAddFolder, onRemoveFolder }: { customFolders: string[]; onAddFolder: (name: string) => void; onRemoveFolder: (name: string) => void }) {
  const [name, setName] = useState("");
  const add = () => {
    if (name.trim()) {
      onAddFolder(name);
      setName("");
    }
  };
  return (
    <div className="mb-3 rounded-lg border border-border bg-panel/50 p-3">
      <div className="text-[13px] font-semibold text-foreground">Folders for this shoot</div>
      <p className="mt-0.5 text-[12px] text-muted-foreground">Clips file into these under RAW/Video. Add your own for sections (Flybridge, Main Salon) or camera angles (Cam A, Cam B).</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {DEFAULT_VIDEO_FOLDERS.map((f) => (
          <span key={f} className="rounded-full bg-secondary px-2.5 py-1 text-[12px] text-foreground">{f}</span>
        ))}
        {customFolders.map((f) => (
          <span key={f} className="inline-flex items-center gap-1 rounded-full bg-violet-600/15 px-2.5 py-1 text-[12px] text-foreground ring-1 ring-violet-600/30">
            {f}
            <button type="button" onClick={() => onRemoveFolder(f)} aria-label={`Remove ${f}`} className="text-muted-foreground hover:text-foreground">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Add a folder (e.g. Flybridge, Cam A)"
          className="min-w-0 flex-1 rounded-md border border-border bg-panel px-2.5 py-1.5 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <BulkButton onClick={add}>Add folder</BulkButton>
      </div>
    </div>
  );
}

// Poster + hover-scrub for a clip that has a decodable preview proxy (drone .LRF
// or Sony SUB/C####S01.MP4): hover and move left-to-right to scrub; click opens
// the player. Falls back to the camera still thumbnail (Sony THMBNL), then an
// icon. (The drone tile has its own parallel copy of this behaviour; kept
// separate so that working card is untouched.)
function ScrubThumb({ proxyRelativePath, thumbnailRelativePath, handles, onOpen, fallback }: { proxyRelativePath: string | null | undefined; thumbnailRelativePath: string | null | undefined; handles: Map<string, FsFileHandle>; onOpen?: () => void; fallback: React.ReactNode }) {
  const hasProxy = !!proxyRelativePath;
  const { ref, url } = useInViewUrl(async () => {
    if (proxyRelativePath) {
      const h = handles.get(proxyRelativePath);
      if (h) {
        const u = await videoPosterUrl(await h.getFile());
        if (u) return { url: u };
      }
    }
    if (thumbnailRelativePath) {
      const u = await thumbnailUrl(handles, thumbnailRelativePath);
      if (u) return { url: u };
    }
    return null;
  });

  const areaRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | null>(null);
  const [vsrc, setVsrc] = useState<string | null>(null);
  const [hover, setHover] = useState(false);
  const [ready, setReady] = useState(false);

  const enter = useCallback(async () => {
    if (!proxyRelativePath) return;
    setHover(true);
    if (vsrc) return;
    const h = handles.get(proxyRelativePath);
    if (!h) return;
    try {
      const f = await h.getFile();
      setVsrc(URL.createObjectURL(f.slice(0, f.size, "video/mp4")));
    } catch {
      /* fall back to the poster */
    }
  }, [vsrc, proxyRelativePath, handles]);

  const leave = useCallback(() => {
    setHover(false);
    setReady(false);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setVsrc((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const scrub = useCallback(
    (e: React.MouseEvent) => {
      const v = videoRef.current;
      const el = areaRef.current;
      if (!v || !el || !ready || !v.duration) return;
      const rect = el.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        try {
          v.currentTime = x * v.duration;
        } catch {
          /* ignore mid-load seeks */
        }
      });
    },
    [ready]
  );

  useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); }, []);

  return (
    <div ref={ref} className="absolute inset-0">
      <button
        ref={areaRef}
        type="button"
        onClick={onOpen}
        onMouseEnter={enter}
        onMouseLeave={leave}
        onMouseMove={scrub}
        className={cn("group relative block h-full w-full bg-secondary", hasProxy ? "cursor-pointer" : "cursor-default")}
        title={hasProxy ? "Hover to scrub, click to play" : undefined}
      >
        {url ? <PreviewImg url={url} orientation={1} alt="" /> : <div className="flex h-full items-center justify-center text-muted-foreground">{fallback}</div>}
        {vsrc && (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video ref={videoRef} src={vsrc} muted playsInline preload="auto" onLoadedMetadata={() => setReady(true)} className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-150", hover && ready ? "opacity-100" : "opacity-0")} />
        )}
        {hasProxy && (
          <span className={cn("pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity", hover && ready ? "opacity-0" : "opacity-100")}>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white">
              <Play className="h-5 w-5 translate-x-0.5" fill="currentColor" />
            </span>
          </span>
        )}
      </button>
    </div>
  );
}

function ClipCard({ file, handles, destination, onDestination, customFolders, starred, onStar, comment, onComment, onOpen }: { file: ScannedFile; handles: Map<string, FsFileHandle>; destination: string; onDestination: (folder: string) => void; customFolders: string[]; starred: boolean; onStar: () => void; comment: string; onComment: (t: string) => void; onOpen?: () => void }) {
  const options = [...DEFAULT_VIDEO_FOLDERS, ...customFolders, "NG"];
  const isNg = destination === "NG";
  const tagColor = destination === "On-Camera" ? "bg-emerald-600" : destination === "B-Roll" ? "bg-sky-600" : isNg ? "bg-rose-600" : "bg-violet-600";

  return (
    <div className={cn("overflow-hidden rounded-lg bg-canvas shadow-panel", isNg ? "opacity-60 ring-2 ring-rose-500" : starred && "ring-2 ring-amber-400")}>
      <div className="relative aspect-video bg-secondary">
        <ScrubThumb proxyRelativePath={file.proxyRelativePath} thumbnailRelativePath={file.thumbnailRelativePath} handles={handles} onOpen={file.proxyRelativePath ? onOpen : undefined} fallback={<Film className="h-6 w-6" />} />
        <StarButton starred={starred} onClick={onStar} />
        {comment.trim() && <CommentDot />}
        {destination !== "General" && <Tag className={tagColor}>{destination}</Tag>}
      </div>
      <div className="p-2">
        <div className="truncate text-[12px] font-medium text-foreground" title={file.name}>{file.name}</div>
        <div className="truncate text-[11px] text-muted-foreground">
          {cameraLabel(file.camera)}
          {file.fps ? ` · ${file.fps}` : ""}
          {file.gamma ? ` · ${file.gamma}` : ""}
        </div>
        <div className="mt-2">
          <select
            value={destination}
            onChange={(e) => onDestination(e.target.value)}
            className="w-full rounded-md border border-border bg-panel px-2 py-1.5 text-[12px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            aria-label="Folder for this clip"
          >
            {options.map((o) => (
              <option key={o} value={o}>
                {o === "NG" ? "NG (skip)" : o}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-2">
          <CommentField value={comment} onChange={onComment} />
        </div>
      </div>
    </div>
  );
}

// The camera-clip grid plus its player. Clips with a decodable proxy (Sony
// Proxy Recording's SUB/C####S01.MP4) can be clicked to play and scrub; clips
// without one show a still (or an icon) and don't open a player.
function ClipGrid({ clips, handles, destinations, onDestination, customFolders, stars, onStar, comments, onComment }: { clips: ScannedFile[]; handles: Map<string, FsFileHandle>; destinations: Record<string, string>; onDestination: (relativePath: string, folder: string) => void; customFolders: string[]; stars: Record<string, boolean>; onStar: (relativePath: string) => void; comments: Record<string, string>; onComment: (relativePath: string, text: string) => void }) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {clips.map((f, i) => (
          <ClipCard
            key={f.relativePath}
            file={f}
            handles={handles}
            destination={destinations[f.relativePath] ?? "General"}
            onDestination={(d) => onDestination(f.relativePath, d)}
            customFolders={customFolders}
            starred={!!stars[f.relativePath]}
            onStar={() => onStar(f.relativePath)}
            comment={comments[f.relativePath] ?? ""}
            onComment={(t) => onComment(f.relativePath, t)}
            onOpen={() => setLightbox(i)}
          />
        ))}
      </div>
      {lightbox !== null && (
        <ClipPlayerLightbox clips={clips} startIndex={lightbox} handles={handles} destinations={destinations} onDestination={onDestination} customFolders={customFolders} stars={stars} onStar={onStar} comments={comments} onComment={onComment} onClose={() => setLightbox(null)} />
      )}
    </>
  );
}

async function clipProxyUrl(handles: Map<string, FsFileHandle>, file: ScannedFile): Promise<string | null> {
  const p = file.proxyRelativePath;
  const h = p ? handles.get(p) : null;
  if (!h) return null;
  try {
    const f = await h.getFile();
    // Re-type the blob as video/mp4 (a slice, no copy) so the browser plays it.
    return URL.createObjectURL(f.slice(0, f.size, "video/mp4"));
  } catch {
    return null;
  }
}

// Full-screen player for a camera clip: play/scrub the proxy with native
// controls, arrow-key through the set, set its folder / star / note from here.
// The full-resolution clip is what uploads; this plays the small proxy.
function ClipPlayerLightbox({ clips, startIndex, handles, destinations, onDestination, customFolders, stars, onStar, comments, onComment, onClose }: { clips: ScannedFile[]; startIndex: number; handles: Map<string, FsFileHandle>; destinations: Record<string, string>; onDestination: (relativePath: string, folder: string) => void; customFolders: string[]; stars: Record<string, boolean>; onStar: (relativePath: string) => void; comments: Record<string, string>; onComment: (relativePath: string, text: string) => void; onClose: () => void }) {
  const [index, setIndex] = useState(startIndex);
  const [src, setSrc] = useState<string | null>(null);
  const [noProxy, setNoProxy] = useState(false);
  const clip = clips[index];

  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const next = useCallback(() => setIndex((i) => Math.min(clips.length - 1, i + 1)), [clips.length]);

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    setSrc(null);
    setNoProxy(false);
    if (clip) {
      clipProxyUrl(handles, clip).then((u) => {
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

  const starred = clip ? !!stars[clip.relativePath] : false;
  const toggleStar = useCallback(() => {
    if (clip) onStar(clip.relativePath);
  }, [clip, onStar]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "Escape") onClose();
      else if (e.key === "s" || e.key === "S") toggleStar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onClose, toggleStar]);

  if (!clip) return null;
  const options = [...DEFAULT_VIDEO_FOLDERS, ...customFolders, "NG"];
  const destination = destinations[clip.relativePath] ?? "General";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/95" onClick={onClose}>
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0 truncate text-[13px] text-white/70">
          {index + 1} of {clips.length} · <span className="text-white/90">{clip.name}</span> · {formatBytes(clip.sizeBytes)}
        </div>
        <button type="button" onClick={onClose} className="flex-shrink-0 rounded-full p-1.5 text-white/80 hover:bg-white/10" aria-label="Close">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={prev} disabled={index === 0} className="absolute left-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Previous clip">
          <ChevronLeft className="h-6 w-6" />
        </button>
        {src ? (
          // key forces a fresh element per clip so controls/scrubber reset.
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video key={src} src={src} controls autoPlay muted playsInline className="max-h-full max-w-full rounded-lg" />
        ) : noProxy ? (
          <div className="max-w-sm text-center text-[13px] text-white/60">No preview proxy for this clip (turn on Proxy Recording to scrub Sony clips). It still uploads in full.</div>
        ) : (
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/40 border-t-transparent" />
        )}
        <button type="button" onClick={next} disabled={index === clips.length - 1} className="absolute right-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Next clip">
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>

      <div className="flex flex-col items-center gap-2 px-4 py-3" onClick={(e) => e.stopPropagation()}>
        <div className="w-full max-w-xl">
          <CommentField value={comments[clip.relativePath] ?? ""} onChange={(t) => onComment(clip.relativePath, t)} dark placeholder="Add a note for the editor (saved beside this clip in Dropbox)" />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 text-white">
          <label className="inline-flex items-center gap-2 text-[13px]">
            <span className="text-white/60">Folder</span>
            <select value={destination} onChange={(e) => onDestination(clip.relativePath, e.target.value)} className="rounded-md border border-white/20 bg-white/10 px-2 py-1.5 text-[13px] font-medium text-white focus:outline-none">
              {options.map((o) => (
                <option key={o} value={o} className="text-black">
                  {o === "NG" ? "NG (skip)" : o}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={toggleStar} className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium", starred ? "bg-amber-500 text-black" : "bg-white/15 text-white hover:bg-white/25")}>
            <Star className={cn("h-4 w-4", starred && "fill-current")} /> {starred ? "Starred" : "Star"} <Kbd>S</Kbd>
          </button>
        </div>
        <ShortcutLegend>
          <span><Kbd>←</Kbd> <Kbd>→</Kbd> move</span>
          <span><Kbd>S</Kbd> star</span>
          <span><Kbd>Esc</Kbd> close</span>
          <span className="text-white/35">— proxy preview; the full clip uploads</span>
        </ShortcutLegend>
      </div>
    </div>
  );
}

function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white", className)}>{children}</span>;
}

const TONE: Record<string, string> = {
  emerald: "data-[active=true]:bg-emerald-600 data-[active=true]:text-white data-[active=true]:border-emerald-600",
  sky: "data-[active=true]:bg-sky-600 data-[active=true]:text-white data-[active=true]:border-sky-600",
  amber: "data-[active=true]:bg-amber-600 data-[active=true]:text-white data-[active=true]:border-amber-600",
  rose: "data-[active=true]:bg-rose-600 data-[active=true]:text-white data-[active=true]:border-rose-600",
};

function PickButton({ active, tone, onClick, children }: { active: boolean; tone: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      data-active={active}
      onClick={onClick}
      className={cn("flex-1 rounded-md border border-border bg-panel px-1 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-secondary", TONE[tone])}
    >
      {children}
    </button>
  );
}

function BulkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="rounded-full border border-border bg-panel px-3 py-1 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary">
      {children}
    </button>
  );
}

// A photo tile or an HDR-stack tile, built from the scan order with bracket sets
// collapsed into one unit.
type PhotoUnit =
  | { kind: "single"; file: ScannedFile; burstId?: string; burstCount?: number }
  | { kind: "stack"; id: string; files: ScannedFile[] };

// Collapse each HDR bracket set into one "stack" unit, EXCEPT groups the creator
// has separated (ids in `expanded`), whose frames become individual tiles again
// so they can be picked one at a time — e.g. a high-burst run that only looked
// like an HDR bracket and where you want just one frame.
function buildUnits(photos: ScannedFile[], groups: Map<string, string>, expanded: Set<string>): PhotoUnit[] {
  const byGroup = new Map<string, ScannedFile[]>();
  for (const p of photos) {
    const g = groups.get(p.relativePath);
    if (g) {
      const list = byGroup.get(g) ?? [];
      list.push(p);
      byGroup.set(g, list);
    }
  }
  const emitted = new Set<string>();
  const units: PhotoUnit[] = [];
  for (const p of photos) {
    const g = groups.get(p.relativePath);
    if (g && !expanded.has(g)) {
      if (!emitted.has(g)) {
        emitted.add(g);
        units.push({ kind: "stack", id: g, files: byGroup.get(g) ?? [p] });
      }
    } else if (g) {
      units.push({ kind: "single", file: p, burstId: g, burstCount: (byGroup.get(g) ?? [p]).length });
    } else {
      units.push({ kind: "single", file: p });
    }
  }
  return units;
}

// Photos can number in the thousands; keep the default render cheap. The grid
// mounts only when expanded, renders in pages, and decodes each preview lazily.
function PhotoList({ photos, handles, picks, onPick, comments, onComment }: { photos: ScannedFile[]; handles: Map<string, FsFileHandle>; picks: Picks; onPick: (p: string, pick: FilePick) => void; comments: Record<string, string>; onComment: (relativePath: string, text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(150);
  // HDR bracket sets the creator has separated back into individual frames.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const expand = useCallback((id: string) => setExpanded((s) => new Set(s).add(id)), []);
  const regroup = useCallback(
    (id: string) =>
      setExpanded((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      }),
    []
  );
  const groups = useMemo(() => photoHdrGroups(photos), [photos]);
  const units = useMemo(() => buildUnits(photos, groups, expanded), [photos, groups, expanded]);
  const items = useMemo<LightboxItem[]>(
    () => units.map((u) => (u.kind === "stack" ? { id: u.id, files: u.files, isStack: true } : { id: u.file.relativePath, files: [u.file], isStack: false })),
    [units]
  );
  const [lightbox, setLightbox] = useState<number | null>(null);
  const selects = photos.filter((p) => picks[p.relativePath] === "select").length;
  const skips = photos.filter((p) => picks[p.relativePath] === "skip").length;
  const stacks = units.filter((u) => u.kind === "stack").length;
  return (
    <div className="rounded-lg border border-border bg-panel/50">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
        <button type="button" onClick={() => setOpen((o) => !o)} className="min-w-0 flex-1 text-left font-medium text-foreground">
          {selects} selects, {skips} skipped, {photos.length - selects - skips} unflagged
          {stacks > 0 ? ` · ${stacks} HDR ${stacks === 1 ? "stack" : "stacks"}` : ""}
        </button>
        <div className="flex flex-shrink-0 items-center gap-3">
          <button type="button" onClick={() => setLightbox(0)} className="font-medium text-accent hover:underline">
            Review in gallery
          </button>
          <button type="button" onClick={() => setOpen((o) => !o)} className="text-muted-foreground hover:text-foreground">
            {open ? "Hide" : "Pick individually"}
          </button>
        </div>
      </div>
      {open && (
        <div className="border-t border-border p-3">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {units.slice(0, limit).map((u, i) =>
              u.kind === "stack" ? (
                <StackCard key={u.id} files={u.files} handles={handles} picks={picks} onPick={onPick} hasComment={!!comments[u.files[0].relativePath]?.trim()} onOpen={() => setLightbox(i)} onExpand={() => expand(u.id)} />
              ) : (
                <PhotoCard
                  key={u.file.relativePath}
                  file={u.file}
                  handles={handles}
                  pick={picks[u.file.relativePath] ?? "none"}
                  onPick={onPick}
                  hasComment={!!comments[u.file.relativePath]?.trim()}
                  onOpen={() => setLightbox(i)}
                  burst={u.burstId ? { count: u.burstCount ?? 0, onRegroup: () => regroup(u.burstId!) } : undefined}
                />
              )
            )}
          </div>
          {units.length > limit && (
            <div className="mt-3 text-center">
              <BulkButton onClick={() => setLimit((l) => l + 150)}>Show {Math.min(150, units.length - limit)} more</BulkButton>
            </div>
          )}
        </div>
      )}
      {lightbox !== null && (
        <PhotoLightbox items={items} startIndex={lightbox} handles={handles} picks={picks} onPick={onPick} comments={comments} onComment={onComment} onClose={() => setLightbox(null)} />
      )}
    </div>
  );
}

function PhotoCard({ file, handles, pick, onPick, hasComment, onOpen, burst }: { file: ScannedFile; handles: Map<string, FsFileHandle>; pick: FilePick; onPick: (p: string, pick: FilePick) => void; hasComment: boolean; onOpen: () => void; burst?: { count: number; onRegroup: () => void } }) {
  const { ref, url, orientation } = useInViewUrl(async () => {
    const h = handles.get(file.relativePath);
    if (!h) return null;
    return photoPreviewUrl(await h.getFile());
  });
  return (
    <div ref={ref} className={cn("overflow-hidden rounded-lg bg-canvas shadow-panel", pick === "select" && "ring-2 ring-emerald-500", pick === "skip" && "ring-2 ring-rose-500 opacity-60", burst && pick === "none" && "ring-1 ring-border")}>
      <button type="button" onClick={onOpen} className="relative block aspect-square w-full bg-secondary" title="Open larger">
        {url ? <PreviewImg url={url} orientation={orientation} alt={file.name} /> : <div className="flex h-full items-center justify-center text-muted-foreground"><ImageIcon className="h-5 w-5" /></div>}
        {pick === "select" && <Tag className="bg-emerald-600">Select</Tag>}
        {pick === "skip" && <Tag className="bg-rose-600">Skip</Tag>}
        {burst && pick === "none" && <Tag className="bg-slate-600/90">Burst</Tag>}
        {hasComment && <CommentDot />}
      </button>
      <div className="p-1.5">
        <div className="truncate text-[10px] text-muted-foreground" title={file.name}>{file.name}</div>
        <div className="mt-1 flex gap-1">
          <PickButton active={pick === "select"} tone="emerald" onClick={() => onPick(file.relativePath, pick === "select" ? "none" : "select")}>
            <Check className="mx-auto h-3 w-3" />
          </PickButton>
          <PickButton active={pick === "skip"} tone="rose" onClick={() => onPick(file.relativePath, pick === "skip" ? "none" : "skip")}>
            <X className="mx-auto h-3 w-3" />
          </PickButton>
        </div>
        {burst && (
          <button
            type="button"
            onClick={burst.onRegroup}
            title={`Put these ${burst.count} frames back into one HDR tile`}
            className="mt-1 flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-border bg-panel px-1 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Layers className="h-3 w-3" /> Regroup
          </button>
        )}
      </div>
    </div>
  );
}

// One tile for an HDR bracket set: a single preview (the middle frame) and a
// Select/Skip that applies to every frame in the stack at once.
function StackCard({ files, handles, picks, onPick, hasComment, onOpen, onExpand }: { files: ScannedFile[]; handles: Map<string, FsFileHandle>; picks: Picks; onPick: (p: string, pick: FilePick) => void; hasComment: boolean; onOpen: () => void; onExpand: () => void }) {
  const rep = files[0]; // first frame of the bracket is the well-exposed base shot
  const { ref, url, orientation } = useInViewUrl(async () => {
    const h = handles.get(rep.relativePath);
    if (!h) return null;
    return photoPreviewUrl(await h.getFile());
  });
  const states = files.map((f) => picks[f.relativePath] ?? "none");
  const groupPick: FilePick = states.every((s) => s === "select") ? "select" : states.every((s) => s === "skip") ? "skip" : "none";
  const setAll = (p: FilePick) => {
    const next: FilePick = groupPick === p ? "none" : p;
    files.forEach((f) => onPick(f.relativePath, next));
  };
  return (
    <div ref={ref} className={cn("overflow-hidden rounded-lg bg-canvas shadow-panel", groupPick === "select" && "ring-2 ring-emerald-500", groupPick === "skip" && "ring-2 ring-rose-500 opacity-60")}>
      <button type="button" onClick={onOpen} className="relative block aspect-square w-full bg-secondary" title="Open larger">
        {url ? <PreviewImg url={url} orientation={orientation} alt={rep.name} /> : <div className="flex h-full items-center justify-center text-muted-foreground"><Layers className="h-5 w-5" /></div>}
        <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
          <Layers className="h-2.5 w-2.5" /> HDR x{files.length}
        </span>
        {groupPick === "select" && <Tag className="bg-emerald-600">Select</Tag>}
        {groupPick === "skip" && <Tag className="bg-rose-600">Skip</Tag>}
        {hasComment && <CommentDot />}
      </button>
      <div className="p-1.5">
        <div className="truncate text-[10px] text-muted-foreground" title={files.map((f) => f.name).join(", ")}>
          {rep.name} +{files.length - 1}
        </div>
        <div className="mt-1 flex gap-1">
          <PickButton active={groupPick === "select"} tone="emerald" onClick={() => setAll("select")}>
            <Check className="mx-auto h-3 w-3" />
          </PickButton>
          <PickButton active={groupPick === "skip"} tone="rose" onClick={() => setAll("skip")}>
            <X className="mx-auto h-3 w-3" />
          </PickButton>
        </div>
        <button
          type="button"
          onClick={onExpand}
          title={`Split this burst into ${files.length} separate frames so you can pick one`}
          className="mt-1 flex w-full items-center justify-center gap-1 rounded-md border border-border bg-panel px-1 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <Scissors className="h-3 w-3" /> Separate {files.length}
        </button>
      </div>
    </div>
  );
}

// The drone-clip grid plus its player. Clicking a tile opens the lightbox at
// that clip to play and scrub it.
function DroneVideoGrid({ clips, handles, picks, onPick, stars, onStar, comments, onComment }: { clips: ScannedFile[]; handles: Map<string, FsFileHandle>; picks: Picks; onPick: (relativePath: string, pick: FilePick) => void; stars: Record<string, boolean>; onStar: (relativePath: string) => void; comments: Record<string, string>; onComment: (relativePath: string, text: string) => void }) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {clips.map((f, i) => (
          <DroneClipCard
            key={f.relativePath}
            file={f}
            handles={handles}
            excluded={(picks[f.relativePath] ?? "none") === "ng"}
            onToggle={() => onPick(f.relativePath, (picks[f.relativePath] ?? "none") === "ng" ? "none" : "ng")}
            starred={!!stars[f.relativePath]}
            onStar={() => onStar(f.relativePath)}
            hasComment={!!comments[f.relativePath]?.trim()}
            onOpen={() => setLightbox(i)}
          />
        ))}
      </div>
      {lightbox !== null && (
        <DroneVideoLightbox clips={clips} startIndex={lightbox} handles={handles} picks={picks} onPick={onPick} stars={stars} onStar={onStar} comments={comments} onComment={onComment} onClose={() => setLightbox(null)} />
      )}
    </>
  );
}

// A drone clip tile. Base is a poster thumbnail from the DJI .LRF proxy. Hover
// and move the cursor left-to-right to scrub the clip (the proxy loads into a
// paused <video> and we seek it to the cursor's x position); click opens the
// full player. Exclude toggle below. Falls back to an icon with no proxy.
function DroneClipCard({ file, handles, excluded, onToggle, starred, onStar, hasComment, onOpen }: { file: ScannedFile; handles: Map<string, FsFileHandle>; excluded: boolean; onToggle: () => void; starred: boolean; onStar: () => void; hasComment: boolean; onOpen: () => void }) {
  const { ref, url } = useInViewUrl(async () => {
    const h = file.proxyRelativePath ? handles.get(file.proxyRelativePath) : null;
    if (!h) return null;
    const u = await videoPosterUrl(await h.getFile());
    return u ? { url: u } : null;
  });

  const areaRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | null>(null);
  const [vsrc, setVsrc] = useState<string | null>(null);
  const [hover, setHover] = useState(false);
  const [ready, setReady] = useState(false);

  // Load the proxy into a <video> on first hover; tear it down on leave so only
  // the clip under the cursor holds a video in memory.
  const enter = useCallback(async () => {
    setHover(true);
    if (vsrc || !file.proxyRelativePath) return;
    const h = handles.get(file.proxyRelativePath);
    if (!h) return;
    try {
      const f = await h.getFile();
      setVsrc(URL.createObjectURL(f.slice(0, f.size, "video/mp4")));
    } catch {
      /* fall back to the poster */
    }
  }, [vsrc, file.proxyRelativePath, handles]);

  const leave = useCallback(() => {
    setHover(false);
    setReady(false);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setVsrc((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const scrub = useCallback(
    (e: React.MouseEvent) => {
      const v = videoRef.current;
      const el = areaRef.current;
      if (!v || !el || !ready || !v.duration) return;
      const rect = el.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        try {
          v.currentTime = x * v.duration;
        } catch {
          /* ignore mid-load seeks */
        }
      });
    },
    [ready]
  );

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  return (
    <div ref={ref} className={cn("relative overflow-hidden rounded-lg bg-canvas shadow-panel", excluded ? "opacity-50 ring-2 ring-rose-500" : starred && "ring-2 ring-amber-400")}>
      <button
        ref={areaRef}
        type="button"
        onClick={onOpen}
        onMouseEnter={enter}
        onMouseLeave={leave}
        onMouseMove={scrub}
        className="group relative block aspect-video w-full bg-secondary"
        title="Hover to scrub, click to play"
      >
        {url ? (
          <PreviewImg url={url} orientation={1} alt={file.name} />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground"><Plane className="h-6 w-6" /></div>
        )}
        {vsrc && (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            ref={videoRef}
            src={vsrc}
            muted
            playsInline
            preload="auto"
            onLoadedMetadata={() => setReady(true)}
            className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-150", hover && ready ? "opacity-100" : "opacity-0")}
          />
        )}
        {/* Play affordance when idle; it gets out of the way while scrubbing. */}
        <span className={cn("pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity", hover && ready ? "opacity-0" : "opacity-100")}>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white">
            <Play className="h-5 w-5 translate-x-0.5" fill="currentColor" />
          </span>
        </span>
        {excluded && <Tag className="bg-rose-600">Excluded</Tag>}
      </button>
      <StarButton starred={starred} onClick={onStar} />
      {hasComment && <CommentDot />}
      <div className="p-2">
        <div className="truncate text-[12px] font-medium text-foreground" title={file.name}>{file.name}</div>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">{formatBytes(file.sizeBytes)}</span>
          <button type="button" onClick={onToggle} className={cn("rounded-md border px-2 py-0.5 text-[11px] font-medium", excluded ? "border-rose-600 bg-rose-600 text-white" : "border-border bg-panel text-foreground hover:bg-secondary")}>
            {excluded ? "Excluded" : "Exclude"}
          </button>
        </div>
      </div>
    </div>
  );
}
