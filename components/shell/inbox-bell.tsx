"use client";

// The Inbox bell: links to /my/inbox with an amber count of new Monday
// replies and mentions. Asks /api/my/inbox on load, every two minutes while
// the tab is open, and when the tab comes back into focus; clears the moment
// the Inbox marks things seen.

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { INBOX_SEEN_EVENT } from "@/lib/inbox/events";

const POLL_MS = 2 * 60 * 1000;

function useInboxCount(): number {
  const [n, setN] = useState(0);
  const pathname = usePathname();
  useEffect(() => {
    let alive = true;
    let last = 0;
    const load = () => {
      if (document.visibilityState === "hidden" || Date.now() - last < 15_000) return;
      last = Date.now();
      fetch("/api/my/inbox", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { unread?: number } | null) => {
          if (alive && j && typeof j.unread === "number") setN(j.unread);
        })
        .catch(() => undefined);
    };
    load();
    const id = window.setInterval(load, POLL_MS);
    const clear = () => setN(0);
    window.addEventListener("focus", load);
    window.addEventListener(INBOX_SEEN_EVENT, clear);
    return () => {
      alive = false;
      window.clearInterval(id);
      window.removeEventListener("focus", load);
      window.removeEventListener(INBOX_SEEN_EVENT, clear);
    };
  }, []);
  // Sitting on the Inbox itself, the page shows what's new.
  return pathname === "/my/inbox" ? 0 : n;
}

function Badge({ n, className }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span
      className={cn(
        "absolute flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-[hsl(30_25%_12%)] ring-2 ring-panel",
        className
      )}
    >
      {n > 9 ? "9+" : n}
    </span>
  );
}

/** Desktop top bar (classic layout) and the phone header. */
export function InboxBell({ className }: { className?: string }) {
  const n = useInboxCount();
  const pathname = usePathname();
  const active = pathname === "/my/inbox";
  return (
    <Link
      href="/my/inbox"
      aria-label={n ? `Inbox, ${n} new` : "Inbox"}
      title="Inbox"
      className={cn(
        "relative flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
        active && "bg-secondary text-foreground",
        className
      )}
    >
      <Bell className="h-[17px] w-[17px]" />
      <Badge n={n} className="-right-1 -top-1" />
    </Link>
  );
}

/** Just the count bubble, for a parent that's already positioned (the left rail). */
export function InboxCountBadge({ className }: { className?: string }) {
  const n = useInboxCount();
  return <Badge n={n} className={className} />;
}
