"use client";
// The new app shell for desktop: a fixed charcoal icon rail at the left edge.
// Replaces the top-nav tabs on md+ screens. Phones are untouched — they keep
// the bottom tab bar (this whole component is hidden below md).
//
// Carries the real IA: My Surroundings, Clients, Account health, Team, plus
// Surroundings IQ (search + ask), the amber Create (+), theme, and the account menu. Each is wired to
// the same destinations/actions as the classic nav and the mobile shell.

import { useEffect, useState } from "react";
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
  Sparkles,
  Plus,
  LogOut,
  UserRound,
  FilePlus2,
  Handshake,
  MoreHorizontal,
  Columns2,
  Sun,
  Moon,
  Bell,
} from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { InboxCountBadge } from "@/components/shell/inbox-bell";
import { openIq } from "@/components/iq/surroundings-iq";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toggleShellMode } from "@/app/(internal)/shell-mode-actions";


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

export function LeftRail({ email, admin = false }: { email: string; admin?: boolean }) {
  const pathname = usePathname();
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
          <RailItem label="Surroundings IQ  ⌘K" onClick={() => openIq()}>
            <Sparkles className="h-[21px] w-[21px]" strokeWidth={2} />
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

    </>
  );
}
