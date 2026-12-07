import { createSupabaseServerClient } from "@/lib/supabase/server";

/** The acting team member's display name, for signing notes posted to Monday
 *  (the Monday API posts every update as the token owner, so the note carries
 *  a "↳ Name" byline instead). Falls back to the email's first part. */
export async function repName(email: string | null): Promise<string> {
  if (!email) return "";
  const supabase = createSupabaseServerClient();
  const { data } = await supabase.from("team_profiles").select("name").eq("email", email.toLowerCase()).maybeSingle();
  if (data?.name) return String(data.name);
  const local = email.split("@")[0] || "";
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "";
}
