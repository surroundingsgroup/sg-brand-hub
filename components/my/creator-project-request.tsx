"use client";

// "Request a project" inside the Creator availability widget: the core of the
// Brief tool's New Project Request form, with the day you tapped as the shoot
// date and the availability note ("Austin and Granger look open on Thu,
// Dec 17...") already in the notes. It files through the Brief tool, so the
// brief, the All Projects item, the Chat card and the AM notice match a
// request made there. Travel and a second contact live in the full form.

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, ExternalLink, Loader2, Search, Send, X } from "lucide-react";
import { AVAIL_CREATORS, AVAIL_DURATIONS, AVAIL_PROJECT_TYPES, AVAIL_TIMES } from "@/lib/deals/availability";
import { availabilityNote, dayLabel, summarizeDay, type CreatorAvailability, type Region } from "@/lib/creators/availability-shared";
import { loadRequestClients, submitCreatorProjectRequest, type RequestClient } from "@/app/(internal)/my/creator-request-actions";
import { cn } from "@/lib/utils";

const FIELD =
  "h-9 w-full rounded-lg border border-border bg-panel px-3 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-foreground/45";
const LABEL = "mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";
const FULL_FORM = "https://briefs.surroundingsgroup.com/request";

type Sent = { client: string; project: string; date: string; briefUrl: string | null; projectUrl: string | null };

export function CreatorProjectRequest({
  av,
  date,
  region,
  onClose,
}: {
  av: CreatorAvailability;
  /** The day tapped in the grid; the shoot date follows it until it's changed here. */
  date: string;
  region: Region | null;
  onClose: () => void;
}) {
  const [clients, setClients] = useState<RequestClient[] | null>(null);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [client, setClient] = useState<RequestClient | null>(null);
  const [query, setQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [projectType, setProjectType] = useState("");
  const [projectName, setProjectName] = useState("");
  const [ownDate, setOwnDate] = useState<string | null>(null);
  const [date2, setDate2] = useState("");
  const [preferredTime, setPreferredTime] = useState<string>("No preference");
  const [duration, setDuration] = useState<string>("TBD");
  const [creators, setCreators] = useState("");
  const [location, setLocation] = useState("");
  const [pocName, setPocName] = useState("");
  const [pocEmail, setPocEmail] = useState("");
  const [pocPhone, setPocPhone] = useState("");
  const [ownNotes, setOwnNotes] = useState<string | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadRequestClients().then((r) => {
      if (!live) return;
      if (r.ok) setClients(r.clients);
      else setClientsError(r.error);
    });
    return () => {
      live = false;
    };
  }, []);

  // Close the client list on an outside click.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [pickerOpen]);

  const shootDate = ownDate ?? date;
  const inWindow = av.dates.includes(shootDate);
  const defaultNote = inWindow ? availabilityNote(av, [shootDate], region) : "";
  const notes = ownNotes ?? defaultNote;
  const openThatDay = inWindow ? summarizeDay(av, shootDate, region) : null;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = clients ?? [];
    return (q ? list.filter((c) => c.name.toLowerCase().includes(q)) : list).slice(0, 60);
  }, [clients, query]);

  const missing = {
    client: !client,
    projectType: !projectType,
    projectName: !projectName.trim(),
    date: !/^\d{4}-\d{2}-\d{2}$/.test(shootDate),
    location: projectType !== "Edit Request" && !location.trim(),
    pocName: !pocName.trim(),
  };
  const flag = (k: keyof typeof missing) => showMissing && missing[k] && "border-red-500/70";

  function choose(c: RequestClient) {
    setClient(c);
    setQuery("");
    setPickerOpen(false);
    // The client's contact on file fills any contact field still blank.
    if (!pocName.trim()) setPocName(c.pocName);
    if (!pocEmail.trim()) setPocEmail(c.pocEmail);
    if (!pocPhone.trim()) setPocPhone(c.pocPhone);
  }

  function fullFormUrl(): string {
    const p = new URLSearchParams();
    if (client) p.set("client", client.name);
    if (projectName.trim()) p.set("project", projectName.trim());
    if (projectType) p.set("type", projectType);
    if (shootDate) p.set("date", shootDate);
    if (notes.trim()) p.set("context", notes.trim().slice(0, 1800));
    p.set("from", "availability");
    return `${FULL_FORM}?${p.toString()}`;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const names: Record<keyof typeof missing, string> = {
      client: "Client",
      projectType: "Project type",
      projectName: "Project name",
      date: "Shoot date",
      location: "Location",
      pocName: "Point of contact",
    };
    const gaps = (Object.keys(missing) as (keyof typeof missing)[]).filter((k) => missing[k]).map((k) => names[k]);
    if (gaps.length) {
      setShowMissing(true);
      toast.error(gaps.length === 1 ? `${gaps[0]} is required.` : `Fill in: ${gaps.join(", ")}.`);
      return;
    }
    setBusy(true);
    const r = await submitCreatorProjectRequest({
      client: client!.name,
      projectType,
      projectName,
      date1: shootDate,
      date2,
      preferredTime,
      duration,
      creators,
      location,
      pocName,
      pocEmail,
      pocPhone,
      notes,
    });
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success("Project request sent");
    setSent({ client: client!.name, project: projectName.trim(), date: shootDate, briefUrl: r.briefUrl, projectUrl: r.projectUrl });
  }

  function reset() {
    setSent(null);
    setClient(null);
    setProjectType("");
    setProjectName("");
    setOwnDate(null);
    setDate2("");
    setPreferredTime("No preference");
    setDuration("TBD");
    setCreators("");
    setLocation("");
    setPocName("");
    setPocEmail("");
    setPocPhone("");
    setOwnNotes(null);
    setShowMissing(false);
  }

  if (sent) {
    return (
      <div className="mt-3 rounded-xl border border-border bg-panel p-3.5">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-foreground text-background">
            <Check className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-foreground">Request sent</p>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">
              {sent.client} · {sent.project} · {dayLabel(sent.date)}. It&apos;s on All Projects for scheduling, and the AM has a notice to finish the brief.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {sent.briefUrl ? (
                <a href={sent.briefUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-foreground underline-offset-2 hover:underline">
                  Open the brief <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
              {sent.projectUrl ? (
                <a href={sent.projectUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                  Open in Monday <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
              <button type="button" onClick={reset} className="text-[12.5px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                Request another
              </button>
              <button type="button" onClick={onClose} className="text-[12.5px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 rounded-xl border border-border bg-panel p-3.5" noValidate>
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-[13.5px] font-semibold text-foreground">Request a project</p>
        <button type="button" onClick={onClose} aria-label="Close the request form" className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {/* Client */}
        <div className="md:col-span-2" ref={pickerRef}>
          <span className={LABEL}>Client *</span>
          {client ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary/40 px-3 py-1.5">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold text-foreground">{client.name}</div>
                {client.am ? <div className="text-[11.5px] text-muted-foreground">AM: {client.am}</div> : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setClient(null);
                  setPickerOpen(true);
                }}
                className="flex-none rounded-md border border-border bg-panel px-2.5 py-1 text-[12px] font-medium text-foreground hover:bg-secondary"
              >
                Change
              </button>
            </div>
          ) : (
            <div className="relative">
              <div className={cn("flex h-9 items-center gap-2 rounded-lg border border-border bg-panel px-3 focus-within:border-foreground/45", flag("client"))}>
                <Search className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                <input
                  className="w-full bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70"
                  placeholder={clients ? "Search clients…" : clientsError ?? "Loading clients…"}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPickerOpen(true);
                  }}
                  onFocus={() => setPickerOpen(true)}
                  aria-label="Client"
                  autoComplete="off"
                />
              </div>
              {pickerOpen && clients ? (
                <div className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border bg-panel py-1 shadow-xl">
                  {matches.length ? (
                    matches.map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => choose(c)}
                        className="flex w-full items-baseline justify-between gap-3 px-3 py-1.5 text-left text-[13px] text-foreground hover:bg-secondary"
                      >
                        <span className="truncate">{c.name}</span>
                        {c.am ? <span className="flex-none text-[11px] text-muted-foreground">{c.am}</span> : null}
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-2 text-[12.5px] text-muted-foreground">No clients match “{query}”.</div>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>

        <label className="block">
          <span className={LABEL}>Project type *</span>
          <select className={cn(FIELD, flag("projectType"))} value={projectType} onChange={(e) => setProjectType(e.target.value)}>
            <option value="">Select…</option>
            {AVAIL_PROJECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Project name *</span>
          <input className={cn(FIELD, flag("projectName"))} value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="December social content" />
        </label>

        <label className="block">
          <span className={LABEL}>Shoot date *</span>
          <input type="date" className={cn(FIELD, flag("date"))} value={shootDate} onChange={(e) => setOwnDate(e.target.value)} />
          {openThatDay ? (
            <span className="mt-1 block text-[11.5px] text-muted-foreground">
              {openThatDay.open.length || openThatDay.onCall.length
                ? `Open: ${[...openThatDay.open, ...openThatDay.onCall.map((n) => `${n} (on call)`)].join(", ")}`
                : "No in-house creator looks open that day."}
            </span>
          ) : null}
        </label>
        <label className="block">
          <span className={LABEL}>Backup date</span>
          <input type="date" className={FIELD} value={date2} onChange={(e) => setDate2(e.target.value)} />
        </label>

        <label className="block">
          <span className={LABEL}>Preferred time</span>
          <select className={FIELD} value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)}>
            {AVAIL_TIMES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={LABEL}>Duration</span>
            <select className={FIELD} value={duration} onChange={(e) => setDuration(e.target.value)}>
              {AVAIL_DURATIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Creators</span>
            <select className={FIELD} value={creators} onChange={(e) => setCreators(e.target.value)}>
              <option value="">Select…</option>
              {AVAIL_CREATORS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block md:col-span-2">
          <span className={LABEL}>Location{projectType === "Edit Request" ? "" : " *"}</span>
          <input
            className={cn(FIELD, flag("location"))}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder={projectType === "Edit Request" ? "Not needed for an edit" : "Address or marina"}
          />
        </label>

        <label className="block">
          <span className={LABEL}>Point of contact *</span>
          <input className={cn(FIELD, flag("pocName"))} value={pocName} onChange={(e) => setPocName(e.target.value)} placeholder="Name" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={LABEL}>Email</span>
            <input type="email" className={FIELD} value={pocEmail} onChange={(e) => setPocEmail(e.target.value)} placeholder="Optional" />
          </label>
          <label className="block">
            <span className={LABEL}>Phone</span>
            <input type="tel" className={FIELD} value={pocPhone} onChange={(e) => setPocPhone(e.target.value)} placeholder="Optional" />
          </label>
        </div>

        <label className="block md:col-span-2">
          <span className={LABEL}>Notes for production</span>
          <textarea
            className={cn(FIELD, "h-auto min-h-[76px] py-2 leading-snug")}
            value={notes}
            onChange={(e) => setOwnNotes(e.target.value)}
            placeholder="What's the shoot, anything production should know"
          />
        </label>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-2 text-[12.5px] font-semibold text-background hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send request
        </button>
        <a
          href={fullFormUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Need travel or a second contact? Full form <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </form>
  );
}
