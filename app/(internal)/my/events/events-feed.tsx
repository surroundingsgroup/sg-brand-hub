"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, CalendarPlus, ExternalLink, Loader2, MapPin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CompanyPostDialog, type PostMode } from "@/components/my/company-post-dialog";
import { eventWhenLabel } from "@/lib/team/events";
import type { EventRow, InviteStatus } from "./page";

const KIND_LABEL: Record<EventRow["kind"], string> = {
  meeting: "Meeting",
  all_hands: "All-hands",
  event: "Event",
  offsite: "Off-site",
  holiday: "Office closed",
  other: "Due date",
};

export function EventsFeed({
  upcoming,
  past,
  invites,
  me,
  everyone,
}: {
  upcoming: EventRow[];
  past: EventRow[];
  invites: InviteStatus;
  me: string | null;
  everyone: boolean;
}) {
  const [mode, setMode] = useState<PostMode | null>(null);
  const canManage = (e: EventRow) => everyone || (!!me && (e.created_by_email ?? "").toLowerCase() === me.toLowerCase());

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => setMode("invite")} className="gap-1.5">
          <CalendarPlus className="h-3.5 w-3.5" />
          Send a company invite
        </Button>
        <Button type="button" variant="outline" onClick={() => setMode("event")} className="gap-1.5">
          <Plus className="h-3.5 w-3.5" />
          Add a date
        </Button>
      </div>
      <CompanyPostDialog mode={mode ?? "event"} open={mode !== null} onClose={() => setMode(null)} />

      <section>
        <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Upcoming</div>
        {upcoming.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-panel/50 p-10 text-center">
            <CalendarCheck className="mx-auto h-5 w-5 text-muted-foreground/70" />
            <p className="mt-3 text-[12.5px] text-muted-foreground">Nothing on the calendar yet.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {upcoming.map((e) => (
              <EventCard key={e.id} e={e} invite={invites[e.id] ?? null} canManage={canManage(e)} />
            ))}
          </ul>
        )}
      </section>

      {past.length > 0 ? (
        <section>
          <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Recently passed (already off Company updates)
          </div>
          <ul className="space-y-3">
            {past.slice(0, 6).map((e) => (
              <EventCard key={e.id} e={e} past invite={null} canManage={canManage(e)} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function EventCard({
  e,
  past,
  invite,
  canManage,
}: {
  e: EventRow;
  past?: boolean;
  invite: { count: number; link: string | null } | null;
  canManage: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"invite" | "delete" | null>(null);
  const [confirm, setConfirm] = useState<"invite" | "delete" | null>(null);

  async function sendInvite() {
    setBusy("invite");
    try {
      const people = (await fetch("/api/my/events/invitees", { cache: "no-store" }).then((r) => r.json())) as {
        ok?: boolean;
        me?: string;
        people?: { email: string }[];
      };
      const attendees = (people.people ?? []).map((p) => p.email).filter((x) => x !== people.me);
      if (!attendees.length) return toast.error("Couldn't load the team.");
      const res = await fetch(`/api/my/events/${e.id}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attendees }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string; invite?: { count: number } };
      if (!res.ok) return toast.error(j.error ?? "The invite didn't go out.");
      toast.success(`Invited ${j.invite?.count ?? attendees.length} people from the poster's calendar.`);
      router.refresh();
    } catch {
      toast.error("Network error. No invite went out.");
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function remove() {
    setBusy("delete");
    try {
      const res = await fetch(`/api/my/events/${e.id}`, { method: "DELETE" });
      const j = (await res.json().catch(() => ({}))) as { error?: string; inviteCancelled?: boolean };
      if (!res.ok) return toast.error(j.error ?? "Couldn't remove it.");
      toast.success(j.inviteCancelled ? "Removed, and the calendar invite was cancelled." : "Removed.");
      router.refresh();
    } catch {
      toast.error("Network error.");
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  return (
    <li className={`rounded-xl border border-border/70 bg-panel p-5 ${past ? "opacity-60" : ""}`}>
      <header className="mb-2 flex items-center justify-between gap-3">
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-accent-foreground">
          {KIND_LABEL[e.kind] ?? "Event"}
        </span>
        <span className="text-[11px] text-muted-foreground">{eventWhenLabel(e)}</span>
      </header>
      <h3 className="text-[15px] font-semibold tracking-tight text-foreground">{e.title}</h3>
      {e.location ? (
        <div className="mt-1.5 inline-flex items-center gap-1 text-[12px] text-muted-foreground">
          <MapPin className="h-3 w-3" />
          {e.location}
        </div>
      ) : null}
      {e.notes ? <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/85">{e.notes}</p> : null}

      <footer className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[11px] text-muted-foreground">
        {e.created_by_name ? <span>Added by {e.created_by_name}</span> : null}
        {invite ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-foreground/80">
            <CalendarCheck className="h-3 w-3" />
            Calendar invite out to {invite.count}
            {invite.link ? (
              <a href={invite.link} target="_blank" rel="noreferrer" className="ml-0.5 inline-flex items-center gap-0.5 underline-offset-2 hover:underline">
                open <ExternalLink className="h-2.5 w-2.5" />
              </a>
            ) : null}
          </span>
        ) : null}

        {canManage ? (
          <span className="ml-auto flex items-center gap-2">
            {confirm === "invite" ? (
              <>
                <span className="text-foreground">Invite the whole team?</span>
                <Button type="button" size="sm" onClick={sendInvite} disabled={busy !== null} className="h-7 gap-1">
                  {busy === "invite" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                  Send
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setConfirm(null)} disabled={busy !== null} className="h-7">
                  Cancel
                </Button>
              </>
            ) : confirm === "delete" ? (
              <>
                <span className="text-foreground">{invite ? "Remove it and cancel the invite?" : "Remove it?"}</span>
                <Button type="button" size="sm" onClick={remove} disabled={busy !== null} className="h-7 gap-1">
                  {busy === "delete" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                  Remove
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setConfirm(null)} disabled={busy !== null} className="h-7">
                  Keep
                </Button>
              </>
            ) : (
              <>
                {!past && !invite ? (
                  <button type="button" onClick={() => setConfirm("invite")} className="inline-flex items-center gap-1 text-foreground underline-offset-2 hover:underline">
                    <CalendarPlus className="h-3 w-3" />
                    Send calendar invite
                  </button>
                ) : null}
                <button type="button" onClick={() => setConfirm("delete")} className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline">
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              </>
            )}
          </span>
        ) : null}
      </footer>
    </li>
  );
}
