// Agreement tile — the client's proposal(s) on file, linking straight to the
// signed agreement (the client-facing share page). Gives an AM a one-click way
// to pull up what was sold and signed when they open the client, instead of
// hunting for the contract. Newest first; the executed/signed one is flagged.

import { FileSignature, ArrowUpRight } from "lucide-react";
import { Tile, TileEmpty } from "./tile";
import { cn } from "@/lib/utils";
import type { ProposalAgreement } from "@/lib/proposals/types";

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `$${Math.round(amount).toLocaleString()}`;
  }
}

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Status chip + the date that matters for that state.
function statusFor(a: ProposalAgreement): { label: string; cls: string; date: string | null; dateLabel: string } {
  if (a.countersignedAt) return { label: "Executed", cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/20", date: shortDate(a.countersignedAt), dateLabel: "Signed" };
  if (a.status === "accepted") return { label: "Client signed", cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/20", date: shortDate(a.acceptedAt), dateLabel: "Accepted" };
  if (a.status === "declined") return { label: "Declined", cls: "bg-rose-50 text-rose-700 ring-rose-600/20", date: shortDate(a.updatedAt), dateLabel: "Declined" };
  if (a.status === "viewed" || a.status === "sent") return { label: a.status === "viewed" ? "Viewed" : "Sent", cls: "bg-amber-50 text-amber-700 ring-amber-600/20", date: shortDate(a.sentAt), dateLabel: "Sent" };
  return { label: "Draft", cls: "bg-secondary text-muted-foreground ring-border", date: shortDate(a.updatedAt), dateLabel: "Updated" };
}

function amountFor(a: ProposalAgreement): string | null {
  if (a.recurringTotal > 0) return `${money(a.recurringTotal, a.currency)}/mo`;
  if (a.total > 0) return money(a.total, a.currency);
  return null;
}

export function AgreementTile({ agreements }: { agreements: ProposalAgreement[] }) {
  const signed = agreements.filter((a) => a.countersignedAt || a.status === "accepted").length;
  const sublabel =
    agreements.length === 0
      ? undefined
      : signed > 0
        ? `${signed} signed`
        : `${agreements.length} on file`;

  return (
    <Tile id="agreement" label="Agreement" icon={<FileSignature />} sublabel={sublabel} spans={2}>
      {agreements.length === 0 ? (
        <TileEmpty>No proposal on file yet — create one from the deal.</TileEmpty>
      ) : (
        <ul className="flex flex-col gap-2">
          {agreements.map((a) => {
            const s = statusFor(a);
            const amount = amountFor(a);
            return (
              <li key={a.id}>
                <a
                  href={`/share/proposal/${a.shareToken}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group/row flex items-center gap-3 rounded-lg border border-border/60 bg-panel px-3 py-2.5 transition-colors hover:border-foreground/25 hover:bg-secondary/40"
                >
                  <span
                    className={cn(
                      "inline-flex flex-shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide ring-1 ring-inset",
                      s.cls
                    )}
                  >
                    {s.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-foreground">{a.title}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      {amount ? <span>{amount}</span> : null}
                      {amount && s.date ? <span className="text-border">·</span> : null}
                      {s.date ? <span>{s.dateLabel} {s.date}</span> : null}
                    </div>
                  </div>
                  <span className="inline-flex flex-shrink-0 items-center gap-1 text-[11px] text-muted-foreground transition-colors group-hover/row:text-foreground">
                    View
                    <ArrowUpRight className="h-3 w-3" />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}
