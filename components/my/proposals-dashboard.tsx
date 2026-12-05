"use client";

// The proposals dashboard list with live search and brand / status filters.
// The page server-fetches the proposals; this component owns the filter state
// and renders the filtered rows. Status chips follow the real lifecycle
// (Draft -> Sent -> Viewed -> Accepted / Declined) rather than a vague "closed".

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, Eye, FileText, X } from "lucide-react";
import { StatusBadge, PROPOSAL_STATUS_STYLE } from "@/components/my/proposal-blocks";
import { money } from "@/lib/proposals/totals";
import { PROPOSAL_STATUSES, type ProposalListItem, type ProposalStatus } from "@/lib/proposals/types";
import { cn } from "@/lib/utils";

function timeAgo(iso: string): string {
  const d = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (d < 1) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type BrandFilter = string | "all";
type StatusFilter = ProposalStatus | "all";

export function ProposalsDashboard({ proposals }: { proposals: ProposalListItem[] }) {
  const [query, setQuery] = useState("");
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");

  // Distinct brands actually present, in stable alphabetical order.
  const brands = useMemo(
    () => Array.from(new Set(proposals.map((p) => (p.brand ?? "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [proposals],
  );

  // Count per status within the current brand + search scope, so the chips
  // reflect what you'd actually see (status itself excluded from its own count).
  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return proposals.filter((p) => {
      if (brand !== "all" && (p.brand ?? "").trim() !== brand) return false;
      if (!q) return true;
      return (p.title ?? "").toLowerCase().includes(q) || (p.client_name ?? "").toLowerCase().includes(q);
    });
  }, [proposals, brand, query]);

  const statusCounts = useMemo(() => {
    const m = new Map<ProposalStatus, number>();
    for (const p of scoped) m.set(p.status, (m.get(p.status) ?? 0) + 1);
    return m;
  }, [scoped]);

  const filtered = useMemo(
    () => (status === "all" ? scoped : scoped.filter((p) => p.status === status)),
    [scoped, status],
  );

  const hasFilters = query.trim() !== "" || brand !== "all" || status !== "all";

  return (
    <div>
      {/* Search */}
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search proposals by client or title"
          className="w-full rounded-lg border border-border bg-panel py-2.5 pl-9 pr-9 text-[14px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/45"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* Brand filter (only when more than one brand is present) */}
      {brands.length > 1 ? (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <Chip active={brand === "all"} onClick={() => setBrand("all")}>All brands</Chip>
          {brands.map((b) => (
            <Chip key={b} active={brand === b} onClick={() => setBrand(b)}>{b}</Chip>
          ))}
        </div>
      ) : null}

      {/* Status filter */}
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <Chip active={status === "all"} onClick={() => setStatus("all")}>
          All <span className="ml-1 text-muted-foreground">{scoped.length}</span>
        </Chip>
        {PROPOSAL_STATUSES.map((s) => {
          const n = statusCounts.get(s) ?? 0;
          return (
            <Chip key={s} active={status === s} onClick={() => setStatus(s)} disabled={n === 0 && status !== s}>
              {PROPOSAL_STATUS_STYLE[s].label} <span className="ml-1 text-muted-foreground">{n}</span>
            </Chip>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-border bg-panel p-8 text-center">
          <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-[14px] font-medium text-foreground">No proposals match these filters</p>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => { setQuery(""); setBrand("all"); setStatus("all"); }}
              className="mt-3 text-[13px] text-foreground underline underline-offset-4"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-panel">
          {filtered.map((p, i) => (
            <Link
              key={p.id}
              href={`/my/proposals/${p.id}`}
              className={cn("flex items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/50", i > 0 && "border-t border-border")}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-medium text-foreground">{p.title}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground">
                  {p.brand ? <span>{p.brand}</span> : null}
                  <span className="inline-flex items-center gap-1"><Eye className="h-3 w-3" /> {p.view_count}</span>
                  <span>Updated {timeAgo(p.updated_at)}</span>
                </div>
              </div>
              <div className="flex flex-none flex-col items-end gap-1">
                <StatusBadge status={p.status} />
                <span className="text-[13px] font-semibold text-foreground">
                  {p.recurring_total > 0 ? (
                    <>
                      {money(p.recurring_total, p.currency)}<span className="text-[11px] font-normal text-muted-foreground">/mo</span>
                    </>
                  ) : (
                    money(p.total, p.currency)
                  )}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Chip({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center rounded-full border px-3 py-1 text-[12px] font-medium transition-colors",
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-panel text-foreground hover:bg-secondary",
        disabled && !active && "cursor-default opacity-40 hover:bg-panel",
      )}
    >
      {children}
    </button>
  );
}
