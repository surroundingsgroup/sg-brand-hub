"use client";

// The My shoots list with a search box. The creator's shoots can run to dozens,
// so this filters by client or project name and the server hands them in
// newest-first order.

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Clock, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { CreatorShoot } from "@/lib/creator/shoots";

export type UploadStatus = "not_started" | "uploading" | "uploaded";

function StatusBadge({ status }: { status: UploadStatus }) {
  if (status === "uploaded") return <Badge variant="success">Uploaded</Badge>;
  if (status === "uploading") return <Badge variant="warning">Uploading</Badge>;
  return <Badge variant="muted">Not started</Badge>;
}

function shootLabel(shoot: CreatorShoot): string {
  if (!shoot.shootDate) return "No shoot date";
  const d = new Date(shoot.shootDateIso ?? shoot.shootDate);
  if (isNaN(d.getTime())) return shoot.shootDate;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
}

export function ShootsList({ shoots, statuses }: { shoots: CreatorShoot[]; statuses: Record<string, UploadStatus> }) {
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return shoots;
    return shoots.filter((s) => `${s.clientName ?? ""} ${s.projectName}`.toLowerCase().includes(t));
  }, [q, shoots]);

  return (
    <div>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by client or project"
          className="w-full rounded-lg border border-border bg-panel py-2.5 pl-9 pr-3 text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">No shoots match {q.trim() ? `"${q.trim()}"` : "that"}.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.map((shoot) => {
            const status = statuses[shoot.projectId] ?? "not_started";
            return (
              <li key={shoot.projectId}>
                <Link
                  href={`/my/creator/${shoot.projectId}`}
                  className="group flex items-center gap-4 rounded-xl bg-panel p-4 shadow-panel transition-colors hover:bg-secondary/40 md:p-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[15px] font-semibold text-foreground">{shoot.clientName ?? "Client"}</span>
                      <span className="text-foreground/30">/</span>
                      <span className="truncate text-[15px] text-foreground">{shoot.projectName}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        {shootLabel(shoot)}
                      </span>
                      {shoot.tasks.slice(0, 3).map((t) => (
                        <span key={t.id}>{t.type ?? t.name}</span>
                      ))}
                    </div>
                  </div>
                  <StatusBadge status={status} />
                  <ChevronRight className="h-5 w-5 flex-shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
