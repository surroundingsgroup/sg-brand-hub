// Browser -> Dropbox uploader for the Creator tool.
//
// Uploads footage straight from the card to Dropbox using upload sessions, in
// 48 MB chunks, a few files in parallel, with pause/resume and content-hash
// verification. Nothing proxies through the server; the only server call is to
// mint a short-lived token. A manifest in Supabase (creator_upload_files) lets
// a closed tab or dropped connection resume and skip finished files.
//
// Resume is at file granularity: a file is marked "done" only after its bytes
// are committed and its Dropbox content_hash matches what we computed locally.
// On resume, done files are skipped; an interrupted file restarts cleanly
// (Dropbox autorenames, so a partial never overwrites).

import type { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { FsFileHandle } from "./scan";
import { createHasher } from "./content-hash";
import { joinDropbox } from "@/lib/creator/plan";

const CONTENT = "https://content.dropboxapi.com/2";
const RPC = "https://api.dropboxapi.com/2";
const CHUNK = 48 * 1024 * 1024; // multiple of the 4 MB content-hash block
const CONCURRENCY = 3;

export type UploadTask = {
  relativePath: string; // source, within the card
  name: string;
  bytes: number;
  destFolders: string[]; // 1, or 2 for a starred keeper -> Favorites (second is a server-side copy)
  comment?: string | null; // creator note -> sidecar <name>.txt next to the file
};

export type UploadProgress = {
  phase: "uploading" | "paused" | "done" | "error";
  overallBytes: number;
  overallTotal: number;
  filesDone: number;
  filesTotal: number;
  current: { name: string; bytes: number; total: number } | null;
  error?: string;
};

type Supa = ReturnType<typeof createSupabaseBrowserClient>;

// Dropbox-API-Arg must be ASCII; escape non-ASCII to \uXXXX.
function apiArg(obj: unknown): string {
  return JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

export class FootageUploader {
  private supabase: Supa;
  private handles: Map<string, FsFileHandle>;
  private projectPath: string;
  private uploadId: string;
  private tasks: UploadTask[];
  private onProgress: (p: UploadProgress) => void;

  private token: { accessToken: string; pathRoot: string; expiresAtMs: number } | null = null;
  private paused = false;
  private aborted = false;
  private resumeWaiters: (() => void)[] = [];

  private overallTotal = 0;
  private overallDoneBytes = 0; // committed bytes from finished files
  private inFlight = new Map<string, number>(); // source path -> bytes uploaded so far (for files still uploading)
  private filesDone = 0;
  private current: { name: string; bytes: number; total: number } | null = null;
  private firstError: string | null = null;

  constructor(opts: {
    supabase: Supa;
    handles: Map<string, FsFileHandle>;
    projectPath: string;
    uploadId: string;
    tasks: UploadTask[];
    onProgress: (p: UploadProgress) => void;
  }) {
    this.supabase = opts.supabase;
    this.handles = opts.handles;
    this.projectPath = opts.projectPath;
    this.uploadId = opts.uploadId;
    this.tasks = opts.tasks;
    this.onProgress = opts.onProgress;
    this.overallTotal = opts.tasks.reduce((n, t) => n + t.bytes, 0);
  }

  pause() {
    this.paused = true;
    this.emit("paused");
  }
  resume() {
    this.paused = false;
    const waiters = this.resumeWaiters;
    this.resumeWaiters = [];
    for (const w of waiters) w();
    this.emit("uploading");
  }
  abort() {
    this.aborted = true;
    this.resume(); // release any paused waiters so workers can exit
  }

  private emit(phase: UploadProgress["phase"]) {
    let inFlightBytes = 0;
    for (const b of this.inFlight.values()) inFlightBytes += b;
    this.onProgress({
      phase,
      overallBytes: Math.min(this.overallTotal, this.overallDoneBytes + inFlightBytes),
      overallTotal: this.overallTotal,
      filesDone: this.filesDone,
      filesTotal: this.tasks.length,
      current: this.current,
      error: this.firstError ?? undefined,
    });
  }

  private async waitIfPaused() {
    if (this.aborted) throw new Error("aborted");
    if (!this.paused) return;
    await new Promise<void>((res) => this.resumeWaiters.push(res));
    if (this.aborted) throw new Error("aborted");
  }

  private async getToken(): Promise<{ accessToken: string; pathRoot: string }> {
    const now = Date.now();
    if (this.token && this.token.expiresAtMs - now > 5 * 60 * 1000) return this.token;
    const res = await fetch("/api/creator/dropbox-token", { method: "POST" });
    if (!res.ok) throw new Error("Could not get a Dropbox upload token. Try again.");
    const j = (await res.json()) as { accessToken: string; pathRoot: string; expiresInSeconds: number };
    this.token = { accessToken: j.accessToken, pathRoot: j.pathRoot, expiresAtMs: now + (j.expiresInSeconds ?? 14400) * 1000 };
    return this.token;
  }

  // One Dropbox call with a retry on 401 (refresh token) and 429 (backoff).
  private async dbx(url: string, headers: Record<string, string>, body: BodyInit | null, attempt = 0): Promise<Response> {
    const tok = await this.getToken();
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${tok.accessToken}`, "Dropbox-API-Path-Root": tok.pathRoot, ...headers },
      body,
    });
    if (res.status === 401 && attempt < 1) {
      this.token = null; // force refresh
      return this.dbx(url, headers, body, attempt + 1);
    }
    if (res.status === 429 && attempt < 5) {
      const retry = Number(res.headers.get("Retry-After") ?? "2");
      await new Promise((r) => setTimeout(r, (isNaN(retry) ? 2 : retry) * 1000));
      return this.dbx(url, headers, body, attempt + 1);
    }
    return res;
  }

  private async alreadyDone(): Promise<Set<string>> {
    const { data } = await this.supabase
      .from("creator_upload_files")
      .select("source_relative_path, status")
      .eq("upload_id", this.uploadId)
      .eq("status", "done");
    const set = new Set<string>();
    for (const r of (data ?? []) as { source_relative_path: string }[]) set.add(r.source_relative_path);
    return set;
  }

  private async setFileStatus(source: string, patch: Record<string, unknown>) {
    await this.supabase.from("creator_upload_files").update(patch).eq("upload_id", this.uploadId).eq("source_relative_path", source);
  }

  // Upload a small text file (a creator note sidecar) in one call.
  private async uploadText(path: string, text: string) {
    const bytes = new TextEncoder().encode(text);
    const res = await this.dbx(
      `${CONTENT}/files/upload`,
      { "Dropbox-API-Arg": apiArg({ path, mode: "add", autorename: true, mute: true }), "Content-Type": "application/octet-stream" },
      bytes
    );
    if (!res.ok) throw new Error(`note upload failed (${res.status})`);
  }

  // Upload one file's bytes to destFolders[0], verify the hash, then copy to any
  // extra destination folders (a starred keeper's Favorites copy).
  private async uploadOne(task: UploadTask) {
    const handle = this.handles.get(task.relativePath);
    if (!handle) throw new Error(`Missing file handle for ${task.relativePath}`);
    const file = await handle.getFile();
    const total = file.size;
    const dest0 = joinDropbox(this.projectPath, task.destFolders[0], task.name);
    this.current = { name: task.name, bytes: 0, total };
    this.inFlight.set(task.relativePath, 0);
    await this.setFileStatus(task.relativePath, { status: "uploading", dest_path: dest0 });

    const hasher = createHasher();
    let sessionId = "";
    let offset = 0;

    if (total === 0) {
      // Empty file: a single start+finish.
      const start = await this.dbx(`${CONTENT}/files/upload_session/start`, { "Dropbox-API-Arg": apiArg({ close: false }), "Content-Type": "application/octet-stream" }, new Uint8Array(0));
      if (!start.ok) throw new Error(`upload_session/start failed (${start.status})`);
      sessionId = ((await start.json()) as { session_id: string }).session_id;
    } else {
      while (offset < total) {
        await this.waitIfPaused();
        const end = Math.min(offset + CHUNK, total);
        const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
        await hasher.update(bytes);
        if (offset === 0) {
          const start = await this.dbx(`${CONTENT}/files/upload_session/start`, { "Dropbox-API-Arg": apiArg({ close: false }), "Content-Type": "application/octet-stream" }, bytes);
          if (!start.ok) throw new Error(`upload_session/start failed (${start.status}): ${(await start.text()).slice(0, 200)}`);
          sessionId = ((await start.json()) as { session_id: string }).session_id;
        } else {
          const app = await this.dbx(
            `${CONTENT}/files/upload_session/append_v2`,
            { "Dropbox-API-Arg": apiArg({ cursor: { session_id: sessionId, offset }, close: false }), "Content-Type": "application/octet-stream" },
            bytes
          );
          if (!app.ok) throw new Error(`upload_session/append failed (${app.status})`);
        }
        offset = end;
        this.inFlight.set(task.relativePath, offset);
        this.current = { name: task.name, bytes: offset, total };
        this.emit("uploading");
      }
    }

    // Finish: commit at the project path. autorename so a retry never clobbers.
    const finish = await this.dbx(
      `${CONTENT}/files/upload_session/finish`,
      {
        "Dropbox-API-Arg": apiArg({ cursor: { session_id: sessionId, offset: total }, commit: { path: dest0, mode: "add", autorename: true, mute: true } }),
        "Content-Type": "application/octet-stream",
      },
      new Uint8Array(0)
    );
    if (!finish.ok) throw new Error(`upload_session/finish failed (${finish.status}): ${(await finish.text()).slice(0, 200)}`);
    const committed = (await finish.json()) as { content_hash?: string; path_display?: string };

    // Verify the content hash we computed against Dropbox's.
    const localHash = await hasher.finalizeHex();
    if (committed.content_hash && committed.content_hash !== localHash) {
      throw new Error(`Content hash mismatch for ${task.name} (upload may be corrupt)`);
    }

    // Copy to any extra destination folders (a starred keeper's Favorites copy).
    for (let i = 1; i < task.destFolders.length; i++) {
      const to = joinDropbox(this.projectPath, task.destFolders[i], task.name);
      const copy = await this.dbx(`${RPC}/files/copy_v2`, { "Content-Type": "application/json" }, JSON.stringify({ from_path: committed.path_display ?? dest0, to_path: to, autorename: true }));
      if (!copy.ok) throw new Error(`copy to selects failed (${copy.status})`);
    }

    // Creator note -> a sidecar <name>.txt next to the file in each folder it
    // landed in, so the editor sees it by the footage. Best-effort: a note that
    // fails to upload never fails the clip itself.
    if (task.comment && task.comment.trim()) {
      const note = `${task.name}\n\nCreator note:\n${task.comment.trim()}\n`;
      for (const folder of task.destFolders) {
        try {
          await this.uploadText(joinDropbox(this.projectPath, folder, `${task.name}.txt`), note);
        } catch {
          /* best-effort */
        }
      }
    }

    await this.setFileStatus(task.relativePath, { status: "done", content_hash: localHash, dropbox_session: null });
    this.inFlight.delete(task.relativePath);
    this.overallDoneBytes += total;
    this.filesDone += 1;
    this.current = null;
  }

  async start() {
    this.aborted = false;
    this.paused = false;
    this.firstError = null;
    this.emit("uploading");

    const done = await this.alreadyDone();
    const queue = this.tasks.filter((t) => !done.has(t.relativePath));
    // Count already-done files toward progress.
    this.filesDone = this.tasks.length - queue.length;
    this.overallDoneBytes = this.tasks.filter((t) => done.has(t.relativePath)).reduce((n, t) => n + t.bytes, 0);
    this.emit("uploading");

    let idx = 0;
    const worker = async () => {
      while (true) {
        if (this.aborted) return;
        const myIdx = idx++;
        if (myIdx >= queue.length) return;
        const task = queue[myIdx];
        try {
          await this.waitIfPaused();
          await this.uploadOne(task);
          this.emit(this.paused ? "paused" : "uploading");
        } catch (e) {
          this.inFlight.delete(task.relativePath);
          if ((e as Error).message === "aborted") return;
          const msg = `${task.name}: ${(e as Error).message}`;
          if (!this.firstError) this.firstError = msg;
          await this.setFileStatus(task.relativePath, { status: "error" }).catch(() => undefined);
          // Keep going with the other files; the error is surfaced at the end.
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length || 1) }, () => worker()));

    if (this.aborted) return;
    if (this.firstError) {
      this.emit("error");
    } else {
      this.emit("done");
    }
  }
}
