// Internal notifications when a client acts on a proposal: email the rep who
// created it (via Resend) and post to the team Google Chat channel. Best-effort
// by design: each channel no-ops quietly when it isn't configured, failures are
// logged but never thrown, and the two run in parallel so neither blocks the
// other or the client's action (which is already recorded regardless).

import { resolveFrom, escapeHtml } from "./email";
import { brandTheme } from "./branding";
import { money, defaultSelection } from "./totals";
import type { Proposal } from "./types";

// The investment figure, from the totals on the proposal (for an accepted one
// these already reflect the client's package selection).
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

// The client-selectable options (optional add-ons) and whether the client
// included each at acceptance — so the rep can see the choice without opening the
// proposal. Empty when the proposal had no options to choose.
function chosenOptions(p: Proposal): { label: string; included: boolean; amount: number; recurring: boolean }[] {
  const items = (p.content.lineItems ?? []).filter((li) => li.selectable);
  if (!items.length) return [];
  const chosen = p.content.acceptedSelection ? new Set(p.content.acceptedSelection) : defaultSelection(p.content);
  return items.map((li) => ({
    label: (li.label ?? "").trim() || "Option",
    included: chosen.has(li.id),
    amount: (Number(li.qty) || 0) * (Number(li.unitPrice) || 0),
    recurring: !!li.recurring,
  }));
}

// Shared email shell. `heading` and `lines` may contain safe inline HTML; escape
// any dynamic values before passing them in.
function emailHtml(opts: { themeName: string; heading: string; lines: string[]; ctaUrl: string; ctaLabel: string; footer: string }): string {
  const body = opts.lines.map((l) => `<p style="font-size:15px; line-height:1.6;">${l}</p>`).join("\n    ");
  return `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:#f5f5f4; padding:32px; color:#2a2a2a;">
  <div style="max-width:560px; margin:0 auto; background:white; border-radius:12px; padding:32px; border:1px solid #e7e5e4;">
    <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.14em; color:#a8a29e; margin-bottom:10px;">${escapeHtml(opts.themeName)} proposals</div>
    <h1 style="font-size:22px; margin:0 0 16px 0; font-weight:600;">${opts.heading}</h1>
    ${body}
    <div style="margin:28px 0;">
      <a href="${opts.ctaUrl}" style="display:inline-block; background:#111; color:#fff; padding:13px 26px; border-radius:999px; text-decoration:none; font-weight:600; font-size:15px;">${escapeHtml(opts.ctaLabel)}</a>
    </div>
    <p style="font-size:13px; color:#78716c;">${opts.footer}</p>
  </div>
</body></html>`;
}

// Email the reps on the proposal: the creator AND whoever actually sent it (often
// the same person, but not always). Deduped case-insensitively. No-ops when Resend
// or every recipient is missing.
async function emailRep(p: Proposal, subject: string, html: string, text: string, label: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = Array.from(
    new Map(
      [p.created_by, p.sent_by]
        .map((e) => (e ?? "").trim())
        .filter(Boolean)
        .map((e) => [e.toLowerCase(), e] as const)
    ).values()
  );
  const from = resolveFrom(p.brand);
  if (!apiKey || !from || !to.length) return;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html, text }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`Resend (${label}) returned ${res.status}: ${detail}`);
    }
  } catch (e) {
    console.error(`Resend (${label}) failed: ${(e as Error).message}`);
  }
}

// Post to the team Google Chat channel. No-ops when the webhook isn't set.
async function postToChat(text: string, label: string): Promise<void> {
  const url = process.env.GOOGLE_CHAT_WEBHOOK_URL;
  if (!url) return;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`Google Chat (${label}) returned ${res.status}: ${detail}`);
    }
  } catch (e) {
    console.error(`Google Chat (${label}) failed: ${(e as Error).message}`);
  }
}

// Google Chat reads *bold* and <url|label>, so strip angle brackets from any
// free text (a decline reason) to avoid mangling its link parsing.
function chatSafe(s: string): string {
  return s.replace(/[<>]/g, "");
}

/** Email the rep and ping the team channel for an accepted proposal. */
export async function notifyProposalAccepted(p: Proposal, appUrl: string): Promise<void> {
  const theme = brandTheme(p.brand);
  const editorUrl = `${appUrl}/my/proposals/${p.id}`;
  const shareUrl = `${appUrl}/share/proposal/${p.share_token}`;
  const who = whoAccepted(p);
  const amount = amountLine(p);
  const client = p.client_name ?? "the client";

  const options = chosenOptions(p);

  const subject = `Accepted: ${client} signed "${p.title}"`;
  const optionsText = options.length
    ? `\nOptions:\n${options
        .map((o) => `${o.included ? "✓ Added" : "✗ Not added"} — ${o.label}${o.included ? ` (${money(o.amount, p.currency)}${o.recurring ? "/mo" : ""})` : ""}`)
        .join("\n")}`
    : "";
  const text = `${who} accepted "${p.title}" for ${client}.
Investment: ${amount}${optionsText}
Countersign: ${editorUrl}
Client page: ${shareUrl}`;

  const lines = [`<strong>${escapeHtml(who)}</strong> signed "${escapeHtml(p.title)}".`, `<strong>Investment:</strong> ${escapeHtml(amount)}`];
  if (options.length) {
    const rows = options
      .map((o) =>
        o.included
          ? `<span style="color:#15803d;">✓ Added</span> — ${escapeHtml(o.label)} <span style="color:#78716c;">(${escapeHtml(money(o.amount, p.currency))}${o.recurring ? "/mo" : ""})</span>`
          : `<span style="color:#a8a29e;">✗ Not added — ${escapeHtml(o.label)}</span>`
      )
      .join("<br>");
    lines.push(`<strong>Options:</strong><br>${rows}`);
  }
  const html = emailHtml({
    themeName: theme.name,
    heading: `${escapeHtml(client)} accepted your proposal`,
    lines,
    ctaUrl: editorUrl,
    ctaLabel: "Open to countersign",
    footer: `Client page: <a href="${shareUrl}" style="color:#57534e;">${escapeHtml(shareUrl)}</a>`,
  });
  const chatOptions = options.length
    ? `\nOptions: ${options.map((o) => `${o.included ? "✓" : "✗"} ${chatSafe(o.label)}`).join(", ")}`
    : "";
  const chat = `*Proposal accepted:* ${chatSafe(client)} (${theme.name})\n${chatSafe(who)} signed "${chatSafe(p.title)}" for ${amount}.${chatOptions}\n<${editorUrl}|Open to countersign>`;

  await Promise.allSettled([emailRep(p, subject, html, text, "accept notify"), postToChat(chat, "accept notify")]);
}

// Format a date (ISO or null) as a short "Month Day" for reminder copy.
function shortWhen(iso: string | null): string {
  if (!iso) return "recently";
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric" });
}

/** Remind the rep(s) that an accepted proposal still needs the agency
 *  countersignature. Email only (their inbox), no team-channel post — this is a
 *  personal to-do, not news. Sent once by the nudge cron. */
export async function notifyCountersignReminder(p: Proposal, appUrl: string): Promise<void> {
  const theme = brandTheme(p.brand);
  const editorUrl = `${appUrl}/my/proposals/${p.id}`;
  const client = p.client_name ?? "the client";
  const when = shortWhen(p.accepted_at);

  const subject = `Countersign needed: ${client} signed "${p.title}"`;
  const text = `${client} accepted "${p.title}" on ${when}, but it hasn't been countersigned yet.
Countersign to finalize (this closes the deal): ${editorUrl}`;
  const html = emailHtml({
    themeName: theme.name,
    heading: `Countersign ${escapeHtml(client)}'s proposal`,
    lines: [
      `<strong>${escapeHtml(client)}</strong> accepted "${escapeHtml(p.title)}" on ${escapeHtml(when)}.`,
      `It's waiting on your countersignature to be fully executed. Countersigning also moves the deal to Won.`,
    ],
    ctaUrl: editorUrl,
    ctaLabel: "Open to countersign",
    footer: `You're getting this because the proposal is accepted but not yet countersigned.`,
  });
  await emailRep(p, subject, html, text, "countersign reminder");
}

/** Nudge the rep(s) that a proposal the client opened is still unsigned, so they
 *  can follow up while it's warm. Email only; sent once by the nudge cron. */
export async function notifyProposalStalled(p: Proposal, appUrl: string): Promise<void> {
  const theme = brandTheme(p.brand);
  const editorUrl = `${appUrl}/my/proposals/${p.id}`;
  const client = p.client_name ?? "The client";
  const opened = shortWhen(p.first_viewed_at);
  const opens = `${p.view_count} ${p.view_count === 1 ? "open" : "opens"}`;

  const subject = `Follow up: ${client} opened "${p.title}" but hasn't signed`;
  const text = `${client} opened "${p.title}" on ${opened} (${opens}) and hasn't signed yet.
A quick check-in might move it along: ${editorUrl}`;
  const html = emailHtml({
    themeName: theme.name,
    heading: `${escapeHtml(client)} hasn't signed yet`,
    lines: [
      `<strong>${escapeHtml(client)}</strong> opened "${escapeHtml(p.title)}" on ${escapeHtml(opened)} (${escapeHtml(opens)}) but hasn't signed.`,
      `A quick, friendly check-in often does the trick.`,
    ],
    ctaUrl: editorUrl,
    ctaLabel: "Open the proposal",
    footer: `You're getting this because the proposal was opened a couple of days ago and is still unsigned.`,
  });
  await emailRep(p, subject, html, text, "stalled follow-up");
}

/** Email the rep and ping the team channel for a declined proposal. */
export async function notifyProposalDeclined(p: Proposal, appUrl: string): Promise<void> {
  const theme = brandTheme(p.brand);
  const editorUrl = `${appUrl}/my/proposals/${p.id}`;
  const client = p.client_name ?? "the client";
  const reason = (p.decline_reason ?? "").trim();

  const subject = `Declined: ${client} passed on "${p.title}"`;
  const text = `${client} declined "${p.title}".${reason ? `\nReason: ${reason}` : ""}
Proposal: ${editorUrl}`;
  const lines = [`<strong>${escapeHtml(client)}</strong> declined "${escapeHtml(p.title)}".`];
  if (reason) lines.push(`<strong>Reason:</strong> ${escapeHtml(reason)}`);
  const html = emailHtml({
    themeName: theme.name,
    heading: `${escapeHtml(client)} declined the proposal`,
    lines,
    ctaUrl: editorUrl,
    ctaLabel: "Open the proposal",
    footer: `You can revise and resend it, or reach out to the client.`,
  });
  const chat = `*Proposal declined:* ${chatSafe(client)} (${theme.name}) passed on "${chatSafe(p.title)}".${reason ? ` Reason: ${chatSafe(reason)}.` : ""}\n<${editorUrl}|Open the proposal>`;

  await Promise.allSettled([emailRep(p, subject, html, text, "decline notify"), postToChat(chat, "decline notify")]);
}
