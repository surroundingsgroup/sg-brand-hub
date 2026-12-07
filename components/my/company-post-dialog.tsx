"use client";

// One composer for Company updates: a plain announcement, or a dated item
// (an event, a meeting, an office closure, a due date) with an optional
// company-wide Google Calendar invite.
//
// Undated posts go to team_updates; dated ones to team_events, which drop off
// Company updates on their own once the date has passed. The invite is sent
// from the poster's own Google Calendar (via the Brief tool), so guests reply
// to them and see it like any other invite.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Check, ChevronDown, Loader2, Megaphone, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type PostMode = "update" | "invite" | "event";

type Person = { name: string; email: string };

const KINDS: { value: string; label: string }[] = [
  { value: "event", label: "Event" },
  { value: "meeting", label: "Meeting" },
  { value: "all_hands", label: "All-hands" },
  { value: "holiday", label: "Office closed" },
  { value: "offsite", label: "Off-site" },
  { value: "other", label: "Due date" },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FIELD = "h-9 w-full rounded-lg border border-border bg-background px-3 text-[13px] text-foreground outline-none focus:border-foreground/40";
const LABEL = "mb-1 block text-[11px] font-medium text-muted-foreground";

/** The two buttons on the Company updates tile. */
export function CompanyPostButtons({ className }: { className?: string }) {
  const [mode, setMode] = useState<PostMode | null>(null);
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      <button
        type="button"
        onClick={() => setMode("update")}
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:border-foreground/30"
      >
        <Megaphone className="h-3.5 w-3.5" />
        Post an update
      </button>
      <button
        type="button"
        onClick={() => setMode("invite")}
        className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-3 py-1.5 text-[12px] font-medium text-background transition-opacity hover:opacity-90"
      >
        <CalendarPlus className="h-3.5 w-3.5" />
        Send a company invite
      </button>
      <CompanyPostDialog mode={mode ?? "update"} open={mode !== null} onClose={() => setMode(null)} />
    </div>
  );
}

export function CompanyPostDialog({ mode, open, onClose }: { mode: PostMode; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [dated, setDated] = useState(false);
  const [kind, setKind] = useState("event");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [multiDay, setMultiDay] = useState(false);
  const [endDate, setEndDate] = useState("");
  const [location, setLocation] = useState("");
  const [invite, setInvite] = useState(false);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState<string[]>([]);
  const [extraDraft, setExtraDraft] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Fresh form each time it opens, set up for the button that opened it.
  useEffect(() => {
    if (!open) return;
    setTitle("");
    setNotes("");
    setDated(mode !== "update");
    setKind("event");
    setDate("");
    setStartTime(mode === "invite" ? "17:00" : "");
    setEndTime(mode === "invite" ? "19:00" : "");
    setMultiDay(false);
    setEndDate("");
    setLocation("");
    setInvite(mode === "invite");
    setExtra([]);
    setExtraDraft("");
    setChoosing(false);
  }, [open, mode]);

  // The team, everyone ticked, the first time an invite is wanted.
  useEffect(() => {
    if (!open || !invite || people) return;
    let live = true;
    fetch("/api/my/events/invitees", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; me?: string; people?: Person[] }) => {
        if (!live || !j.ok || !j.people) return;
        setPeople(j.people);
        setMe(j.me ?? null);
        setPicked(new Set(j.people.map((p) => p.email).filter((e) => e !== j.me)));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, invite, people]);

  const others = useMemo(() => (people ?? []).filter((p) => p.email !== me), [people, me]);
  const guests = useMemo(() => Array.from(new Set([...Array.from(picked), ...extra])), [picked, extra]);
  const everyone = others.length > 0 && others.every((p) => picked.has(p.email));
  const sendingInvite = dated && invite;

  function addExtra() {
    const e = extraDraft.trim().toLowerCase();
    if (!EMAIL.test(e)) {
      toast.error("That doesn't look like an email address.");
      return;
    }
    if (!extra.includes(e) && !picked.has(e)) setExtra((x) => [...x, e]);
    setExtraDraft("");
  }

  async function submit() {
    if (!title.trim()) return toast.error("Give it a title.");
    if (dated && !date) return toast.error("Pick a date.");
    if (sendingInvite && !guests.length) return toast.error("Pick at least one person to invite.");
    setSaving(true);
    try {
      if (!dated) {
        const res = await fetch("/api/my/updates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, body: notes, kind: "announcement" }),
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) return toast.error(j.error ?? "Couldn't post.");
        toast.success("Posted to Company updates.");
      } else {
        const res = await fetch("/api/my/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            kind,
            date,
            end_date: multiDay && endDate ? endDate : undefined,
            start_time: startTime || undefined,
            end_time: startTime && endTime ? endTime : undefined,
            location,
            notes,
            invite: sendingInvite ? guests : undefined,
          }),
        });
        const j = (await res.json().catch(() => ({}))) as {
          error?: string;
          invite?: { ok: true; count: number } | { ok: false; error: string } | null;
        };
        if (!res.ok) return toast.error(j.error ?? "Couldn't post.");
        if (j.invite && !j.invite.ok) {
          toast.error(`Posted, but the calendar invite didn't go out: ${j.invite.error} You can send it from Events.`, { duration: 9000 });
        } else if (j.invite?.ok) {
          toast.success(`Posted, and invited ${j.invite.count} ${j.invite.count === 1 ? "person" : "people"} from your calendar.`);
        } else {
          toast.success("Posted. It comes off Company updates once the date passes.");
        }
      }
      onClose();
      router.refresh();
    } catch {
      toast.error("Network error. Nothing was posted.");
    } finally {
      setSaving(false);
    }
  }

  const heading = mode === "invite" ? "Send a company invite" : mode === "event" ? "Add to the calendar" : "Post a company update";

  return (
    <Dialog open={open} onOpenChange={(o) => (!o && !saving ? onClose() : undefined)}>
      <DialogContent className="max-h-[92vh] grid-cols-[minmax(0,1fr)] overflow-y-auto overflow-x-hidden sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>
            {mode === "invite"
              ? "Posts it to Company updates and puts it on everyone's Google Calendar."
              : "Shows on everyone's My Surroundings. Add a date and it comes off once the date passes."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3.5">
          <div>
            <label className={LABEL}>Title</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={mode === "invite" ? "Company happy hour" : "Office closed for the holidays"}
              autoFocus
              maxLength={200}
            />
          </div>
          <div>
            <label className={LABEL}>Details (optional)</label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} placeholder="Anything people should know" />
          </div>

          {mode === "update" ? (
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-foreground">
              <input type="checkbox" checked={dated} onChange={(e) => setDated(e.target.checked)} className="h-4 w-4 accent-foreground" />
              Add a date or due date
            </label>
          ) : null}

          {dated ? (
            <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-secondary/30 p-3.5">
              <div className="flex flex-wrap gap-1.5">
                {KINDS.map((k) => (
                  <button
                    key={k.value}
                    type="button"
                    onClick={() => setKind(k.value)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                      kind === k.value ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground/75 hover:border-foreground/30"
                    )}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className={LABEL}>{kind === "other" ? "Due" : multiDay ? "From" : "Date"}</label>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />
                </div>
                {multiDay ? (
                  <div className="sm:col-span-2">
                    <label className={LABEL}>Through</label>
                    <input type="date" value={endDate} min={date || undefined} onChange={(e) => setEndDate(e.target.value)} className={FIELD} />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className={LABEL}>Starts (blank = all day)</label>
                      <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={FIELD} />
                    </div>
                    <div>
                      <label className={LABEL}>Ends</label>
                      <input type="time" value={endTime} disabled={!startTime} onChange={(e) => setEndTime(e.target.value)} className={cn(FIELD, !startTime && "opacity-50")} />
                    </div>
                  </>
                )}
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={multiDay}
                  onChange={(e) => {
                    setMultiDay(e.target.checked);
                    if (e.target.checked) {
                      setStartTime("");
                      setEndTime("");
                    }
                  }}
                  className="h-3.5 w-3.5 accent-foreground"
                />
                Runs more than one day (all day)
              </label>
              <div>
                <label className={LABEL}>Where (optional)</label>
                <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="The office, a restaurant, a Meet link" maxLength={200} />
              </div>

              <label className="flex cursor-pointer items-center gap-2 border-t border-border/60 pt-3 text-[13px] font-medium text-foreground">
                <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} className="h-4 w-4 accent-foreground" />
                Send a calendar invite
              </label>
              {invite ? (
                <div className="-mt-1 flex flex-col gap-2">
                  <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                    It comes from your Google Calendar, so replies come to you. Guests get Google&apos;s usual invite email.
                  </p>
                  {!people ? (
                    <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading the team
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setChoosing((c) => !c)}
                        className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-left text-[12.5px] text-foreground hover:border-foreground/30"
                      >
                        <span>
                          {everyone ? `Everyone on the team (${others.length})` : `${picked.size} of ${others.length} on the team`}
                          {extra.length ? ` + ${extra.length} more` : ""}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                          {choosing ? "Done" : "Choose people"}
                          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", choosing && "rotate-180")} />
                        </span>
                      </button>
                      {choosing ? (
                        <div className="rounded-lg border border-border bg-background p-2">
                          <div className="mb-1 flex gap-3 px-1 text-[11px]">
                            <button type="button" className="text-foreground underline-offset-2 hover:underline" onClick={() => setPicked(new Set(others.map((p) => p.email)))}>
                              Everyone
                            </button>
                            <button type="button" className="text-foreground underline-offset-2 hover:underline" onClick={() => setPicked(new Set())}>
                              No one
                            </button>
                          </div>
                          <ul className="grid max-h-48 grid-cols-1 gap-0.5 overflow-y-auto sm:grid-cols-2">
                            {others.map((p) => {
                              const on = picked.has(p.email);
                              return (
                                <li key={p.email}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPicked((s) => {
                                        const n = new Set(s);
                                        if (n.has(p.email)) n.delete(p.email);
                                        else n.add(p.email);
                                        return n;
                                      })
                                    }
                                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[12.5px] hover:bg-secondary"
                                  >
                                    <span className={cn("flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border", on ? "border-foreground bg-foreground text-background" : "border-border")}>
                                      {on ? <Check className="h-3 w-3" /> : null}
                                    </span>
                                    <span className="truncate">{p.name}</span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                          <div className="mt-2 flex gap-2 border-t border-border/60 pt-2">
                            <input
                              value={extraDraft}
                              onChange={(e) => setExtraDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addExtra();
                                }
                              }}
                              placeholder="Add someone else by email"
                              className={cn(FIELD, "h-8")}
                            />
                            <Button type="button" variant="outline" size="sm" onClick={addExtra}>
                              Add
                            </Button>
                          </div>
                          {extra.length ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {extra.map((e) => (
                                <span key={e} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11.5px]">
                                  {e}
                                  <button type="button" aria-label={`Remove ${e}`} onClick={() => setExtra((x) => x.filter((v) => v !== e))}>
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={saving || (sendingInvite && !people)} className="gap-1.5">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {sendingInvite ? `Post and invite ${guests.length} ${guests.length === 1 ? "person" : "people"}` : "Post"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
