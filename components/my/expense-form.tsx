"use client";

import { useRef, useState } from "react";
import { Receipt, Upload, Check, X, Loader2, AlertTriangle } from "lucide-react";
import { submitExpense, type ExpenseResult } from "@/app/(internal)/my/expense/actions";
import { EXPENSE_TYPES } from "@/lib/monday/expense";
import { cn } from "@/lib/utils";

const field = "h-11 w-full rounded-lg border border-input bg-panel px-3 text-[15px] text-foreground outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";
const labelCls = "mb-1.5 block text-[13px] font-medium text-foreground";
const req = <span className="text-destructive">*</span>;

export function ExpenseForm({ defaultName, personId }: { defaultName: string; personId: string | null }) {
  const [state, setState] = useState<"idle" | "submitting" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setState("submitting");
    setError(null);
    setWarning(null);
    const fd = new FormData(form);
    fd.set("personId", personId ?? "");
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
    formRef.current?.reset();
    setFileName(null);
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

  return (
    <form ref={formRef} onSubmit={onSubmit} className="panel p-5 md:p-6">
      <div className="space-y-5">
        <div>
          <label htmlFor="exp-name" className={labelCls}>Name {req}</label>
          <input id="exp-name" name="name" defaultValue={defaultName} required maxLength={255} className={field} placeholder="Your name" />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="exp-amount" className={labelCls}>Amount {req}</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[15px] text-muted-foreground">$</span>
              <input
                id="exp-amount"
                name="amount"
                required
                inputMode="decimal"
                className={cn(field, "pl-7")}
                placeholder="0.00"
              />
            </div>
          </div>
          <div>
            <label htmlFor="exp-date" className={labelCls}>Expense date {req}</label>
            <input id="exp-date" name="date" type="date" required className={field} />
          </div>
        </div>

        <div>
          <label htmlFor="exp-type" className={labelCls}>Expense type {req}</label>
          <select id="exp-type" name="expenseType" required defaultValue="" className={cn(field, "appearance-none bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat pr-9")}
            style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23999' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}>
            <option value="" disabled>Select a type…</option>
            {EXPENSE_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="exp-desc" className={labelCls}>Description of expense or mileage {req}</label>
          <textarea
            id="exp-desc"
            name="description"
            required
            rows={3}
            className={cn(field, "h-auto py-2.5 leading-relaxed")}
            placeholder="Reason for reimbursement — e.g. long shoot requiring food, specific equipment rental, app purchase…"
          />
        </div>

        <div>
          <label className={labelCls}>Receipt <span className="font-normal text-muted-foreground">(optional)</span></label>
          <label
            htmlFor="exp-receipt"
            className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-input bg-secondary/40 px-4 py-3 text-[14px] text-muted-foreground transition hover:border-ring hover:bg-secondary"
          >
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
              <Upload className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              {fileName ? (
                <span className="flex items-center gap-2 text-foreground">
                  <span className="truncate">{fileName}</span>
                </span>
              ) : (
                <span>Upload a photo or PDF of the receipt</span>
              )}
            </span>
            {fileName ? (
              <button
                type="button"
                aria-label="Remove receipt"
                onClick={(e) => {
                  e.preventDefault();
                  const input = document.getElementById("exp-receipt") as HTMLInputElement | null;
                  if (input) input.value = "";
                  setFileName(null);
                }}
                className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-muted-foreground hover:bg-background"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </label>
          <input
            id="exp-receipt"
            name="receipt"
            type="file"
            accept="image/*,application/pdf"
            className="sr-only"
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
          />
        </div>

        {error ? (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-[13px] text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-foreground px-5 text-[15px] font-medium text-background transition hover:opacity-90 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
            {submitting ? "Submitting…" : "Submit expense"}
          </button>
          <span className="text-[12px] text-muted-foreground">Goes to the Accounts team for review.</span>
        </div>
      </div>
    </form>
  );
}
