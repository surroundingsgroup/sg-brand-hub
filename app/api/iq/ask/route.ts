// POST /api/iq/ask — Surroundings IQ's AI. Streams newline-delimited JSON:
//   {"t":"status","v":"Pulling the client file"}   a tool is running
//   {"t":"text","v":"…"}                            answer text as it's written
//   {"t":"done"} | {"t":"error","v":"…"}
// The model answers by calling read-only tools (lib/iq/tools.ts), each already
// filtered to what the person asking may see. It never writes anything.

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { getIqScope } from "@/lib/iq/scope";
import { runIqTool, toolsFor, TOOL_STATUS } from "@/lib/iq/tools";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

const MODEL = "claude-sonnet-5-5";
const MAX_STEPS = 8;

type Turn = { q: string; a: string };

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return NextResponse.json({ error: "Your session expired. Refresh and sign in again." }, { status: 401 });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "Surroundings IQ isn't configured yet." }, { status: 503 });

  let question = "";
  let history: Turn[] = [];
  try {
    const body = (await request.json()) as { question?: unknown; history?: unknown };
    question = String(body.question ?? "").trim().slice(0, 800);
    if (Array.isArray(body.history)) {
      history = (body.history as Array<Partial<Turn>>)
        .filter((h) => typeof h?.q === "string" && typeof h?.a === "string")
        .slice(-3)
        .map((h) => ({ q: String(h.q).slice(0, 800), a: String(h.a).slice(0, 4000) }));
    }
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (!question) return NextResponse.json({ error: "Ask something first." }, { status: 400 });

  const scope = await getIqScope(supabase);
  const tools = toolsFor(scope).map(({ name, description, input_schema }) => ({ name, description, input_schema, eager_input_streaming: true }));
  const today = new Date().toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const role = scope.leadership ? "leadership (sees everything)" : scope.sales ? "the sales team" : "the team";

  const system = [
    `You are Surroundings IQ, the brain of Surroundings, the internal hub of Surroundings Group (a premium creative agency in Tampa: photo, video and social for luxury marine, real estate, aviation, hospitality and more).`,
    `You're helping ${scope.name ?? "a teammate"}, who is on ${role}.`,
    `Answer from live data: call the tools, several when a question spans areas. Never invent names, numbers, dates or links. If the tools don't cover something, say so in one line.`,
    `When asked to pull together, list, compare or curate, return a tight list with the specifics that matter (dates, owners, status, amounts).`,
    `Links: when you mention a client, deal, prospect, contact or person that a tool gave a link for, write it as [Name](link) with exactly that link (paths like /client/…, iq:deal/…, /my/team?q=…). Brief, Dropbox and Monday URLs from tools may be linked the same way. Never make up a link.`,
    `Format: plain text. Lead with the answer. Short lines; list items start with "- ". No headers, bold, tables or emoji. No preamble, no sign-off, no "let me check".`,
    `You only see what this person is allowed to see. If something is hidden from them, say it isn't available to them rather than guessing.`,
    `Today is ${today}; times are Eastern.`,
  ].join("\n");

  const messages: Anthropic.MessageParam[] = [];
  for (const h of history) {
    messages.push({ role: "user", content: h.q });
    messages.push({ role: "assistant", content: h.a || "(no answer)" });
  }
  messages.push({ role: "user", content: question });

  const client = new Anthropic({ apiKey: key });
  const encoder = new TextEncoder();

  const body = new ReadableStream({
    async start(controller) {
      const send = (o: Record<string, string>) => controller.enqueue(encoder.encode(JSON.stringify(o) + "\n"));
      try {
        for (let step = 0; step < MAX_STEPS; step++) {
          const s = client.messages.stream({
            model: MODEL,
            max_tokens: 2500,
            system,
            tools: tools as Anthropic.Tool[],
            messages,
            thinking: { type: "adaptive" },
            output_config: { effort: "low" },
          });
          s.on("text", (delta) => send({ t: "text", v: delta }));
          const msg = await s.finalMessage();

          if (msg.stop_reason === "tool_use") {
            const uses = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
            send({ t: "status", v: [...new Set(uses.map((u) => TOOL_STATUS[u.name] ?? "Working"))].join(" · ") });
            messages.push({ role: "assistant", content: msg.content });
            const results = await Promise.all(
              uses.map(async (u) => ({
                type: "tool_result" as const,
                tool_use_id: u.id,
                content: await runIqTool(u.name, (u.input && typeof u.input === "object" ? u.input : {}) as Record<string, unknown>, { supabase, scope }),
              })),
            );
            messages.push({ role: "user", content: results });
            continue;
          }
          send({ t: "done" });
          controller.close();
          return;
        }
        send({ t: "text", v: "\nThat took too many steps. Try a narrower question." });
        send({ t: "done" });
      } catch (e) {
        send({ t: "error", v: e instanceof Error ? e.message.slice(0, 200) : "Surroundings IQ had a problem. Try again." });
      }
      controller.close();
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
