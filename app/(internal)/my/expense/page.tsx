// Expense & Mileage Report — the native hub version of the Monday WorkForms
// form. Prefills the submitter's name + Monday person id, then files straight
// to the Expense & Mileage Reimbursement board.

import Link from "next/link";
import { ChevronLeft, Receipt } from "lucide-react";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { findAmByEmail } from "@/lib/monday/teams";
import { findMondayPerson } from "@/lib/monday/deal-intake";
import { PageContainer } from "@/components/shell/page-container";
import { ExpenseForm } from "@/components/my/expense-form";

export const dynamic = "force-dynamic";

export default async function ExpensePage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;

  // Prefill the submitter: name + Monday person id (so the board tags them).
  const me = email ? ((await findAmByEmail(email)) ?? (await findMondayPerson(email).catch(() => null))) : null;
  let name = me?.name ?? null;
  const personId = me?.id ?? null;
  if (!name && email) {
    const { data } = await supabase.from("team_profiles").select("name").eq("email", email.toLowerCase()).maybeSingle();
    name = (data?.name as string | null) ?? null;
  }

  return (
    <PageContainer>
      <div className="mx-auto max-w-xl">
        <Link href="/my" className="mb-4 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
          <ChevronLeft className="h-4 w-4" /> My Surroundings
        </Link>
        <header className="mb-5 flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
            <Receipt className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Expense &amp; mileage report</h1>
            <p className="mt-0.5 text-[14px] text-muted-foreground">
              Submit a reimbursement — it goes straight to the Accounts team for review.
            </p>
          </div>
        </header>
        <ExpenseForm defaultName={name ?? ""} personId={personId} />
      </div>
    </PageContainer>
  );
}
