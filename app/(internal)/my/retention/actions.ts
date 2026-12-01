"use server";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { setRenewalStage, RENEWAL_STAGES } from "@/lib/monday/retention";

// Setting a renewal stage is a collaborative AM-team field, so any internal
// account/sales person may edit it; money visibility stays gated on the page.
export async function saveRenewalStage(itemId: string, stage: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const viewer = await getViewer(createSupabaseServerClient());
  if (!viewer.name) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!/^\d+$/.test(itemId)) return { ok: false, error: "Invalid account." };
  if (stage && !(RENEWAL_STAGES as readonly string[]).includes(stage)) return { ok: false, error: "That isn't a valid stage." };
  try {
    await setRenewalStage(itemId, stage);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't update the stage — try again." };
  }
}
