"use client";
// The new app shell for desktop: a fixed charcoal icon rail at the left edge.
// Replaces the top-nav tabs on md+ screens. Phones are untouched — they keep
// the bottom tab bar (this whole component is hidden below md).
//
// Carries the real IA: My Surroundings, Clients, Account health, Team, plus
// Search, the amber Create (+), theme, and the account menu. Each is wired to
// the same destinations/actions as the classic nav and the mobile shell.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  Briefcase,
  Activity,
  HeartHandshake,
  Users,
  CalendarDays,
  ListChecks,
  MessagesSquare,
  Search as SearchIcon,
  Plus,
  LogOut,
  UserRound,
  FilePlus2,
  Handshake,
  MoreHorizontal,
  Columns2,
  Sun,
  Moon,
  X,
  ChevronRight,
  Bell,
} from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { InboxCountBadge } from "@/components/shell/inbox-bell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listClientIndex, type ClientIndexRow } from "@/app/(internal)/shell-actions";
import { toggleShellMode } from "@/app/(internal)/shell-mode-actions";
import { ENGAGEMENT_LABELS, type EngagementType } from "@/types/brand";


// ── Theme (same contract as the top-nav toggle: a class + localStorage) ──────
const THEME_KEY = "sg-theme";
function useDark(): [boolean, () => void] {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const flip = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next ? "#0f0f0e" : "#ffffff");
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      /* private window */
    }
    setDark(next);
  };
  return [dark, flip];
}

// ── A rail icon button, with a hover tooltip that slides out to the right ────
function RailItem({
  label,
  active,
  href,
  onClick,
  tone = "default",
  children,
}: {
  label: string;
  active?: boolean;
  href?: string;
  onClick?: () => void;
  tone?: "default" | "create";
  children: React.ReactNode;
}) {
  const cls = cn(
    "sgrail-item group relative grid h-11 w-11 place-items-center rounded-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
    active && "is-active",
    tone === "create" && "sgrail-create"
  );
  const inner = (
    <>
      {children}
      {active ? (
        <span className="sgrail-ind absolute -left-[14px] top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full" aria-hidden />
      ) : null}
      <span className="sgrail-tip pointer-events-none absolute left-[56px] top-1/2 z-50 -translate-y-1/2 translate-x-[-4px] whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium opacity-0 shadow-xl transition-all group-hover:translate-x-0 group-hover:opacity-100">
        {label}
      </span>
    </>
  );
  if (href) {
    return (
      <Link href={href} aria-label={label} className={cls}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" aria-label={label} onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

// ── Desktop client search (centered dialog) ──────────────────────────────────
function RailSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<ClientIndexRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ("");
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    if (rows === null) {
      listClientIndex()
        .then(setRows)
        .catch(() => setFailed(true));
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const results = useMemo(() => {
    const all = rows ?? [];
    const needle = q.trim().toLowerCase();
    if (!needle) return all.slice(0, 40);
    return all.filter((r) => r.name.toLowerCase().includes(needle) || (r.am ?? "").toLowerCase().includes(needle)).slice(0, 40);
  }, [rows, q]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] hidden md:block" role="dialog" aria-modal="true" aria-label="Find a client">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40 animate-in fade-in duration-150" />
      <div className="absolute left-1/2 top-[12vh] w-[min(560px,92vw)] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-panel shadow-2xl animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center gap-2 border-b border-border px-4">
          <SearchIcon className="h-4 w-4 flex-none text-muted-foreground" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a client or account manager…"
            className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
          />
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-muted-foreground hover:bg-secondary">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {failed ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">Couldn&rsquo;t load clients. Close and try again.</p>
          ) : rows === null ? (
            <div className="space-y-1 p-2" aria-label="Loading">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-secondary" />
              ))}
            </div>
          ) : results.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">No clients match &ldquo;{q}&rdquo;.</p>
          ) : (
            results.map((r) => (
              <Link
                key={r.id}
                href={`/client/${r.id}`}
                onClick={onClose}
                className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-secondary"
              >
                <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-secondary text-[11px] font-semibold text-secondary-foreground">
                  {initials(r.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[r.engagement ? ENGAGEMENT_LABELS[r.engagement as EngagementType] ?? r.engagement : null, r.am ? `AM ${r.am}` : "No AM"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 flex-none text-muted-foreground/60" />
              </Link>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function LeftRail({ email, admin = false }: { email: string; admin?: boolean }) {
  const pathname = usePathname();
  const [search, setSearch] = useState(false);
  const [dark, flipTheme] = useDark();
  const name = email.split("@")[0] || "?";

  const onClientHub = ["/dashboard", "/client", "/brand", "/import"].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const onAccounts = pathname === "/accounts" || pathname.startsWith("/accounts/");
  const onTeam = pathname.startsWith("/my/team");
  const onRetention = pathname.startsWith("/my/retention");
  const onInbox = pathname === "/my/inbox";
  const onMy = (pathname === "/my" || pathname.startsWith("/my/")) && !onTeam && !onRetention && !onInbox;

  return (
    <>
      <aside
        aria-label="Primary"
        className="sgrail fixed inset-y-0 left-0 z-40 hidden w-[72px] flex-col items-center gap-1.5 border-r py-3.5 md:flex"
        style={{ paddingLeft: "env(safe-area-inset-left, 0px)" }}
      >
        <Link href="/my" aria-label="Surroundings home" className="sgrail-brand mb-2.5 grid h-10 w-10 place-items-center rounded-xl text-[18px] font-extrabold tracking-tight shadow-lg">
          S
        </Link>

        <div className="flex flex-col items-center gap-1">
          <RailItem label="My Surroundings" href="/my" active={onMy}>
            <Home className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>
          <RailItem label="Inbox" href="/my/inbox" active={onInbox}>
            <Bell className="h-[21px] w-[21px]" strokeWidth={2} />
            <InboxCountBadge className="right-0.5 top-0.5" />
          </RailItem>
          <RailItem label="My day" href="/my#myday">
            <CalendarDays className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>
          <RailItem label="To-dos" href="/my#todos">
            <ListChecks className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>
          <RailItem label="Chat" href="/my#chat">
            <MessagesSquare className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>
          <RailItem label="Clients" href="/dashboard" active={onClientHub}>
            <Briefcase className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>
          <RailItem label="Retention" href="/my/retention" active={onRetention}>
            <HeartHandshake className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>
          {admin ? (
            <RailItem label="Account health" href="/accounts" active={onAccounts}>
              <Activity className="h-[21px] w-[21px]" strokeWidth={2} />
            </RailItem>
          ) : null}
          <RailItem label="Team directory" href="/my/team" active={onTeam}>
            <Users className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>
        </div>

        <div className="my-2 h-px w-7 bg-border" aria-hidden />

        <div className="flex flex-col items-center gap-1">
          <RailItem label="Search clients" onClick={() => setSearch(true)}>
            <SearchIcon className="h-[21px] w-[21px]" strokeWidth={2} />
          </RailItem>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Create" className="sgrail-create group relative grid h-11 w-11 place-items-center rounded-[13px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <Plus className="h-[21px] w-[21px]" strokeWidth={2.4} />
                <span className="sgrail-tip pointer-events-none absolute left-[56px] top-1/2 z-50 -translate-y-1/2 translate-x-[-4px] whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium opacity-0 shadow-xl transition-all group-hover:translate-x-0 group-hover:opacity-100">
                  Create
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="start" className="w-64">
              <DropdownMenuItem asChild>
                <Link href="/my/request" className="cursor-pointer">
                  <FilePlus2 className="h-4 w-4" />
                  <span className="flex-1">New project request</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/my/deal" className="cursor-pointer">
                  <Handshake className="h-4 w-4" />
                  <span className="flex-1">New deal</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/my#forms" className="cursor-pointer">
                  <MoreHorizontal className="h-4 w-4" />
                  <span className="flex-1">More</span>
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex-1" aria-hidden />

        <div className="flex flex-col items-center gap-1.5">
          <RailItem label={dark ? "Light theme" : "Dark theme"} onClick={flipTheme}>
            {dark ? <Sun className="h-[20px] w-[20px]" strokeWidth={2} /> : <Moon className="h-[20px] w-[20px]" strokeWidth={2} />}
          </RailItem>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Account menu" className="sgrail-avatar grid h-9 w-9 place-items-center rounded-full border text-[11px] font-bold">
                {initials(name)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" className="w-60">
              <div className="px-2 py-2">
                <div className="text-sm font-medium capitalize">{name}</div>
                <div className="truncate text-xs text-muted-foreground">{email}</div>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/my/profile"><UserRound className="h-4 w-4" /> Your profile</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/my/team"><Users className="h-4 w-4" /> Team directory</Link>
              </DropdownMenuItem>
              {admin ? (
                <DropdownMenuItem asChild>
                  <Link href="/accounts"><Activity className="h-4 w-4" /> Account health</Link>
                </DropdownMenuItem>
              ) : null}
              {admin ? (
                <>
                  <DropdownMenuSeparator />
                  <form action={toggleShellMode}>
                    <DropdownMenuItem asChild>
                      <button type="submit" className="w-full justify-start">
                        <Columns2 className="h-4 w-4" /> Back to classic layout
                      </button>
                    </DropdownMenuItem>
                  </form>
                </>
              ) : null}
              <DropdownMenuSeparator />
              <form action="/auth/signout" method="post">
                <DropdownMenuItem asChild>
                  <button type="submit" className="w-full justify-start">
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </DropdownMenuItem>
              </form>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      <RailSearch open={search} onClose={() => setSearch(false)} />
    </>
  );
}
