"use client";

// New deal or new prospect, right on My Surroundings. A deal lands in Deal
// Intake on the Monday Deals board with its contact; a prospect lands in
// Prospect Intake. Same rules as the Quick Add Deal form on the website, so
// nobody has to open a board. A photo of a business card or any screenshot
// with someone's details can fill the form in.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, KanbanSquare, Loader2, Plus, ScanLine, UserSearch, X } from "lucide-react";
import { DEAL_BRANDS, DEAL_BILLING_METHODS, DEAL_SOURCES, DEAL_VERTICALS, DEAL_TYPES, DEAL_SERVICES, DEAL_STAGES, DEAL_COMPANY_TYPES, DEAL_RANKS, PROSPECT_STATUSES } from "@/lib/monday/deal-options";
import { ClientCombo } from "@/components/my/client-combo";
import { cn } from "@/lib/utils";

type Mode = "deal" | "prospect";
/** What was just added, for a list that shows it straight away. */
export type CreatedRecord = { mode: Mode; id: string | null; name: string; contactName: string; status: string; vertical: string; companyType: string; ownerName: string | null };
type Done = { mode: Mode; name: string; url: string; contactWasOnFile: boolean; needsPhone: boolean; ownerName: string | null };
type Card = { name: string; title: string; company: string; email: string; phone: string; website: string };

const FIELD =
  "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-foreground/50";
const LABEL = "mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

// The board's own labels use a long dash; show them plainly, send them as they are.
const plain = (label: string) => label.replace(/\s+[—–]\s+/g, ": ");

const BLANK = {
  company: "", what: "", contactName: "", title: "", email: "", phone: "", source: "", vertical: "", companyType: "", note: "",
  // prospect-only
  status: "",
  // deal-only detail fields
  dealName: "", value: "", dealType: "", stage: "", managementCompany: "", location: "", rank: "", probability: "", closeDate: "",
  brand: "Surroundings Group", billingMethod: "", vendorPortal: "", proposalLink: "", nextStep: "", nextStepDate: "",
};

type Person = { id: string; name: string };
type Poc = { name: string; title: string; email: string; phone: string; source: "client" | "deal" | "contacts" };
type ContactFields = { contactName: string; title: string; email: string; phone: string };
const NO_CONTACT: ContactFields = { contactName: "", title: "", email: "", phone: "" };
const pocFields = (p: Poc): ContactFields => ({ contactName: p.name, title: p.title, email: p.email, phone: p.phone });
const sameContact = (a: ContactFields, b: ContactFields) =>
  a.contactName.trim() === b.contactName.trim() && a.title.trim() === b.title.trim() && a.email.trim() === b.email.trim() && a.phone.trim() === b.phone.trim();
const POC_SOURCE: Record<Poc["source"], string> = { client: "the client record", deal: "a past deal", contacts: "Contacts" };
type Profile = { vertical: string; companyType: string };

// A first take on what the deal is, for the suggested name when "What it is
// for" is blank: from the deal type and the services picked.
function suggestWhat(dealType: string, services: string[], closeDate: string): string {
  const svc = services.join(" + ");
  const close = closeDate ? new Date(`${closeDate}T00:00:00`) : new Date();
  // A renewal signed in October to December is for the next year.
  const year = close.getMonth() >= 9 ? close.getFullYear() + 1 : close.getFullYear();
  switch (dealType) {
    case "Renewal":
      return `${year} Marketing Partnership`;
    case "Retainer":
      return svc ? `${svc} Retainer` : "Marketing Partnership";
    case "Retainer Upsell":
      return svc ? `${svc} Add-On` : "Retainer Add-On";
    default:
      return svc;
  }
}

const AUTO_TAG = "ml-1 font-normal normal-case tracking-normal text-emerald-700/90 dark:text-emerald-400/90";

// Shrink a photo in the browser before it is sent: phone photos are far larger
// than reading a card needs. Falls back to the file as it is.
async function toDataUrl(file: File): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("unreadable"));
      reader.readAsDataURL(file);
    });
  }
}

export function NewDealWidget({
  initialMode = "deal",
  lockMode = false,
  onCreated,
  onClose,
}: {
  initialMode?: Mode;
  /** Hide the deal / prospect switch (e.g. opened from the Prospects list). */
  lockMode?: boolean;
  onCreated?: (r: CreatedRecord) => void;
  /** When set (opened in a dialog), the success screen offers Done instead of a link to the list. */
  onClose?: () => void;
} = {}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [f, setF] = useState(BLANK);
  const [services, setServices] = useState<string[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [me, setMe] = useState<Person | null>(null);
  const [bd, setBd] = useState("");
  const [identifiers, setIdentifiers] = useState<string[]>([]);
  const [noteOpen, setNoteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // An existing client's people, and what was filled in from them (so a later
  // client change can swap or clear it, but never what someone typed).
  const [pocs, setPocs] = useState<{ client: string; list: Poc[] } | null>(null);
  const autoFilled = useRef<ContactFields | null>(null);
  // Vertical and company type filled from the client (shown as "from client"
  // until changed), and whether the deal name was edited by hand.
  const autoProfile = useRef<Profile | null>(null);
  const [fromClient, setFromClient] = useState<(Profile & { client: string }) | null>(null);
  const [nameEdited, setNameEdited] = useState(false);

  // The team roster for the BD/AM + Deal Identifier pickers. BD/AM defaults to
  // whoever is signed in; they can reassign it.
  useEffect(() => {
    let live = true;
    fetch("/api/my/deal")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { people?: Person[]; me?: Person | null } | null) => {
        if (!live || !j) return;
        setPeople(j.people ?? []);
        setMe(j.me ?? null);
        if (j.me?.id) setBd((cur) => cur || j.me!.id);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // Picking an existing client fills in its point of contact.
  useEffect(() => {
    const client = f.company.trim();
    let live = true;
    const t = window.setTimeout(() => {
      if (client.length < 2) {
        setPocs(null);
        return;
      }
      fetch(`/api/my/deal/contacts?client=${encodeURIComponent(client)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { existing?: boolean; contacts?: Poc[]; profile?: Profile } | null) => {
          if (!live) return;
          const list = j?.existing ? j.contacts ?? [] : [];
          const profile: Profile = j?.existing && j.profile ? j.profile : { vertical: "", companyType: "" };
          setPocs(list.length ? { client, list } : null);
          // Fill only what is blank or still what was filled in for the last client.
          const prev = autoProfile.current;
          setF((cur) => {
            let next = cur;
            const now: ContactFields = { contactName: cur.contactName, title: cur.title, email: cur.email, phone: cur.phone };
            const untouched = sameContact(now, NO_CONTACT) || (!!autoFilled.current && sameContact(now, autoFilled.current));
            if (untouched) {
              const people = list[0] ? pocFields(list[0]) : NO_CONTACT;
              autoFilled.current = list[0] ? people : null;
              next = { ...next, ...people };
            }
            if (!cur.vertical || cur.vertical === prev?.vertical) next = { ...next, vertical: profile.vertical };
            if (!cur.companyType || cur.companyType === prev?.companyType) next = { ...next, companyType: profile.companyType };
            return next;
          });
          // The "from client" tags show only while a field still holds this value.
          autoProfile.current = profile;
          setFromClient(profile.vertical || profile.companyType ? { ...profile, client } : null);
        })
        .catch(() => {});
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [f.company]);

  const pickPoc = (p: Poc) => {
    const next = pocFields(p);
    autoFilled.current = next;
    setF((cur) => ({ ...cur, ...next }));
  };
  const current: ContactFields = { contactName: f.contactName, title: f.title, email: f.email, phone: f.phone };
  const filledPoc = pocs?.list.find((p) => sameContact(current, pocFields(p))) ?? null;

  const deal = mode === "deal";
  // The suggested deal name: client | what it's for (or a first take from the
  // deal type and services). It follows the form until someone edits it.
  const whatPart = f.what.trim() || suggestWhat(f.dealType, services, f.closeDate);
  const autoName = f.company.trim() ? (whatPart ? `${f.company.trim()} | ${whatPart}` : f.company.trim()) : "";
  const dealName = nameEdited ? f.dealName : autoName;
  const fromClientTag = (k: keyof Profile) =>
    fromClient && f[k] && f[k] === fromClient[k] ? <span className={AUTO_TAG}>· from {fromClient.client}</span> : null;
  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((cur) => ({ ...cur, [k]: e.target.value }));

  // Read one or two images (two sides of a card) and fill in what they show.
  async function scan(files: File[]) {
    const images = files.filter((x) => x.type.startsWith("image/")).slice(0, 2);
    if (!images.length || scanning) return;
    setScanning(true);
    setScanNote(null);
    setError(null);
    try {
      const urls = await Promise.all(images.map(toDataUrl));
      const res = await fetch("/api/my/deal/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ images: urls }) });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; card?: Card } | null;
      if (!res.ok || !json?.ok || !json.card) {
        setScanNote({ ok: false, text: json?.error ?? "That image could not be read. Type the details in instead." });
        return;
      }
      const c = json.card;
      const found = [c.name, c.company, c.email, c.phone, c.title].filter(Boolean).length;
      if (!found) {
        setScanNote({ ok: false, text: "No contact details could be found in that image." });
        return;
      }
      // Only what the image actually showed; anything already typed stays if the image had nothing for it.
      setF((cur) => ({
        ...cur,
        company: c.company || cur.company,
        contactName: c.name || cur.contactName,
        title: c.title || cur.title,
        email: c.email || cur.email,
        phone: c.phone || cur.phone,
      }));
      setScanNote({ ok: true, text: "Filled in from the image. Check it before you add." });
    } catch {
      setScanNote({ ok: false, text: "Could not reach the server. Check your connection and try again." });
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!f.company.trim()) {
      setError(mode === "deal" ? "Pick or type a client first." : "Add a company first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/my/deal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, dealName: deal ? dealName.trim() : "", services, bdMondayId: bd, identifierMondayIds: identifiers, mode }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; url?: string; contactWasOnFile?: boolean; needsPhone?: boolean; ownerName?: string | null }
        | null;
      if (!res.ok || !json?.ok || !json.url) {
        setError(json?.error ?? "That did not go through. Try again.");
        return;
      }
      onCreated?.({
        mode,
        id: json.url.match(/\/pulses\/(\d+)/)?.[1] ?? null,
        name: deal ? dealName.trim() || autoName : f.company.trim(),
        contactName: f.contactName.trim(),
        status: f.status || "New Prospect",
        vertical: f.vertical,
        companyType: f.companyType,
        ownerName: json.ownerName ?? null,
      });
      setDone({
        mode,
        name: deal ? dealName.trim() || autoName : f.company.trim(),
        url: json.url,
        contactWasOnFile: !!json.contactWasOnFile,
        needsPhone: !!json.needsPhone,
        ownerName: json.ownerName ?? null,
      });
      setF(BLANK);
      autoFilled.current = null;
      autoProfile.current = null;
      setFromClient(null);
      setNameEdited(false);
      setPocs(null);
      setServices([]);
      setIdentifiers([]);
      setBd(me?.id ?? "");
      setNoteOpen(false);
      setScanNote(null);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const isDeal = done.mode === "deal";
    const where = isDeal ? "It's in your pipeline" : "It's in your prospects";
    const pipeHref = isDeal ? "/my/pipeline" : "/my/prospects";
    const pipeLabel = isDeal ? "View in pipeline" : "View prospects";
    const PipeIcon = isDeal ? KanbanSquare : UserSearch;
    return (
      <div className="flex h-full min-h-[220px] flex-col items-start justify-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <Check className="h-4 w-4" />
        </span>
        <div>
          <div className="text-[15px] font-semibold leading-snug text-foreground">{done.name}</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
            {done.ownerName ? `${where}, with ${done.ownerName} as BD/AM. ` : `${where}. It has no BD/AM yet, so set one from the pipeline. `}
            {isDeal ? (done.contactWasOnFile ? "The contact was already on file, so it is linked to them." : "The contact was added too.") : ""}
            {done.needsPhone ? " There is no phone number for this contact yet." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg bg-foreground px-3 py-1.5 text-[12px] font-medium text-background transition-opacity hover:opacity-90"
            >
              <Check className="h-3.5 w-3.5" />
              Done
            </button>
          ) : (
            <Link
              href={pipeHref}
              className="inline-flex items-center gap-1 rounded-lg bg-foreground px-3 py-1.5 text-[12px] font-medium text-background transition-opacity hover:opacity-90"
            >
              <PipeIcon className="h-3.5 w-3.5" />
              {pipeLabel}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setDone(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary"
          >
            <Plus className="h-3 w-3" />
            Add another
          </button>
          <a
            href={done.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-1 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Open in Monday
            <ArrowUpRight className="h-3 w-3" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      // A screenshot on the clipboard can be pasted anywhere in the form.
      onPaste={(e) => {
        const files = Array.from(e.clipboardData?.files ?? []).filter((x) => x.type.startsWith("image/"));
        if (files.length) {
          e.preventDefault();
          void scan(files);
        }
      }}
      className="grid grid-cols-1 gap-x-3 gap-y-3 sm:grid-cols-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
        {lockMode ? null : (
        <div role="tablist" aria-label="What to add" className="inline-flex rounded-lg border border-border bg-secondary/60 p-0.5">
          {(["deal", "prospect"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={cn(
                "rounded-md px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors",
                mode === m ? "bg-foreground text-background shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {m === "deal" ? "New deal" : "New prospect"}
            </button>
          ))}
        </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          data-scan-input
          onChange={(e) => void scan(Array.from(e.target.files ?? []))}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={scanning}
          title="A photo of a business card, or any screenshot with their details. You can also paste a screenshot here."
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-[12.5px] font-semibold text-foreground transition-colors hover:bg-secondary disabled:opacity-60"
        >
          {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanLine className="h-3.5 w-3.5" />}
          {scanning ? "Reading" : "Scan card or screenshot"}
        </button>
      </div>

      {scanNote ? (
        <p className={cn("text-[12px] leading-relaxed sm:col-span-2", scanNote.ok ? "text-emerald-700" : "text-red-700")}>{scanNote.text}</p>
      ) : null}

      <label className="block">
        <span className={LABEL}>{mode === "deal" ? "Client" : "Company"}</span>
        <ClientCombo value={f.company} onCommit={(name) => setF((cur) => ({ ...cur, company: name }))} saveOn="change" className={FIELD} placeholder={mode === "deal" ? "The property / community you service — or type a new one" : "Search your clients — or type a new one"} />
      </label>
      <label className="block">
        <span className={LABEL}>What it is for</span>
        <input className={FIELD} value={f.what} onChange={set("what")} maxLength={120} placeholder="Brand film, retainer, event" autoComplete="off" />
      </label>
      <label className="block">
        <span className={LABEL}>Contact</span>
        <input
          className={FIELD}
          value={f.contactName}
          onChange={set("contactName")}
          required={deal}
          maxLength={120}
          placeholder={deal ? "Full name" : "Full name, if you have it"}
          autoComplete="off"
        />
      </label>
      <label className="block">
        <span className={LABEL}>Title</span>
        <input className={FIELD} value={f.title} onChange={set("title")} maxLength={120} placeholder="Their role" autoComplete="off" />
      </label>
      <label className="block">
        <span className={LABEL}>Email</span>
        <input
          className={FIELD}
          type="email"
          value={f.email}
          onChange={set("email")}
          required={deal}
          maxLength={160}
          placeholder={deal ? "name@company.com" : "If you have it"}
          autoComplete="off"
        />
      </label>
      <label className="block">
        <span className={LABEL}>Phone</span>
        <input
          className={FIELD}
          type="tel"
          value={f.phone}
          onChange={set("phone")}
          maxLength={40}
          placeholder={deal ? "Needed for a new contact" : "If you have it"}
          autoComplete="off"
        />
      </label>
      {pocs ? (
        <div className="-mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground sm:col-span-2">
          {filledPoc ? (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Check className="h-3 w-3" /> Point of contact from {POC_SOURCE[filledPoc.source]}
            </span>
          ) : (
            <span>On file for {pocs.client}:</span>
          )}
          {pocs.list
            .filter((p) => p !== filledPoc)
            .map((p) => (
              <button
                key={`${p.email}|${p.name}`}
                type="button"
                onClick={() => pickPoc(p)}
                className="rounded-full border border-border bg-panel px-2 py-0.5 text-[11.5px] font-medium text-foreground transition-colors hover:bg-secondary"
                title={[p.title, p.email, p.phone].filter(Boolean).join(" · ")}
              >
                {filledPoc ? "Use " : ""}
                {p.name}
                {p.title ? <span className="text-muted-foreground"> · {p.title}</span> : null}
              </button>
            ))}
          {filledPoc ? (
            <button
              type="button"
              onClick={() => {
                autoFilled.current = null;
                setF((cur) => ({ ...cur, ...NO_CONTACT }));
              }}
              className="px-1 font-medium underline-offset-2 hover:text-foreground hover:underline"
            >
              Someone else
            </button>
          ) : null}
        </div>
      ) : null}
      <label className="block">
        <span className={LABEL}>Where it came from</span>
        <select className={FIELD} value={f.source} onChange={set("source")} required={deal}>
          <option value="" disabled={deal}>
            {deal ? "Choose" : "Not sure yet"}
          </option>
          {DEAL_SOURCES.map((s) => (
            <option key={s} value={s}>
              {plain(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={LABEL}>
          Vertical{fromClientTag("vertical")}
        </span>
        <select className={FIELD} value={f.vertical} onChange={set("vertical")} required>
          <option value="" disabled>
            Choose
          </option>
          {DEAL_VERTICALS.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </label>

      {!deal ? (
        <>
          <label className="block">
            <span className={LABEL}>
              Company type{fromClientTag("companyType")}
            </span>
            <select className={FIELD} value={f.companyType} onChange={set("companyType")}>
              <option value="">Not sure yet</option>
              {DEAL_COMPANY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Status</span>
            <select className={FIELD} value={f.status} onChange={set("status")}>
              <option value="">New Prospect</option>
              {PROSPECT_STATUSES.filter((s) => s !== "New Prospect").map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}

      {deal ? (
        <>
          <label className="block sm:col-span-2">
            <span className={LABEL}>
              Deal name
              {!nameEdited && autoName ? <span className={AUTO_TAG}>· suggested, edit it freely</span> : null}
            </span>
            <input
              className={FIELD}
              value={dealName}
              onChange={(e) => {
                const v = e.target.value;
                setNameEdited(true);
                setF((cur) => ({ ...cur, dealName: v }));
              }}
              maxLength={255}
              placeholder="Company | what it's for"
              autoComplete="off"
            />
            {nameEdited && autoName && dealName.trim() !== autoName ? (
              <button
                type="button"
                onClick={() => {
                  setNameEdited(false);
                  setF((cur) => ({ ...cur, dealName: "" }));
                }}
                className="mt-1 text-left text-[11.5px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                Use the suggestion: {autoName}
              </button>
            ) : null}
          </label>
          <label className="block">
            <span className={LABEL}>Brand</span>
            <select className={FIELD} value={f.brand} onChange={set("brand")}>
              {DEAL_BRANDS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Value</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">$</span>
              <input
                className={`${FIELD} pl-6`}
                inputMode="numeric"
                value={f.value}
                onChange={set("value")}
                maxLength={12}
                placeholder="Estimate is fine"
                autoComplete="off"
              />
            </div>
          </label>
          <label className="block">
            <span className={LABEL}>Deal type</span>
            <select className={FIELD} value={f.dealType} onChange={set("dealType")}>
              <option value="">Not sure yet</option>
              {DEAL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Stage</span>
            <select className={FIELD} value={f.stage} onChange={set("stage")}>
              <option value="">Discovery Set</option>
              {DEAL_STAGES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Expected close</span>
            <input className={FIELD} type="date" value={f.closeDate} onChange={set("closeDate")} />
          </label>
          <label className="block">
            <span className={LABEL}>
              Company type{fromClientTag("companyType")}
            </span>
            <select className={FIELD} value={f.companyType} onChange={set("companyType")}>
              <option value="">Not sure yet</option>
              {DEAL_COMPANY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Management company</span>
            <input
              className={FIELD}
              value={f.managementCompany}
              onChange={set("managementCompany")}
              maxLength={160}
              placeholder="Parent / billing company, if any (e.g. Greystar)"
              autoComplete="off"
            />
          </label>
          <div className="block sm:col-span-2">
            <span className={LABEL}>Service type</span>
            <div className="flex flex-wrap gap-1.5">
              {DEAL_SERVICES.map((s) => {
                const on = services.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setServices((cur) => (on ? cur.filter((x) => x !== s) : [...cur, s]))}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                      on ? "border-foreground bg-foreground text-background" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block">
            <span className={LABEL}>Deal rank</span>
            <select className={FIELD} value={f.rank} onChange={set("rank")}>
              <option value="">Not ranked</option>
              {DEAL_RANKS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Close probability</span>
            <div className="relative">
              <input
                className={`${FIELD} pr-7`}
                inputMode="numeric"
                value={f.probability}
                onChange={set("probability")}
                maxLength={3}
                placeholder="0–100"
                autoComplete="off"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">%</span>
            </div>
          </label>
          <label className="block sm:col-span-2">
            <span className={LABEL}>Project location</span>
            <input
              className={FIELD}
              value={f.location}
              onChange={set("location")}
              maxLength={200}
              placeholder="Where the shoot / project happens — city or address"
              autoComplete="off"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className={LABEL}>Next step</span>
            <input className={FIELD} value={f.nextStep} onChange={set("nextStep")} maxLength={500} placeholder="The opening move — e.g. Send capabilities deck" autoComplete="off" />
          </label>
          <label className="block">
            <span className={LABEL}>Next step due</span>
            <input className={FIELD} type="date" value={f.nextStepDate} onChange={set("nextStepDate")} />
          </label>
          <label className="block">
            <span className={LABEL}>Proposal link</span>
            <input className={FIELD} type="url" value={f.proposalLink} onChange={set("proposalLink")} maxLength={500} placeholder="Proposify link (optional)" autoComplete="off" />
          </label>
          <label className="block">
            <span className={LABEL}>Billing method</span>
            <select className={FIELD} value={f.billingMethod} onChange={set("billingMethod")}>
              <option value="">Not sure yet</option>
              {DEAL_BILLING_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          {f.billingMethod === "Vendor portal" ? (
            <label className="block">
              <span className={LABEL}>Vendor portal</span>
              <input className={FIELD} value={f.vendorPortal} onChange={set("vendorPortal")} maxLength={255} placeholder="Portal name or link (e.g. the Greystar portal)" autoComplete="off" />
            </label>
          ) : null}
          <label className="block">
            <span className={LABEL}>BD / AM</span>
            <select className={FIELD} value={bd} onChange={(e) => setBd(e.target.value)}>
              {!people.length ? <option value="">Loading…</option> : <option value="">Unassigned</option>}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {me && p.id === me.id ? " (you)" : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="block">
            <span className={LABEL}>Deal identifier</span>
            <select
              className={FIELD}
              value=""
              onChange={(e) => {
                const id = e.target.value;
                if (id) setIdentifiers((cur) => (cur.includes(id) ? cur : [...cur, id]));
              }}
            >
              <option value="">{people.length ? "Add someone…" : "Loading…"}</option>
              {people
                .filter((p) => !identifiers.includes(p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
            {identifiers.length ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {identifiers.map((id) => {
                  const p = people.find((x) => x.id === id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setIdentifiers((cur) => cur.filter((x) => x !== id))}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2.5 py-1 text-[11.5px] font-medium text-foreground transition-colors hover:bg-panel"
                    >
                      {p?.name ?? id}
                      <X className="h-3 w-3 opacity-60" />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {noteOpen ? (
        <label className="block sm:col-span-2">
          <span className={LABEL}>Note</span>
          <textarea className={`${FIELD} resize-y`} rows={2} value={f.note} onChange={set("note")} maxLength={5000} placeholder="Anything the team should know" />
        </label>
      ) : null}

      {error ? <p className="text-[12px] leading-relaxed text-red-700 sm:col-span-2">{error}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
        {noteOpen ? (
          <span />
        ) : (
          <button type="button" onClick={() => setNoteOpen(true)} className="text-[12px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline">
            Add a note
          </button>
        )}
        <button
          type="submit"
          disabled={busy || scanning}
          className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-4 py-2 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          {busy ? "Adding" : deal ? "Add deal" : "Add prospect"}
        </button>
      </div>
    </form>
  );
}
