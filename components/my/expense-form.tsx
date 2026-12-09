"use client";

import { useEffect, useRef, useState } from "react";
import { Receipt, Upload, Check, X, Loader2, AlertTriangle, ScanLine, MapPin } from "lucide-react";
import { submitExpense, type ExpenseResult } from "@/app/(internal)/my/expense/actions";
import { EXPENSE_TYPES } from "@/lib/monday/expense";
import {
  MILEAGE_MIN_ROUND_TRIP,
  SUBMIT_WITHIN_DAYS,
  daysSince,
  mileageAmount,
  mileageRateFor,
  roundTripMiles,
  todayEastern,
  type ReceiptScan,
} from "@/lib/expense/policy";
import { cn } from "@/lib/utils";

const field = "h-11 w-full rounded-lg border border-input bg-panel px-3 text-[15px] text-foreground outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";
const labelCls = "mb-1.5 block text-[13px] font-medium text-foreground";
const req = <span className="text-destructive">*</span>;
const MAX_UPLOAD = 4 * 1024 * 1024; // Vercel's request limit is 4.5 MB

type Field = "amount" | "date" | "type" | "description" | "miles";
type ScanState = "idle" | "reading" | "done" | "failed";

const usd = (n: number) => `$${n.toFixed(2)}`;

function prettyDate(d: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Shrink phone photos to a JPEG under the upload limit (and readable by the
 *  scanner); PDFs and anything the browser can't decode pass through as is. */
async function prepareFile(file: File): Promise<File> {
  if (file.type === "application/pdf") return file;
  const looksImage = file.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(file.name);
  if (!looksImage) return file;
  if (file.size < 1.5 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const LONG_EDGE = 2400;
    const scale = Math.min(1, LONG_EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob) return file;
    const base = file.name.replace(/\.[^.]+$/, "") || "receipt";
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export function ExpenseForm({ defaultName, personId }: { defaultName: string; personId: string | null }) {
  const [state, setState] = useState<"idle" | "submitting" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [name, setName] = useState(defaultName);
  const [expenseType, setExpenseType] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [miles, setMiles] = useState("");
  const [mapsLink, setMapsLink] = useState("");
  const [lost, setLost] = useState(false);
  const [lostReason, setLostReason] = useState("");
  const touched = useRef<Set<Field>>(new Set());
  const touch = (f: Field) => touched.current.add(f);

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [scanState, setScanState] = useState<ScanState>("idle");
  const [scan, setScan] = useState<ReceiptScan | null>(null);
  const [scanSig, setScanSig] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const scanSeq = useRef(0);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const mileage = expenseType === "Mileage";
  const today = todayEastern();
  const milesNum = Number(miles.replace(/[^0-9.]/g, ""));
  const amountNum = Number(amount.replace(/[^0-9.]/g, ""));
  const mileageTotal = mileage && milesNum > 0 ? mileageAmount(Math.round(milesNum * 10) / 10, date || today) : 0;
  const age = date ? daysSince(date, today) : 0;

  function applyScan(s: ReceiptScan) {
    const t = touched.current;
    if (s.kind === "map_route") {
      if (!t.has("type")) setExpenseType("Mileage");
      const rt = roundTripMiles(s);
      if (rt > 0 && !t.has("miles")) setMiles(String(rt));
      const route = [s.route_from, s.route_to].filter(Boolean).join(" to ");
      if (route && !t.has("description")) setDescription(route);
      return;
    }
    if (s.kind !== "receipt") return;
    if (s.total > 0 && !t.has("amount")) setAmount(s.total.toFixed(2));
    if (s.date && !t.has("date")) setDate(s.date);
    if (s.category && s.category !== "Unknown" && !t.has("type")) setExpenseType(s.category);
    const desc = [s.vendor, s.summary].filter(Boolean).join(": ");
    if (desc && !t.has("description")) setDescription(desc);
  }

  async function onFile(picked: File | null) {
    setError(null);
    setScan(null);
    setScanSig("");
    setScanError(null);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    if (!picked) {
      setFile(null);
      setScanState("idle");
      return;
    }
    const seq = ++scanSeq.current;
    setScanState("reading");
    const prepared = await prepareFile(picked);
    if (seq !== scanSeq.current) return;
    if (prepared.size > MAX_UPLOAD) {
      setFile(null);
      setScanState("idle");
      setError(prepared.type === "application/pdf" ? "That PDF is over 4 MB. Take a screenshot of it instead." : "That file is over 4 MB. Try a screenshot or a smaller photo.");
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    setFile(prepared);
    setLost(false);
    if (prepared.type.startsWith("image/")) setPreview(URL.createObjectURL(prepared));

    try {
      const fd = new FormData();
      fd.set("file", prepared);
      const res = await fetch("/api/expense/scan", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; scan?: ReceiptScan; sig?: string; error?: string };
      if (seq !== scanSeq.current) return;
      if (!res.ok || !body.ok || !body.scan) {
        setScanState("failed");
        setScanError(body.error || "Couldn't read that one. Fill in the details below.");
        return;
      }
      setScan(body.scan);
      setScanSig(body.sig ?? "");
      setScanState("done");
      applyScan(body.scan);
    } catch {
      if (seq !== scanSeq.current) return;
      setScanState("failed");
      setScanError("Couldn't read that one. Fill in the details below.");
    }
  }

  function clearFile() {
    scanSeq.current++;
    if (fileInput.current) fileInput.current.value = "";
    void onFile(null);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setWarning(null);
    if (!mileage && !file && !lost) return setError("Add a photo or PDF of the receipt.");
    if (!mileage && !file && lost && !lostReason.trim()) return setError("Say what happened to the receipt.");
    if (mileage && !file && !mapsLink.trim()) return setError("Add a Google Maps screenshot or paste the route link.");
    if (scanState === "reading") return setError("Still reading the receipt. One moment.");

    setState("submitting");
    const fd = new FormData();
    fd.set("name", name);
    fd.set("expenseType", expenseType);
    fd.set("amount", amount);
    fd.set("date", date);
    fd.set("description", description);
    fd.set("miles", miles);
    fd.set("mapsLink", mapsLink.trim());
    fd.set("personId", personId ?? "");
    if (file) fd.set("receipt", file);
    if (!mileage && !file && lost) fd.set("lostReason", lostReason.trim());
    if (scan) {
      fd.set("scan", JSON.stringify(scan));
      fd.set("scanSig", scanSig);
    }
    let res: ExpenseResult;
    try {
      res = await submitExpense(fd);
    } catch {
      res = { ok: false, error: "Network hiccup — try submitting again." };
    }
    if (res.ok) {
      setState("done");
      setWarning(res.warning ?? null);
    } else {
      setState("idle");
      setError(res.error);
    }
  }

  function reset() {
    scanSeq.current++;
    if (fileInput.current) fileInput.current.value = "";
    if (preview) URL.revokeObjectURL(preview);
    touched.current = new Set();
    setName(defaultName);
    setExpenseType("");
    setAmount("");
    setDate("");
    setDescription("");
    setMiles("");
    setMapsLink("");
    setLost(false);
    setLostReason("");
    setFile(null);
    setPreview(null);
    setScan(null);
    setScanSig("");
    setScanState("idle");
    setScanError(null);
    setState("idle");
    setError(null);
    setWarning(null);
  }

  if (state === "done") {
    return (
      <div className="panel p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          <Check className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-semibold text-foreground">Submitted for review</h2>
        <p className="mx-auto mt-1 max-w-sm text-[14px] text-muted-foreground">
          Your expense is in with the Accounts team. You&rsquo;ll see it move to Paid once it&rsquo;s processed.
        </p>
        {warning ? (
          <div className="mx-auto mt-4 flex max-w-sm items-start gap-2 rounded-lg bg-amber-50 p-3 text-left text-[13px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
            <span>{warning}</span>
          </div>
        ) : null}
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-foreground px-4 text-[14px] font-medium text-background transition hover:opacity-90"
        >
          Submit another
        </button>
      </div>
    );
  }

  const submitting = state === "submitting";
  const mismatch = !mileage && scan?.kind === "receipt" && scan.total > 0 && amountNum > 0 && Math.abs(amountNum - scan.total) >= 0.01;
  const scanned = scanState === "done" && scan;

  return (
    <form onSubmit={onSubmit} className="panel p-5 md:p-6">
      <div className="space-y-5">
        {/* Receipt first: reading it fills in everything below. */}
        <div>
          <label className={labelCls}>
            Receipt or route screenshot {mileage && mapsLink.trim() ? <span className="font-normal text-muted-foreground">(optional with a link)</span> : !mileage && lost ? <span className="font-normal text-muted-foreground">(lost)</span> : req}
          </label>
          <label
            htmlFor="exp-receipt"
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-[14px] transition",
              file ? "border-input bg-panel" : "border-input bg-secondary/40 text-muted-foreground hover:border-ring hover:bg-secondary",
            )}
          >
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="" className="h-12 w-12 flex-none rounded-md border border-input object-cover" />
            ) : (
              <span className="flex h-12 w-12 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
                {file ? <Receipt className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
              </span>
            )}
            <span className="min-w-0 flex-1">
              {file ? (
                <>
                  <span className="block truncate text-foreground">{file.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                    {scanState === "reading" ? (
                      <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading it…</>
                    ) : scanned ? (
                      <><Check className="h-3.5 w-3.5 text-emerald-600" /> Read, details filled in below</>
                    ) : scanState === "failed" ? (
                      <><AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Attached. Fill in the details below</>
                    ) : null}
                  </span>
                </>
              ) : scanState === "reading" ? (
                <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Preparing…</span>
              ) : (
                <>
                  <span className="block text-foreground">Snap or upload the receipt</span>
                  <span className="mt-0.5 block text-[12.5px]">We&rsquo;ll read it and fill in the details. For mileage, a Google Maps screenshot of the route.</span>
                </>
              )}
            </span>
            {file ? (
              <button
                type="button"
                aria-label="Remove file"
                onClick={(e) => { e.preventDefault(); clearFile(); }}
                className="flex h-8 w-8 flex-none items-center justify-center rounded-md text-muted-foreground hover:bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <ScanLine className="h-5 w-5 flex-none text-muted-foreground" />
            )}
          </label>
          <input
            ref={fileInput}
            id="exp-receipt"
            type="file"
            accept="image/*,application/pdf"
            className="sr-only"
            onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
          />

          {scanned && scan ? (
            <div className="mt-2 rounded-lg bg-secondary/60 px-3 py-2 text-[13px] text-foreground">
              {scan.kind === "map_route" ? (
                <span className="flex items-start gap-1.5">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 flex-none text-muted-foreground" />
                  <span>
                    Route: {[scan.route_from, scan.route_to].filter(Boolean).join(" to ") || "read from the map"}
                    {scan.route_miles > 0 ? `, ${scan.route_miles} mi ${scan.route_round_trip ? "round trip" : `one way (${roundTripMiles(scan)} mi round trip)`}` : ", distance not readable"}
                  </span>
                </span>
              ) : scan.kind === "receipt" ? (
                <span>
                  From the receipt: {[scan.vendor, scan.total > 0 ? usd(scan.total) : null, scan.date ? prettyDate(scan.date) : null].filter(Boolean).join(" · ") || "couldn't read the totals"}
                  {scan.currency && scan.currency !== "USD" ? ` (${scan.currency})` : ""}
                </span>
              ) : (
                <span className="text-amber-800 dark:text-amber-200">This doesn&rsquo;t look like a receipt. Double-check the file.</span>
              )}
              {scan.note ? <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{scan.note}</span> : null}
            </div>
          ) : null}
          {scanState === "failed" && scanError ? <p className="mt-2 text-[12.5px] text-muted-foreground">{scanError}</p> : null}

          {!mileage && !file && scanState !== "reading" ? (
            lost ? (
              <div className="mt-3 rounded-lg border border-input bg-secondary/40 p-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="exp-lost" className="text-[13px] font-medium text-foreground">What happened to the receipt? {req}</label>
                  <button type="button" onClick={() => { setLost(false); setLostReason(""); }} className="text-[12.5px] text-muted-foreground underline-offset-2 hover:underline">
                    I have it
                  </button>
                </div>
                <textarea
                  id="exp-lost"
                  value={lostReason}
                  onChange={(e) => setLostReason(e.target.value)}
                  rows={2}
                  maxLength={500}
                  className={cn(field, "h-auto py-2 leading-relaxed")}
                  placeholder="e.g. paper receipt lost on the shoot, vendor never sent one"
                />
                <p className="mt-1.5 text-[12.5px] text-muted-foreground">It goes in marked Lost receipt. Accounting may follow up. A bank or card statement line works as a receipt if you have one.</p>
              </div>
            ) : (
              <button type="button" onClick={() => setLost(true)} className="mt-2 text-[12.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                Lost the receipt?
              </button>
            )
          ) : null}
        </div>

        <div>
          <label htmlFor="exp-name" className={labelCls}>Name {req}</label>
          <input id="exp-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={255} className={field} placeholder="Your name" />
        </div>

        <div>
          <label htmlFor="exp-type" className={labelCls}>Expense type {req}</label>
          <select
            id="exp-type"
            value={expenseType}
            onChange={(e) => { touch("type"); setExpenseType(e.target.value); }}
            required
            className={cn(field, "appearance-none bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat pr-9")}
            style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23999' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
          >
            <option value="" disabled>Select a type…</option>
            {EXPENSE_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {mileage ? (
            <div>
              <label htmlFor="exp-miles" className={labelCls}>Round-trip miles {req}</label>
              <input
                id="exp-miles"
                value={miles}
                onChange={(e) => { touch("miles"); setMiles(e.target.value); }}
                required
                inputMode="decimal"
                className={field}
                placeholder="0"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="exp-amount" className={labelCls}>Amount {req}</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[15px] text-muted-foreground">$</span>
                <input
                  id="exp-amount"
                  value={amount}
                  onChange={(e) => { touch("amount"); setAmount(e.target.value); }}
                  required
                  inputMode="decimal"
                  className={cn(field, "pl-7")}
                  placeholder="0.00"
                />
              </div>
            </div>
          )}
          <div>
            <label htmlFor="exp-date" className={labelCls}>{mileage ? "Trip date" : "Expense date"} {req}</label>
            <input id="exp-date" type="date" value={date} max={today} onChange={(e) => { touch("date"); setDate(e.target.value); }} required className={field} />
          </div>
        </div>

        {mileage ? (
          <div className="-mt-2 space-y-3">
            <p className="text-[13px] text-muted-foreground">
              {milesNum > 0
                ? <>{Math.round(milesNum * 10) / 10} mi × {usd(mileageRateFor(date || today))}/mi (IRS rate{date ? " on that date" : ""}) = <span className="font-medium text-foreground">{usd(mileageTotal)}</span></>
                : <>Paid at the IRS rate for the trip date ({usd(mileageRateFor(date || today))}/mi).</>}
            </p>
            <div>
              <label htmlFor="exp-maps" className={labelCls}>
                Google Maps route link {file ? <span className="font-normal text-muted-foreground">(optional)</span> : null}
              </label>
              <input
                id="exp-maps"
                value={mapsLink}
                onChange={(e) => setMapsLink(e.target.value)}
                inputMode="url"
                className={field}
                placeholder="https://maps.app.goo.gl/…"
              />
            </div>
          </div>
        ) : null}

        <div>
          <label htmlFor="exp-desc" className={labelCls}>Description of expense or mileage {req}</label>
          <textarea
            id="exp-desc"
            value={description}
            onChange={(e) => { touch("description"); setDescription(e.target.value); }}
            required
            rows={3}
            className={cn(field, "h-auto py-2.5 leading-relaxed")}
            placeholder={mileage ? "Where and why — e.g. Tampa to Sarasota for the Courtney shoot" : "What it was for — e.g. crew lunch on the Vinoy shoot, lens rental for Bertram"}
          />
          {scanned && !touched.current.has("description") && description ? (
            <p className="mt-1 text-[12.5px] text-muted-foreground">Add which client or shoot this was for.</p>
          ) : null}
        </div>

        {mismatch && scan ? (
          <Hint>
            The receipt shows {usd(scan.total)}. If you&rsquo;re claiming a different amount (split bill, personal items), say why in the description. Accounting sees both.
          </Hint>
        ) : null}
        {mileage && milesNum > 0 && milesNum <= MILEAGE_MIN_ROUND_TRIP ? (
          <Hint>Mileage is paid only on trips over {MILEAGE_MIN_ROUND_TRIP} miles round trip (20 each way). You can still send it; it&rsquo;ll be flagged.</Hint>
        ) : null}
        {age > SUBMIT_WITHIN_DAYS ? (
          <Hint>That&rsquo;s {age} days ago. Expenses should go in within {SUBMIT_WITHIN_DAYS} days. It&rsquo;ll still be sent, marked as late.</Hint>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-[13px] text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={submitting || scanState === "reading"}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-foreground px-5 text-[15px] font-medium text-background transition hover:opacity-90 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
            {submitting ? "Submitting…" : mileage && mileageTotal > 0 ? `Submit ${usd(mileageTotal)}` : "Submit expense"}
          </button>
          <span className="text-[12px] text-muted-foreground">Goes to the Accounts team for review.</span>
        </div>
      </div>
    </form>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-[13px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
      <span>{children}</span>
    </div>
  );
}
