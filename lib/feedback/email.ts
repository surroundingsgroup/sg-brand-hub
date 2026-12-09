// Email a client the feedback survey link, from the account manager who
// clicked Send. Goes through Resend on the same verified sender the proposals
// use, with the AM's name on it; replies go to the AM, who is also copied so
// the send is in their inbox.

import { escapeHtml, resolveFrom } from "@/lib/proposals/email";

export type FeedbackEmailResult = { sent: true } | { sent: false; reason: "email_not_configured" | "send_failed"; detail?: string };

function senderAddress(): string | null {
  const raw = resolveFrom("surroundings");
  if (!raw) return null;
  const m = raw.match(/<([^>]+)>/);
  return (m ? m[1] : raw).trim() || null;
}

export async function sendFeedbackRequestEmail(o: {
  to: string;
  greetingName: string;
  project: string;
  note: string;
  link: string;
  senderName: string;
  senderEmail: string | null;
  cc: string[];
}): Promise<FeedbackEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const addr = senderAddress();
  if (!apiKey || !addr) return { sent: false, reason: "email_not_configured" };

  const fromName = (o.senderName ? `${o.senderName} at Surroundings Group` : "Surroundings Group").replace(/[<>"]/g, "");
  const to = o.to.trim();
  const cc = Array.from(new Set(o.cc.map((e) => e.trim()).filter((e) => e && e.toLowerCase() !== to.toLowerCase())));
  const paragraphs = o.note
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="font-size:15px; line-height:1.6; margin:0 0 14px 0;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:#F7F4F0; padding:32px; color:#0F0F0F;">
  <div style="max-width:560px; margin:0 auto; background:#ffffff; border-radius:12px; padding:32px; border:1px solid #E8E2DA;">
    <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.16em; color:#BCA988; margin-bottom:18px;">Surroundings Group</div>
    <p style="font-size:15px; line-height:1.6; margin:0 0 14px 0;">Hi ${escapeHtml(o.greetingName || "there")},</p>
    ${paragraphs}
    <div style="margin:26px 0;">
      <a href="${o.link}" style="display:inline-block; background:#0F0F0F; color:#FFBD83; padding:13px 26px; border-radius:999px; text-decoration:none; font-weight:600; font-size:15px;">Share your feedback</a>
    </div>
    <p style="font-size:15px; line-height:1.6; margin:0;">Thank you,<br>${escapeHtml(o.senderName || "The Surroundings Group team")}</p>
    <p style="margin-top:28px; font-size:12px; color:#8A8278;">Or open this link: <a href="${o.link}" style="color:#57534e;">${escapeHtml(o.link)}</a></p>
  </div>
</body></html>`;

  const text = `Hi ${o.greetingName || "there"},\n\n${o.note.trim()}\n\nShare your feedback: ${o.link}\n\nThank you,\n${o.senderName || "The Surroundings Group team"}`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${fromName} <${addr}>`,
        to: [to],
        cc: cc.length ? cc : undefined,
        reply_to: o.senderEmail || undefined,
        subject: `How did we do on ${o.project}?`,
        html,
        text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`Resend (feedback request) returned ${res.status}: ${detail}`);
      return { sent: false, reason: "send_failed", detail: String(res.status) };
    }
    return { sent: true };
  } catch (e) {
    console.error(`Resend (feedback request) failed: ${(e as Error).message}`);
    return { sent: false, reason: "send_failed", detail: (e as Error).message };
  }
}
