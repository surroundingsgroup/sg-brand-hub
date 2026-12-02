"use client";

// "Ask Surroundings" — the company-wide assistant bar at the top of the My
// Surroundings home. Posts to /api/my/assistant, which answers across sales,
// clients & contracts, the team, and time off. Leadership only (the page gates).

import { useState } from "react";
import { Sparkles, ArrowUp, Loader2 } from "lucide-react";

const SUGGESTIONS = ["How's the pipeline pacing?", "Which contracts renew soon?", "Who's out this week?", "What accounts are at risk?"];

export function CompanyAskBar() {
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || loading) return;
    setLoading(true);
    setErr(null);
    setAnswer(null);
    setAsked(text);
    try {
      const res = await fetch("/api/my/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const body = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't get an answer.");
      setAnswer(body.answer ?? "");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mb-6 rounded-2xl border border-border bg-panel p-3.5 shadow-panel md:mb-8">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
        className="flex items-center gap-2.5"
      >
        <Sparkles className="ml-0.5 h-5 w-5 flex-none text-accent-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask Surroundings anything…"
          className="min-w-0 flex-1 bg-transparent text-[14.5px] text-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          disabled={loading || !q.trim()}
          className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:opacity-40"
          aria-label="Ask"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </form>

      {!asked && !loading ? (
        <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [scrollbar-width:none] [&>*]:flex-none md:flex-wrap md:overflow-visible md:pb-0">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setQ(s);
                ask(s);
              }}
              className="rounded-full border border-border bg-secondary/50 px-3 py-1 text-[11.5px] text-muted-foreground transition-colors hover:text-foreground"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}

      {asked ? (
        <div className="mt-3 border-t border-border pt-3">
          <div className="mb-1.5 text-[12px] font-medium text-muted-foreground">{asked}</div>
          {loading ? (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking…
            </div>
          ) : err ? (
            <div className="text-[13px] text-rose-600 dark:text-rose-400">{err}</div>
          ) : (
            <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground">{answer}</div>
          )}
          {!loading ? (
            <button
              type="button"
              onClick={() => {
                setAsked(null);
                setAnswer(null);
                setErr(null);
                setQ("");
              }}
              className="mt-2 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
            >
              Ask something else
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
