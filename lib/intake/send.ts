// Email a client their brand intake link, from the teammate who pressed Send.
//
// Same sender setup as the feedback request: Resend on the verified address
// the proposals use, with the teammate's name on it; replies go to them and
// they're copied, so the send sits in their own inbox. The link is the tied
// one (/intake?t=…): the client's answers fill their existing record.

import { escapeHtml, resolveFrom } from "@/lib/proposals/email";

export type IntakeEmailResult = { sent: true } | { sent: false; reason: "email_not_configured" | "send_failed"; detail?: string };

/** Which point of the relationship the email is written for. */
export type IntakeMoment = "pitch" | "won";

export function defaultIntakeSubject(brandName: string): string {
  return `${brandName}: a quick brand form for Surroundings Group`;
}

/** The editable note above the button. Before signing it's for the pitch;
 *  after, it's for kickoff. */
export function defaultIntakeNote(moment: IntakeMoment): string {
  return moment === "won"
    ? "We're excited to get started. Before kickoff, please take about 10 minutes to share your brand with us: logos, colors, fonts, voice and audience. It gives our creative team everything they need from day one.\n\nIf you have a brand guide, upload it at the top of the form and it fills in most of it for you."
    : "As we put your plan together, it helps to see your brand the way you see it. This short form covers your logos, colors, fonts, voice and audience, so what we bring you already looks like you.\n\nIt takes about 10 minutes. If you have a brand guide, upload it at the top of the form and it fills in most of it for you.";
}

function senderAddress(): string | null {
  const raw = resolveFrom("surroundings");
  if (!raw) return null;
  const m = raw.match(/<([^>]+)>/);
  return (m ? m[1] : raw).trim() || null;
}

export type BrandIntakeEmailInput = {
  to: string;
  greetingName: string;
  brandName: string;
  subject?: string;
  note: string;
  link: string;
  senderName: string;
  senderEmail: string | null;
  cc?: string[];
};

/** The email exactly as it goes out (also used to preview it). */
export function buildBrandIntakeEmail(o: BrandIntakeEmailInput): {
  fromName: string;
  to: string;
  cc: string[];
  subject: string;
  html: string;
  text: string;
} {
  const fromName = (o.senderName ? `${o.senderName} at Surroundings Group` : "Surroundings Group").replace(/[<>"]/g, "");
  const to = o.to.trim();
  const cc = Array.from(
    new Set([...(o.cc ?? []), o.senderEmail ?? ""].map((e) => e.trim()).filter((e) => e && e.toLowerCase() !== to.toLowerCase()))
  );
  const subject = (o.subject?.trim() || defaultIntakeSubject(o.brandName)).slice(0, 180);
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
      <a href="${o.link}" style="display:inline-block; background:#0F0F0F; color:#FFBD83; padding:13px 26px; border-radius:999px; text-decoration:none; font-weight:600; font-size:15px;">Open the brand form</a>
    </div>
    <p style="font-size:15px; line-height:1.6; margin:0;">Thank you,<br>${escapeHtml(o.senderName || "The Surroundings Group team")}</p>
    <p style="margin-top:28px; font-size:12px; color:#8A8278;">Or open this link: <a href="${o.link}" style="color:#57534e;">${escapeHtml(o.link)}</a></p>
  </div>
</body></html>`;

  const text = `Hi ${o.greetingName || "there"},\n\n${o.note.trim()}\n\nOpen the brand form: ${o.link}\n\nThank you,\n${o.senderName || "The Surroundings Group team"}`;

  return { fromName, to, cc, subject, html, text };
}

export async function sendBrandIntakeEmail(o: BrandIntakeEmailInput): Promise<IntakeEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const addr = senderAddress();
  if (!apiKey || !addr) return { sent: false, reason: "email_not_configured" };
  const { fromName, to, cc, subject, html, text } = buildBrandIntakeEmail(o);

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${fromName} <${addr}>`,
        to: [to],
        cc: cc.length ? cc : undefined,
        reply_to: o.senderEmail || undefined,
        subject,
        html,
        text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`Resend (brand intake) returned ${res.status}: ${detail}`);
      return { sent: false, reason: "send_failed", detail: String(res.status) };
    }
    return { sent: true };
  } catch (e) {
    console.error(`Resend (brand intake) failed: ${(e as Error).message}`);
    return { sent: false, reason: "send_failed", detail: (e as Error).message };
  }
}

export function intakeEmailError(r: Extract<IntakeEmailResult, { sent: false }>): string {
  return r.reason === "email_not_configured"
    ? "Email isn't set up on the server, so nothing was sent. Copy the link and send it yourself."
    : "The email didn't go out. Try again, or copy the link and send it yourself.";
}
