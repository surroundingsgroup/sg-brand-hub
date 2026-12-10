import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { CheckCircle2, FileText } from "lucide-react";
import { getProposalByToken } from "@/lib/proposals/store";
import { brandFormNeededForProposal } from "@/lib/intake/deal";
import { brandTheme, readableOn } from "@/lib/proposals/branding";
import { parseBody } from "@/lib/proposals/richtext";
import { renderInline } from "@/components/proposals/inline-text";
import { ViewPing, InvestmentAndAccept, SectionDwellTracker } from "./proposal-actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export async function generateMetadata({ params }: { params: { token: string } }) {
  const p = await getProposalByToken(params.token).catch(() => null);
  if (!p) return { title: "Proposal" };
  return { title: `${p.client_name ?? "Proposal"} — Proposal` };
}

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

// Format a bare YYYY-MM-DD as a local calendar day (no timezone shift).
function fmtDay(ymd: string | null): string {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

export default async function ProposalSharePage({ params }: { params: { token: string } }) {
  noStore();
  const p = await getProposalByToken(params.token);
  if (!p) notFound();

  const theme = brandTheme(p.brand);
  const accent = p.accent_color || theme.accent; // signature, for figures + button
  const { canvas, ink, muted, line, heroBg, heroFg, headingColor, tableHeadBg, tableHeadFg, tableTotalBg, discountText } = theme;
  const accentText = theme.accentText;
  const tableTotalFg = readableOn(tableTotalBg);
  const heroSubtle = readableOn(heroBg) === "#FFFFFF" ? "rgba(255,255,255,0.72)" : "rgba(17,17,17,0.6)";
  const headingStyle: React.CSSProperties = { fontFamily: theme.headingFont, textTransform: theme.headingUppercase ? "uppercase" : "none" };

  const content = p.content;
  const isLive = p.status === "sent" || p.status === "viewed";
  // Accepted and their brand intake isn't in yet: offer the brand form right
  // here, the moment they've said yes. Never blocks the page.
  const offerBrandForm = await brandFormNeededForProposal(p).catch(() => false);
  // Offer expiry — compared in the agency's timezone so "today" matches the
  // server-side accept guard. Only gates acceptance while the proposal is live.
  const validUntil = content.validUntil || null;
  const todayET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const expired = !!validUntil && todayET > validUntil;
  const dateLabel = fmtDate(p.sent_at || p.created_at);
  const preparedFor = p.client_contact_name || p.client_name || "";
  // The hero title is the client name; surface what the proposal is actually
  // for underneath it. House titles are "Client | What it is", so show the part
  // after the "|". If there's no "|", fall back to the whole title when it adds
  // something beyond the client name.
  const rawTitle = (p.title ?? "").trim();
  const subject = rawTitle.includes("|")
    ? rawTitle.split("|").slice(1).join("|").trim()
    : rawTitle && rawTitle.toLowerCase() !== (p.client_name ?? "").trim().toLowerCase()
      ? rawTitle
      : "";

  const trackedSections = [
    ...content.sections.map((s) => ({ id: s.id, title: s.title })),
    ...(content.lineItems.length ? [{ id: "investment", title: "Investment" }] : []),
  ];

  return (
    <div style={{ backgroundColor: canvas, color: ink, fontFamily: theme.bodyFont }} className="min-h-screen">
      {theme.fontsHref ? <link rel="stylesheet" href={theme.fontsHref} /> : null}
      {isLive ? (
        <>
          <ViewPing token={p.share_token} />
          <SectionDwellTracker token={p.share_token} sections={trackedSections} />
        </>
      ) : null}

      {/* Top bar */}
      <div style={{ borderColor: line }} className="border-b">
        <div className="mx-auto flex max-w-[860px] items-center justify-between px-6 py-4">
          <span style={{ ...headingStyle, color: ink }} className="text-[14px] font-bold tracking-tight">{theme.name}</span>
          <a href={`${APP_URL}/api/share/proposal/${p.share_token}/pdf`} target="_blank" rel="noopener noreferrer" style={{ borderColor: line, color: muted }} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium hover:opacity-80">
            <FileText className="h-3.5 w-3.5" /> Download PDF
          </a>
        </div>
      </div>

      {/* Hero */}
      <section style={{ backgroundColor: heroBg, color: heroFg }}>
        <div className="mx-auto max-w-[860px] px-6 py-16 md:py-24">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: heroSubtle }}>
            <span>Proposal</span>
            <span>{dateLabel}</span>
          </div>
          <h1 className="mt-6 text-[40px] font-bold leading-[1.02] tracking-tight md:text-[64px]" style={{ ...headingStyle, color: heroFg, letterSpacing: "-0.03em" }}>
            {p.client_name}
          </h1>
          {subject ? (
            <p className="mt-4 text-[20px] font-medium leading-snug md:text-[26px]" style={{ color: heroFg }}>
              {subject}
            </p>
          ) : null}
          <p className="mt-3 text-[16px] md:text-[18px]" style={{ color: heroSubtle }}>
            {preparedFor ? `Prepared for ${preparedFor} by ${theme.name}` : `Prepared by ${theme.name}`}
          </p>
        </div>
      </section>

      {/* Status banners */}
      {p.status === "accepted" ? (
        <div style={{ backgroundColor: "#ecfdf5", borderColor: "#a7f3d0" }} className="border-b">
          <div className="mx-auto flex max-w-[860px] items-center gap-2.5 px-6 py-4 text-[14px] text-emerald-800">
            <CheckCircle2 className="h-5 w-5 flex-none" />
            <span>
              Accepted by {p.accepted_by_name} on {fmtDate(p.accepted_at)}. Thank you. Our team has been notified.
              {p.countersigned_at ? ` Countersigned by ${p.countersigned_by_name} on ${fmtDate(p.countersigned_at)}.` : ""}
            </span>
          </div>
        </div>
      ) : null}

      {/* Next step after accepting: the brand form (only until it's in). */}
      {offerBrandForm ? (
        <div style={{ backgroundColor: canvas, borderColor: line }} className="border-b">
          <div className="mx-auto flex max-w-[860px] flex-col gap-4 px-6 py-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-[16px] font-semibold" style={{ color: ink }}>
                One more step: tell us about your brand
              </div>
              <p className="mt-1 max-w-[560px] text-[14px] leading-relaxed" style={{ color: muted }}>
                About 10 minutes for your logos, colors, fonts, voice and audience, so our creative team has everything from day one. Have a brand guide? Upload it and it fills in most of the form.
              </p>
            </div>
            <a
              href={`/share/proposal/${encodeURIComponent(params.token)}/brand-form`}
              style={{ backgroundColor: accent, color: readableOn(accent) }}
              className="inline-flex flex-none items-center justify-center rounded-full px-6 py-3 text-[14px] font-semibold transition-opacity hover:opacity-90"
            >
              Open the brand form
            </a>
          </div>
        </div>
      ) : null}

      {p.status === "accepted" ? null : p.status === "declined" ? (
        <div style={{ backgroundColor: canvas, borderColor: line }} className="border-b">
          <div className="mx-auto max-w-[860px] px-6 py-4 text-[14px]" style={{ color: muted }}>This proposal is no longer active. Please reach out if you would like us to revisit it.</div>
        </div>
      ) : p.status === "draft" ? (
        <div style={{ backgroundColor: "#fffbeb", borderColor: "#fde68a" }} className="border-b">
          <div className="mx-auto max-w-[860px] px-6 py-4 text-[13px] text-amber-800">Draft preview. This proposal has not been sent yet, so opens are not tracked and it cannot be accepted.</div>
        </div>
      ) : null}

      {/* Expired offer — shown while the proposal is still live but past its date. */}
      {isLive && expired ? (
        <div style={{ backgroundColor: "#fffbeb", borderColor: "#fde68a" }} className="border-b">
          <div className="mx-auto max-w-[860px] px-6 py-4 text-[13px] text-amber-800">
            This proposal was valid through {fmtDay(validUntil)} and can no longer be accepted online. Please reach out and we will send you an updated version.
          </div>
        </div>
      ) : null}

      {/* Body */}
      <main className="mx-auto max-w-[860px] px-6 py-14 md:py-20">
        {content.intro ? <p className="text-[18px] leading-[1.7] md:text-[20px]" style={{ color: ink }}>{content.intro}</p> : null}

        {content.sections.map((s, i) => (
          <section key={s.id} data-proposal-section={s.id} className="mt-14 border-t pt-10 first:mt-10" style={{ borderColor: line }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: accentText }}>{String(i + 1).padStart(2, "0")}</div>
            <h2 className="mt-3 text-[28px] font-extrabold tracking-tight md:text-[34px]" style={{ ...headingStyle, color: headingColor }}>{s.title}</h2>
            <SectionBody body={s.body} ink={ink} muted={muted} accent={accent} headingColor={headingColor} />
          </section>
        ))}

        {/* Investment (with optional package checkboxes), terms, and accept */}
        <InvestmentAndAccept
          token={p.share_token}
          status={p.status}
          content={content}
          discount={p.discount}
          currency={p.currency}
          expired={expired}
          validThroughLabel={validUntil ? fmtDay(validUntil) : null}
          sectionNumber={String(content.sections.length + 1).padStart(2, "0")}
          headingStyle={headingStyle}
          theme={{ ink, muted, line, accent, accentText, headingColor, tableHeadBg, tableHeadFg, tableTotalBg, tableTotalFg, discountText, acceptFg: readableOn(accent) }}
          contactName={p.signer_name || p.client_contact_name}
          contactEmail={p.signer_email || p.client_contact_email}
          terms={content.terms ? (
            <section className="mt-14 border-t pt-10" style={{ borderColor: line }}>
              <h2 className="text-[16px] font-bold tracking-wide" style={{ ...headingStyle, color: headingColor }}>Terms</h2>
              <p className="mt-3 whitespace-pre-wrap text-[14px] leading-[1.7]" style={{ color: muted }}>{content.terms}</p>
            </section>
          ) : null}
        />

        <footer className="mt-16 border-t pt-8 text-center text-[12px]" style={{ borderColor: line, color: muted }}>
          Prepared by {theme.name}
          {dateLabel ? ` · ${dateLabel}` : ""}
        </footer>
      </main>
    </div>
  );
}

function SectionBody({ body, ink, muted, accent, headingColor }: { body: string; ink: string; muted: string; accent: string; headingColor: string }) {
  const blocks = parseBody(body);
  if (!blocks.length) return null;
  return (
    <div className="mt-4">
      {blocks.map((b, i) => {
        if (b.kind === "label") {
          return (
            <div key={i} className={i === 0 ? "text-[15px] font-bold" : "mt-7 text-[15px] font-bold"} style={{ color: headingColor }}>
              <span className="inline-block border-b-2 pb-1" style={{ borderColor: accent }}>{renderInline(b.text)}</span>
            </div>
          );
        }
        if (b.kind === "para") {
          return (
            <p key={i} className={i === 0 ? "text-[16px] leading-[1.75] md:text-[17px]" : "mt-4 text-[16px] leading-[1.75] md:text-[17px]"} style={{ color: ink, opacity: 0.9 }}>
              {renderInline(b.text)}
            </p>
          );
        }
        const sub = b.level === 1;
        return (
          <div key={i} className={`flex gap-3 ${i === 0 ? "" : "mt-2.5"} ${sub ? "ml-7" : "ml-1"}`}>
            <span className="mt-[9px] flex-none rounded-full" style={{ width: sub ? 5 : 6, height: sub ? 5 : 6, backgroundColor: sub ? muted : accent }} />
            <span className={sub ? "text-[15px] leading-[1.6]" : "text-[16px] leading-[1.65]"} style={{ color: ink, opacity: sub ? 0.82 : 0.92 }}>{renderInline(b.text)}</span>
          </div>
        );
      })}
    </div>
  );
}
