"use client";

// In-tool curation for Drop footage. When a creator points at a broad folder,
// the scan can pull in more than one shoot (old projects, other sessions). This
// shows the card's folder structure so they can uncheck whole folders (or
// single files) right here, instead of pre-cleaning in Finder. Only the media
// that stays checked reaches the plan and the upload.
//
// Built from media files (video / photo / audio) only, so sidecars and
// thumbnails never clutter it; those are ignored by the plan anyway.

import { useMemo, useState } from "react";
import { ChevronRight, ChevronDown, Check, FileVideo, FileImage, FileAudio, Folder, ListFilter } from "lucide-react";
import type { ScannedFile } from "@/lib/creator/plan";
import { formatBytes, captureDateKey, captureDateLabel } from "@/lib/creator/plan";
import { cn } from "@/lib/utils";

type TreeNode = { name: string; path: string; dirs: Map<string, TreeNode>; files: ScannedFile[] };

function buildTree(files: ScannedFile[]): TreeNode {
  const root: TreeNode = { name: "", path: "", dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.relativePath.split("/");
    parts.pop(); // drop the file name; the folder chain is what remains
    let node = root;
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      let child = node.dirs.get(part);
      if (!child) {
        child = { name: part, path: acc, dirs: new Map(), files: [] };
        node.dirs.set(part, child);
      }
      node = child;
    }
    node.files.push(f);
  }
  return root;
}

function subtreeFiles(node: TreeNode, out: ScannedFile[] = []): ScannedFile[] {
  for (const f of node.files) out.push(f);
  for (const d of node.dirs.values()) subtreeFiles(d, out);
  return out;
}

function bytesOf(files: ScannedFile[]): number {
  let b = 0;
  for (const f of files) b += f.sizeBytes;
  return b;
}

type Tri = "all" | "none" | "some";
function triStateOf(files: ScannedFile[], excluded: Set<string>): Tri {
  let ex = 0;
  for (const f of files) if (excluded.has(f.relativePath)) ex += 1;
  if (ex === 0) return "all";
  if (ex === files.length) return "none";
  return "some";
}

function TriBox({ state }: { state: Tri }) {
  return (
    <span
      className={cn(
        "flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border",
        state === "all"
          ? "border-emerald-600 bg-emerald-600 text-white"
          : state === "some"
            ? "border-emerald-600 bg-emerald-600/25"
            : "border-border bg-panel"
      )}
    >
      {state === "all" && <Check className="h-3 w-3" />}
      {state === "some" && <span className="h-0.5 w-2 rounded-full bg-emerald-600" />}
    </span>
  );
}

function FileIcon({ file }: { file: ScannedFile }) {
  const cls = "h-3.5 w-3.5 flex-shrink-0 text-muted-foreground";
  if (file.kind === "video") return <FileVideo className={cls} />;
  if (file.kind === "photo") return <FileImage className={cls} />;
  return <FileAudio className={cls} />;
}

const FILES_SHOWN = 100;

function FolderRow({
  node,
  depth,
  excluded,
  onToggle,
}: {
  node: TreeNode;
  depth: number;
  excluded: Set<string>;
  onToggle: (paths: string[], exclude: boolean) => void;
}) {
  const [open, setOpen] = useState(depth === 0);
  const [fileLimit, setFileLimit] = useState(FILES_SHOWN);
  const all = useMemo(() => subtreeFiles(node), [node]);
  const tri = triStateOf(all, excluded);
  const childDirs = Array.from(node.dirs.values()).sort((a, b) => a.name.localeCompare(b.name));
  const ownFiles = node.files;

  return (
    <div>
      <div
        className="flex items-center gap-2 rounded-md py-1 pr-2 hover:bg-secondary/40"
        style={{ paddingLeft: depth * 16 + 4 }}
      >
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-muted-foreground"
          aria-label={open ? "Collapse" : "Expand"}
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => onToggle(all.map((f) => f.relativePath), tri !== "none")}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          title={tri === "none" ? "Include this folder" : "Exclude this folder"}
        >
          <TriBox state={tri} />
          <Folder className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
          <span className={cn("truncate text-[13px] font-medium text-foreground", tri === "none" && "text-muted-foreground line-through")}>{node.name}</span>
          <span className="flex-shrink-0 text-[11px] text-muted-foreground">
            {all.length} {all.length === 1 ? "file" : "files"} · {formatBytes(bytesOf(all))}
          </span>
        </button>
      </div>

      {open && (
        <div>
          {childDirs.map((d) => (
            <FolderRow key={d.path} node={d} depth={depth + 1} excluded={excluded} onToggle={onToggle} />
          ))}
          {ownFiles.slice(0, fileLimit).map((f) => {
            const off = excluded.has(f.relativePath);
            return (
              <button
                key={f.relativePath}
                type="button"
                onClick={() => onToggle([f.relativePath], !off)}
                className="flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left hover:bg-secondary/40"
                style={{ paddingLeft: (depth + 1) * 16 + 24 }}
              >
                <TriBox state={off ? "none" : "all"} />
                <FileIcon file={f} />
                <span className={cn("truncate text-[12px] text-foreground", off && "text-muted-foreground line-through")}>{f.name}</span>
                <span className="flex-shrink-0 text-[11px] text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
              </button>
            );
          })}
          {ownFiles.length > fileLimit && (
            <button
              type="button"
              onClick={() => setFileLimit((n) => n + FILES_SHOWN)}
              className="ml-2 mt-0.5 rounded-md px-2 py-1 text-[12px] font-medium text-accent hover:underline"
              style={{ marginLeft: (depth + 1) * 16 + 24 }}
            >
              Show {Math.min(FILES_SHOWN, ownFiles.length - fileLimit)} more
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function SourceTree({
  files,
  excluded,
  onToggle,
}: {
  files: ScannedFile[]; // media files only (video / photo / audio)
  excluded: Set<string>;
  onToggle: (paths: string[], exclude: boolean) => void;
}) {
  const root = useMemo(() => buildTree(files), [files]);
  const topDirs = Array.from(root.dirs.values()).sort((a, b) => a.name.localeCompare(b.name));

  // Group files by the day they were shot. A card often holds several shoots;
  // this is the fastest way to keep just the one you want.
  const dateGroups = useMemo(() => {
    const m = new Map<string, { key: string; ms: number; files: ScannedFile[] }>();
    for (const f of files) {
      const ms = f.capturedAtMs ?? 0;
      const key = captureDateKey(ms);
      const g = m.get(key) ?? { key, ms, files: [] };
      g.ms = Math.max(g.ms, ms);
      g.files.push(f);
      m.set(key, g);
    }
    return Array.from(m.values()).sort((a, b) => b.ms - a.ms); // newest shoot first
  }, [files]);
  const multiDate = dateGroups.length >= 2;

  // Surface the curation automatically when the scan spans more than one folder
  // or more than one shoot date; keep it tucked away for a single clean card.
  const [open, setOpen] = useState(() => topDirs.length >= 2 || multiDate);

  const allPaths = useMemo(() => files.map((f) => f.relativePath), [files]);
  const includedCount = files.length - files.reduce((n, f) => n + (excluded.has(f.relativePath) ? 1 : 0), 0);

  if (files.length === 0) return null;

  return (
    <div className="rounded-xl bg-panel shadow-panel">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <ListFilter className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-foreground">Include from the card</div>
            <div className="text-[12px] text-muted-foreground">
              {includedCount} of {files.length} files included.{" "}
              {multiDate ? "This card holds more than one shoot — pick the date you want." : "Uncheck anything from another shoot or project."}
            </div>
          </div>
        </div>
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex-shrink-0 text-[13px] font-medium text-muted-foreground hover:text-foreground">
          {open ? "Hide" : "Choose folders"}
        </button>
      </div>

      {open && (
        <div className="border-t border-border px-2 pb-3 pt-2">
          {multiDate && (
            <div className="mb-3 px-2">
              <div className="mb-1.5 text-[12px] font-medium text-foreground">Shoot date</div>
              <div className="flex flex-wrap gap-2">
                {dateGroups.map((g) => {
                  const tri = triStateOf(g.files, excluded);
                  return (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => onToggle(g.files.map((f) => f.relativePath), tri !== "none")}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors",
                        tri === "none" ? "border-border bg-panel text-muted-foreground hover:bg-secondary" : "border-emerald-600 bg-emerald-600/10 text-foreground"
                      )}
                    >
                      <TriBox state={tri} />
                      <span>{captureDateLabel(g.ms)}</span>
                      <span className="text-muted-foreground">
                        {g.files.length} · {formatBytes(bytesOf(g.files))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="mb-1 flex gap-2 px-2">
            <button type="button" onClick={() => onToggle(allPaths, false)} className="rounded-full border border-border bg-panel px-3 py-1 text-[12px] font-medium text-foreground hover:bg-secondary">
              Include all
            </button>
            <button type="button" onClick={() => onToggle(allPaths, true)} className="rounded-full border border-border bg-panel px-3 py-1 text-[12px] font-medium text-foreground hover:bg-secondary">
              Exclude all
            </button>
          </div>
          <div className="max-h-[22rem] overflow-y-auto pr-1">
            {topDirs.map((d) => (
              <FolderRow key={d.path} node={d} depth={0} excluded={excluded} onToggle={onToggle} />
            ))}
            {root.files.length > 0 && (
              <FolderRow node={{ name: "(card root)", path: "", dirs: new Map(), files: root.files }} depth={0} excluded={excluded} onToggle={onToggle} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
