"use client";

// The selection step of Drop footage. The creator marks clips (On-Camera /
// B-Roll / NG) and photos (Select / Skip). Everything defaults to unflagged and
// still uploads; picking only promotes or excludes. There is no camera flag to
// read (verified: A7 III / A7S III / FX3 do not write one), so this is where
// selects come from.

import { useEffect, useRef, useState } from "react";
import { Check, Film, Image as ImageIcon, Plane, X } from "lucide-react";
import type { ScannedFile, FilePick } from "@/lib/creator/plan";
import { cameraLabel, formatBytes } from "@/lib/creator/plan";
import { thumbnailUrl, type FsFileHandle } from "../_lib/scan";
import { photoPreviewUrl } from "../_lib/raw-preview";
import { cn } from "@/lib/utils";

type Picks = Record<string, FilePick>;

// Lazy-load an object URL when the element scrolls into view; revoke on unmount.
function useInViewUrl(load: () => Promise<string | null>) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    let made: string | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          load().then((u) => {
            if (cancelled) {
              if (u) URL.revokeObjectURL(u);
              return;
            }
            made = u;
            setUrl(u);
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
  return { ref, url };
}

export function SelectionGrid({
  files,
  handles,
  picks,
  onPick,
  onBulkPhotos,
}: {
  files: ScannedFile[];
  handles: Map<string, FsFileHandle>;
  picks: Picks;
  onPick: (relativePath: string, pick: FilePick) => void;
  onBulkPhotos: (pick: FilePick) => void;
}) {
  const cameraVideos = files.filter((f) => f.kind === "video" && !f.isDrone);
  const droneMedia = files.filter((f) => (f.kind === "video" || f.kind === "photo") && f.isDrone);
  const photos = files.filter((f) => f.kind === "photo" && !f.isDrone);

  return (
    <div className="flex flex-col gap-8">
      {cameraVideos.length > 0 && (
        <section>
          <SectionHead icon={<Film className="h-4 w-4" />} title="Clips" count={cameraVideos.length} hint="Tap a clip to mark it. Unmarked clips upload as Unflagged." />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {cameraVideos.map((f) => (
              <ClipCard key={f.relativePath} file={f} handles={handles} pick={picks[f.relativePath] ?? "none"} onPick={onPick} />
            ))}
          </div>
        </section>
      )}

      {photos.length > 0 && (
        <section>
          <SectionHead icon={<ImageIcon className="h-4 w-4" />} title="Photos" count={photos.length} hint="Photos upload to Photos. Mark selects to also copy them into Photo Selects." />
          <div className="mb-3 flex flex-wrap gap-2">
            <BulkButton onClick={() => onBulkPhotos("select")}>Mark all as selects</BulkButton>
            <BulkButton onClick={() => onBulkPhotos("skip")}>Skip all</BulkButton>
            <BulkButton onClick={() => onBulkPhotos("none")}>Clear</BulkButton>
          </div>
          <PhotoList photos={photos} handles={handles} picks={picks} onPick={onPick} />
        </section>
      )}

      {droneMedia.length > 0 && (
        <section>
          <SectionHead icon={<Plane className="h-4 w-4" />} title="Drone" count={droneMedia.length} hint="Drone media files into the Drone folder. Mark anything you do not want uploaded." />
          <div className="flex flex-col gap-1.5">
            {droneMedia.map((f) => (
              <SimpleRow
                key={f.relativePath}
                name={f.name}
                sub={formatBytes(f.sizeBytes)}
                excluded={(picks[f.relativePath] ?? "none") === "ng"}
                onToggle={() => onPick(f.relativePath, (picks[f.relativePath] ?? "none") === "ng" ? "none" : "ng")}
              />
            ))}
          </div>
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

const PICK_STYLE: Record<string, string> = {
  "on-camera": "ring-2 ring-emerald-500",
  "b-roll": "ring-2 ring-sky-500",
  ng: "ring-2 ring-rose-500 opacity-60",
};

function ClipCard({ file, handles, pick, onPick }: { file: ScannedFile; handles: Map<string, FsFileHandle>; pick: FilePick; onPick: (p: string, pick: FilePick) => void }) {
  const { ref, url } = useInViewUrl(() => thumbnailUrl(handles, file.thumbnailRelativePath));
  const set = (p: FilePick) => onPick(file.relativePath, pick === p ? "none" : p);

  return (
    <div ref={ref} className={cn("overflow-hidden rounded-lg bg-canvas shadow-panel", PICK_STYLE[pick])}>
      <div className="relative aspect-video bg-secondary">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt={file.name} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-muted-foreground"><Film className="h-6 w-6" /></div>}
        {pick === "on-camera" && <Tag className="bg-emerald-600">On-Camera</Tag>}
        {pick === "b-roll" && <Tag className="bg-sky-600">B-Roll</Tag>}
        {pick === "ng" && <Tag className="bg-rose-600">NG</Tag>}
      </div>
      <div className="p-2">
        <div className="truncate text-[12px] font-medium text-foreground" title={file.name}>{file.name}</div>
        <div className="truncate text-[11px] text-muted-foreground">
          {cameraLabel(file.camera)}
          {file.fps ? ` · ${file.fps}` : ""}
          {file.gamma ? ` · ${file.gamma}` : ""}
        </div>
        <div className="mt-2 flex gap-1">
          <PickButton active={pick === "on-camera"} tone="emerald" onClick={() => set("on-camera")}>On-Cam</PickButton>
          <PickButton active={pick === "b-roll"} tone="sky" onClick={() => set("b-roll")}>B-Roll</PickButton>
          <PickButton active={pick === "ng"} tone="rose" onClick={() => set("ng")}>NG</PickButton>
        </div>
      </div>
    </div>
  );
}

function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white", className)}>{children}</span>;
}

const TONE: Record<string, string> = {
  emerald: "data-[active=true]:bg-emerald-600 data-[active=true]:text-white data-[active=true]:border-emerald-600",
  sky: "data-[active=true]:bg-sky-600 data-[active=true]:text-white data-[active=true]:border-sky-600",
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

// Photos can number in the thousands; keep the default render cheap. The grid
// mounts only when the creator expands it, renders in pages, and decodes each
// preview lazily as it scrolls into view.
function PhotoList({ photos, handles, picks, onPick }: { photos: ScannedFile[]; handles: Map<string, FsFileHandle>; picks: Picks; onPick: (p: string, pick: FilePick) => void }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(300);
  const selects = photos.filter((p) => picks[p.relativePath] === "select").length;
  const skips = photos.filter((p) => picks[p.relativePath] === "skip").length;
  return (
    <div className="rounded-lg border border-border bg-panel/50">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-2.5 text-[13px] font-medium text-foreground">
        <span>{selects} selects, {skips} skipped, {photos.length - selects - skips} unflagged</span>
        <span className="text-muted-foreground">{open ? "Hide" : "Pick individually"}</span>
      </button>
      {open && (
        <div className="border-t border-border p-3">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {photos.slice(0, limit).map((p) => (
              <PhotoCard key={p.relativePath} file={p} handles={handles} pick={picks[p.relativePath] ?? "none"} onPick={onPick} />
            ))}
          </div>
          {photos.length > limit && (
            <div className="mt-3 text-center">
              <BulkButton onClick={() => setLimit((l) => l + 300)}>Show {Math.min(300, photos.length - limit)} more</BulkButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PhotoCard({ file, handles, pick, onPick }: { file: ScannedFile; handles: Map<string, FsFileHandle>; pick: FilePick; onPick: (p: string, pick: FilePick) => void }) {
  const { ref, url } = useInViewUrl(async () => {
    const h = handles.get(file.relativePath);
    if (!h) return null;
    return photoPreviewUrl(await h.getFile());
  });
  return (
    <div ref={ref} className={cn("overflow-hidden rounded-lg bg-canvas shadow-panel", pick === "select" && "ring-2 ring-emerald-500", pick === "skip" && "ring-2 ring-rose-500 opacity-60")}>
      <div className="relative aspect-square bg-secondary">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt={file.name} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-muted-foreground"><ImageIcon className="h-5 w-5" /></div>}
        {pick === "select" && <Tag className="bg-emerald-600">Select</Tag>}
        {pick === "skip" && <Tag className="bg-rose-600">Skip</Tag>}
      </div>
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
      </div>
    </div>
  );
}

function SimpleRow({ name, sub, excluded, onToggle }: { name: string; sub: string; excluded: boolean; onToggle: () => void }) {
  return (
    <div className={cn("flex items-center gap-2 rounded-md border border-border bg-panel px-3 py-1.5", excluded && "opacity-60")}>
      <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">{name}</span>
      <span className="text-[11px] text-muted-foreground">{sub}</span>
      <button type="button" onClick={onToggle} className={cn("rounded-md border border-border px-2 py-0.5 text-[11px] font-medium", excluded ? "border-rose-600 bg-rose-600 text-white" : "bg-panel text-foreground hover:bg-secondary")}>
        {excluded ? "Excluded" : "Exclude"}
      </button>
    </div>
  );
}
