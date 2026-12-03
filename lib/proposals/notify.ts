// Internal notifications when a client accepts a proposal: email the rep who
// created it (via Resend) and post to the team Google Chat channel. Best-effort
// by design: each channel no-ops quietly when it isn't configured, failures are
// logged but never thrown, and the two run in parallel so neither blocks the
// other or the client's acceptance.

import { resolveFrom, escapeHtml } from "./email";
import { brandTheme } from "./branding";
import { money } from "./totals";
import type { Proposal } from "./types";

// The accepted figure, from the totals frozen on the proposal at acceptance
// (which already reflect the client's package selection).
function amountLine(p: Proposal): string {
  const one = Number(p.total) || 0;
  const rec = Number(p.recurring_total) || 0;
  if (rec > 0 && one > 0) return `${money(one, p.currency)} one-time plus ${money(rec, p.currency)}/mo`;
  if (rec > 0) return `${money(rec, p.currency)}/mo`;
  return money(one, p.currency);
}

function whoAccepted(p: Proposal): string {
  const name = (p.accepted_by_name ?? "").trim() || "The client";
  const email = (p.accepted_by_email ?? "").trim();
  return email ? `${name} (${email})` : name;
}

async function emailRep(p: Proposal, appUrl: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = (p.created_by ?? "").trim();
  const from = resolveFrom(p.brand);
  if (!apiKey || !from || !to) return;

  const theme = brandTheme(p.brand);
  const editorUrl = `${appUrl}/my/proposals/${p.id}`;
  const shareUrl = `${appUrl}/share/proposal/${p.share_token}`;
  const who = whoAccepted(p);
  const amount = amountLine(p);
  const client = p.client_name ?? "the client";
  const subject = `Accepted: ${client} signed "${p.title}"`;

  const text = `${who} accepted "${p.title}" for ${client}.
Investment: ${amount}
Countersign: ${editorUrl}
Client page: ${shareUrl}`;

  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:#f5f5f4; padding:32px; color:#2a2a2a;">
  <div style="max-width:560px; margin:0 auto; background:white; border-radius:12px; padding:32px; border:1px solid #e7e5e4;">
    <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.14em; color:#a8a29e; margin-bottom:10px;">${escapeHtml(theme.name)} proposals</div>
    <h1 style="font-size:22px; margin:0 0 16px 0; font-weight:600;">${escapeHtml(client)} accepted your proposal</h1>
    <p style="font-size:15px; line-height:1.6;"><strong>${escapeHtml(who)}</strong> signed "${escapeHtml(p.title)}".</p>
    <p style="font-size:15px; line-height:1.6;"><strong>Investment:</strong> ${escapeHtml(amount)}</p>
    <div style="margin:28px 0;">
      <a href="${editorUrl}" style="display:inline-block; background:#111; color:#fff; padding:13px 26px; border-radius:999px; text-decoration:none; font-weight:600; font-size:15px;">Open to countersign</a>
    </div>
    <p style="font-size:13px; color:#78716c;">Client page: <a href="${shareUrl}" style="color:#57534e;">${shareUrl}</a></p>
  </div>
</body></html>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`Resend (accept notify) returned ${res.status}: ${detail}`);
    }
  } catch (e) {
    console.error(`Resend (accept notify) failed: ${(e as Error).message}`);
  }
}

async function postToChat(p: Proposal, appUrl: string): Promise<void> {
  const url = process.env.GOOGLE_CHAT_WEBHOOK_URL;
  if (!url) return;

  const theme = brandTheme(p.brand);
  const editorUrl = `${appUrl}/my/proposals/${p.id}`;
  const client = p.client_name ?? "Client";
  // Google Chat text formatting: *bold*, and <url|label> for links.
  const text = `*Proposal accepted:* ${client} (${theme.name})\n${whoAccepted(p)} signed "${p.title}" for ${amountLine(p)}.\n<${editorUrl}|Open to countersign>`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`Google Chat (accept notify) returned ${res.status}: ${detail}`);
    }
  } catch (e) {
    console.error(`Google Chat (accept notify) failed: ${(e as Error).message}`);
  }
}

/** Fire the rep email and Google Chat ping for an accepted proposal. */
export async function notifyProposalAccepted(p: Proposal, appUrl: string): Promise<void> {
  await Promise.allSettled([emailRep(p, appUrl), postToChat(p, appUrl)]);
}
