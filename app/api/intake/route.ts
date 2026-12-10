import { NextResponse } from "next/server";
import { intakeSchema } from "@/app/(public)/intake/schema";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notifyIntakeSubmission } from "@/lib/notifications/intake";
import { notifyAmHeadAssignmentNeeded } from "@/lib/notifications/handoff";
import { fetchDealSnapshot } from "@/lib/monday/deals";
import { ensureBrandFolderTree } from "@/lib/dropbox/client";
import type { BrandLite } from "@/lib/brands/create-from-deal";
import { alertError } from "@/lib/notifications/alert";
import { isEnumRejection, verticalFallback } from "@/types/brand";
import { isEmailAllowed } from "@/lib/auth/domain";
import { uploadTokenFor, verifyIntakeToken } from "@/lib/intake/link";
import { notifyIntakeReceived } from "@/lib/intake/notify-sender";
import { matchIntake, matchLabel, type IntakeMatch } from "@/lib/intake/match";

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Honeypot — the public form renders a hidden field named `website_alt`
  // that real humans never see and bots dutifully fill in. If it's set, we
  // return success (so the bot doesn't retry with a workaround) but never
  // create a brand row.
  if (typeof raw === "object" && raw !== null) {
    const hp = (raw as Record<string, unknown>).website_alt;
    if (typeof hp === "string" && hp.trim().length > 0) {
      console.warn(`[intake] Honeypot triggered, dropping submission silently. value=${hp.slice(0, 40)}`);
      return NextResponse.json({ id: "honeypot" }, { status: 200 });
    }
  }

  const parsed = intakeSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const v = parsed.data;

  const colors = (v.colors ?? []).map((c) => ({
    name: c.name?.trim() || (c.role === "primary" ? "Primary" : "Secondary"),
    hex: c.hex.toUpperCase(),
    role: c.role,
  }));

  const fonts = (v.fonts ?? []).map((f) => ({
    name: f.name.trim(),
    role: f.role,
    use_case: f.use_case?.trim() || (f.role === "primary" ? "Headlines, titles" : "Body copy"),
  }));

  // A deal's own pre-stamped link (/intake?deal_id=…).
  const linkDealId = v.source_deal_id?.trim() || null;
  const dealUrl = (id: string) => `https://nauticalnetwork.monday.com/pulses/${id}`;

  const supabase = createSupabaseAdminClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;

  // Fill an EXISTING client record with this submission: its empty fields
  // only (never overwrites), and return its id plus an upload pass so the
  // client's logos attach to it (the public upload rule only covers records
  // made in the last 15 minutes). Used by the tied link (/intake?t=…) and by
  // a general submission matched to a record still waiting on its brand info.
  async function fillRecord(
    targetId: string,
    meta: { source: string; matched?: IntakeMatch | null }
  ): Promise<NextResponse> {
    const { data: target } = await supabase.from("brands").select("*").eq("id", targetId).single();
    if (!target) {
      return NextResponse.json({ error: "This intake link points to a client record that no longer exists." }, { status: 404 });
    }
    const tiedBrandId = targetId;
    const t = target as Record<string, unknown>;
    const isEmpty = (x: unknown) => x === null || x === undefined || x === "" || (Array.isArray(x) && x.length === 0);
    const patch: Record<string, unknown> = {};
    const fill = (k: string, val: unknown) => {
      if (!isEmpty(val) && isEmpty(t[k])) patch[k] = val;
    };
    fill("website", v.website || null);
    fill("tagline", v.tagline || null);
    fill("vertical", v.vertical || null);
    fill("vertical_other", v.vertical === "other" ? v.vertical_other || null : null);
    fill("overview_client_raw", v.overview_client_raw || null);
    fill("look_and_feel", v.look_and_feel || null);
    fill("what_to_avoid", v.what_to_avoid || null);
    fill("inspiration_references", v.inspiration_references || null);
    fill("audience_gender", v.audience_gender || null);
    fill("audience_age", v.audience_age || null);
    fill("audience_type", v.audience_type || null);
    fill("music_notes", v.music_notes || null);
    fill("client_asset_folder_url", v.client_asset_folder_url || null);
    fill("instagram", v.instagram || null);
    fill("facebook", v.facebook || null);
    fill("youtube", v.youtube || null);
    fill("tiktok", v.tiktok || null);
    fill("linkedin", v.linkedin || null);
    if (colors.length && isEmpty(t.colors)) patch.colors = colors;
    if (fonts.length && isEmpty(t.fonts)) patch.fonts = fonts;
    // The client's own contact (never a team member's) when the record has none.
    if (!isEmailAllowed(v.submitter_email) && isEmpty(t.poc_name) && isEmpty(t.submitter_name)) {
      patch.submitter_name = v.submitter_name;
      patch.submitter_email = v.submitter_email;
      patch.submitter_phone = v.submitter_phone || null;
    }
    // A record made when the form was sent from a deal waits in "draft" until
    // the client submits; now it's in, ready for review. Never touches a
    // record that's further along (approved stays approved).
    if (t.status === "draft") patch.status = "submitted";
    // Matched to a deal the record isn't linked to yet: link it, so the deal
    // and the Won build find it by deal id.
    const matchedDealId = meta.matched?.dealId ?? null;
    if (matchedDealId && /^\d+$/.test(matchedDealId) && isEmpty(t.source_deal_id)) {
      patch.source_deal_id = matchedDealId;
      patch.source_deal_url = dealUrl(matchedDealId);
    }
    if (Object.keys(patch).length) {
      let { error: upErr } = await supabase.from("brands").update(patch).eq("id", tiedBrandId);
      // A vertical the enum doesn't know yet: store Other + label, like insert.
      if (upErr && isEnumRejection(upErr.message)) {
        const fallback = verticalFallback(v.vertical);
        if (fallback) {
          Object.assign(patch, fallback);
          ({ error: upErr } = await supabase.from("brands").update(patch).eq("id", tiedBrandId));
        }
      }
      if (upErr) {
        alertError({ flow: "intake.tied-update", brandName: String(t.business_name ?? v.business_name), error: upErr.message, extras: { brand: tiedBrandId } });
        return NextResponse.json({ error: upErr.message }, { status: 500 });
      }
    }
    await supabase.from("brand_activity_log").insert({
      brand_id: tiedBrandId,
      event_type: "submitted",
      metadata: {
        source: meta.source,
        submitter: v.submitter_email,
        filled: Object.keys(patch),
        ...(meta.matched?.by ? { matched_by: meta.matched.by, typed_name: v.business_name } : {}),
        ...(meta.matched?.dealId ? { monday_deal_id: meta.matched.dealId } : {}),
      },
    });
    const tiedName = String(t.business_name ?? v.business_name);
    // A record made from a deal (before the sale) has no Dropbox folder yet:
    // make it now, like a fresh submission does, so the logos have a home.
    if (
      isEmpty(t.dropbox_folder_url) &&
      process.env.DROPBOX_REFRESH_TOKEN &&
      process.env.DROPBOX_APP_KEY &&
      process.env.DROPBOX_APP_SECRET
    ) {
      try {
        const tree = await ensureBrandFolderTree(tiedName);
        await supabase.from("brands").update({ dropbox_folder_url: tree.shareUrl }).eq("id", tiedBrandId);
      } catch (e) {
        alertError({ flow: "intake.tied-dropbox", brandName: tiedName, error: e, extras: { brand: tiedBrandId } });
      }
    }
    // Tell the team (same as a fresh submission), and whoever sent the form
    // plus the deal it came from.
    const tiedAppUrl = appUrl;
    notifyIntakeSubmission({
      brandId: tiedBrandId,
      businessName: tiedName,
      submitterName: v.submitter_name,
      submitterEmail: v.submitter_email,
      vertical: v.vertical || null,
      hasColors: colors.length > 0,
      appUrl: tiedAppUrl,
    });
    await notifyIntakeReceived({
      admin: supabase,
      brandId: tiedBrandId,
      brandName: tiedName,
      submitterName: v.submitter_name,
      sentBy: (t.intake_sent_by as string | null) ?? null,
      dealId: (t.source_deal_id as string | null) ?? matchedDealId ?? null,
      appUrl: tiedAppUrl,
      ownerIds: meta.matched?.deal?.ownerIds,
      matchedBy: meta.matched?.by && meta.matched.by !== "deal_link" ? matchLabel(meta.matched.by) : null,
    }).catch(() => {});
    // Logos upload to this same id with the upload pass; the record already
    // exists, so there's no new row to make and no dupe to flag.
    return NextResponse.json({ id: tiedBrandId, updated: true, uploadToken: uploadTokenFor(tiedBrandId) }, { status: 200 });
  }

  // Tied intake: a per-client link (/intake?t=…) carries a signed token for an
  // existing record. Fill it instead of making a second record for a client we
  // already have (the post-sale duplicate).
  const tiedBrandId = verifyIntakeToken(v.brand_token);
  if (tiedBrandId) return fillRecord(tiedBrandId, { source: "tied_intake_link" });

  // The general form: find the client before saving (lib/intake/match.ts).
  // Best-effort and time-boxed: a submission is never lost over a lookup.
  let match: IntakeMatch | null = null;
  try {
    match = await Promise.race([
      matchIntake(supabase, {
        businessName: v.business_name,
        submitterEmail: v.submitter_email,
        website: v.website || null,
        dealId: linkDealId,
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 12_000)),
    ]);
  } catch (e) {
    alertError({ flow: "intake.match", brandName: v.business_name, error: e, extras: { submitter: v.submitter_email } });
  }
  // Their record is waiting on exactly this: fill it, no second record.
  if (match?.brand && match.waiting) {
    return fillRecord(match.brand.id, { source: linkDealId ? "closed_won_intake_link" : "public_intake", matched: match });
  }
  // A new record. Linked to the deal when we found one and it has no record
  // yet; a client whose record already has their brand on file gets this one
  // flagged for the AM to merge instead (nothing approved changes unseen).
  const sourceDealId = match?.brand ? null : match?.dealId ?? linkDealId;
  const sourceDealUrl = sourceDealId ? dealUrl(sourceDealId) : null;

  // Duplicate detection — a client submitting the public form can't be asked,
  // so the submission always goes through, but if the business name looks like
  // an existing brand (exact ignoring case/punctuation, or a short/long variant
  // where every word of one name appears in the other, e.g. "FIM" vs
  // "FIM Yachts - Fabbrica Italiana Motoscafi"), flag it in internal_notes so
  // the AM sees it during review and merges instead of approving a second row.
  let dupeNote: string | null = null;
  if (match?.brand) {
    dupeNote = `POSSIBLE DUPLICATE: this looks like ${match.brand.business_name} (matched by ${matchLabel(match.by)}), which already has its brand on file. Review and merge into that record instead of approving a second one.`;
  } else if (match?.possible) {
    dupeNote = `POSSIBLE DUPLICATE: this may be ${match.possible.name}, which already exists. Review and merge instead of approving a second record if it's the same client.`;
  }
  if (!dupeNote) try {
    const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const norm = (s: string) => tokens(s).join("");
    const { data: existingBrands } = await supabase
      .from("brands")
      .select("business_name");
    const similar = (existingBrands ?? []).find((b) => {
      const a = b.business_name as string;
      if (!a) return false;
      if (norm(a) === norm(v.business_name)) return true;
      const ta = tokens(a), tb = tokens(v.business_name);
      if (!ta.length || !tb.length) return false;
      const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
      return small.every((t) => big.includes(t));
    });
    if (similar) {
      dupeNote = `POSSIBLE DUPLICATE: a brand named "${similar.business_name}" already exists. Review and merge instead of approving a second record.`;
    }
  } catch {
    // best-effort — never block an intake submission on the dupe check
  }

  // Someone on our team filling the form in for the client (common after a
  // deal closes) is not the client's contact. The submitter columns double as
  // the brand's POC (a database trigger keeps them in step), so leave them
  // empty; the AM sets the real client contact during review.
  const filledByTeam = isEmailAllowed(v.submitter_email);

  const intakeRow = {
      ...(filledByTeam
        ? {}
        : {
            submitter_name: v.submitter_name,
            submitter_email: v.submitter_email,
            submitter_phone: v.submitter_phone || null,
          }),
      // Internal notes stay a manual AM scratchpad — no routine auto-note is
      // written. The only exception is a genuine possible-duplicate, surfaced
      // once on the review page so the AM merges instead of adding a second row.
      ...(dupeNote ? { internal_notes: dupeNote } : {}),

      business_name: v.business_name,
      website: v.website || null,
      tagline: v.tagline || null,
      vertical: v.vertical || null,
      vertical_other: v.vertical === "other" ? v.vertical_other || null : null,

      overview_client_raw: v.overview_client_raw || null,
      look_and_feel: v.look_and_feel || null,
      what_to_avoid: v.what_to_avoid || null,
      inspiration_references: v.inspiration_references || null,

      audience_gender: v.audience_gender || null,
      audience_age: v.audience_age || null,
      audience_type: v.audience_type || null,
      music_notes: v.music_notes || null,

      client_asset_folder_url: v.client_asset_folder_url || null,

      instagram: v.instagram || null,
      facebook: v.facebook || null,
      youtube: v.youtube || null,
      tiktok: v.tiktok || null,
      linkedin: v.linkedin || null,

      source_deal_id: sourceDealId,
      source_deal_url: sourceDealUrl,

      colors,
      fonts,
      status: "submitted",
  };

  // Lifecycle: a submission with no won deal behind it is a PROSPECT (e.g. BD
  // sent the intake link mid-sales-cycle to collect branding for the pitch).
  // A won deal behind it (a Closed Won link, or matched to a Won deal) keeps
  // the column default. If the enum value isn't available for any reason,
  // fall back to a plain insert — a submission must never be lost over a label.
  const wonDeal = !!sourceDealId && (sourceDealId === linkDealId || match?.deal?.stage === "Won");
  const firstTry: Record<string, unknown> = wonDeal
    ? intakeRow
    : { ...intakeRow, engagement_type: "prospect" };
  let { data, error } = await supabase.from("brands").insert(firstTry).select("id").single();
  // A vertical the database list does not know yet (Hospitality / Luxury
  // Goods before the enum is extended): store it as Other + its label.
  if (error && isEnumRejection(error.message)) {
    const fallback = verticalFallback(v.vertical);
    if (fallback) {
      Object.assign(intakeRow, fallback);
      Object.assign(firstTry, fallback);
      ({ data, error } = await supabase.from("brands").insert(firstTry).select("id").single());
    }
  }
  if (error && !wonDeal && /enum|engagement_type/i.test(error.message)) {
    ({ data, error } = await supabase.from("brands").insert(intakeRow).select("id").single());
  }

  if (error || !data) {
    alertError({
      flow: "intake.insert",
      brandName: v.business_name,
      error: error?.message ?? "no row returned",
      extras: { submitter: v.submitter_email },
    });
    return NextResponse.json({ error: error?.message ?? "Could not save submission" }, { status: 500 });
  }

  await supabase.from("brand_activity_log").insert({
    brand_id: data.id,
    event_type: "submitted",
    metadata: {
      source: linkDealId ? "closed_won_intake_link" : "public_intake",
      submitter: v.submitter_email,
      ...(sourceDealId ? { monday_deal_id: sourceDealId } : {}),
      ...(match?.by ? { matched_by: match.by } : {}),
    },
  });

  // Create the brand's parent Dropbox folder right away so the AM has
  // somewhere to drop files the moment they pick up the record — rather
  // than waiting for the approve step.
  //
  // Layout: /NN x SG/Active Clients/{Brand}/ with Assets/Logo, Assets/Video Assets, and
  // the current year subfolder.
  //
  // Best-effort: we DO await it so Vercel doesn't kill the function mid-
  // fetch, but a failure won't block the brand row (already persisted).
  if (
    process.env.DROPBOX_REFRESH_TOKEN &&
    process.env.DROPBOX_APP_KEY &&
    process.env.DROPBOX_APP_SECRET
  ) {
    try {
      const tree = await ensureBrandFolderTree(v.business_name);
      await supabase
        .from("brands")
        .update({ dropbox_folder_url: tree.shareUrl })
        .eq("id", data.id);
    } catch (e) {
      console.error(`[intake] Dropbox folder creation failed: ${(e as Error).message}`);
      alertError({
        flow: "intake.dropbox",
        brandName: v.business_name,
        error: e,
        extras: { brand_id: data.id as string },
      });
    }
  }

  // Notify the team. We DON'T await this — the user's form submit shouldn't
  // wait on the webhook latency, and the helper swallows errors anyway.
  // The brand row is already safely persisted at this point.
  notifyIntakeSubmission({
    brandId: data.id,
    businessName: v.business_name,
    submitterName: v.submitter_name,
    submitterEmail: v.submitter_email,
    vertical: v.vertical || null,
    hasColors: colors.length > 0,
    appUrl,
  });

  // Linked to a deal: a note on the deal, and an email to whoever owns it
  // (nobody sent this form from Surroundings, so tell the deal's owners).
  if (sourceDealId) {
    await notifyIntakeReceived({
      admin: supabase,
      brandId: data.id as string,
      brandName: v.business_name,
      submitterName: v.submitter_name,
      sentBy: null,
      dealId: sourceDealId,
      appUrl,
      ownerIds: match?.deal?.ownerIds,
      matchedBy: match?.by && match.by !== "deal_link" ? matchLabel(match.by) : null,
    }).catch(() => {});
  }

  // If the intake came from a Closed Won deal-stamped link, fire a DM to
  // Justin (AM Head) so he can assign an AM. Fetch the deal snapshot fresh
  // — we need it to include deal context in the card. We DO await this so
  // Vercel doesn't kill the fetch on serverless shutdown.
  if (linkDealId && sourceDealId === linkDealId) {
    try {
      const deal = await fetchDealSnapshot(sourceDealId);
      const brandLite: BrandLite = {
        id: data.id as string,
        business_name: v.business_name,
        submitter_name: v.submitter_name,
        submitter_email: v.submitter_email,
        submitter_phone: v.submitter_phone || null,
        account_manager: null,
        dropbox_folder_url: null,
        source_deal_url: sourceDealUrl,
      };
      await notifyAmHeadAssignmentNeeded({ brand: brandLite, deal, appUrl });
    } catch (e) {
      // Don't fail the intake response if the notification flow has issues —
      // the brand row is safely persisted and the team can still see it on
      // the dashboard via notifyIntakeSubmission above.
      alertError({
        flow: "intake.am_head_dm",
        brandName: v.business_name,
        error: e,
        extras: { source_deal_id: sourceDealId },
      });
    }
  }

  return NextResponse.json({ id: data.id });
}
