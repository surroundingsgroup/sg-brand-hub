// The new-client onboarding checklist on the Surroundings client page: has
// everything a client needs been set up? Every item is read from where the
// work actually lives (the brand record, logos, Dropbox, the Monday client
// board and All Accounts row, SocialDesk, including whether the client's
// Facebook / Instagram are connected there). Hand-ticked items, if any are
// ever added, are saved as "onboarding_check" rows in brand_activity_log.

import type { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Brand, BrandLogo } from "@/types/brand";
import { brandKitStatus } from "@/lib/brands/approval-readiness";
import type { ClientLifecycle, LifecycleKey } from "@/lib/meetings/calendar";
import { intakePath, intakeUrl } from "@/lib/intake/link";

const MONDAY_API_URL = "https://api.monday.com/v2";
const SLUG = "nauticalnetwork";
const ACCOUNTS_BOARD = 7006568275;

export type OnboardingItem = {
  key: string;
  label: string;
  done: boolean;
  /** Where it lives (done) or where to do it (to-do). */
  href?: string;
  hrefLabel?: string;
  hint?: string;
  /** Ticked by hand on the page (nothing else records it). */
  manual?: boolean;
  /** Sub-parts shown as small checks under the label (lifecycle meetings). */
  parts?: { label: string; done: boolean }[];
  /** An absolute URL the team can copy to send the client (intake link). */
  copyUrl?: string;
};

export type OnboardingChecklist = { items: OnboardingItem[]; done: number; total: number; social: boolean };

/** The client's All Accounts row: agreement on it, services, link. */
async function accountsRow(boardId: string | null, name: string) {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) return null;
  const rule = boardId
    ? `{ column_id: "text_mkzvjab3", compare_value: [${JSON.stringify(boardId)}], operator: any_of }`
    : `{ column_id: "name", compare_value: [${JSON.stringify(name)}], operator: contains_text }`;
  try {
    const res = await fetch(MONDAY_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token, "API-Version": "2024-10" },
      body: JSON.stringify({
        query: `{ boards(ids: [${ACCOUNTS_BOARD}]) { items_page(limit: 1, query_params: { rules: [${rule}] }) { items { id column_values(ids: ["files__1", "dropdown_mm9cnysy"]) { id text value } } } } }`,
      }),
      next: { revalidate: 60 },
    });
    const json = (await res.json()) as {
      data?: { boards?: { items_page?: { items?: { id: string; column_values: { id: string; text: string | null; value: string | null }[] }[] } }[] };
    };
    const it = json.data?.boards?.[0]?.items_page?.items?.[0];
    if (!it) return null;
    const files = it.column_values.find((c) => c.id === "files__1");
    const services = it.column_values.find((c) => c.id === "dropdown_mm9cnysy")?.text ?? "";
    return {
      url: `https://${SLUG}.monday.com/boards/${ACCOUNTS_BOARD}/pulses/${it.id}`,
      hasAgreement: /"assetId"/.test(files?.value ?? "") || Boolean(files?.text?.trim()),
      services,
    };
  } catch {
    return null;
  }
}

export async function loadOnboardingChecklist(opts: {
  supabase: ReturnType<typeof createSupabaseServerClient>;
  brand: Brand;
  imageLogoCount: number;
  /** The brand's logos (file name + type is enough) for the brand kit check. */
  logos: Pick<BrandLogo, "file_name" | "logo_type">[];
  clientBoardId: string | null;
  socialdeskUrl: string | null;
  scopeChannels: number;
  /** SocialDesk's connected accounts for this client (from the pulse feed). */
  connections: { platform: string; ok: boolean }[];
  /** The client's lifecycle meetings from the calendar (null = not readable). */
  lifecycle: ClientLifecycle;
}): Promise<OnboardingChecklist> {
  const { supabase, brand: b } = opts;
  const brandPage = `/brand/${b.id}?from=client`;

  const [row, { data: events }] = await Promise.all([
    accountsRow(opts.clientBoardId, b.business_name),
    supabase
      .from("brand_activity_log")
      .select("event_type, metadata, created_at")
      .eq("brand_id", b.id)
      .in("event_type", ["video_assets_requested", "onboarding_check", "submitted", "merged_intake", "approved"])
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  const log = (events ?? []) as { event_type: string; metadata: Record<string, unknown> | null }[];
  const manual = (key: string) => {
    const e = log.find((x) => x.event_type === "onboarding_check" && x.metadata?.item === key);
    return Boolean(e?.metadata?.done);
  };

  const social = Boolean(opts.socialdeskUrl) || opts.scopeChannels > 0 || /social/i.test(row?.services ?? "");
  // Brand kit = the brand profile's own checklist: required to approve plus
  // what the video team needs for end cards and lower thirds.
  const kit = brandKitStatus(b, opts.logos as BrandLogo[]);
  const kitDone = kit.done === kit.total;

  // Brand intake form — "sent / filled out / completed." Done when the client's
  // own intake content is on the record (they filled the form, before or after
  // signing) or the team hand-ticked it. A Won-build record that never went
  // through intake reads as not done, with a link to send the form.
  const bx = b as unknown as Record<string, unknown>;
  const intakeText = (f: string) => String(bx[f] ?? "").trim().length > 0;
  // A record built from a deal (the Won build, or one made when the form was
  // sent from the deal) only counts once the client actually submitted: the
  // build sets the contact's email and the team's website pass writes the
  // overview, so those fields say nothing there (SI Yachts read as done with
  // no form ever sent). The team filling the brand in and approving it in the
  // hub counts too (only the hub's approve action logs "approved", and it
  // needs the brand kit complete). Older records keep the field check.
  const intakeIn = log.some((x) => x.event_type === "submitted" || x.event_type === "merged_intake" || x.event_type === "approved");
  const fromDeal = intakeText("source_deal_id");
  const intakeFilled =
    intakeIn ||
    manual("intake") ||
    (!fromDeal &&
      (intakeText("submitter_email") ||
        intakeText("overview_client_raw") ||
        intakeText("look_and_feel") ||
        intakeText("what_to_avoid") ||
        intakeText("inspiration_references") ||
        intakeText("audience_type")));

  const items: OnboardingItem[] = [
    {
      key: "am",
      label: "Account manager assigned",
      done: Boolean(b.account_manager?.trim()),
      hint: b.account_manager ? b.account_manager : "Set it at the top of this page",
    },
    // The signed agreement on All Accounts is a retainer thing. Project
    // (non-retainer) clients may sign per shoot, but that isn't part of
    // onboarding (Billy, 2026-12-08).
    ...(b.engagement_type === "retainer"
      ? [
          {
            key: "contract",
            label: "Signed contract on All Accounts",
            done: Boolean(row?.hasAgreement),
            href: row?.url,
            hrefLabel: row?.hasAgreement ? "Open row" : "Add it",
            hint: row?.hasAgreement ? undefined : "Upload it to the deal's Signed Contract column (it copies here) or straight to the row",
          },
        ]
      : []),
    {
      key: "board",
      label: "Client board on Monday",
      done: Boolean(opts.clientBoardId),
      href: opts.clientBoardId ? `https://${SLUG}.monday.com/boards/${opts.clientBoardId}` : undefined,
      hrefLabel: "Open board",
      hint: opts.clientBoardId ? undefined : "Made when the deal is Won",
    },
    // Brand intake — reads one of three states so the AM can see
    // whether we've sent it, and how long the client has been sitting
    // on it. Before intake_sent_at existed, there was no way to know;
    // SI Yachts was sold on 2026-12-07 and sat with no form sent for
    // days because nobody remembered.
    (() => {
      const sentAt = (bx.intake_sent_at ?? null) as string | null;
      const sentDaysAgo = sentAt
        ? Math.max(0, Math.round((Date.now() - new Date(sentAt).getTime()) / 86400000))
        : null;
      if (intakeFilled) {
        return {
          key: "intake",
          label: "Brand intake form",
          done: true,
          href: brandPage,
          hrefLabel: "View",
        };
      }
      if (sentAt) {
        return {
          key: "intake",
          label: "Brand intake form",
          done: false,
          href: intakePath(b.id),
          hrefLabel: "Open form",
          copyUrl: intakeUrl(b.id),
          hint: `Sent ${sentDaysAgo === 0 ? "today" : `${sentDaysAgo}d ago`}. Waiting on the client to submit (resend from the Brand intake tile).`,
        };
      }
      return {
        key: "intake",
        label: "Brand intake form",
        done: false,
        href: intakePath(b.id),
        hrefLabel: "Open form",
        copyUrl: intakeUrl(b.id),
        hint: "Not sent yet. Email it from the Brand intake tile, or copy this link and send it yourself. Their answers land on this record.",
      };
    })(),
    {
      key: "branding",
      label: kitDone ? "Brand kit complete" : `Brand kit ${kit.done} of ${kit.total}`,
      done: kitDone,
      href: brandPage,
      hrefLabel: kitDone ? "Brand profile" : "Finish it",
      hint: kitDone
        ? undefined
        : `Missing: ${kit.missing.slice(0, 3).join(", ").toLowerCase()}${kit.missing.length > 3 ? ` and ${kit.missing.length - 3} more` : ""}`,
    },
    {
      key: "logos",
      label: "Logos uploaded",
      done: opts.imageLogoCount > 0,
      href: brandPage,
      hrefLabel: opts.imageLogoCount > 0 ? `${opts.imageLogoCount} logo${opts.imageLogoCount === 1 ? "" : "s"}` : "Upload",
    },
    {
      key: "dropbox",
      label: "Dropbox folder made",
      done: Boolean(b.dropbox_folder_url),
      href: b.dropbox_folder_url ?? brandPage,
      hrefLabel: b.dropbox_folder_url ? "Open folder" : "Brand profile",
      hint: b.dropbox_folder_url ? undefined : "Made by the brand intake",
    },
    ...(social
      ? [
          {
            key: "socialdesk",
            label: "SocialDesk calendar",
            done: Boolean(opts.socialdeskUrl),
            href: opts.socialdeskUrl ?? undefined,
            hrefLabel: "Open calendar",
            hint: opts.socialdeskUrl ? undefined : "Made when a deal with Social Media is Won, or add the client in SocialDesk",
          },
        ]
      : []),
    {
      key: "video_assets",
      label: "Video assets requested",
      done: log.some((x) => x.event_type === "video_assets_requested"),
      href: brandPage,
      hrefLabel: "Request",
      hint: "From the brand profile, once it is approved",
    },
    ...(social ? [metaItem(opts.connections, opts.socialdeskUrl)] : []),
    // Kickoff + the recurring lifecycle meetings (monthly sync, QBR, annual
    // audit) only apply to retainer clients. One-off / non-retainer projects
    // don't get a standing meeting cadence (Billy, 2026-11-30).
    ...(b.engagement_type === "retainer" ? meetingItems(b, opts.lifecycle) : []),
  ];
  // Video assets: the link only helps while it is still to do.
  for (const it of items) if (it.key === "video_assets" && it.done) it.href = undefined;

  const done = items.filter((i) => i.done).length;
  return { items, done, total: items.length, social };
}

// Meta is set up when the client's Facebook / Instagram are connected in
// SocialDesk (that only works once the client has granted access), and still
// healthy when the connection's token is live.
function metaItem(connections: { platform: string; ok: boolean }[], socialdeskUrl: string | null): OnboardingItem {
  const meta = connections.filter((c) => /facebook|instagram/i.test(c.platform));
  const live = meta.filter((c) => c.ok).map((c) => c.platform);
  const expired = meta.filter((c) => !c.ok).map((c) => c.platform);
  const done = live.length > 0;
  return {
    key: "meta",
    label: "Meta connected in SocialDesk",
    done,
    href: socialdeskUrl ?? undefined,
    // Not "Connect": the link opens the client in SocialDesk, where the
    // single-client Connect button sits. Connecting one client on its own makes
    // Facebook cancel every other client's connection, so the copy steers to
    // "Reconnect all", run by Billy (every Page sits under his Facebook login).
    hrefLabel: done ? live.join(" · ") : "Open SocialDesk",
    hint: done
      ? expired.length
        ? `${expired.join(" and ")} needs reconnecting: Billy runs Reconnect all in SocialDesk`
        : undefined
      : expired.length
        ? `${expired.join(" and ")} access expired. Billy reconnects in SocialDesk: Client Profile → Direct Publishing → Reconnect all (not the single Connect button)`
        : "1. Client shares their Facebook Page and Instagram with SG's Meta Business Portfolio (3480546738856390).\n2. Billy connects them in SocialDesk: Client Profile → Direct Publishing → Reconnect all. Never the single Connect button: it cancels every other client's connection.",
  };
}

// Kickoff and the lifecycle meetings, read from the AM's and Billy's calendars
// by title. A missing one links to a new Google Calendar event already titled
// so it is recognized once saved (client contact added for client meetings).
const LIFECYCLE: { key: LifecycleKey; label: string; title: string; withClient: boolean }[] = [
  { key: "monthly_sync", label: "Monthly sync", title: "Monthly Sync", withClient: true },
  { key: "strategy_collab", label: "Internal strategy collab", title: "Internal Strategy Collab", withClient: false },
  { key: "quarterly_review", label: "Quarterly business review", title: "Quarterly Business Review", withClient: true },
  { key: "annual_audit", label: "Annual audit", title: "Annual Audit", withClient: true },
];

function newEventLink(b: Brand, title: string, withClient: boolean): string {
  const params = new URLSearchParams({ text: `${b.business_name} | ${title}` });
  const guest = withClient ? ((b as Brand & { poc_email?: string | null }).poc_email ?? b.submitter_email ?? "").trim() : "";
  if (guest) params.set("add", guest);
  return `https://calendar.google.com/calendar/r/eventedit?${params.toString()}`;
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

function meetingItems(b: Brand, lc: ClientLifecycle): OnboardingItem[] {
  const unreadable = lc === null;
  const kickoff = lc?.kickoff;
  const parts = LIFECYCLE.map((m) => ({ label: m.label, done: Boolean(lc?.[m.key]) }));
  const firstMissing = LIFECYCLE.find((m) => !lc?.[m.key]);
  const allSet = !unreadable && !firstMissing;
  return [
    {
      key: "kickoff",
      label: "Kickoff meeting scheduled",
      done: Boolean(kickoff),
      href: kickoff ? undefined : newEventLink(b, "Kickoff", true),
      hrefLabel: kickoff ? `${kickoff.upcoming ? "" : "Held "}${shortDay(kickoff.start)}` : "Schedule",
      hint: kickoff
        ? `${kickoff.upcoming ? "On the calendar" : "Held"} ${shortDay(kickoff.start)}: ${kickoff.title}`
        : unreadable
          ? "Couldn't read the calendar just now"
          : "Put a meeting with \"Kickoff\" in the title on the AM's calendar",
    },
    {
      key: "lifecycle_meetings",
      label: "Lifecycle meetings on the calendar",
      done: allSet,
      parts,
      href: firstMissing ? newEventLink(b, firstMissing.title, firstMissing.withClient) : undefined,
      hrefLabel: firstMissing ? `Schedule ${firstMissing.label.toLowerCase()}` : undefined,
      hint: unreadable ? "Couldn't read the calendar just now" : undefined,
    },
  ];
}
