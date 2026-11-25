// POST /api/brand/[id]/meeting-notes/refine
//   { subject, body, instruction, raw_notes?, client_name?, poc_name? }
// Rewrites the drafted follow-up email the way the writer asks ("shorter",
// "mention the renewal", "warmer opener"), keeping their voice and the email's
// format (headings, • bullets, ◦ sub-bullets, **bold**). Facts come only from
// the draft and the meeting notes. Returns { subject, body }.

import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type RefineBody = {
  subject?: unknown;
  body?: unknown;
  instruction?: unknown;
  raw_notes?: unknown;
  client_name?: unknown;
  poc_name?: unknown;
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function POST(req: NextRequest) {
  const user = await currentUser(createSupabaseServerClient());
  if (!user?.email || !isEmailAllowed(user.email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "Not configured." }, { status: 503 });

  const input = (await req.json().catch(() => null)) as RefineBody | null;
  const subject = str(input?.subject, 300).trim();
  const body = str(input?.body, 12000).trim();
  const instruction = str(input?.instruction, 1500).trim();
  if (!body) return NextResponse.json({ error: "There's no email to refine yet." }, { status: 400 });
  if (!instruction) return NextResponse.json({ error: "Say how you'd like it changed." }, { status: 400 });
  const notes = str(input?.raw_notes, 20000).trim();
  const clientName = str(input?.client_name, 200).trim();
  const pocName = str(input?.poc_name, 200).trim();

  const system = `You revise a follow-up email that an account manager at Surroundings Group, a creative agency, is about to send a client after a meeting. Apply the writer's instruction and change nothing else that the instruction doesn't call for.

Keep:
- The writer's voice: first person, warm, direct, plain words. Their greeting, opener style and sign-off stay unless the instruction changes them.
- The format, exactly: plain text; a project heading is its own short line with no ending punctuation; bullets start with "• "; a sub-bullet starts with two spaces and "◦ "; bold is **like this**; a blank line between paragraphs and before each heading. No markdown headings (#), no numbered lists unless asked.
- Every fact, date, time, link and name as it is, unless the instruction asks to change it.

Facts:
- Use only what is in the current email and the meeting notes. Never invent dates, prices, deliverables, people or promises. If the instruction asks for something the notes don't support, write it as a question to the client or leave a clear [placeholder] the writer can fill.

Return only this, nothing before or after:
<json>{"subject": "...", "body": "..."}</json>`;

  const user_msg = [
    clientName ? `Client: ${clientName}${pocName ? ` (email goes to ${pocName})` : ""}` : "",
    `Instruction from the writer:\n${instruction}`,
    `Current subject:\n${subject || "(none)"}`,
    `Current email body:\n${body}`,
    notes ? `Meeting notes (source of facts):\n${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");

  let raw = "";
  try {
    const client = new Anthropic({ apiKey: key });
    const resp = await client.messages.create({
      model: "claude-opus-5",
      max_tokens: 8000,
      system,
      messages: [{ role: "user", content: user_msg }],
    });
    for (const part of resp.content) if (part.type === "text") raw += part.text;
  } catch (e) {
    console.error("[meeting-notes.refine] claude error:", (e as Error).message);
    return NextResponse.json({ error: "The rewrite didn't go through. Try again." }, { status: 502 });
  }

  const tag = raw.match(/<json>\s*([\s\S]*?)\s*<\/json>/i);
  let text = tag ? tag[1].trim() : raw;
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a !== -1 && b > a) text = text.slice(a, b + 1);
  try {
    const out = JSON.parse(text) as { subject?: unknown; body?: unknown };
    const nextBody = typeof out.body === "string" ? out.body.trim() : "";
    if (!nextBody) throw new Error("empty");
    return NextResponse.json({ subject: typeof out.subject === "string" && out.subject.trim() ? out.subject.trim() : subject, body: nextBody });
  } catch {
    console.error("[meeting-notes.refine] unreadable reply:", raw.slice(0, 300));
    return NextResponse.json({ error: "The rewrite came back unreadable. Try again." }, { status: 502 });
  }
}
