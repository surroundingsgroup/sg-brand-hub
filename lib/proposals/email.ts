// Email a proposal to the client via Resend (the same provider the hub already
// uses for intake notifications). The sender is brand-aware; replies go to the
// rep who sent it. No-ops gracefully when email is not configured, and reports
// why so the editor can tell the rep to copy the link instead.

import { brandTheme, readableOn } from "./branding";
import { computeTotals, money } from "./totals";
import type { Proposal } from "./types";

export type EmailResult =
  | { sent: true }
  | { sent: false; reason: "email_not_configured" | "no_recipient" | "send_failed" | "not_requested"; detail?: string };

// Resolve the "from" for a brand: a per-brand verified sender if set, else a
// generic proposal sender, else the hub's existing intake sender. A bare
// address gets the brand display name attached.
export function resolveFrom(brand: string | null): string | null {
  const theme = brandTheme(brand);
  const perBrand: Record<string, string | undefined> = {
    surroundings: process.env.PROPOSAL_FROM_SURROUNDINGS,
    nautical: process.env.PROPOSAL_FROM_NAUTICAL,
    hive: process.env.PROPOSAL_FROM_HIVE,
  };
  const raw = perBrand[theme.key] || process.env.PROPOSAL_FROM || process.env.INTAKE_NOTIFY_FROM;
  if (!raw) return null;
  if (raw.includes("<")) return raw; // already "Name <addr>"
  return `${theme.name} <${raw}>`;
}

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendProposalEmail(
  proposal: Proposal,
  opts: { appUrl: string; replyTo?: string | null; recipients?: string[]; cc?: string[] | null; greetingName?: string | null }
): Promise<EmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = resolveFrom(proposal.brand);
  if (!apiKey || !from) return { sent: false, reason: "email_not_configured" };

  // Recipients default to the contact; a caller can target the signer, the
  // contact, or both. Deduped and trimmed.
  const raw = opts.recipients && opts.recipients.length ? opts.recipients : [proposal.client_contact_email ?? ""];
  const to = Array.from(new Set(raw.map((e) => (e ?? "").trim()).filter(Boolean)));
  if (!to.length) return { sent: false, reason: "no_recipient" };

  // CC the sending rep so they get their own copy as a send receipt. Deduped
  // (case-insensitively) against the recipients so no one is double-addressed.
  const toLower = to.map((e) => e.toLowerCase());
  const cc = Array.from(new Set((opts.cc ?? []).map((e) => (e ?? "").trim()).filter(Boolean))).filter(
    (e) => !toLower.includes(e.toLowerCase())
  );

  const theme = brandTheme(proposal.brand);
  const accent = proposal.accent_color || theme.accent;
  const fg = readableOn(accent);
  const shareUrl = `${opts.appUrl}/share/proposal/${proposal.share_token}`;
  const totals = computeTotals(proposal.content, proposal.discount);
  const greetingName = opts.greetingName || proposal.client_contact_name || proposal.client_name || "there";

  const headline =
    totals.recurring > 0 && totals.total > 0
      ? `${money(totals.total, proposal.currency)} one-time plus ${money(totals.recurring, proposal.currency)}/mo`
      : totals.recurring > 0
        ? `${money(totals.recurring, proposal.currency)}/mo`
        : money(totals.total, proposal.currency);

  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:#f5f5f4; padding:32px; color:#2a2a2a;">
  <div style="max-width:560px; margin:0 auto; background:white; border-radius:12px; padding:32px; border:1px solid #e7e5e4;">
    <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.14em; color:#a8a29e; margin-bottom:10px;">${escapeHtml(theme.name)}</div>
    <h1 style="font-size:22px; margin:0 0 16px 0; font-weight:600;">A proposal for ${escapeHtml(proposal.client_name ?? "you")}</h1>
    <p style="font-size:15px; line-height:1.6;">Hi ${escapeHtml(greetingName)},</p>
    <p style="font-size:15px; line-height:1.6;">Thank you for the opportunity to work together. Your proposal is ready to review online, where you can read the full scope and approve it with a signature.</p>
    <p style="font-size:15px; line-height:1.6;"><strong>Investment:</strong> ${escapeHtml(headline)}</p>
    <div style="margin:28px 0;">
      <a href="${shareUrl}" style="display:inline-block; background:${accent}; color:${fg}; padding:13px 26px; border-radius:999px; text-decoration:none; font-weight:600; font-size:15px;">Review and approve</a>
    </div>
    <p style="font-size:13px; color:#78716c;">Or open this link: <a href="${shareUrl}" style="color:#57534e;">${shareUrl}</a></p>
    <p style="margin-top:28px; font-size:12px; color:#a8a29e;">Sent by ${escapeHtml(theme.name)}. Reply to this email with any questions.</p>
  </div>
</body></html>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to,
        cc: cc.length ? cc : undefined,
        reply_to: opts.replyTo || undefined,
        subject: `Your proposal from ${theme.name}`,
        html,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`Resend (proposal) returned ${res.status}: ${detail}`);
      return { sent: false, reason: "send_failed", detail: `${res.status}` };
    }
    return { sent: true };
  } catch (e) {
    console.error(`Resend (proposal) send failed: ${(e as Error).message}`);
    return { sent: false, reason: "send_failed", detail: (e as Error).message };
  }
}
