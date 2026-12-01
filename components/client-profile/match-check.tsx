// A quiet "we couldn't line this client up" strip. It renders only when a
// tile on this page is backed by an outside system (a Monday board) that the
// Hub matches to the client by NAME, and that match failed or is doubtful —
// so an empty or wrong tile is never silent. No issues → nothing renders.

import { AlertTriangle } from "lucide-react";

export type MatchIssue = {
  system: string; // "Monday All Projects", "Monday client board", ...
  detail: string; // what went wrong, in plain words
  href?: string; // optional: where to go fix it
  hrefLabel?: string;
};

export function MatchCheck({ issues }: { issues: MatchIssue[] }) {
  if (!issues.length) return null;
  return (
    <div className="mb-4 rounded-xl border border-amber-300/60 bg-amber-50/70 px-3.5 py-3 dark:border-amber-500/30 dark:bg-amber-500/10">
      <div className="flex items-center gap-2 text-[12px] font-semibold text-amber-900 dark:text-amber-200">
        <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
        Some tiles may be incomplete — a name didn’t line up
      </div>
      <ul className="mt-1.5 flex flex-col gap-1.5">
        {issues.map((it, i) => (
          <li key={i} className="text-[12px] leading-relaxed text-amber-900/90 dark:text-amber-100/85">
            <span className="font-medium">{it.system}:</span> {it.detail}
            {it.href ? (
              <>
                {" "}
                <a
                  href={it.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-50"
                >
                  {it.hrefLabel ?? "Open"}
                </a>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
