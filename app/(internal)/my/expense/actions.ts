"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { createExpenseItem, uploadReceipt, EXPENSE_TYPES } from "@/lib/monday/expense";

export type ExpenseResult = { ok: true; warning?: string } | { ok: false; error: string };

export async function submitExpense(formData: FormData): Promise<ExpenseResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };

  const name = String(formData.get("name") ?? "").trim();
  const amount = Number(String(formData.get("amount") ?? "").replace(/[^0-9.]/g, ""));
  const description = String(formData.get("description") ?? "").trim();
  const date = String(formData.get("date") ?? "").trim();
  const expenseType = String(formData.get("expenseType") ?? "").trim();
  const personId = String(formData.get("personId") ?? "").trim() || null;
  const receipt = formData.get("receipt");

  if (!name) return { ok: false, error: "Add your name." };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Enter a valid dollar amount." };
  if (!description) return { ok: false, error: "Add a short description of the expense." };
  if (!date) return { ok: false, error: "Pick the expense date." };
  if (!expenseType || !(EXPENSE_TYPES as readonly string[]).includes(expenseType)) return { ok: false, error: "Choose an expense type." };
  if (receipt instanceof File && receipt.size > 10 * 1024 * 1024) return { ok: false, error: "That receipt is over 10 MB — compress it or upload a photo instead." };

  let itemId: string;
  try {
    const created = await createExpenseItem({ name, amount, description, date, expenseType, personId });
    itemId = created.id;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't submit — try again." };
  }

  if (receipt instanceof File && receipt.size > 0) {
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
