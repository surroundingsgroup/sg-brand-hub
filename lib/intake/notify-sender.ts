// When a client submits the brand form someone sent them, tell that person
// (an email) and the deal (a note in its Monday thread), so nobody has to
// keep checking. Best-effort: never blocks the client's submission.

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { escapeHtml, resolveFrom } from "@/lib/proposals/email";
import { fetchUserEmails, postDealUpdate } from "@/lib/monday/pipeline-board";

type Admin = ReturnType<typeof createSupabaseAdminClient>;

export async function notifyIntakeReceived(o: {
  admin: Admin;
  brandId: string;
  brandName: string;
  submitterName: string;
  sentBy: string | null;
  dealId: string | null;
  appUrl: string;
  /** The deal's owners (Monday user ids): emailed when nobody sent the form
   *  from Surroundings (the client used the general form). */
  ownerIds?: string[];
  /** How a general-form submission was matched to this deal, in words. */
  matchedBy?: string | null;
}): Promise<void> {
  const clientUrl = `${o.appUrl.replace(/\/$/, "")}/client/${o.brandId}`;
  const who = o.submitterName.trim() || "The client";

  const tasks: Promise<unknown>[] = [];

  if (o.dealId && /^\d+$/.test(o.dealId)) {
    tasks.push(
      postDealUpdate(
        o.dealId,
        `Brand intake received from ${escapeHtml(who)}${o.matchedBy ? ` (matched to this deal by ${escapeHtml(o.matchedBy)})` : ""}. Client record: <a href="${clientUrl}">${escapeHtml(o.brandName)}</a>`
      )
    );
  }

  if (o.sentBy || o.ownerIds?.length) {
    tasks.push(
      (async () => {
        // Whoever sent the form; if nobody did from Surroundings, the deal's owners.
        let to: string[] = [];
        if (o.sentBy) {
          const { data } = await o.admin.auth.admin.getUserById(o.sentBy);
          if (data?.user?.email) to = [data.user.email];
        }
        if (!to.length && o.ownerIds?.length) to = await fetchUserEmails(o.ownerIds).catch(() => []);
        to = Array.from(new Set(to.map((e) => e.trim().toLowerCase()).filter(Boolean)));
        const apiKey = process.env.RESEND_API_KEY;
        const from = resolveFrom("surroundings");
        if (!to.length || !apiKey || !from) return;
        const subject = `${o.brandName} filled in their brand form`;
        const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:#F7F4F0; padding:32px; color:#0F0F0F;">
  <div style="max-width:520px; margin:0 auto; background:#ffffff; border-radius:12px; padding:28px; border:1px solid #E8E2DA;">
    <p style="font-size:15px; line-height:1.6; margin:0 0 14px 0;">${escapeHtml(who)} just submitted the brand intake for <strong>${escapeHtml(o.brandName)}</strong>. Their logos, colors and answers are on the client record now.</p>
    <a href="${clientUrl}" style="display:inline-block; background:#0F0F0F; color:#FFBD83; padding:11px 22px; border-radius:999px; text-decoration:none; font-weight:600; font-size:14px;">Open ${escapeHtml(o.brandName)}</a>
  </div>
</body></html>`;
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from,
            to,
            subject,
            html,
            text: `${who} just submitted the brand intake for ${o.brandName}. Open the client: ${clientUrl}`,
          }),
        });
        if (!res.ok) console.error(`[intake] sender notice returned ${res.status}`);
      })()
    );
  }

  const results = await Promise.allSettled(tasks);
  for (const r of results) {
    if (r.status === "rejected") console.error("[intake] received notice failed:", r.reason);
  }
}
