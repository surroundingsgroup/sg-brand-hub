"use client";

// Drop footage — the per-project Creator screen. Orchestrates: choose card
// folder -> scan + show the plan -> select -> upload (pause/resume) -> done.
// Uploads go straight from the browser to Dropbox; nothing proxies through the
// server. A manifest in Supabase lets a closed tab resume and skip finished
// files.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, FolderOpen, Pause, Play, FileText, CheckCircle2, AlertTriangle, ExternalLink, Send, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { buildPlan, formatBytes, joinDropbox, captureDateKey, cleanFolderName, type ScannedFile, type FilePick, type UploadPlan } from "@/lib/creator/plan";
import { buildDeliverableNotes, type HandoffDeliverable } from "@/lib/creator/handoff";
import { isDirectoryPickerSupported, pickCard, scanSource, cardSourceName, prefixScan, mergeScans, type ScanOutput } from "../_lib/scan";
import { FootageUploader, type UploadTask, type UploadProgress } from "../_lib/dropbox-upload";
import { SelectionGrid } from "./selection-grid";
import { SourceTree } from "./source-tree";

// A brief deliverable the creator can hand off to the editor (carries a stable
// key for selection on top of the fields the handoff needs).
export type HandoffDeliverableInput = HandoffDeliverable & { key: string };

export type CreatorProjectHeader = {
  projectId: string;
  projectName: string;
  clientName: string | null;
  shootLabel: string | null;
  briefUrl: string | null;
  mondayUrl: string;
  // The matched brief's deliverables (empty when no brief is tied to this
  // project); drives the "Hand off to editors" panel on the Done screen.
  handoffDeliverables: HandoffDeliverableInput[];
};

type HandoffState = { phase: "idle" | "sending" | "done" | "error"; url?: string | null; error?: string };

type Phase = "intro" | "unsupported" | "scanning" | "review" | "uploading" | "done";
type Folder = { path: string; url: string | null };
type SkippedRow = { relativePath: string; reason: string; bytes: number };
type DoneSummary = { folders: { path: string; fileCount: number; bytes: number }[]; uploadFiles: number; uploadBytes: number; skipped: SkippedRow[]; folderUrl: string | null };

export function DropFootage({ project, initials, creatorEmail }: { project: CreatorProjectHeader; initials: string; creatorEmail: string }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [phase, setPhase] = useState<Phase>("intro");
  const [supported, setSupported] = useState(true);
  const [scan, setScan] = useState<ScanOutput | null>(null);
  const [picks, setPicks] = useState<Record<string, FilePick>>({});
  // Video clips the creator starred as keepers (by relativePath). A starred clip
  // also copies into the flat Video Selects folder.
  const [stars, setStars] = useState<Record<string, boolean>>({});
  // Per-file notes (by relativePath), written to Dropbox as a sidecar
  // <filename>.txt next to the file on upload.
  const [comments, setComments] = useState<Record<string, string>>({});
  // Custom video folders the creator adds for this shoot (sections like
  // "Flybridge", or camera angles like "Cam A"), on top of the defaults.
  const [customFolders, setCustomFolders] = useState<string[]>([]);
  // Each ground camera clip's chosen folder under RAW/Video (default "General").
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  // Source files the creator unchecked in the curation tree (by relativePath).
  // Excluded files never reach the plan, the selection grid, or the upload.
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [folder, setFolder] = useState<Folder | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [resumeId, setResumeId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const cardsRef = useRef(1); // how many cards have been scanned into this upload
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [doneSummary, setDoneSummary] = useState<DoneSummary | null>(null);
  // Editor handoff (Done screen): which deliverables to hand off, and the
  // result of POSTing to the Brief tool.
  const [handoffSel, setHandoffSel] = useState<Set<string>>(() => new Set(project.handoffDeliverables.map((d) => d.key)));
  const [handoff, setHandoff] = useState<HandoffState>({ phase: "idle" });
  const uploaderRef = useRef<FootageUploader | null>(null);
  const uploadIdRef = useRef<string | null>(null);

  useEffect(() => {
    const ok = isDirectoryPickerSupported();
    setSupported(ok);
    if (!ok) setPhase("unsupported");
  }, []);

  // Is there an interrupted upload for this project to resume?
  useEffect(() => {
    supabase
      .from("creator_uploads")
      .select("id, status")
      .eq("monday_project_id", project.projectId)
      .eq("status", "in_progress")
      .order("started_at", { ascending: false })
      .limit(1)
      .then(({ data }) => {
        const row = (data ?? [])[0] as { id: string } | undefined;
        if (row) setResumeId(row.id);
      });
  }, [supabase, project.projectId]);

  // Media files (the curation tree lists these; sidecars and thumbnails are not
  // shown there and never upload anyway).
  const mediaFiles = useMemo<ScannedFile[]>(
    () => (scan ? scan.files.filter((f) => f.kind === "video" || f.kind === "photo" || f.kind === "audio") : []),
    [scan]
  );

  // Everything the creator kept checked. Excluded source files drop out before
  // the plan, so they never upload and never clutter the selection grid.
  const includedFiles = useMemo<ScannedFile[]>(() => {
    if (!scan) return [];
    return excluded.size ? scan.files.filter((f) => !excluded.has(f.relativePath)) : scan.files;
  }, [scan, excluded]);

  // The plan, recomputed whenever the picks, stars, or included set change.
  const plan: UploadPlan | null = useMemo(() => {
    if (!scan) return null;
    const withPicks: ScannedFile[] = includedFiles.map((f) => ({ ...f, pick: picks[f.relativePath] ?? "none", starred: stars[f.relativePath] ?? false, destination: destinations[f.relativePath] }));
    return buildPlan(withPicks, { initials });
  }, [scan, includedFiles, picks, stars, destinations, initials]);

  const setPick = useCallback((relativePath: string, pick: FilePick) => {
    setPicks((prev) => ({ ...prev, [relativePath]: pick }));
  }, []);
  const toggleStar = useCallback((relativePath: string) => {
    setStars((prev) => ({ ...prev, [relativePath]: !prev[relativePath] }));
  }, []);
  const setComment = useCallback((relativePath: string, text: string) => {
    setComments((prev) => ({ ...prev, [relativePath]: text }));
  }, []);
  const setDestination = useCallback((relativePath: string, folder: string) => {
    setDestinations((prev) => ({ ...prev, [relativePath]: folder }));
  }, []);
  const addCustomFolder = useCallback((name: string) => {
    const clean = cleanFolderName(name);
    if (!clean) return;
    setCustomFolders((prev) => (prev.some((f) => f.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]));
  }, []);
  const removeCustomFolder = useCallback((name: string) => {
    setCustomFolders((prev) => prev.filter((f) => f !== name));
    // Any clips pointed at the removed folder fall back to General.
    setDestinations((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) if (next[k] === name) delete next[k];
      return next;
    });
  }, []);
  const toggleSource = useCallback((paths: string[], exclude: boolean) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      for (const p of paths) {
        if (exclude) next.add(p);
        else next.delete(p);
      }
      return next;
    });
  }, []);
  const bulkPhotos = useCallback(
    (pick: FilePick) => {
      setPicks((prev) => {
        const next = { ...prev };
        for (const f of includedFiles) if (f.kind === "photo") next[f.relativePath] = pick;
        return next;
      });
    },
    [includedFiles]
  );

  // Warn before leaving while uploading.
  useEffect(() => {
    if (phase !== "uploading") return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [phase]);

  async function choose() {
    setFolderError(null);
    const src = await pickCard();
    if (!src) return;
    setPhase("scanning");
    setBusy("Reading the card...");
    try {
      const out = await scanSource(src);
      setScan(out);
      setExcluded(defaultExcluded(out.files));
      setStars({});
      setComments({});
      setCustomFolders([]);
      setDestinations({});
      cardsRef.current = 1;
    } catch (e) {
      setFolderError(`Could not read the card: ${(e as Error).message}`);
      setPhase("intro");
      setBusy(null);
      return;
    }
    setBusy("Finding the Dropbox project folder...");
    try {
      const res = await fetch("/api/creator/resolve-folder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId: project.projectId }) });
      const data = (await res.json()) as { ok: boolean; path?: string; url?: string | null; message?: string };
      if (data.ok && data.path) setFolder({ path: data.path, url: data.url ?? null });
      else setFolderError(data.message ?? "The Dropbox project folder could not be found.");
    } catch (e) {
      setFolderError(`Could not reach Dropbox: ${(e as Error).message}`);
    }
    setBusy(null);
    setPhase("review");
  }

  // Add another card to the same upload: scan it, namespace its paths so they
  // never collide with the first card's, and merge it into the current plan.
  // Everything still sorts into the right RAW folders by type.
  async function addCard() {
    if (!scan) return;
    setFolderError(null);
    const src = await pickCard();
    if (!src) return;
    setAdding(true);
    try {
      const out = await scanSource(src);
      const n = cardsRef.current + 1;
      const name = cardSourceName(src);
      const prefix = `Card ${n}${name ? ` (${name})` : ""}`;
      const prefixed = prefixScan(out, prefix);
      cardsRef.current = n;
      setScan((prev) => (prev ? mergeScans(prev, prefixed) : prefixed));
      setExcluded((prev) => new Set([...prev, ...defaultExcluded(prefixed.files)]));
    } catch (e) {
      setFolderError(`Could not read the next card: ${(e as Error).message}`);
    }
    setAdding(false);
  }

  function tasksFromPlan(p: UploadPlan, folderPath: string): UploadTask[] {
    return p.items
      .filter((i) => i.upload)
      .map((i) => ({ relativePath: i.relativePath, name: i.name, bytes: i.bytes, destFolders: i.destFolders, comment: comments[i.relativePath]?.trim() || null }));
  }

  async function startUpload() {
    if (!plan || !scan || !folder) return;
    setBusy("Preparing upload...");
    try {
      const { data: up, error } = await supabase
        .from("creator_uploads")
        .insert({
          monday_project_id: project.projectId,
          client_name: project.clientName,
          project_name: project.projectName,
          dropbox_path: folder.path,
          dropbox_url: folder.url,
          creator_email: creatorEmail,
          creator_initials: initials,
          status: "in_progress",
          file_count: plan.totals.uploadFiles,
          total_bytes: plan.totals.uploadBytes,
          skipped: plan.skipped,
        })
        .select("id")
        .single();
      if (error || !up) throw new Error(error?.message ?? "Could not create the upload record.");
      const uploadId = (up as { id: string }).id;
      uploadIdRef.current = uploadId;
      const handles = scan.handles;

      const fileRows = plan.items
        .filter((i) => i.upload)
        .map((i) => ({
          upload_id: uploadId,
          source_relative_path: i.relativePath,
          dest_path: joinDropbox(folder.path, i.destFolders[0], i.name),
          bytes: i.bytes,
          category: i.category,
          flag: i.flag ?? null,
          camera: i.camera ?? null,
          fps: i.fps ?? null,
          gamma: i.gamma ?? null,
          hdr_group: i.hdrGroup ?? null,
          status: "pending" as const,
        }));
      for (let k = 0; k < fileRows.length; k += 500) {
        const { error: insErr } = await supabase.from("creator_upload_files").insert(fileRows.slice(k, k + 500));
        if (insErr) throw new Error(insErr.message);
      }

      runUploader(uploadId, tasksFromPlan(plan, folder.path), folder.path, handles);
    } catch (e) {
      setFolderError((e as Error).message);
      setBusy(null);
    }
  }

  // Resume an interrupted upload: re-pick the card, then continue from the
  // existing manifest (finished files are skipped).
  async function resumeUpload() {
    if (!resumeId) return;
    const src = await pickCard();
    if (!src) return;
    setPhase("scanning");
    setBusy("Reading the card to resume...");
    const out = await scanSource(src);
    setScan(out);
    const handles = out.handles;

    const { data: rows } = await supabase
      .from("creator_upload_files")
      .select("source_relative_path, dest_path, bytes")
      .eq("upload_id", resumeId);
    const { data: upRow } = await supabase.from("creator_uploads").select("dropbox_path, dropbox_url").eq("id", resumeId).single();
    const folderPath = (upRow as { dropbox_path: string | null } | null)?.dropbox_path ?? "";
    setFolder({ path: folderPath, url: (upRow as { dropbox_url: string | null } | null)?.dropbox_url ?? null });

    const tasks: UploadTask[] = ((rows ?? []) as { source_relative_path: string; dest_path: string | null; bytes: number }[])
      .filter((r) => r.dest_path)
      .map((r) => ({ relativePath: r.source_relative_path, name: r.source_relative_path.split("/").pop() ?? r.source_relative_path, bytes: r.bytes, destFolders: [relativeDest(r.dest_path as string, folderPath)] }));
    uploadIdRef.current = resumeId;
    runUploader(resumeId, tasks, folderPath, handles);
  }

  function runUploader(uploadId: string, tasks: UploadTask[], folderPath: string, handles: ScanOutput["handles"]) {
    setBusy(null);
    setPhase("uploading");
    const uploader = new FootageUploader({
      supabase,
      handles,
      projectPath: folderPath,
      uploadId,
      tasks,
      onProgress: (p) => {
        setProgress(p);
        if (p.phase === "done") finish(uploadId, folderPath);
      },
    });
    uploaderRef.current = uploader;
    uploader.start();
  }

  async function finish(uploadId: string, folderPath: string) {
    let summary: DoneSummary;
    if (plan) {
      // Fresh upload: the plan knows the full routing (a starred clip copies to
      // both its folder and Favorites). The manifest only records each file's
      // primary destination, so we use the plan here and fall back to the
      // manifest only on resume.
      summary = {
        folders: plan.folders,
        uploadFiles: plan.totals.uploadFiles,
        uploadBytes: plan.totals.uploadBytes,
        skipped: plan.skipped,
        folderUrl: folder?.url ?? null,
      };
    } else {
      // Resume after a reload: no live plan; rebuild from the manifest.
      const { data: rows } = await supabase.from("creator_upload_files").select("dest_path, bytes, status").eq("upload_id", uploadId).eq("status", "done");
      const folderMap = new Map<string, { path: string; fileCount: number; bytes: number }>();
      let uploadFiles = 0;
      let uploadBytes = 0;
      for (const r of (rows ?? []) as { dest_path: string | null; bytes: number }[]) {
        if (!r.dest_path) continue;
        uploadFiles += 1;
        uploadBytes += r.bytes;
        const key = relativeDest(r.dest_path, folderPath);
        const cur = folderMap.get(key) ?? { path: key, fileCount: 0, bytes: 0 };
        cur.fileCount += 1;
        cur.bytes += r.bytes;
        folderMap.set(key, cur);
      }
      const { data: upRow } = await supabase.from("creator_uploads").select("skipped").eq("id", uploadId).maybeSingle();
      const skipped = ((upRow as { skipped: SkippedRow[] } | null)?.skipped ?? []) as SkippedRow[];
      const folders = Array.from(folderMap.values()).sort((a, b) => a.path.localeCompare(b.path));
      summary = { folders, uploadFiles, uploadBytes, skipped, folderUrl: folder?.url ?? null };
    }
    setDoneSummary(summary);

    try {
      await fetch("/api/creator/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadId, projectId: project.projectId, folderPath, folderUrl: folder?.url ?? null, totals: { uploadFiles: summary.uploadFiles, uploadBytes: summary.uploadBytes }, folders: summary.folders, skipped: summary.skipped }),
      });
    } catch {
      // The monday update is best-effort from the client's view; the record is
      // already written. The Done screen still shows the folder link.
    }
    setPhase("done");
  }

  async function saveNotes() {
    const id = uploadIdRef.current;
    if (!id) return;
    setSavingNotes(true);
    await supabase.from("creator_uploads").update({ notes }).eq("id", id);
    setSavingNotes(false);
  }

  const toggleHandoff = useCallback((key: string) => {
    setHandoffSel((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // Hand the selected deliverables off to the editor: map this shoot's stars,
  // selects and per-file notes onto each deliverable, then POST to the Brief
  // tool, which pre-fills the brief's Editor Direction tab and returns a link
  // the creator opens to review and Sync to Monday.
  async function handoffToEditors() {
    const dropboxLink = doneSummary?.folderUrl ?? folder?.url ?? null;
    if (!dropboxLink) {
      setHandoff({ phase: "error", error: "No Dropbox link for this upload, so there is nothing to hand off." });
      return;
    }
    const chosen = project.handoffDeliverables.filter((d) => handoffSel.has(d.key));
    if (chosen.length === 0) {
      setHandoff({ phase: "error", error: "Pick at least one deliverable to hand off." });
      return;
    }
    setHandoff({ phase: "sending" });
    const notesByDeliverable = buildDeliverableNotes({ files: includedFiles, picks, stars, comments }, chosen);
    try {
      const res = await fetch("/api/creator/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.projectId,
          dropboxLink,
          editDirection: notes.trim() || undefined,
          deliverables: notesByDeliverable,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; editorDirectionUrl?: string | null; error?: string };
      if (!res.ok || !data.ok) {
        setHandoff({ phase: "error", error: data.error ?? `The Brief tool returned HTTP ${res.status}.` });
        return;
      }
      setHandoff({ phase: "done", url: data.editorDirectionUrl ?? project.briefUrl });
    } catch (e) {
      setHandoff({ phase: "error", error: `Could not reach the Brief tool: ${(e as Error).message}` });
    }
  }

  // ---- Render ----

  return (
    <div>
      <Link href="/my/creator" className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" />
        My shoots
      </Link>

      <header className="mb-6 border-b border-border/70 pb-6">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          <span>{project.clientName ?? "Client"}</span>
          {project.shootLabel && <span className="text-foreground/30">/ {project.shootLabel}</span>}
        </div>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground md:text-3xl">{project.projectName}</h1>
        <div className="mt-2 flex flex-wrap gap-3 text-[13px]">
          <a href={project.mondayUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
            Open on monday <ExternalLink className="h-3 w-3" />
          </a>
          {project.briefUrl && (
            <a href={project.briefUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              Brief <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </header>

      {phase !== "intro" && phase !== "unsupported" && <FlowSteps phase={phase} />}

      {phase === "unsupported" && <Unsupported />}

      {phase === "intro" && supported && (
        <IntroStep onChoose={choose} resumeAvailable={!!resumeId} onResume={resumeUpload} error={folderError} />
      )}

      {phase === "scanning" && <Busy label={busy ?? "Working..."} />}

      {phase === "review" && plan && (
        <ReviewStep
          plan={plan}
          scan={scan!}
          mediaFiles={mediaFiles}
          includedFiles={includedFiles}
          excluded={excluded}
          onToggleSource={toggleSource}
          picks={picks}
          onPick={setPick}
          stars={stars}
          onStar={toggleStar}
          comments={comments}
          onComment={setComment}
          customFolders={customFolders}
          onAddFolder={addCustomFolder}
          onRemoveFolder={removeCustomFolder}
          destinations={destinations}
          onDestination={setDestination}
          onBulkPhotos={bulkPhotos}
          onAddCard={addCard}
          adding={adding}
          folder={folder}
          folderError={folderError}
          busy={busy}
          onStart={startUpload}
        />
      )}

      {phase === "uploading" && progress && (
        <ProgressStep
          progress={progress}
          onPause={() => uploaderRef.current?.pause()}
          onResume={() => uploaderRef.current?.resume()}
          onRetry={() => uploaderRef.current?.start()}
        />
      )}

      {phase === "done" && (
        <DoneStep
          summary={doneSummary}
          briefUrl={project.briefUrl}
          notes={notes}
          onNotes={setNotes}
          onSaveNotes={saveNotes}
          savingNotes={savingNotes}
          deliverables={project.handoffDeliverables}
          handoffSel={handoffSel}
          onToggleHandoff={toggleHandoff}
          handoff={handoff}
          onHandoff={handoffToEditors}
          hasDropboxLink={!!(doneSummary?.folderUrl ?? folder?.url)}
        />
      )}
    </div>
  );
}

// ---- Steps ----

// A quiet progress trail so the creator always knows where they are in the
// flow. Shown once a card is being read (not on the intro/unsupported screens).
// Scanning and review share the first step; uploading and done follow.
function FlowSteps({ phase }: { phase: Phase }) {
  const steps = ["Review", "Upload", "Done"];
  const current = phase === "done" ? 2 : phase === "uploading" ? 1 : 0;
  return (
    <ol className="mb-6 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em]">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5">
          <span
            className={cn(
              "flex h-5 w-5 items-center justify-center rounded-full text-[10px] tabular-nums",
              i < current ? "bg-emerald-600 text-white" : i === current ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
            )}
          >
            {i < current ? <Check className="h-3 w-3" /> : i + 1}
          </span>
          <span className={i === current ? "text-foreground" : "text-muted-foreground"}>{s}</span>
          {i < steps.length - 1 && <span className="mx-1 h-px w-4 bg-border sm:w-6" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

function IntroStep({ onChoose, resumeAvailable, onResume, error }: { onChoose: () => void; resumeAvailable: boolean; onResume: () => void; error: string | null }) {
  return (
    <div className="rounded-xl bg-panel p-8 text-center shadow-panel">
      <FolderOpen className="mx-auto h-10 w-10 text-muted-foreground" />
      <h2 className="mt-3 text-lg font-semibold text-foreground">Choose the card folder</h2>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
        Pick the whole card folder. The hub reads it in place and never changes, moves, or deletes anything on your card.
      </p>
      {error && <p className="mx-auto mt-3 max-w-md rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{error}</p>}
      <div className="mt-5 flex flex-col items-center gap-2">
        <Button onClick={onChoose}>Choose card folder</Button>
        {resumeAvailable && (
          <button onClick={onResume} className="text-[13px] font-medium text-accent underline-offset-4 hover:underline">
            Resume the upload you started
          </button>
        )}
      </div>
    </div>
  );
}

function Unsupported() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-panel/50 p-10 text-center">
      <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" />
      <p className="mt-2 text-sm font-medium text-foreground">This browser cannot read the card folder</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">Open this page in an up-to-date browser on your Mac, such as Chrome, Safari, or Edge. The folder picker it needs is not available here.</p>
    </div>
  );
}

function Busy({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-3 rounded-xl bg-panel p-10 shadow-panel">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}

function ReviewStep({
  plan,
  scan,
  mediaFiles,
  includedFiles,
  excluded,
  onToggleSource,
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
  onAddCard,
  adding,
  folder,
  folderError,
  busy,
  onStart,
}: {
  plan: UploadPlan;
  scan: ScanOutput;
  mediaFiles: ScannedFile[];
  includedFiles: ScannedFile[];
  excluded: Set<string>;
  onToggleSource: (paths: string[], exclude: boolean) => void;
  picks: Record<string, FilePick>;
  onPick: (p: string, pick: FilePick) => void;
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
  onAddCard: () => void;
  adding: boolean;
  folder: Folder | null;
  folderError: string | null;
  busy: string | null;
  onStart: () => void;
}) {
  return (
    <div className="flex flex-col gap-6">
      {folderError ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-900">
          <div className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> Cannot file this footage yet</div>
          <p className="mt-1">{folderError}</p>
        </div>
      ) : folder ? (
        <div className="rounded-lg bg-panel p-3 text-[12px] text-muted-foreground shadow-panel">
          Filing into <span className="font-medium text-foreground">{folder.path}</span>
        </div>
      ) : null}

      {/* Add another card (a photo card, a second drone card) to this upload. */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel p-3 shadow-panel">
        <span className="text-[12px] text-muted-foreground">Footage on another card? Add it and it uploads together, sorted the same way.</span>
        <Button variant="outline" size="sm" onClick={onAddCard} disabled={adding || !!busy}>
          {adding ? "Reading card..." : "Add another card"}
        </Button>
      </div>

      {/* Curate the source: uncheck other shoots or projects before sorting. */}
      <SourceTree files={mediaFiles} excluded={excluded} onToggle={onToggleSource} />

      {/* Plan summary */}
      <div className="grid gap-4 md:grid-cols-3">
        <PlanStat label="Files to upload" value={`${plan.totals.uploadFiles}`} sub={formatBytes(plan.totals.uploadBytes)} />
        <PlanStat label="Skipped (NG or deselected)" value={`${plan.totals.skippedFiles}`} sub="Not uploaded" />
        <PlanStat label="Destination folders" value={`${plan.folders.length}`} sub={plan.totals.thumbnailsIgnored ? `${plan.totals.thumbnailsIgnored} thumbnails ignored` : "Standard RAW layout"} />
      </div>

      <div className="rounded-xl bg-panel p-4 shadow-panel">
        <div className="mb-2 text-sm font-semibold text-foreground">Where it lands</div>
        <ul className="flex flex-col gap-1 text-[13px]">
          {plan.folders.map((f) => (
            <li key={f.path} className="flex items-center justify-between gap-3 border-b border-border/40 py-1 last:border-0">
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">{f.path}</span>
              <span className="text-muted-foreground">{f.fileCount} {f.fileCount === 1 ? "file" : "files"} · {formatBytes(f.bytes)}</span>
            </li>
          ))}
        </ul>
        {plan.unrecognized.length > 0 && <UnrecognizedNote unrecognized={plan.unrecognized} scanPaths={[...scan.handles.keys()]} />}
      </div>

      <SelectionGrid files={includedFiles} handles={scan.handles} picks={picks} onPick={onPick} stars={stars} onStar={onStar} comments={comments} onComment={onComment} customFolders={customFolders} onAddFolder={onAddFolder} onRemoveFolder={onRemoveFolder} destinations={destinations} onDestination={onDestination} onBulkPhotos={onBulkPhotos} />

      <div className="sticky bottom-4 flex items-center justify-between gap-3 rounded-xl bg-panel/95 p-3 shadow-panel backdrop-blur">
        <span className="text-[12px] text-muted-foreground">
          {plan.totals.uploadFiles === 0 ? "Nothing to upload yet — include or select footage above." : "Keep this tab open during upload."}
        </span>
        <Button onClick={onStart} disabled={!folder || !!busy || plan.totals.uploadFiles === 0}>
          {busy ?? `Upload ${plan.totals.uploadFiles} files`}
        </Button>
      </div>
    </div>
  );
}

function PlanStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl bg-panel p-4 shadow-panel">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold text-foreground">{value}</div>
      <div className="text-[12px] text-muted-foreground">{sub}</div>
    </div>
  );
}

// Diagnostic: what the scan actually saw. The headline count, whether the
// Sony card folders (CLIP / THMBNL / SUB) turned up anywhere in the scan, and a
// breakdown of the unrecognized files by their folder + type. This turns a blank
// grid into something we can read: "THMBNL ✓ but no previews" = a pairing bug;
// "THMBNL —" = the folder was not in the picked selection.
function UnrecognizedNote({ unrecognized, scanPaths }: { unrecognized: { relativePath: string; bytes: number }[]; scanPaths: string[] }) {
  const seen = (re: RegExp) => scanPaths.some((p) => re.test(p));
  const folders: [string, boolean][] = [
    ["CLIP", seen(/(^|\/)CLIP(\/|$)/i)],
    ["THMBNL", seen(/(^|\/)THMBNL(\/|$)/i)],
    ["SUB", seen(/(^|\/)SUB(\/|$)/i)],
  ];

  // Group the unrecognized files by their immediate parent folder + extension.
  const groups = new Map<string, number>();
  for (const u of unrecognized) {
    const p = u.relativePath;
    const slash = p.lastIndexOf("/");
    const parent = slash >= 0 ? p.slice(0, slash) : "";
    const parentName = parent ? (parent.includes("/") ? parent.slice(parent.lastIndexOf("/") + 1) : parent) : "(root)";
    const dot = p.lastIndexOf(".");
    const kind = dot >= 0 ? p.slice(dot + 1).toUpperCase() : "(no ext)";
    const key = `${parentName}\u0000${kind}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);

  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-[12px] text-muted-foreground">
        {unrecognized.length} unrecognized file{unrecognized.length === 1 ? "" : "s"} will not be uploaded. <span className="underline">What are these?</span>
      </summary>
      <div className="mt-2 rounded-md border border-border bg-canvas p-2.5 text-[11px] text-muted-foreground">
        <div className="mb-2">
          Card folders seen in this selection:{" "}
          {folders.map(([name, ok], i) => (
            <span key={name}>
              {i > 0 ? " · " : ""}
              <span className="font-medium text-foreground">{name}</span> {ok ? "✓" : "—"}
            </span>
          ))}
        </div>
        <div className="mb-1 font-medium text-foreground/80">Unrecognized files by folder:</div>
        <ul className="flex flex-col gap-0.5">
          {rows.map(([k, n]) => {
            const [folder, kind] = k.split("\u0000");
            return (
              <li key={k} className="flex justify-between gap-3">
                <span className="truncate">
                  {folder}/ <span className="text-foreground/70">·{kind}</span>
                </span>
                <span className="tabular-nums">{n}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}

function ProgressStep({ progress, onPause, onResume, onRetry }: { progress: UploadProgress; onPause: () => void; onResume: () => void; onRetry: () => void }) {
  const pct = progress.overallTotal > 0 ? Math.min(100, Math.round((progress.overallBytes / progress.overallTotal) * 100)) : 0;
  const eta = useEtaSeconds(progress.overallBytes, progress.overallTotal, progress.phase);
  const paused = progress.phase === "paused";

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-xl bg-amber-50 p-3 text-[12px] text-amber-900">Keep this tab open until the upload finishes. You can pause and come back.</div>

      <div className="rounded-xl bg-panel p-5 shadow-panel">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-foreground">{progress.phase === "error" ? "Upload had problems" : paused ? "Paused" : "Uploading"}</span>
          <span className="text-muted-foreground">{progress.filesDone} of {progress.filesTotal} files</span>
        </div>
        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-secondary">
          <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-2 flex items-center justify-between text-[12px] text-muted-foreground">
          <span>{formatBytes(progress.overallBytes)} of {formatBytes(progress.overallTotal)} ({pct}%)</span>
          <span>{paused ? "Paused" : eta != null ? `about ${formatEta(eta)} left` : "Estimating..."}</span>
        </div>
        {progress.current && (
          <div className="mt-3 truncate text-[12px] text-muted-foreground">Now: {progress.current.name} ({formatBytes(progress.current.bytes)} of {formatBytes(progress.current.total)})</div>
        )}
        {progress.error && <div className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-[12px] text-rose-800">{progress.error}</div>}
      </div>

      <div className="flex gap-2">
        {progress.phase === "error" ? (
          <Button onClick={onRetry}><Play className="h-4 w-4" /> Try the failed files again</Button>
        ) : paused ? (
          <Button onClick={onResume}><Play className="h-4 w-4" /> Resume</Button>
        ) : (
          <Button variant="outline" onClick={onPause}><Pause className="h-4 w-4" /> Pause</Button>
        )}
      </div>
    </div>
  );
}

function DoneStep({
  summary,
  briefUrl,
  notes,
  onNotes,
  onSaveNotes,
  savingNotes,
  deliverables,
  handoffSel,
  onToggleHandoff,
  handoff,
  onHandoff,
  hasDropboxLink,
}: {
  summary: DoneSummary | null;
  briefUrl: string | null;
  notes: string;
  onNotes: (s: string) => void;
  onSaveNotes: () => void;
  savingNotes: boolean;
  deliverables: HandoffDeliverableInput[];
  handoffSel: Set<string>;
  onToggleHandoff: (key: string) => void;
  handoff: HandoffState;
  onHandoff: () => void;
  hasDropboxLink: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-xl bg-panel p-6 text-center shadow-panel">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
        <h2 className="mt-2 text-lg font-semibold text-foreground">Footage uploaded</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {summary ? `${summary.uploadFiles} files, ${formatBytes(summary.uploadBytes)}.` : "Your footage is in Dropbox."} The project is marked footage-in on monday.
        </p>
        {summary?.folderUrl && (
          <a href={summary.folderUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            Open the Dropbox folder <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      {summary && (
        <div className="rounded-xl bg-panel p-4 shadow-panel">
          <div className="mb-2 text-sm font-semibold text-foreground">Summary</div>
          <ul className="flex flex-col gap-1 text-[13px]">
            {summary.folders.map((f) => (
              <li key={f.path} className="flex items-center justify-between gap-3 border-b border-border/40 py-1 last:border-0">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{f.path}</span>
                <span className="text-muted-foreground">{f.fileCount} · {formatBytes(f.bytes)}</span>
              </li>
            ))}
          </ul>
          {summary.skipped.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[12px] font-medium text-muted-foreground">{summary.skipped.length} skipped (NG or deselected)</summary>
              <ul className="mt-1 max-h-40 overflow-y-auto text-[12px] text-muted-foreground">
                {summary.skipped.map((s) => (
                  <li key={s.relativePath} className="truncate">{s.relativePath} ({s.reason})</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <div className="rounded-xl bg-panel p-4 shadow-panel">
        <label className="text-sm font-semibold text-foreground">Overall direction for the editor</label>
        <p className="mt-0.5 text-[12px] text-muted-foreground">Anything about this shoot worth noting. Handed off below, it seeds the brief&apos;s Editor Direction (only when it is still empty).</p>
        <textarea
          value={notes}
          onChange={(e) => onNotes(e.target.value)}
          rows={3}
          className="mt-2 w-full rounded-md border border-border bg-canvas px-3 py-2 text-[13px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          placeholder="e.g. Punchy, fast cuts. Lead with the drone pull-back."
        />
        <div className="mt-2 flex justify-end">
          <Button variant="outline" size="sm" onClick={onSaveNotes} disabled={savingNotes}>{savingNotes ? "Saving..." : "Save notes"}</Button>
        </div>
      </div>

      {deliverables.length > 0 ? (
        <HandoffPanel
          deliverables={deliverables}
          selected={handoffSel}
          onToggle={onToggleHandoff}
          handoff={handoff}
          onHandoff={onHandoff}
          hasDropboxLink={hasDropboxLink}
          briefUrl={briefUrl}
        />
      ) : (
        briefUrl && (
          <a href={briefUrl} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-full border border-border bg-panel px-5 py-2.5 text-sm font-medium text-foreground hover:bg-secondary">
            <FileText className="h-4 w-4" /> Open Editor Direction in the Brief tool <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )
      )}
    </div>
  );
}

// The editor handoff on the Done screen: pick which brief deliverables to hand
// off, send this shoot's stars / selects / notes to the Brief tool, then open
// the Editor Direction tab to review and Sync to Monday. Monday stays the
// system of record — this only pre-fills; it never syncs on its own.
function HandoffPanel({
  deliverables,
  selected,
  onToggle,
  handoff,
  onHandoff,
  hasDropboxLink,
  briefUrl,
}: {
  deliverables: HandoffDeliverableInput[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  handoff: HandoffState;
  onHandoff: () => void;
  hasDropboxLink: boolean;
  briefUrl: string | null;
}) {
  if (handoff.phase === "done") {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
        <Send className="mx-auto h-7 w-7 text-emerald-600" />
        <h3 className="mt-2 text-sm font-semibold text-emerald-900">Handed off to the editor</h3>
        <p className="mx-auto mt-1 max-w-md text-[12px] text-emerald-800">The brief&apos;s Editor Direction tab is pre-filled. Open it to review and Sync to Monday — nothing was synced automatically.</p>
        {(handoff.url || briefUrl) && (
          <a href={(handoff.url || briefUrl) as string} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            Review Editor Direction <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
    );
  }

  const count = selected.size;
  return (
    <div className="rounded-xl bg-panel p-4 shadow-panel">
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Send className="h-4 w-4" /> Hand off to the editor
      </div>
      <p className="mt-0.5 text-[12px] text-muted-foreground">Sends this shoot&apos;s starred keepers, photo selects and per-clip notes to the brief&apos;s Editor Direction tab, grouped by deliverable. You review there before syncing to Monday.</p>

      <ul className="mt-3 flex flex-col gap-1">
        {deliverables.map((d) => (
          <li key={d.key}>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border/60 bg-canvas px-3 py-2 text-[13px] text-foreground hover:bg-secondary/50">
              <input type="checkbox" checked={selected.has(d.key)} onChange={() => onToggle(d.key)} className="h-4 w-4 rounded border-border text-primary focus:ring-ring" />
              <span className="font-medium">{d.title}</span>
            </label>
          </li>
        ))}
      </ul>

      {handoff.phase === "error" && handoff.error && (
        <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-[12px] text-rose-800">{handoff.error}</p>
      )}
      {!hasDropboxLink && (
        <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">No Dropbox link for this upload, so there is nothing to hand off yet.</p>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-[12px] text-muted-foreground">{count} of {deliverables.length} selected</span>
        <Button onClick={onHandoff} disabled={handoff.phase === "sending" || count === 0 || !hasDropboxLink}>
          {handoff.phase === "sending" ? "Handing off..." : <><Send className="h-4 w-4" /> Hand off to editor</>}
        </Button>
      </div>
    </div>
  );
}

// ---- small helpers ----

// Seconds remaining, or null until there is enough real throughput to trust an
// estimate. Averages the rate since bytes started moving (re-baselined on
// resume), and holds off until a few seconds and a real chunk have gone up, so
// the first few kilobytes of sidecars never flash a wild number.
function useEtaSeconds(bytes: number, total: number, phase: string): number | null {
  const baseRef = useRef<{ t: number; b: number } | null>(null);
  const [, tick] = useState(0);

  // Baseline when uploading starts or resumes; drop it when paused/stopped so a
  // pause does not skew the average.
  useEffect(() => {
    if (phase === "uploading") {
      if (baseRef.current == null) baseRef.current = { t: Date.now(), b: bytes };
    } else {
      baseRef.current = null;
    }
  }, [phase, bytes]);

  // Re-render once a second while uploading so the estimate counts down.
  useEffect(() => {
    if (phase !== "uploading") return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  if (phase !== "uploading" || !baseRef.current) return null;
  const elapsed = (Date.now() - baseRef.current.t) / 1000;
  const moved = bytes - baseRef.current.b;
  if (elapsed < 4 || moved < 16 * 1024 * 1024) return null; // not enough signal yet
  const rate = moved / elapsed;
  return rate > 0 ? Math.max(0, (total - bytes) / rate) : null;
}

function formatEta(seconds: number): string {
  if (seconds < 90) return `${Math.ceil(seconds)} seconds`;
  const mins = Math.round(seconds / 60);
  if (mins < 90) return `${mins} minutes`;
  const hrs = (mins / 60).toFixed(1).replace(/\.0$/, "");
  return `${hrs} hours`;
}

// When a card holds more than one shoot date, start with only the most recent
// shoot included; older dates are unchecked but one tap away in the curation
// panel. A single-date card starts fully included (nothing excluded).
function defaultExcluded(files: ScannedFile[]): Set<string> {
  const media = files.filter((f) => f.kind === "video" || f.kind === "photo" || f.kind === "audio");
  const keys = new Set(media.map((f) => captureDateKey(f.capturedAtMs ?? 0)));
  if (keys.size < 2) return new Set();
  const newest = Array.from(keys).sort().pop(); // YYYY-MM-DD sorts chronologically
  const excluded = new Set<string>();
  for (const f of media) if (captureDateKey(f.capturedAtMs ?? 0) !== newest) excluded.add(f.relativePath);
  return excluded;
}

// From a stored absolute dest path and the project root, recover the folder
// (used on resume to rebuild upload tasks).
function relativeDest(destPath: string, projectPath: string): string {
  const root = projectPath.replace(/\/+$/, "");
  let rel = destPath.startsWith(root) ? destPath.slice(root.length) : destPath;
  rel = rel.replace(/^\/+/, "");
  const slash = rel.lastIndexOf("/");
  return slash >= 0 ? rel.slice(0, slash) : rel;
}
