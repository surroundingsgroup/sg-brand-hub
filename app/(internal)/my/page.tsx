// My Surroundings: the personal dashboard. Your day and your to-dos first,
// then what is moving on your accounts, team updates, events and shoutouts.
// Quick actions (new deal, case study, time off, expense…) are compact cards
// at the bottom that open their own form page.

import { Suspense } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  CalendarClock,
  CalendarDays,
  Clapperboard,
  FolderSearch,
  Handshake,
  Heart,
  ListChecks,
  Megaphone,
  Trophy,
  MessagesSquare,
  Pin,
  TrendingUp,
  User as UserIcon,
  Users,
  Video,
  Receipt,
} from "lucide-react";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isAccountManagerRole, isLeadership, isSalesRole } from "@/lib/sales-access";
import { PageContainer } from "@/components/shell/page-container";
import { Tile } from "@/components/client-profile/tile";
import { TodosWidget } from "@/components/my/todos-widget";
import { ShareIntakeCard } from "@/components/my/share-intake-card";
import { RevealOnScroll } from "@/components/shell/reveal-on-scroll";
import { ChatWidget } from "@/components/my/chat-widget";
import { AccountsRunway } from "@/components/my/accounts-runway";
import { loadAccountsRunway } from "@/lib/my/accounts-runway";
import { MobileJumpBar } from "@/components/my/mobile-jump-bar";
import { IqLauncher } from "@/components/iq/iq-launcher";
import { loadSalesPipeline, type SalesPipeline } from "@/lib/monday/sales-pipeline";
import { fetchConversations } from "@/lib/chat/client";
import { fetchMyDay, type DayEvent } from "@/lib/meetings/my-day";
import { fetchMyTasks } from "@/lib/monday/my-tasks";
import { fetchMyL10Todos } from "@/lib/monday/l10";
import { fetchMyPtoApprovals } from "@/lib/monday/pto";
import { findAmByEmail } from "@/lib/monday/teams";
import { findMondayPerson } from "@/lib/monday/deal-intake";
import { fetchShoutouts } from "@/lib/monday/shoutouts";
import { cn } from "@/lib/utils";
import { CompanyPostButtons } from "@/components/my/company-post-dialog";
import { eventWhenLabel, isOver } from "@/lib/team/events";
import { loadCreatorAvailability, todayEt } from "@/lib/creators/availability";
import { CreatorAvailabilityGrid } from "@/components/my/creator-availability";

export const dynamic = "force-dynamic";

const TZ = "America/New_York";

export default async function MyHubPage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;

  // Who this is, as their name appears on client records. Some people sign in
  // with one address and sit on Monday under another, hence the second lookup.
  const me = email ? ((await findAmByEmail(email)) ?? (await findMondayPerson(email).catch(() => null))) : null;

  const [{ data: updates }, shoutoutsFromMonday, { data: recentEvents }, { data: myProfile }] = await Promise.all([
    supabase
      .from("team_updates")
      .select("id, title, kind, pinned, created_at, created_by_name")
      .order("pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(5),
    fetchShoutouts().catch(() => ({ items: [] as Awaited<ReturnType<typeof fetchShoutouts>>["items"] })),
    supabase
      .from("team_events")
      .select("id, title, kind, starts_at, ends_at, location")
      // From a month back, so a multi-day closure already under way still shows.
      .gte("starts_at", new Date(Date.now() - 31 * 86400 * 1000).toISOString())
      .order("starts_at", { ascending: true })
      .limit(40),
    email
      ? supabase.from("team_profiles").select("name, avatar_url, department, title").eq("email", email.toLowerCase()).maybeSingle()
      : Promise.resolve({ data: null as { name: string | null; avatar_url: string | null; department: string | null; title: string | null } | null }),
  ]);
  const recentShoutouts = shoutoutsFromMonday.items.slice(0, 3);
  // Dated items come off Company updates on their own once they are over.
  const upcomingEvents = (recentEvents ?? []).filter((e) => !isOver(e)).slice(0, 4);
  const avatarUrl = myProfile?.avatar_url ?? null;
  const myName = me?.name ?? myProfile?.name?.trim() ?? null;
  const displayName = myName ?? (email ? email.split("@")[0] : "there");

  // Sales CRM entry — the BD/sales team, account managers and leadership.
  const leadership = isLeadership(email);
  const salesRole = isSalesRole(email, myProfile?.department as string | null, myProfile?.title as string | null);
  const accountManager = isAccountManagerRole(myProfile?.department as string | null, myProfile?.title as string | null);
  // Just the headline numbers for the Sales entry card — the full CRM (card,
  // funnel, goals, growth, ask-your-pipeline) now lives on its own page at
  // /my/sales, so My Surroundings stays personal.
  const salesPipeline = salesRole ? await loadSalesPipeline().catch(() => null) : null;

  return (
    <PageContainer>
      <header className="mb-6 flex items-start justify-between gap-4 border-b border-border/70 pb-6 md:mb-8">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            My Surroundings <span className="mx-1 text-foreground/25">/</span> {todayLabel()}
          </div>
          <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-foreground md:text-[2.25rem]">
            {greet()}, {firstName(displayName)}.
          </h1>
        </div>
        <Link
          href="/my/profile"
          className="inline-flex flex-shrink-0 items-center gap-2 rounded-md border border-border bg-panel px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary"
          title="Edit your profile"
        >
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt={displayName} className="h-5 w-5 rounded-full object-cover" />
          ) : (
            <UserIcon className="h-3.5 w-3.5" />
          )}
          Profile
        </Link>
      </header>

      <MobileJumpBar
        items={[
          { label: "My day", href: "#myday" },
          { label: "To-dos", href: "#todos" },
          { label: "Chat", href: "#chat", chat: true },
          { label: "Tools", href: "#forms" },
        ]}
      />

      <IqLauncher
        chips={
          leadership
            ? ["How's the pipeline pacing this quarter?", "Which contracts renew in the next 60 days?", "Who's out this week?", "Which accounts are at risk?"]
            : accountManager
              ? ["Which of my clients haven't had a shoot in 60 days?", "Which of my deals should close this month?", "Who's out this week?"]
              : salesRole
                ? ["Which of my deals should close this month?", "Prospects I haven't touched in 30 days", "Who's out this week?"]
                : ["Which of my clients haven't had a shoot in 60 days?", "Who's out this week?", "What's coming up at the company?"]
        }
      />

      <RevealOnScroll />

      {salesPipeline ? <SalesEntry bundle={salesPipeline} /> : null}

      <div data-reveal-stagger className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-5 lg:grid-cols-6">
        {/* Row 1: your day and your to-dos */}
        <Suspense fallback={<WidgetLoading label="My day" icon={<CalendarDays />} sub="Reading your calendar" />}>
          <MyDayWidget email={email} />
        </Suspense>
        <Suspense fallback={<WidgetLoading label="To-dos" icon={<ListChecks />} sub="Reading your tasks" />}>
          <TodosTile email={email} />
        </Suspense>

        {/* Row 2: what is moving on your accounts */}
        <Suspense fallback={<WidgetLoading label="Your clients" icon={<Briefcase />} sub="Reading your accounts" wide />}>
          <OnMyAccountsWidget amName={myName} />
        </Suspense>

        {/* Creator availability: who on the production team is open on which
            day, for anyone who books shoots (everyone but the social team). */}
        {myProfile?.department !== "Social" ? (
          <Suspense fallback={<WidgetLoading label="Creator availability" icon={<Clapperboard />} sub="Reading the shoot schedule" wide />}>
            <CreatorAvailabilityTile />
          </Suspense>
        ) : null}

        {/* Google Chat, once the workspace has it connected (nothing shows until then) */}
        <Suspense fallback={null}>
          <ChatTile email={email} name={myName} />
        </Suspense>

        {/* Row 3: Company updates — one feed of company-wide news. Dated items
            (holiday closures, boat shows, meetings — from team_events) show
            their date; text announcements (team_updates) follow. */}
        <Tile
          label="Company updates"
          icon={<Megaphone />}
          sublabel="Closures, shows, meetings and news"
          href="/my/updates"
          hrefLabel="Manage"
          className="lg:col-span-3"
        >
          <CompanyPostButtons className="mb-3.5" />
          {!upcomingEvents.length && !updates?.length ? (
            <Empty>Nothing posted yet. Holiday closures, boat shows, meetings and company news show here.</Empty>
          ) : (
            <ul className="divide-y divide-border/50">
              {upcomingEvents.map((e) => (
                <li key={`e-${e.id}`}>
                  <Link href="/my/events" className="group/row flex items-center gap-3 py-2.5 first:pt-0">
                    <span className="flex h-11 w-11 flex-shrink-0 flex-col items-center justify-center rounded-xl border border-border/70 bg-secondary/50 leading-none">
                      <span className="text-[9px] font-bold uppercase tracking-[0.1em] text-accent-foreground/80">
                        {new Date(e.starts_at).toLocaleDateString("en-US", { month: "short", timeZone: TZ })}
                      </span>
                      <span className="mt-0.5 text-[15px] font-bold tabular-nums text-foreground">
                        {new Date(e.starts_at).toLocaleDateString("en-US", { day: "numeric", timeZone: TZ })}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-foreground group-hover/row:underline">{e.title}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {eventWhenLabel(e)}
                        {e.location ? `, ${e.location}` : ""}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
              {(updates ?? []).slice(0, upcomingEvents.length ? 2 : 4).map((u) => (
                <li key={`u-${u.id}`}>
                  <Link href="/my/updates" className="group/row flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0">
                    <span
                      className={cn(
                        "mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md",
                        u.pinned ? "bg-accent-soft text-accent-foreground" : "bg-secondary text-foreground/45"
                      )}
                    >
                      {u.pinned ? <Pin className="h-3 w-3" /> : <Megaphone className="h-3 w-3" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground group-hover/row:underline">{u.title}</span>
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        {kindLabel(u.kind)}
                        {u.created_by_name ? `, ${firstName(u.created_by_name)}` : ""}
                        <span className="mx-1 text-foreground/25">/</span>
                        {relative(u.created_at)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Tile>

        {/* Shoutouts from the team */}
        <Tile
          label="Shoutouts"
          icon={<Heart />}
          sublabel="Lately, from the team"
          href="/my/shoutouts"
          hrefLabel="Send one"
          className="lg:col-span-3"
        >
          {recentShoutouts.length === 0 ? (
            <Empty>No shoutouts yet. Be the first.</Empty>
          ) : (
            <ul className="space-y-4">
              {recentShoutouts.slice(0, 3).map((s) => (
                <li key={s.id} className="border-l-2 border-foreground/15 pl-3">
                  <p className="line-clamp-4 text-[12.5px] leading-relaxed text-foreground/85">{(s.message ?? "").trim()}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground/80">{s.to_name ? `For ${s.to_name}` : (s.kind ?? "Shoutout")}</span>
                    {s.from_name ? `, from ${s.from_name}` : ""}
                    {s.created_at ? (
                      <>
                        <span className="mx-1 text-foreground/25">/</span>
                        {relative(s.created_at)}
                      </>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Tile>

        {/* Row 4: quick forms + the rest of the building. #forms is the jump
            target from the Create (+) menu's "More". */}
        <div
          id="forms"
          data-reveal-stagger
          className="grid scroll-mt-[calc(6.75rem+env(safe-area-inset-top))] grid-cols-2 gap-3 md:col-span-2 md:scroll-mt-20 md:gap-5 lg:col-span-6 lg:grid-cols-4"
        >
          <Shortcut href="/my/deal" icon={<Handshake className="h-4 w-4" />} title="New deal" line="Log a deal or prospect" />
          <Shortcut href="/my/case-study" icon={<Trophy className="h-4 w-4" />} title="Case study" line="Submit a win to showcase" />
          <Shortcut href="/my/creator" icon={<Video className="h-4 w-4" />} title="Creator" line="Drop and sort your shoot footage" />
          <Shortcut href="/my/footage" icon={<FolderSearch className="h-4 w-4" />} title="Find footage" line="Search shoots across Dropbox and the NAS" />
          <ShareIntakeCard />
          <Shortcut href="https://mail.google.com/chat/" external icon={<MessagesSquare className="h-4 w-4" />} title="Google Chat" line="Open team chat" />
          <Shortcut href="/my/team" icon={<Users className="h-4 w-4" />} title="Team" line="Directory, org chart, birthdays" />
          <Shortcut href="/my/resources" icon={<BookOpen className="h-4 w-4" />} title="Resources" line="Handbook, SOPs, templates" soon />
          <Shortcut href="/my/pto" icon={<CalendarClock className="h-4 w-4" />} title="Time off" line="Request time off and see your requests" />
          <Shortcut href="/my/expense" icon={<Receipt className="h-4 w-4" />} title="Expense report" line="Submit a reimbursement" />
        </div>
      </div>
    </PageContainer>
  );
}

// ── Sales entry: a slim door to the full Sales CRM (which lives on its own
// page now). Shows two live headline numbers so a quick glance still lands,
// then opens /my/sales for the pipeline, deals, goals, growth and ask bar.
function salesUsd(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `$${(n / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2)}M`;
  if (a >= 1_000) return `$${Math.round(n / 1_000)}k`;
  return `$${Math.round(n)}`;
}

function SalesEntry({ bundle }: { bundle: SalesPipeline }) {
  const open = bundle.open;
  const newYtd = bundle.won.newValue;
  return (
    <Link
      href="/my/sales"
      className="group mb-6 flex items-center gap-4 rounded-2xl border border-border bg-panel p-4 shadow-panel transition-colors hover:bg-secondary/60 md:mb-8"
    >
      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
        <TrendingUp className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-foreground">Sales CRM</span>
        <span className="block truncate text-[12px] text-muted-foreground">Pipeline, deals, goals &amp; growth</span>
      </span>
      <span className="flex flex-none items-center gap-4">
        <span className="text-right">
          <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Open pipeline</span>
          <span className="block text-[15px] font-bold tabular-nums text-foreground">{salesUsd(open.value)}</span>
        </span>
        <span className="hidden text-right sm:block">
          <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">New biz YTD</span>
          <span className="block text-[15px] font-bold tabular-nums text-foreground">{salesUsd(newYtd)}</span>
        </span>
        <ArrowRight className="h-4 w-4 flex-none text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

// ── Your clients: a quick way to get to each client, most active first, with
// a few words on what's next (see lib/my/accounts-runway).

async function OnMyAccountsWidget({ amName }: { amName: string | null }) {
  const data = await loadAccountsRunway(createSupabaseServerClient(), amName);
  const clients = data.clients.map((c) => ({ id: c.id, name: c.name, flag: c.flag, short: c.short, board: c.links.board }));

  return (
    <Tile
      label="Your clients"
      icon={<Briefcase />}
      sublabel={clients.length ? "Most active first" : "Nothing under your name yet"}
      href="/dashboard?scope=mine"
      hrefLabel={clients.length ? `All ${clients.length} clients` : "Clients"}
      className="md:col-span-2 lg:col-span-6"
    >
      {!clients.length ? (
        <Empty>No accounts are under your name yet. This fills in as soon as you are set as the account manager on a client.</Empty>
      ) : (
        <AccountsRunway clients={clients} everyone={data.everyone} />
      )}
    </Tile>
  );
}

// ── My day: the signed-in person's own Google Calendar, today and tomorrow.

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });

function EventRow({ e, now }: { e: DayEvent; now: number }) {
  const start = e.start ? new Date(e.start).getTime() : null;
  const end = e.end ? new Date(e.end).getTime() : null;
  const over = e.day === "today" && !e.allDay && end != null && end < now;
  const live = e.day === "today" && !e.allDay && start != null && start <= now && (end == null || end >= now);
  const details = [e.end && !e.allDay ? `to ${clock(e.end)}` : "", e.location && !/^https?:/i.test(e.location) ? e.location : "", e.guests ? `${e.guests} ${e.guests === 1 ? "guest" : "guests"}` : ""]
    .filter(Boolean)
    .join(", ");
  return (
    <li className={cn("flex items-center gap-3 py-2", over && "opacity-45")}>
      <span className={cn("w-[62px] flex-shrink-0 text-[12px] font-semibold tabular-nums", live ? "text-foreground" : "text-foreground/80")}>
        {e.allDay || !e.start ? "All day" : clock(e.start)}
      </span>
      <span className={cn("h-8 w-0.5 flex-shrink-0 rounded-full", live ? "bg-emerald-500" : "bg-border")} />
      <span className="min-w-0 flex-1">
        <a
          href={e.url ?? "https://calendar.google.com/calendar/r/day"}
          target="_blank"
          rel="noopener noreferrer"
          className="block truncate text-[13px] font-medium text-foreground hover:underline"
        >
          {e.title}
        </a>
        <span className="block truncate text-[11.5px] text-muted-foreground">
          {live ? <span className="font-semibold text-emerald-700">Now</span> : null}
          {live && details ? ", " : ""}
          {details}
          {e.status === "needsAction" ? `${live || details ? ", " : ""}not answered yet` : ""}
        </span>
      </span>
      {e.joinUrl && !over ? (
        <a
          href={e.joinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            "tap-target inline-flex flex-shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
            live ? "border-foreground bg-foreground text-background hover:opacity-90" : "border-border bg-panel text-foreground hover:bg-secondary"
          )}
        >
          <Video className="h-3 w-3" />
          Join
        </a>
      ) : null}
    </li>
  );
}

async function MyDayWidget({ email }: { email: string | null }) {
  const day = email ? await fetchMyDay(email) : null;
  const now = Date.now();
  const today = (day?.events ?? []).filter((e) => e.day === "today");
  const tomorrow = (day?.events ?? []).filter((e) => e.day === "tomorrow");
  const left = today.filter((e) => e.allDay || !e.end || new Date(e.end).getTime() >= now).length;
  const sub = !day?.ok
    ? "Could not read your calendar just now"
    : today.length
      ? left
        ? `${left} left today`
        : "Done for today"
      : "Nothing on today";
  return (
    <Tile
      id="myday"
      label="My day"
      icon={<CalendarDays />}
      sublabel={sub}
      href="https://calendar.google.com/calendar/r/day"
      hrefLabel="Open calendar"
      hrefExternal
      className="scroll-mt-24 lg:col-span-3"
    >
      {!day?.ok ? (
        <Empty>Your Google Calendar could not be read just now. It is still one tap away with Open calendar.</Empty>
      ) : (
        <div className="space-y-3">
          {today.length ? (
            <ul className="divide-y divide-border/50">
              {today.map((e) => (
                <EventRow key={e.id} e={e} now={now} />
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-muted-foreground">Nothing on your calendar today.</p>
          )}
          {tomorrow.length ? (
            <div>
              <div className="mb-0.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Tomorrow</div>
              <ul className="divide-y divide-border/50">
                {tomorrow.slice(0, today.length > 3 ? 3 : 6).map((e) => (
                  <EventRow key={e.id} e={e} now={now} />
                ))}
              </ul>
              {tomorrow.length > (today.length > 3 ? 3 : 6) ? (
                <p className="mt-1 text-[11.5px] text-muted-foreground">{tomorrow.length - (today.length > 3 ? 3 : 6)} more tomorrow</p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Tile>
  );
}

// ── Chat: the signed-in person's own Google Chat. The card only exists once
// the workspace admin has connected Chat; before that there is nothing to show.

async function ChatTile({ email, name }: { email: string | null; name: string | null }) {
  if (!email) return null;
  const first = await fetchConversations(email, name ?? "");
  if (!first.ok) return null;
  const unread = first.conversations.filter((c) => c.unread).length;
  return (
    <Tile
      id="chat"
      label="Chat"
      icon={<MessagesSquare />}
      sublabel={unread ? `${unread} unread` : "Your Google Chat, right here"}
      href="https://mail.google.com/chat/"
      hrefLabel="Open Google Chat"
      hrefExternal
      className="scroll-mt-24 md:col-span-2 lg:col-span-6"
    >
      <ChatWidget initial={first.conversations} />
    </Tile>
  );
}

// ── To-dos: your own list, and what is assigned to you on Monday and due soon.

async function TodosTile({ email }: { email: string | null }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  const person = email ? await findMondayPerson(email).catch(() => null) : null;
  const [mine, l10, approvals] = person
    ? await Promise.all([fetchMyTasks(person.id, today), fetchMyL10Todos(person.id), fetchMyPtoApprovals(person.id)])
    : [{ ok: false, tasks: [], other: 0 }, { ok: false, todos: [] }, { ok: false, items: [] }];
  const openL10 = l10.todos.filter((t) => !t.inReview);
  const late = mine.tasks.filter((t) => t.due < today).length + openL10.filter((t) => t.due && t.due < today).length;
  const dueToday = mine.tasks.filter((t) => t.due === today).length + openL10.filter((t) => t.due === today).length;
  const toApprove = approvals.items.length;
  const sub = toApprove
    ? `${toApprove} time-off ${toApprove === 1 ? "request" : "requests"} to approve${late ? `, ${late} past due` : ""}`
    : late
      ? `${late} past due`
      : dueToday
        ? `${dueToday} due today`
        : "Your own list, your L10s, and project tasks";
  return (
    <Tile id="todos" label="To-dos" icon={<ListChecks />} sublabel={sub} className="scroll-mt-24 lg:col-span-3">
      <TodosWidget tasks={mine.tasks} other={mine.other} mondayOk={mine.ok} today={today} l10={l10.todos} l10Ok={l10.ok} approvals={approvals.items} viewerName={person?.name ?? ""} />
    </Tile>
  );
}

async function CreatorAvailabilityTile() {
  const av = await loadCreatorAvailability(null, 28);
  return (
    <Tile
      id="creators"
      label="Creator availability"
      icon={<Clapperboard />}
      sublabel="Who's free to shoot over the next four weeks. Tap a day to see who's open or request a project."
      className="scroll-mt-24 md:col-span-2 lg:col-span-6"
    >
      <CreatorAvailabilityGrid av={av} today={todayEt()} />
    </Tile>
  );
}

function WidgetLoading({ label, icon, sub, wide }: { label: string; icon: React.ReactNode; sub: string; wide?: boolean }) {
  return (
    <Tile label={label} icon={icon} sublabel={sub} className={wide ? "md:col-span-2 lg:col-span-6" : "lg:col-span-3"}>
      <ul className="space-y-3.5" aria-hidden>
        {[70, 52, 62, 46].map((w, i) => (
          <li key={i} className="h-3 animate-pulse rounded bg-foreground/10" style={{ width: `${w}%` }} />
        ))}
      </ul>
    </Tile>
  );
}

// ── Small pieces ────────────────────────────────────────────────────────────

function Shortcut({
  href,
  icon,
  title,
  line,
  soon,
  external,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  line: string;
  soon?: boolean;
  external?: boolean;
}) {
  return (
    <Link
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="tile-glow group flex items-center gap-3 rounded-2xl border border-border/60 bg-panel p-3.5 shadow-[0_1px_2px_rgba(16,10,0,0.04),0_8px_24px_-16px_rgba(16,10,0,0.08)] hover:border-foreground/25 md:p-4"
    >
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-bold text-foreground">{title}</span>
          {soon ? (
            <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Soon</span>
          ) : null}
        </span>
        <span className="block truncate text-[11.5px] text-muted-foreground">{line}</span>
      </span>
      <ArrowRight className="hidden h-3.5 w-3.5 flex-shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 sm:block" />
    </Link>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-3 text-[12.5px] text-muted-foreground">{children}</p>;
}

const KIND_LABELS: Record<string, string> = {
  announcement: "Announcement",
  policy: "Policy",
  signature: "Needs a signature",
  new_hire: "New hire",
  process: "Process",
  other: "Update",
};
const kindLabel = (k: string | null) => KIND_LABELS[k ?? "other"] ?? "Update";

// The server runs on UTC: read the hour and the date in Tampa time.
function greet(): string {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: TZ }).format(new Date())) % 24;
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function todayLabel(): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: TZ }).format(new Date());
}

// "Dec 17"; with the year when asked and the date is not in this year.
function shortDate(iso: string, yearIfOther = false): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (isNaN(d.getTime())) return iso;
  const otherYear = yearIfOther && d.getUTCFullYear() !== new Date().getUTCFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(otherYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}

function firstName(name: string): string {
  const first = name.split(/\s+/)[0] ?? name;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

function relative(iso: string): string {
  const then = new Date(iso).getTime();
  if (isNaN(then)) return iso;
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ });
}
