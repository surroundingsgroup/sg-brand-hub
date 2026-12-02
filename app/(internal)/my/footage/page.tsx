// Find footage: one search box over the project index (Dropbox working copy +
// the NAS archive). Type what you remember about a shoot and get the matching
// projects, where they live, and a link to open them. Every signed-in team
// member can use it.

import Link from "next/link";
import { ArrowLeft, FolderSearch, Search } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { PageContainer } from "@/components/shell/page-container";
import { searchFootage, closestClients } from "@/lib/footage/search";
import { FootageResults } from "./_components/footage-results";
import { RefreshButton } from "./_components/refresh-button";

export const dynamic = "force-dynamic";

const EXAMPLES = ["World Cat 2025 DM", "Custom Line Saetta 120", "Sanlorenzo Captain Francisco"];

export default async function FootagePage({ searchParams }: { searchParams: { q?: string } }) {
  const q = (searchParams.q ?? "").trim();
  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);

  const results = q ? await searchFootage(q, 10) : [];
  const suggestions = q && results.length === 0 ? await closestClients(q) : [];

  return (
    <PageContainer>
      <Link href="/my" className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" />
        My Surroundings
      </Link>

      <header className="mb-6 flex flex-col items-start justify-between gap-4 border-b border-border/70 pb-6 md:flex-row md:items-end">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            <FolderSearch className="h-3.5 w-3.5" />
            Find footage
          </div>
          <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-foreground">Find footage</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Search by what you remember about a shoot. Finds the project across Dropbox and the NAS archive, and makes a share link in one click.
          </p>
        </div>
        {viewer.everyone ? <RefreshButton /> : null}
      </header>

      <form action="/my/footage" method="get" className="mb-8">
        <div className="flex items-center gap-2 rounded-2xl border border-border/70 bg-panel px-4 py-2.5 focus-within:border-foreground/30">
          <Search className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
          <input
            name="q"
            defaultValue={q}
            autoFocus
            placeholder="e.g. World Cat 2025 dealer meeting, Saetta 120, Captain Francisco"
            className="w-full bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground/70"
          />
          <button type="submit" className="flex-shrink-0 rounded-xl bg-foreground px-4 py-1.5 text-[13px] font-semibold text-background transition-opacity hover:opacity-90">
            Search
          </button>
        </div>
      </form>

      {!q ? (
        <EmptyState />
      ) : results.length === 0 ? (
        <NoResults query={q} suggestions={suggestions} />
      ) : (
        <>
          <p className="mb-3 text-[12.5px] text-muted-foreground">
            {results.length} {results.length === 1 ? "project" : "projects"} for &ldquo;{q}&rdquo;
          </p>
          <FootageResults results={results} />
        </>
      )}
    </PageContainer>
  );
}

function EmptyState() {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-panel/50 p-10 text-center">
      <p className="text-sm font-medium text-foreground">Search the archive</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
        Type a client, a boat, a project, or a person you remember from the shoot. Try one of these:
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {EXAMPLES.map((ex) => (
          <Link
            key={ex}
            href={`/my/footage?q=${encodeURIComponent(ex)}`}
            className="rounded-full border border-border/70 bg-panel px-3 py-1.5 text-[12.5px] font-medium text-foreground transition-colors hover:border-foreground/30"
          >
            {ex}
          </Link>
        ))}
      </div>
    </div>
  );
}

function NoResults({ query, suggestions }: { query: string; suggestions: string[] }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-panel/50 p-10 text-center">
      <p className="text-sm font-medium text-foreground">No projects matched &ldquo;{query}&rdquo;</p>
      {suggestions.length ? (
        <>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">Closest clients in the archive:</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {suggestions.map((s) => (
              <Link
                key={s}
                href={`/my/footage?q=${encodeURIComponent(s)}`}
                className="rounded-full border border-border/70 bg-panel px-3 py-1.5 text-[12.5px] font-medium text-foreground transition-colors hover:border-foreground/30"
              >
                {s}
              </Link>
            ))}
          </div>
        </>
      ) : (
        <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
          The index may still be building. If this keeps happening, ask Billy to run a refresh.
        </p>
      )}
    </div>
  );
}
