// AI drafting for proposals. Takes a deal (client, services, value, brand) plus
// the current section scaffold and rewrites the narrative against Surroundings
// Group's service offerings. Returns a ProposalContent; on any failure it
// returns the input unchanged so the caller can fall back cleanly.

import Anthropic from "@anthropic-ai/sdk";
import type { DealDetail } from "@/lib/monday/pipeline-board";
import { brandTheme } from "./branding";
import type { ProposalContent } from "./types";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

// What Surroundings Group sells. Keep this aligned with the Deals board's
// Service options so drafts describe real offerings.
const SERVICE_BLURBS: Record<string, string> = {
  Content: "Content production: photo and video shoots, editing, and a steady library of on-brand assets.",
  "Social Media": "Social media management: strategy, calendar, posting, community management, and reporting.",
  Website: "Website design and build, plus ongoing maintenance.",
  "Brand Strategy": "Brand strategy and identity: positioning, voice, visual direction, and guidelines.",
  Distribution: "Distribution and amplification across the right channels and partners.",
  Events: "Event coverage and activation production.",
  "Paid Ads": "Paid media planning, creative, and management across Meta and Google.",
  "Travel Quote": "Travel and experience planning and quoting.",
  Influencer: "Influencer and creator partnerships: sourcing, briefing, and management.",
};

export type DraftResult =
  | { ok: true; content: ProposalContent; usedAi: true }
  | { ok: true; content: ProposalContent; usedAi: false; reason: string };

function servicesContext(services: string[]): string {
  if (!services.length) return "The specific services are not set on the deal; infer a sensible scope for a premium marketing engagement.";
  return services.map((s) => `- ${SERVICE_BLURBS[s] ?? s}`).join("\n");
}

function stripFences(s: string): string {
  return s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

/** Draft section bodies + intro for a proposal using the deal context. */
export async function aiDraftProposal(deal: DealDetail, content: ProposalContent): Promise<DraftResult> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { ok: true, content, usedAi: false, reason: "AI drafting is not configured (no ANTHROPIC_API_KEY)." };
  }

  const theme = brandTheme(deal.brand);
  const client = deal.property || deal.company || deal.name;
  const sectionList = content.sections.map((s) => ({ id: s.id, title: s.title }));

  const system = `You are a senior proposal writer for ${theme.name}, a premium marketing agency. You write clear, confident, client-facing proposal copy.

Rules:
- Write in plain, polished American English. Warm but professional.
- Do NOT use em dashes. Do NOT use emojis. Use commas, periods, or parentheses instead.
- Never invent prices, dates, or guarantees. Speak to scope and value, not numbers.
- Keep each section to 2 to 5 sentences. No headings inside a section body.
- Address the client by name where natural, and write in the first person plural (we, our team). Frame the work as a partnership.
- Return ONLY valid JSON, no markdown fences, no commentary.`;

  const user = `Draft the proposal narrative for this engagement.

Client: ${client}
Brand delivering the work: ${theme.name}
Deal type: ${deal.dealType || "unspecified"}
Services in scope:
${servicesContext(deal.service)}

Rewrite the body of each section below for this client and these services. Keep the same section ids and titles. If a section is titled "Proposal Overview" (or similar), write it as a short introduction to the client's brand and mission plus a recap of what this proposal covers and why. Do not write a separate opening paragraph.

Sections to write (return a body for each id):
${JSON.stringify(sectionList, null, 2)}

Return JSON exactly matching:
{
  "sections": [ { "id": string, "title": string, "body": string } ]
}`;

  try {
    const anthropic = new Anthropic();
    const resp = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 2000,
      system,
      messages: [{ role: "user", content: user }],
    });
    const text = resp.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    const parsed = JSON.parse(stripFences(text)) as { intro?: string; sections?: Array<{ id: string; title?: string; body?: string }> };

    const byId = new Map((parsed.sections ?? []).map((s) => [s.id, s]));
    const next: ProposalContent = {
      ...content,
      intro: "", // the Proposal Overview section carries the opening; no separate intro
      sections: content.sections.map((s) => {
        const drafted = byId.get(s.id);
        return drafted && typeof drafted.body === "string" && drafted.body.trim()
          ? { ...s, body: drafted.body.trim() }
          : s;
      }),
    };
    return { ok: true, content: next, usedAi: true };
  } catch (e) {
    return { ok: true, content, usedAi: false, reason: e instanceof Error ? e.message : "AI drafting failed." };
  }
}

export type PolishResult = { ok: true; text: string } | { ok: false; reason: string };

/**
 * Clean up a single section body: fix grammar, spelling, and formatting only.
 * Never changes meaning, numbers, dates, names, or scope. Returns the tidied
 * plain text in the editor's bullet syntax so it renders the same on the client
 * page and PDF. On any failure it returns a reason and the caller keeps the
 * original text.
 */
export async function aiPolishSection(input: { title: string; body: string }): Promise<PolishResult> {
  const body = (input.body ?? "").trim();
  if (!body) return { ok: false, reason: "Nothing to clean up yet." };
  if (!process.env.ANTHROPIC_API_KEY) {
    return { ok: false, reason: "AI cleanup is not configured (no ANTHROPIC_API_KEY)." };
  }

  const system = `You tidy one section of a client proposal for a premium marketing agency. You fix grammar, spelling, capitalization, punctuation, and formatting ONLY.

Hard rules:
- Never change the meaning. Never add, remove, or invent facts, services, deliverables, or claims.
- Never change any number, price, quantity, date, name, email address, URL, or proper noun. Carry them through exactly as written (for example "15 to 20", "30 to 60 seconds", "December 8th 2026", "Ikonic Yachts").
- Fix spelling, capitalization, punctuation, and grammar.
- Format for readability using this plain-text syntax ONLY:
  - A line that starts with "- " is a bullet.
  - Two spaces before "- " makes it an indented sub-point.
  - A short label line directly above bullets becomes a bold heading. Do not add a trailing colon to it.
- If the text is a list of deliverables or scope items, render each item as its own "- " bullet. If it is narrative prose, keep it as prose (one or more short paragraphs), not bullets.
- Do NOT use em dashes. Do NOT use emojis. Use commas, periods, or parentheses instead.
- Keep it concise. Do not pad, editorialize, or add a heading the writer did not intend.
- Return ONLY the cleaned section body as plain text. No markdown fences, no preamble, no commentary, and do not repeat the section title.`;

  const user = `Section title: ${input.title?.trim() || "(untitled)"}

Clean up this section body and return only the improved text:

${body}`;

  try {
    const anthropic = new Anthropic();
    const resp = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1500,
      system,
      messages: [{ role: "user", content: user }],
    });
    const text = resp.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    const cleaned = stripFences(text).trim();
    if (!cleaned) return { ok: false, reason: "The cleanup came back empty. Leaving your text as is." };
    return { ok: true, text: cleaned };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "AI cleanup failed." };
  }
}
