// Team Directory — searchable list + birthdays/anniversaries sidebar
// + who's-out-today strip (placeholder until PTO ships).

import Link from "next/link";
import { Cake, PartyPopper, Edit3, Umbrella, GitBranch } from "lucide-react";
import { PageContainer } from "@/components/shell/page-container";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchAllTeamMembers, fetchAccountManagers } from "@/lib/monday/teams";
import { fetchOutToday } from "@/lib/pto/team";
import {
  type TeamProfile,
  fmtMMDD,
  daysUntilNextOccurrence,
  yearsSince,
} from "@/lib/team/profile";
import { TeamDirectoryList } from "./team-directory";
import type { DirectoryRow } from "./person-row";

export const dynamic = "force-dynamic";

export default async function TeamDirectoryPage({ searchParams }: { searchParams?: { as_of?: string; q?: string } }) {
  const supabase = createSupabaseServerClient();

  // Optional date preview (e.g. ?as_of=2026-12-28) to see the strip on a day
  // someone is off; defaults to today.
  const asOf = typeof searchParams?.as_of === "string" && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.as_of) ? searchParams.as_of : undefined;

  const [all, amsRes, profilesRes, signedInRes, outToday] = await Promise.all([
    fetchAllTeamMembers().catch(() => []),
    fetchAccountManagers().catch(() => []),
    supabase.from("team_profiles").select("*"),
    supabase.auth.getUser(),
    fetchOutToday(asOf).catch(() => ({ ok: false as const, today: "", people: [], remote: [] })),
  ]);

  const amIds = amsRes.map((a) => a.id);
  const amIdSet = new Set(amIds);
  const profiles = (profilesRes.data ?? []) as TeamProfile[];
  const profileByEmail = new Map(profiles.map((p) => [p.email.toLowerCase(), p]));
  const signedInEmail = signedInRes.data.user?.email?.toLowerCase() ?? null;

  let rows: DirectoryRow[] = all
    .filter((m) => m.email)
    .map((m) => {
      const em = m.email!.toLowerCase();
      return {
        monday_id: m.id,
        email: em,
        name: m.name,
        profile: profileByEmail.get(em) ?? null,
      };
    });
  const seen = new Set(rows.map((r) => r.email));
  for (const p of profiles) {
    if (seen.has(p.email.toLowerCase())) continue;
    rows.push({
      monday_id: null,
      email: p.email.toLowerCase(),
      name: p.name ?? p.email.split("@")[0],
      profile: p,
    });
  }
  // Collapse the same person appearing under two Monday identities — e.g. a
  // brand email (arial@nautical.network, used for an AM role, no profile) plus
  // their @surroundingsgroup.com profile. Key by name: keep the richest record
  // (a self-written profile, else the @surroundingsgroup.com address) and carry
  // the AM badge over from whichever identity holds it.
  const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const byName = new Map<string, DirectoryRow[]>();
  for (const r of rows) {
    const key = normName(r.profile?.name ?? r.name);
    const g = byName.get(key);
    if (g) g.push(r);
    else byName.set(key, [r]);
  }
  rows = [...byName.values()].map((group) => {
    if (group.length === 1) return group[0];
    const survivor =
      group.find((r) => r.profile) ??
      group.find((r) => r.email.endsWith("@surroundingsgroup.com")) ??
      group[0];
    const survivorIsAm = !!survivor.monday_id && amIdSet.has(survivor.monday_id);
    const amRow = group.find((r) => !!r.monday_id && amIdSet.has(r.monday_id));
    return amRow && !survivorIsAm ? { ...survivor, monday_id: amRow.monday_id } : survivor;
  });

  rows.sort((a, b) =>
    (a.profile?.name ?? a.name).localeCompare(b.profile?.name ?? b.name)
  );

  // Birthdays + anniversaries in the next 60 days.
  type Celebration = { name: string; email: string; mmdd: string; days: number; years?: number };
  const birthdays: Celebration[] = [];
  const anniversaries: Celebration[] = [];
  const now = new Date();
  for (const r of rows) {
    const p = r.profile;
    if (!p) continue;
    const bDays = daysUntilNextOccurrence(p.birthday, now);
    if (bDays !== null && bDays >= 0 && bDays <= 60) {
      birthdays.push({
        name: p.name ?? r.name,
        email: r.email,
        mmdd: fmtMMDD(p.birthday) ?? "",
        days: bDays,
      });
    }
    const aDays = daysUntilNextOccurrence(p.start_date, now);
    if (aDays !== null && aDays >= 0 && aDays <= 60 && p.start_date) {
      const years = yearsSince(p.start_date, now) + (aDays > 0 ? 1 : 0);
      anniversaries.push({
        name: p.name ?? r.name,
        email: r.email,
        mmdd: fmtMMDD(p.start_date) ?? "",
        days: aDays,
        years,
      });
    }
  }
  birthdays.sort((a, b) => a.days - b.days);
  anniversaries.sort((a, b) => a.days - b.days);

  return (
    <PageContainer>
      <header className="mb-8 flex flex-col items-start gap-4 border-b border-border/70 pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            My Surroundings · Team Directory
          </div>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-foreground md:text-[2.25rem]">
            The team
          </h1>
          <p className="mt-2.5 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
            Everyone at Surroundings Group. Your name and email are already here — fill out the rest of your profile so your teammates can find you.
          </p>
        </div>
        <div className="flex w-full flex-shrink-0 items-center gap-2 md:w-auto">
          <Link
            href="/my/org"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-panel px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary md:flex-none md:justify-start"
          >
            <GitBranch className="h-3.5 w-3.5" />
            Org chart
          </Link>
          <Link
            href="/my/profile"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-panel px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary md:flex-none md:justify-start"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit your profile
          </Link>
        </div>
      </header>

      {/* Who's out today — live from the Time Off Request board. */}
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-border/70 bg-panel px-4 py-3 text-[12.5px]">
        <Umbrella className="mt-0.5 h-4 w-4 flex-none text-muted-foreground" />
        <span className="text-foreground">
          <span className="font-medium">Out today:</span>{" "}
          {!outToday.ok ? (
            <span className="italic text-muted-foreground">{"Couldn't load time off right now."}</span>
          ) : outToday.people.length === 0 ? (
            <span className="text-muted-foreground">{"Everyone's in."}</span>
          ) : (
            outToday.people.map((p, i) => (
              <span key={`${p.name}-${i}`}>
                {i > 0 ? <span className="text-muted-foreground">, </span> : null}
                <span className="text-foreground">{p.name}</span>
                {p.multiDay ? (
                  <span className="text-muted-foreground">
                    {" "}
                    (back {new Date(`${p.returns}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" })})
                  </span>
                ) : null}
              </span>
            ))
          )}
          {outToday.ok && outToday.remote.length > 0 ? (
            <>
              <span className="mx-2 text-muted-foreground">·</span>
              <span className="font-medium">Remote today:</span>{" "}
              {outToday.remote.map((p, i) => (
                <span key={`r-${p.name}-${i}`}>
                  {i > 0 ? <span className="text-muted-foreground">, </span> : null}
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-foreground hover:underline">{p.name}</a>
                  {p.multiDay ? (
                    <span className="text-muted-foreground">
                      {" "}
                      (through {new Date(`${p.to}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })})
                    </span>
                  ) : null}
                </span>
              ))}
            </>
          ) : null}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <TeamDirectoryList key={searchParams?.q ?? ""} rows={rows} amIds={amIds} myEmail={signedInEmail} initialQuery={typeof searchParams?.q === "string" ? searchParams.q.slice(0, 80) : ""} />
        <aside className="flex flex-col gap-4">
          <SideCard
            label="Birthdays"
            icon={<Cake className="h-3.5 w-3.5" />}
            emptyLabel="No upcoming birthdays in the next 60 days."
          >
            {birthdays.map((b) => (
              <li
                key={`b-${b.email}`}
                className="flex items-center justify-between gap-3 py-1.5 text-[12.5px]"
              >
                <span className="truncate text-foreground">{b.name}</span>
                <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                  {b.mmdd}
                  <span className="ml-1 text-accent-foreground">
                    · {b.days === 0 ? "today" : `${b.days}d`}
                  </span>
                </span>
              </li>
            ))}
          </SideCard>
          <SideCard
            label="Work anniversaries"
            icon={<PartyPopper className="h-3.5 w-3.5" />}
            emptyLabel="No upcoming anniversaries in the next 60 days."
          >
            {anniversaries.map((a) => (
              <li
                key={`a-${a.email}`}
                className="flex items-center justify-between gap-3 py-1.5 text-[12.5px]"
              >
                <span className="truncate text-foreground">
                  {a.name}
                  <span className="ml-1 text-muted-foreground">· {a.years}y</span>
                </span>
                <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                  {a.mmdd}
                  <span className="ml-1 text-accent-foreground">
                    · {a.days === 0 ? "today" : `${a.days}d`}
                  </span>
                </span>
              </li>
            ))}
          </SideCard>
        </aside>
      </div>
    </PageContainer>
  );
}

function SideCard({
  label,
  icon,
  emptyLabel,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  emptyLabel: string;
  children: React.ReactNode;
}) {
  const hasContent = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <section className="rounded-xl border border-border/70 bg-panel p-4">
      <header className="flex items-center gap-1.5 border-b border-border/60 pb-2 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        <span className="text-foreground/50">{icon}</span>
        {label}
      </header>
      {hasContent ? (
        <ul className="mt-1 divide-y divide-border/50">{children}</ul>
      ) : (
        <p className="mt-2 text-[11.5px] italic text-muted-foreground">
          {emptyLabel}
        </p>
      )}
    </section>
  );
}
