"use client";

// "Send brand intake": pick the client or deal first, then email or copy a
// link tied to that one record. Replaces the old general /intake link the
// dashboard button and the My Surroundings card used to hand out, which
// left every submission to be matched up afterward (Harmon Ashton Oaks
// landed as a duplicate that way). See app/(internal)/my/brand-form-actions.ts.
//
//   • Deal   — the deal drawer's own brand intake block (sales team only).
//   • Client — the same send / copy as the client page's Brand intake tile.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Building2, CheckCircle2, ClipboardCheck, Copy, Handshake, Loader2, Palette, Search, Send, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DealBrandIntake } from "@/components/my/deal-brand-intake";
import {
  loadBrandFormClientsAction,
  loadBrandFormDealsAction,
  loadClientBrandFormAction,
  type BrandFormClient,
  type BrandFormDeal,
  type ClientBrandFormView,
} from "@/app/(internal)/my/brand-form-actions";
import { cn } from "@/lib/utils";

const LATE = ["Proposal Sent", "Negotiation", "Won"];
const MAX_EACH = 8;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const matches = (hay: string, q: string) => {
  const h = norm(hay);
  return norm(q)
    .split(" ")
    .filter(Boolean)
    .every((t) => h.includes(t));
};
function shortDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}
const firstName = (s: string | null) => (s || "").trim().split(/\s+/)[0] || "";

type Picked = { kind: "deal"; id: string; name: string; stage: string } | { kind: "client"; id: string; name: string };

export function BrandFormPickerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [clients, setClients] = useState<BrandFormClient[] | null>(null);
  // undefined = loading, null = not on the sales team
  const [deals, setDeals] = useState<BrandFormDeal[] | null | undefined>(undefined);
  const [dealsError, setDealsError] = useState<string | null>(null);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);

  // Load once per open, so a send shows up the next time it's opened.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setClients(null);
    setDeals(undefined);
    setClientsError(null);
    setDealsError(null);
    loadBrandFormClientsAction().then((r) => {
      if (!alive) return;
      if (r.ok) setClients(r.clients);
      else setClientsError(r.error);
    });
    loadBrandFormDealsAction().then((r) => {
      if (!alive) return;
      if (r.ok) setDeals(r.deals);
      else {
        setDeals([]);
        setDealsError(r.error);
      }
    });
    return () => {
      alive = false;
    };
  }, [open]);

  function change(v: boolean) {
    if (!v) {
      setPicked(null);
      setQuery("");
    }
    onOpenChange(v);
  }

  const q = query.trim();
  const dealHits = useMemo(() => {
    if (!deals) return [];
    const list = q ? deals.filter((d) => matches(`${d.name} ${d.client}`, q)) : deals.filter((d) => LATE.includes(d.stage));
    return list.slice(0, MAX_EACH);
  }, [deals, q]);
  const clientHits = useMemo(() => {
    if (!clients) return [];
    const list = q
      ? clients.filter((c) => matches(c.name, q)).sort((a, b) => Number(a.inactive) - Number(b.inactive))
      : clients.filter((c) => c.state === "sent");
    return list.slice(0, MAX_EACH);
  }, [clients, q]);

  const salesTeam = deals !== null;

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[88vh] w-[calc(100%-1.5rem)] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto rounded-xl p-5 sm:p-6">
        {picked ? (
          <>
            <DialogHeader>
              <button
                type="button"
                onClick={() => setPicked(null)}
                className="mb-1 inline-flex w-fit items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Pick someone else
              </button>
              <DialogTitle className="pr-6 text-[17px] leading-snug">{picked.name}</DialogTitle>
              <DialogDescription className="text-[12.5px]">
                {picked.kind === "deal" ? `Deal · ${picked.stage}` : "Client"}. The link is tied to this {picked.kind === "deal" ? "deal's client record" : "client"}, so their answers land
                right here.
              </DialogDescription>
            </DialogHeader>
            {picked.kind === "deal" ? <DealBrandIntake dealId={picked.id} stage={picked.stage} /> : <ClientBrandForm brandId={picked.id} />}
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-[17px]">Send brand intake</DialogTitle>
              <DialogDescription className="text-[12.5px]">
                Pick the {salesTeam ? "deal or client" : "client"}. They get a link tied to their record, so their logos, colors and voice land in the right place.
              </DialogDescription>
            </DialogHeader>

            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={salesTeam ? "Search deals and clients" : "Search clients"}
                aria-label="Search deals and clients"
                className="w-full rounded-lg border border-border bg-background py-2.5 pl-9 pr-3 text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </label>

            <div className="space-y-4">
              {salesTeam ? (
                <Section
                  icon={<Handshake className="h-3.5 w-3.5" />}
                  title={q ? "Deals" : "Deals at proposal, negotiation or won"}
                  loading={deals === undefined}
                  error={dealsError}
                  empty={q ? "No open deal by that name." : "No deals at those stages."}
                >
                  {dealHits.map((d) => (
                    <Row
                      key={d.id}
                      onClick={() => setPicked({ kind: "deal", id: d.id, name: d.name, stage: d.stage })}
                      title={d.name}
                      line={[d.stage, d.owner].filter(Boolean).join(" · ")}
                    />
                  ))}
                </Section>
              ) : null}

              <Section
                icon={<Building2 className="h-3.5 w-3.5" />}
                title={q ? "Clients" : "Clients waiting on their form"}
                loading={clients === null && !clientsError}
                error={clientsError}
                empty={q ? "No client by that name." : "Nobody's waiting. Search for a client above."}
              >
                {clientHits.map((c) => (
                  <Row
                    key={c.id}
                    onClick={() => setPicked({ kind: "client", id: c.id, name: c.name })}
                    title={c.name}
                    line={
                      c.state === "in"
                        ? "Brand on file"
                        : c.state === "sent" && c.sentAt
                          ? `Sent ${shortDate(c.sentAt)}, nothing back yet`
                          : c.inactive
                            ? "Inactive client"
                            : "Not sent yet"
                    }
                    done={c.state === "in"}
                  />
                ))}
              </Section>
            </div>

            <p className="text-[11.5px] leading-snug text-muted-foreground">
              New client that isn&apos;t here yet? {salesTeam ? "Log the deal first, or " : ""}
              <Link href="/brand/new" className="font-medium text-foreground underline-offset-2 hover:underline" onClick={() => change(false)}>
                add the client
              </Link>
              , then send it from here.
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Section({
  icon,
  title,
  loading,
  error,
  empty,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  loading: boolean;
  error: string | null;
  empty: string;
  children: React.ReactNode[];
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {icon} {title}
      </div>
      {loading ? (
        <p className="flex items-center gap-1.5 py-1 text-[12px] text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
        </p>
      ) : error ? (
        <p className="py-1 text-[12px] text-muted-foreground">{error}</p>
      ) : children.length === 0 ? (
        <p className="py-1 text-[12px] text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">{children}</ul>
      )}
    </div>
  );
}

function Row({ title, line, onClick, done }: { title: string; line: string; onClick: () => void; done?: boolean }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 bg-panel px-3 py-2.5 text-left hover:bg-secondary">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-foreground">{title}</span>
          <span className={cn("block truncate text-[11.5px]", done ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{line}</span>
        </span>
        <Send className="h-3.5 w-3.5 flex-none text-muted-foreground" />
      </button>
    </li>
  );
}

// ── A client's brand intake: same send / copy as the client page tile ──────

const fieldCls =
  "w-full rounded-lg border border-border bg-background px-2.5 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-60";

function ClientBrandForm({ brandId }: { brandId: string }) {
  const [view, setView] = useState<ClientBrandFormView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [sendAnyway, setSendAnyway] = useState(false);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);

  function load() {
    loadClientBrandFormAction(brandId).then((r) => {
      if (r.ok) setView(r.client);
      else setLoadError(r.error);
    });
  }
  useEffect(load, [brandId]);

  if (loadError) return <p className="text-[12px] text-muted-foreground">Couldn&apos;t load this client: {loadError}</p>;
  if (!view)
    return (
      <p className="flex items-center gap-1.5 py-1 text-[12px] text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
      </p>
    );

  const sent = !!view.sentAt;
  const clientHref = `/client/${view.id}`;

  function openCompose() {
    if (!view) return;
    setTo(view.contactEmail || view.sentTo || "");
    setNote(view.note);
    setComposing(true);
  }

  async function copy() {
    if (!view) return;
    try {
      await navigator.clipboard.writeText(view.link);
    } catch {
      toast.error("Couldn't copy. Select the link below and copy it.");
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    toast.success(`Brand intake link for ${view.name} copied`);
    // The first copy counts as sending it.
    if (!sent) {
      await fetch(`/api/brand/${view.id}/send-intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ copied: true }),
      }).catch(() => {});
      load();
    }
  }

  async function send() {
    if (sending || !view) return;
    setSending(true);
    try {
      const res = await fetch(`/api/brand/${view.id}/send-intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: to.trim(), note }),
      });
      if (!res.ok) {
        const { error } = (await res.json().catch(() => ({ error: "Send failed." }))) as { error?: string };
        toast.error(error ?? "Couldn't send the brand intake.");
        return;
      }
      toast.success(`Brand intake sent to ${to.trim()}`);
      setComposing(false);
      setSendAnyway(false);
      load();
    } catch {
      toast.error("Network error. Try again.");
    } finally {
      setSending(false);
    }
  }

  const header = (chip: React.ReactNode) => (
    <div className="mb-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        <Palette className="h-3.5 w-3.5" /> Brand intake
      </div>
      {chip}
    </div>
  );

  // Brand already on file: say so, and only send again on purpose.
  if (view.state === "in" && !sendAnyway) {
    return (
      <div>
        {header(
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" /> On file
          </span>
        )}
        <div className="rounded-xl border border-border bg-panel p-3">
          <p className="text-[12px] leading-snug text-muted-foreground">
            {view.awaitingReview
              ? `${view.name} filled in their brand form. It's waiting for review on their client page.`
              : `${view.name}'s brand is already on file.`}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <Link
              href={clientHref}
              className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background hover:opacity-90"
            >
              Open client
            </Link>
            <button
              type="button"
              onClick={() => setSendAnyway(true)}
              className="text-[12px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Send it again anyway
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
            Sending again lets them add what&apos;s missing. It never overwrites what&apos;s already on file.
          </p>
        </div>
      </div>
    );
  }

  const chip = sent ? (
    <span className="text-[11px] text-muted-foreground">
      {view.sentTo ? "Sent" : "Link copied"} {shortDate(view.sentAt!)}
    </span>
  ) : view.state === "in" ? null : (
    <span className="rounded-full border border-dashed border-amber-400/70 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 dark:text-amber-300">
      Not sent
    </span>
  );
  const lead = sent
    ? view.sentTo
      ? `Sent to ${view.sentTo}. Resend if they say they haven't seen it.`
      : "The link was copied to send another way. Email it here if they haven't opened it."
    : "Their logos, colors, fonts, voice and audience. Their answers land on this client's record.";
  const contactFirst = firstName(view.contactName);

  return (
    <div>
      {header(chip)}
      <div className="rounded-xl border border-border bg-panel p-3">
        <p className="text-[12px] leading-snug text-muted-foreground">{lead}</p>

        {!composing ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCompose}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold transition-opacity hover:opacity-90",
                sent ? "border border-border bg-panel text-foreground hover:bg-secondary" : "bg-foreground text-background"
              )}
            >
              <Send className="h-3.5 w-3.5" />
              {sent ? "Resend" : contactFirst ? `Email it to ${contactFirst}` : "Email it"}
            </button>
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-secondary"
            >
              {copied ? <ClipboardCheck className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <Link href={clientHref} className="ml-auto text-[12px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
              Open client
            </Link>
          </div>
        ) : (
          <div className="mt-2.5 space-y-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-muted-foreground">To</span>
              <input
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="client@company.com"
                disabled={sending}
                className={fieldCls}
                autoFocus={!to}
              />
              {!view.contactEmail ? (
                <span className="mt-1 block text-[11px] text-muted-foreground">No client email on this record. Type it in.</span>
              ) : null}
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-muted-foreground">Note</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={6}
                maxLength={4000}
                disabled={sending}
                className={cn(fieldCls, "resize-y leading-snug")}
              />
            </label>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Subject: {view.subject}. Sent from you with an Open the brand form button; replies come to you and you&apos;re copied.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={send}
                disabled={sending || !to.trim() || !note.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send
              </button>
              <button
                type="button"
                onClick={() => setComposing(false)}
                disabled={sending}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-[12.5px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" /> Cancel
              </button>
            </div>
          </div>
        )}

        {sent && !composing ? (
          <input
            readOnly
            value={view.link}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Brand intake link"
            className="mt-2.5 w-full truncate rounded-md border border-border bg-background px-2 py-1.5 font-mono text-[11px] text-muted-foreground"
          />
        ) : null}
      </div>
    </div>
  );
}
