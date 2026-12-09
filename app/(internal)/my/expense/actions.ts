"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { createExpenseItem, uploadReceipt, EXPENSE_TYPES } from "@/lib/monday/expense";
import { scanReceipt, verifyScan, SCAN_IMAGE_TYPES } from "@/lib/expense/scan";
import { buildReceiptCheck, mileageAmount, receiptStatus, todayEastern, type ReceiptScan } from "@/lib/expense/policy";

export type ExpenseResult = { ok: true; warning?: string } | { ok: false; error: string };

// Vercel rejects request bodies over 4.5 MB; the form compresses photos first.
const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

function parseScan(raw: FormDataEntryValue | null): ReceiptScan | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const s = JSON.parse(raw) as ReceiptScan;
    return s && typeof s === "object" && typeof s.kind === "string" ? s : null;
  } catch {
    return null;
  }
}

export async function submitExpense(formData: FormData): Promise<ExpenseResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const date = String(formData.get("date") ?? "").trim();
  const expenseType = String(formData.get("expenseType") ?? "").trim();
  const personId = String(formData.get("personId") ?? "").trim() || null;
  const mapsLink = String(formData.get("mapsLink") ?? "").trim();
  const lostReason = String(formData.get("lostReason") ?? "").trim().slice(0, 500);
  const receiptEntry = formData.get("receipt");
  const receipt = receiptEntry instanceof File && receiptEntry.size > 0 ? receiptEntry : null;
  const mileage = expenseType === "Mileage";

  if (!name) return { ok: false, error: "Add your name." };
  if (!expenseType || !(EXPENSE_TYPES as readonly string[]).includes(expenseType)) return { ok: false, error: "Choose an expense type." };
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Pick the expense date." };
  if (!description) return { ok: false, error: "Add a short description of the expense." };
  if (receipt && receipt.size > MAX_RECEIPT_BYTES) return { ok: false, error: "That file is over 4 MB. Upload a photo or screenshot of it instead." };
  if (mapsLink && !/^https:\/\/\S+$/i.test(mapsLink)) return { ok: false, error: "The route link should start with https://" };

  let amount: number;
  let miles: number | null = null;
  if (mileage) {
    miles = Math.round(Number(String(formData.get("miles") ?? "").replace(/[^0-9.]/g, "")) * 10) / 10;
    if (!Number.isFinite(miles) || miles <= 0) return { ok: false, error: "Enter the round-trip miles." };
    if (miles > 3000) return { ok: false, error: "That's more than 3,000 miles. Check the round-trip miles." };
    if (!receipt && !mapsLink) return { ok: false, error: "Add a Google Maps screenshot or a route link for the mileage." };
    // The amount is always computed here, at the IRS rate for the trip date.
    amount = mileageAmount(miles, date);
  } else {
    amount = Number(String(formData.get("amount") ?? "").replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Enter a valid dollar amount." };
    if (!receipt && !lostReason) return { ok: false, error: "Add a photo or PDF of the receipt. If it's lost, say what happened to it." };
  }

  // What the receipt says, for Accounting. Trust the browser's copy of the
  // scan only if it was signed against this exact file; otherwise read the
  // receipt again here (best-effort, so a slow read never blocks the expense).
  let scan: ReceiptScan | null = null;
  let receiptBytes: Buffer | null = null;
  if (receipt) {
    receiptBytes = Buffer.from(await receipt.arrayBuffer());
    const claimed = parseScan(formData.get("scan"));
    const sig = String(formData.get("scanSig") ?? "");
    if (claimed && verifyScan(claimed, receiptBytes, sig)) {
      scan = claimed;
    } else {
      const type = receipt.type || "";
      if (type === "application/pdf" || (SCAN_IMAGE_TYPES as readonly string[]).includes(type)) {
        scan = await Promise.race([
          scanReceipt(receiptBytes, type, todayEastern()).catch(() => null),
          new Promise<null>((r) => setTimeout(() => r(null), 25_000)),
        ]);
      }
    }
  }

  const checkOpts = {
    expenseType,
    amount,
    date,
    today: todayEastern(),
    miles,
    mapsLink: mapsLink || null,
    scan,
    hasFile: !!receipt,
    lostReason: receipt ? null : lostReason || null,
  };
  const check = buildReceiptCheck(checkOpts);

  // Mileage: put the miles and rate in the description too, the way the team
  // already writes it, so it reads right on the board without the new column.
  const fullDescription = mileage && miles
    ? `${description} (${miles} mi round trip)${mapsLink ? ` ${mapsLink}` : ""}`
    : description;

  let itemId: string;
  try {
    const created = await createExpenseItem({ name, amount, description: fullDescription, date, expenseType, personId, check, receiptStatus: receiptStatus(checkOpts) });
    itemId = created.id;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't submit — try again." };
  }

  if (receipt && receiptBytes) {
    try {
      await uploadReceipt(itemId, receipt);
    } catch {
      // The expense is logged; only the file failed. Don't resubmit (that
      // would double the entry) — tell them to add the receipt on Monday.
      return { ok: true, warning: "Your expense was logged, but the receipt didn't upload. You can add it to the item on Monday." };
    }
  }

  return { ok: true };
}
