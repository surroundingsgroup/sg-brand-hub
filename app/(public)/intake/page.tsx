import { IntakeForm } from "./intake-form";
import { verifyIntakeToken } from "@/lib/intake/link";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Brand intake — Surroundings Group" };

// We allow BDs to send pre-stamped intake links after closing a deal, e.g.
//   /intake?deal_id=1234567890&business_name=MarineMax&name=Joe&email=joe@mm.com
// The query params are read here, passed into the form for prefill, and the
// deal_id is stamped onto the brand row at submit so we can tie the resulting
// brand back to the Monday deal.
//
// A per-client link /intake?t=<token> instead ties the submission to an
// EXISTING brand record (the client was already sold / entered), so filling
// the form never creates a duplicate — see lib/intake/link.ts.
type IntakeSearchParams = {
  deal_id?: string;
  business_name?: string;
  name?: string;
  email?: string;
  t?: string;
};

export const dynamic = "force-dynamic";

export default async function IntakePage({
  searchParams,
}: {
  searchParams: IntakeSearchParams;
}) {
  // A valid tied-intake token resolves to the client it updates. Look up their
  // name so the form can show whose profile this fills and lock it in.
  const tiedBrandId = verifyIntakeToken(searchParams.t ?? null);
  let tiedClientName: string | null = null;
  if (tiedBrandId) {
    const sb = createSupabaseAdminClient();
    const { data } = await sb.from("brands").select("business_name").eq("id", tiedBrandId).maybeSingle();
    tiedClientName = (data?.business_name as string | undefined) ?? null;
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 md:py-16">
      <IntakeForm
        dealId={searchParams.deal_id ?? null}
        brandToken={tiedBrandId ? (searchParams.t ?? null) : null}
        tiedClientName={tiedClientName}
        prefill={{
          business_name: tiedClientName ?? searchParams.business_name ?? "",
          submitter_name: searchParams.name ?? "",
          submitter_email: searchParams.email ?? "",
        }}
      />
    </main>
  );
}
