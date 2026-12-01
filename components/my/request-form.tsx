"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Sparkles, Mic, MicOff, ImagePlus, X, Loader2, Check, Search } from "lucide-react";
import { cn } from "@/lib/utils";

// ── New project request (native capture) ──────────────────────────────────────
// Pick the client, dump notes (type / dictate / screenshot), and the Brief
// tool's AI drafts the full brief in our voice. We POST to /my/request/draft,
// which uploads the screenshots and hands off to the Brief tool, then opens the
// AI-filled brief to finish.

interface Client {
  id: string;
  business_name: string;
  am: string | null;
}

interface PendingImage {
  file: File;
  preview: string;
}

const FIELD =
  "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-foreground/50";
const LABEL = "mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

// Minimal typings for the Web Speech API (not in TS's DOM lib).
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: { isFinal: boolean; 0: { transcript: string } } } }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

function getSpeechRecognition(): SpeechRecognitionLike | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  const Ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as (new () => SpeechRecognitionLike) | undefined;
  return Ctor ? new Ctor() : null;
}

export function RequestForm({ clients }: { clients: Client[] }) {
  const [brandId, setBrandId] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [images, setImages] = useState<PendingImage[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const selected = clients.find((c) => c.id === brandId);
  const q = query.trim().toLowerCase();
  const matches = q
    ? clients.filter((c) => c.business_name.toLowerCase().includes(q)).slice(0, 8)
    : clients.slice(0, 8);

  // Close the client dropdown on an outside tap.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // ── Voice dictation (Web Speech API) ───────────────────────────────────────
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const listeningRef = useRef(false);

  useEffect(() => () => { listeningRef.current = false; recRef.current?.stop(); }, []);

  function toggleDictation() {
    if (listening) {
      listeningRef.current = false;
      recRef.current?.stop();
      setListening(false);
      setInterim("");
      return;
    }
    const rec = getSpeechRecognition();
    if (!rec) {
      toast.error("Voice input isn't supported in this browser — try Chrome or Safari.");
      return;
    }
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (e) => {
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const chunk = r[0].transcript.trim();
          if (chunk) setNotes((prev) => (prev ? prev.replace(/\s*$/, " ") : "") + chunk + " ");
        } else {
          interimText += r[0].transcript;
        }
      }
      setInterim(interimText);
    };
    let lastStart = Date.now();
    let rapidEnds = 0;
    const origStart = rec.start.bind(rec);
    rec.start = () => { lastStart = Date.now(); origStart(); };
    rec.onend = () => {
      if (!listeningRef.current) return;
      if (Date.now() - lastStart < 1000) {
        rapidEnds++;
        if (rapidEnds >= 5) {
          listeningRef.current = false;
          setListening(false);
          setInterim("");
          toast.error("Voice input keeps cutting out — check the mic in your browser's site settings and try again.");
          return;
        }
      } else {
        rapidEnds = 0;
      }
      try { rec.start(); } catch { /* already restarting */ }
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed") {
        toast.error("Microphone access was blocked — allow it in your browser and try again.");
        listeningRef.current = false;
        setListening(false);
        setInterim("");
      }
    };
    recRef.current = rec;
    listeningRef.current = true;
    setListening(true);
    rec.start();
  }

  function addFiles(files: FileList | null) {
    if (!files) return;
    const next: PendingImage[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) {
        toast.error(`${file.name}: only images are supported`);
        continue;
      }
      next.push({ file, preview: URL.createObjectURL(file) });
    }
    setImages((prev) => [...prev, ...next].slice(0, 8));
  }

  async function submit() {
    if (!brandId) { toast.error("Pick a client first"); return; }
    if (!notes.trim() && images.length === 0) { toast.error("Add some notes or a screenshot first"); return; }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("brand_id", brandId);
      fd.set("notes", notes);
      for (const img of images) fd.append("images", img.file);
      const res = await fetch("/my/request/draft", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as { brief_url?: string; error?: string };
      if (!res.ok || !data.brief_url) throw new Error(data.error || "The brief couldn't be drafted. Try again.");
      toast.success("Brief drafted — opening it to review");
      window.location.href = data.brief_url;
    } catch (e) {
      toast.error((e as Error).message);
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Client picker */}
      <div className="panel p-4" ref={boxRef}>
        <span className={LABEL}>Client</span>
        {selected ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary/40 px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold text-foreground">{selected.business_name}</div>
              {selected.am && <div className="text-[12px] text-muted-foreground">AM on file: {selected.am}</div>}
            </div>
            <button
              type="button"
              onClick={() => { setBrandId(""); setQuery(""); setOpen(true); }}
              className="flex-none rounded-md border border-border bg-panel px-2.5 py-1 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary"
            >
              Change
            </button>
          </div>
        ) : (
          <div className="relative">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 focus-within:border-foreground/50">
              <Search className="h-4 w-4 flex-none text-muted-foreground" />
              <input
                className="w-full bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70"
                placeholder="Search clients…"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                autoComplete="off"
              />
            </div>
            {open && (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-panel py-1 shadow-xl">
                {matches.length === 0 ? (
                  <div className="px-3 py-2 text-[12.5px] text-muted-foreground">No clients match “{query}”.</div>
                ) : (
                  matches.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => { setBrandId(c.id); setOpen(false); }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-secondary"
                    >
                      <span className="truncate">{c.business_name}</span>
                      {c.am && <span className="flex-none text-[11px] text-muted-foreground">{c.am}</span>}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Notes + dictation */}
      <div className="panel p-4">
        <div className="mb-1 flex items-center justify-between">
          <span className={cn(LABEL, "mb-0")}>What&apos;s the project?</span>
          <button
            type="button"
            onClick={toggleDictation}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
              listening
                ? "bg-red-500 text-white"
                : "border border-border bg-panel text-muted-foreground hover:bg-secondary"
            )}
          >
            {listening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
            {listening ? "Stop" : "Dictate"}
          </button>
        </div>
        {listening && (
          <div className="mb-2 flex items-center gap-1.5 text-[12px] text-red-600">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
            Listening… {interim && <em className="text-muted-foreground">{interim}</em>}
          </div>
        )}
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={9}
          placeholder="Dump everything — what we're shooting, who for, the goal, schedule, names, sponsors, addresses, deliverables you already know you want, anything the client said…"
          className={cn(FIELD, "resize-y leading-relaxed")}
        />
      </div>

      {/* Screenshots */}
      <div className="panel p-4">
        <span className={LABEL}>Screenshots (optional)</span>
        <p className="mb-2.5 text-[12px] leading-relaxed text-muted-foreground">
          Run-of-show emails, text threads, schedules — AI reads them for names, times, and details.
        </p>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
        />
        <div className="flex flex-wrap gap-2">
          {images.map((img, i) => (
            <div key={i} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.preview} alt="" className="h-[68px] w-[68px] rounded-lg border border-border object-cover" />
              <button
                type="button"
                onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="flex h-[68px] w-[68px] items-center justify-center rounded-lg border border-dashed border-border bg-secondary/40 text-muted-foreground transition-colors hover:bg-secondary"
          >
            <ImagePlus className="h-5 w-5" />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={submitting}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-[14.5px] font-semibold text-accent-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {submitting ? (
          <><Loader2 className="h-4 w-4 animate-spin" /> Writing your brief… usually 30–60 seconds</>
        ) : (
          <><Sparkles className="h-4 w-4" /> Draft the brief</>
        )}
      </button>
      <p className="flex items-center gap-1.5 text-center text-[11.5px] text-muted-foreground">
        <Check className="h-3 w-3 flex-none" /> Nothing syncs to Monday yet — you review and finish the brief first.
      </p>
    </div>
  );
}
