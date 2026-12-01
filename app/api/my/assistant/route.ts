// /api/my/assistant: the company-wide "Ask Surroundings" assistant. Leadership
// only (sees everything). The model answers by calling read-only tools for each
// domain — sales, clients & contracts, the team, time off — so it pulls only
// what a question needs. Read-only: it never writes anything.

import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { ASSISTANT_TOOLS, runAssistantTool } from "@/lib/my/assistant-tools";

export const runtime = "nodejs";
export const maxDuration = 90;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return NextResponse.json({ error: "Your session expired — refresh and sign in again." }, { status: 401 });

  const viewer = await getViewer(supabase);
  if (!viewer.everyone) return NextResponse.json({ error: "The company assistant is leadership-only for now." }, { status: 403 });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "The assistant isn't configured yet." }, { status: 503 });

  let question = "";
  try {
    const body = (await request.json()) as { question?: unknown };
    question = String(body.question ?? "").trim().slice(0, 600);
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (!question) return NextResponse.json({ error: "Ask a question first." }, { status: 400 });

  const client = new Anthropic({ apiKey: key });
  const system =
    `You are Surroundings' internal company assistant, helping leadership (${viewer.name ?? "the team"}). ` +
    `Answer questions about any part of the business — sales & deals, clients & contracts, the team, and time off — by calling the tools to get live data. Call more than one tool when a question spans areas. Never invent numbers, names, or dates; if the tools don't cover something, say so briefly. ` +
    `Be direct and concise: a short answer, or a short list (up to ~6 lines, each starting with "- "). Use $k/$M for money and name specifics. Today is ${new Date().toISOString().slice(0, 10)}. ` +
    `Plain text only — never use markdown, asterisks, or headers. No preamble, no sign-off.`;

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];

  try {
    for (let step = 0; step < 6; step++) {
      const resp = await client.messages.create({
        model: "claude-sonnet-5-5",
        max_tokens: 900,
        system,
        tools: ASSISTANT_TOOLS as Anthropic.Tool[],
        messages,
      });

      if (resp.stop_reason === "tool_use") {
        messages.push({ role: "assistant", content: resp.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const block of resp.content) {
          if (block.type === "tool_use") {
            const out = await runAssistantTool(block.name, (block.input ?? {}) as Record<string, unknown>, supabase);
            results.push({ type: "tool_result", tool_use_id: block.id, content: out });
          }
        }
        messages.push({ role: "user", content: results });
        continue;
      }

      const answer = resp.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("")
        .trim();
      return NextResponse.json({ answer: answer || "I couldn't find an answer." });
    }
    return NextResponse.json({ answer: "That took too many steps — try narrowing the question." });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : "The assistant had a problem — try again." }, { status: 502 });
  }
}
