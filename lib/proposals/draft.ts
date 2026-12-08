// AI drafting for proposals. Takes a deal (client, services, value, brand) plus
// the current section scaffold and rewrites the narrative against Surroundings
// Group's service offerings. Returns a ProposalContent; on any failure it
// returns the input unchanged so the caller can fall back cleanly.

import Anthropic from "@anthropic-ai/sdk";
import type { DealDetail } from "@/lib/monday/pipeline-board";
import { brandTheme } from "./branding";
import { isDeliverablesSection, type ProposalContent } from "./types";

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

// The rep's optional free-text intake note about this specific job. Returns a
// prompt block to drop in, or "" when there's nothing to add.
function briefContext(brief?: string): string {
  const b = (brief ?? "").trim();
  if (!b) return "";
  return `\nWhat the rep said about this specific job (weave these details in; do not contradict them, and do not invent prices, dates, or guarantees beyond what is stated):\n${b}\n`;
}

function stripFences(s: string): string {
  return s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

// Defensive cleanup of a polished section body. Even with explicit instructions
// the model occasionally narrates a self-correction or reaches for markdown, so
// we strip the markup the editor doesn't use and drop any "thinking out loud"
// preamble. The saved body is then always in the editor's own syntax (bare-label
// headings + "- " bullets), never literal ** asterisks or a leaked
// "Here is the corrected output:" line.
function sanitizePolished(s: string): string {
  let t = s.replace(/\r\n/g, "\n");

  // If the model narrated a correction ("...Here is the corrected output:"),
  // keep only what follows the LAST such marker (this also drops the earlier,
  // wrong attempt it was correcting).
  const marker = /^[^\n]*\bhere\s+(?:is|are)\s+the\s+(?:corrected|cleaned|final|improved|updated|revised|fixed|tidied)\s+(?:output|version|text|section|copy)\b[^\n]*:?\s*$/gim;
  let last: RegExpExecArray | null = null;
  for (let m = marker.exec(t); m; m = marker.exec(t)) last = m;
  if (last) t = t.slice(last.index + last[0].length);

  // Drop a leading self-correction line the model sometimes opens with.
  t = t.replace(/^\s*(?:wait[,.]?\s[^\n]*\n|the instructions?\s+(?:specify|say)[^\n]*\n|i\s+(?:must|should|will|'ll)\s[^\n]*\n)+/i, "");

  // Strip markdown the editor doesn't use: ** bold ** and leading # headings.
  t = t.replace(/\*\*(.+?)\*\*/g, "$1");
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, "");

  // Normalize stray bullet markers (*, •) to the editor's "- ", keeping indent.
  t = t.replace(/^([ \t]*)[*•]\s+/gm, "$1- ");

  // Remove any leftover emphasis asterisks.
  t = t.replace(/\*\*/g, "");

  return t.trim();
}

/** Draft section bodies + intro for a proposal using the deal context. */
export async function aiDraftProposal(deal: DealDetail, content: ProposalContent, brief?: string): Promise<DraftResult> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { ok: true, content, usedAi: false, reason: "AI drafting is not configured (no ANTHROPIC_API_KEY)." };
  }

  const theme = brandTheme(deal.brand);
  const client = deal.property || deal.company || deal.name;
  // Scope / deliverables sections are deterministic bullet lists (seeded from the
  // deal's services); leave them out of the rewrite so the AI doesn't turn them
  // into prose. Every other section is drafted as normal.
  const sectionList = content.sections.filter((s) => !isDeliverablesSection(s)).map((s) => ({ id: s.id, title: s.title }));

  const system = `You are a senior proposal writer for ${theme.name}, a premium marketing agency. You write clear, specific, client-facing proposal copy that reads like a real agency wrote it, not like marketing filler.

Rules:
- Write in plain, polished American English. Warm but professional. Specific over grand.
- Never invent facts about the client: no brand history, heritage, founding story, achievements, awards, or claims about their reputation, products, or audience. You do not know these. Write about the engagement and the work we will do, not a tribute to the client.
- No marketing clichés or filler. Do not use phrases like "has long stood for", "heritage", "built on the open water", "bring that story to life", "true to the legacy", "in today's landscape", "elevate your brand", or "take it to the next level". If a sentence could appear in any company's proposal, rewrite it or cut it.
- Do NOT use em dashes. Do NOT use emojis. Use commas, periods, or parentheses instead.
- Never invent prices, dates, deliverable counts, or guarantees. Speak to scope and value, not numbers.
- Keep each section to 2 to 4 tight sentences. No headings and no bullet lists inside a section body (scope deliverables are handled in a separate section).
- Address the client by name once, where natural. Write in the first person plural (we, our team). Frame the work as a partnership.
- Return ONLY valid JSON, no markdown fences, no commentary.`;

  const user = `Draft the proposal narrative for this engagement.

Client: ${client}
Brand delivering the work: ${theme.name}
Deal type: ${deal.dealType || "unspecified"}
Services in scope:
${servicesContext(deal.service)}
${briefContext(brief)}
Rewrite the body of each section below for this client and these services. Keep the same section ids and titles. For the "Proposal Overview" section, write a short, concrete framing of THIS engagement: what this proposal covers and the outcome we are focused on for ${client}. Do not open with a tribute to the client's brand, history, or reputation. Do not write a separate opening paragraph.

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
- PRESERVE EVERYTHING. This is reformatting, NOT summarizing. Every line, deliverable, item, and point in the input must still appear in your output. Never shorten, condense, merge, combine, or drop items. If the input has 40 items, your output has 40 items. A shorter result is WRONG even if it reads better — the rep wrote every line on purpose.
- Never change any number, price, quantity, date, name, email address, URL, or proper noun. Carry them through exactly as written (for example "15 to 20", "30 to 60 seconds", "December 8th 2026", "Ikonic Yachts").
- Fix spelling, capitalization, punctuation, and grammar.
- Format for readability using this plain-text syntax ONLY:
  - A line that starts with "- " is a bullet.
  - Two spaces before "- " makes it an indented sub-point.
  - A short label line directly above bullets becomes a bold heading. Do not add a trailing colon to it.
  - Write a heading as a bare line. NEVER wrap it in ** asterisks **, and never prefix it with "#". The app makes a line that sits directly above bullets bold on its own.
- If the text is a list of deliverables or scope items, render each item as its own "- " bullet. If it is narrative prose, keep it as prose (one or more short paragraphs), not bullets.
- Do NOT use em dashes. Do NOT use emojis. Use commas, periods, or parentheses instead.
- Do not pad, editorialize, or add a heading the writer did not intend.
- Output ONLY the final cleaned section body as plain text, in ONE pass: no markdown fences, no bold/italic/heading markup (no "**", no "#"), no preamble, no commentary, and do not repeat the section title. Do not write a draft and then a "final" or "concise" version — output the full cleaned text once.
- Do not explain or describe your edits, and do not narrate a correction. If you catch your own mistake, fix it silently and output only the final version. Never write a line like "Here is the corrected output".

Example input:
production
one creator onsite at ocean reef club, travel included
interior exterior and aerial coverage

Example output:
Production
- One creator, on-site at Ocean Reef Club, travel included
- Interior, exterior, and aerial coverage`;

  const user = `Section title: ${input.title?.trim() || "(untitled)"}

Clean up this section body and return only the improved text:

${body}`;

  try {
    const anthropic = new Anthropic();
    const resp = await anthropic.messages.create({
      model: MODEL,
      // Generous ceiling: a long scope section cleaned up can run well past the old
      // 1,500-token cap, and a truncated response would silently lose the tail.
      max_tokens: 8000,
      system,
      messages: [{ role: "user", content: user }],
    });
    const text = resp.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    const cleaned = sanitizePolished(stripFences(text));
    if (!cleaned) return { ok: false, reason: "The cleanup came back empty. Leaving your text as is." };

    // Guard against the model SUMMARIZING a long section instead of just tidying
    // it (e.g. collapsing a 40-line deliverables list into 4 bullets). Cleanup
    // must only reformat, never drop content, so if a substantial section comes
    // back with far fewer non-empty lines, reject it and keep the rep's original
    // rather than silently destroying their scope. They can still edit by hand.
    const countLines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean).length;
    const inLines = countLines(body);
    const outLines = countLines(cleaned);
    if (inLines >= 8 && outLines < Math.ceil(inLines * 0.6)) {
      return {
        ok: false,
        reason: `Clean up would have shortened this section from ${inLines} lines to ${outLines} and likely dropped deliverables, so your text is unchanged. Edit it directly, or clean up a few lines at a time.`,
      };
    }
    return { ok: true, text: cleaned };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "AI cleanup failed." };
  }
}

export type TitleResult = { ok: true; title: string } | { ok: false; reason: string };

// Tidy the model's one-line title: first non-empty line, no wrapping quotes or
// "Title:" label, single spaces, a single " | " separator, length-capped.
function sanitizeTitle(s: string): string {
  let t = (s || "").replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  t = t.replace(/^(?:title|name)\s*[:\-]\s*/i, "");
  t = t.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  t = t.replace(/\s*\|\s*/g, " | "); // normalize the separator spacing
  t = t.replace(/[ \t]{2,}/g, " ");
  if (t.length > 120) t = t.slice(0, 120).trim();
  return t;
}

/**
 * Name a proposal in the house convention: "Client | What it is (Mon YYYY)".
 * Draws on the deal and the proposal's own contents so the list stays organized
 * and consistent. Returns one clean line; the caller falls back to the deal name
 * on any failure.
 */
export async function aiProposalTitle(input: {
  client: string;
  dealName?: string;
  dealType?: string;
  brand?: string;
  sections?: string[];
  lineItems?: string[];
  oneTimeTotal?: number;
  recurringTotal?: number;
  brief?: string;
}): Promise<TitleResult> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { ok: false, reason: "AI naming is not configured (no ANTHROPIC_API_KEY)." };
  }

  const recurring = (input.recurringTotal ?? 0) > 0;
  const kindHint = recurring || /retainer|mix/i.test(input.dealType ?? "") ? "recurring/retainer" : "one-time";

  const system = `You name one client proposal for a premium marketing agency so a rep can find it in a list. Output ONE line and nothing else.

Format EXACTLY: Client | What it is (Mon YYYY)
- Client: the client's clean, properly cased name. Do not repeat it and do not abbreviate it away (e.g. "SI Yachts", "MarineMax St. Pete", "Windstar Homes", "Mercer Yacht Management").
- What it is: a short, plain-English descriptor of the engagement, drawn from the deal and the proposal's own contents.
  - A recurring/retainer engagement ends in "Retainer" with its focus, e.g. "Content & Distribution Retainer", "Content & Social Media Retainer".
  - A boat or property listing keeps the specific asset, e.g. "2019 Princess S78 Listing Shoot".
  - Event work names the event, e.g. "Antigua Charter Show Coverage".
- (Mon YYYY): a trailing month and year in parentheses when the work is tied to a period (a retainer start, an event, a dated shoot). OMIT the parentheses entirely for an asset-specific one-off with no clear month.

Rules: use " | " (space pipe space) exactly once, between Client and the descriptor. No em dashes. No emojis. No quotes around the output. Title Case. Keep it under about 70 characters. Do not explain; output only the title line.

Example input: client "MarineMax St. Pete"; deal name "MarineMax | MarineMax St. Pete Content + Distribution Retainer - November 2026"; type recurring/retainer
Example output: MarineMax St. Pete | Content & Distribution Retainer (Nov 2026)

Example input: client "SI Yachts"; deal name "SI Yachts | 2019 Princess S78 Listing Shoot"; type one-time
Example output: SI Yachts | 2019 Princess S78 Listing Shoot

Example input: client "Ikonic Yachts"; deal name "Ikonic Yachts | Antigua Charter Show One Day Coverage - December 2026"; type one-time
Example output: Ikonic Yachts | Antigua Charter Show Coverage (Dec 2026)`;

  const user = `Name this proposal.

Client: ${input.client || "(unknown)"}
Deal name on the board: ${input.dealName || "(none)"}
Deal type: ${input.dealType || "unspecified"} (${kindHint})
Brand delivering the work: ${input.brand || "(unspecified)"}
Section headings: ${(input.sections ?? []).filter(Boolean).join("; ") || "(none)"}
Line items / options offered: ${(input.lineItems ?? []).filter(Boolean).join("; ") || "(none)"}
What the rep said about this job: ${(input.brief ?? "").trim() || "(nothing)"}

Return only the one-line title.`;

  try {
    const anthropic = new Anthropic();
    const resp = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 120,
      system,
      messages: [{ role: "user", content: user }],
    });
    const text = resp.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const title = sanitizeTitle(stripFences(text));
    if (!title) return { ok: false, reason: "The name came back empty." };
    return { ok: true, title };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "AI naming failed." };
  }
}
