import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { CheckCircle2, FileText } from "lucide-react";
import { getProposalByToken } from "@/lib/proposals/store";
import { brandTheme, readableOn } from "@/lib/proposals/branding";
import { computeTotals, money } from "@/lib/proposals/totals";
import { ViewPing, AcceptPanel, SectionDwellTracker } from "./proposal-actions";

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

export default async function ProposalSharePage({ params }: { params: { token: string } }) {
  noStore();
  const p = await getProposalByToken(params.token);
  if (!p) notFound();

  const theme = brandTheme(p.brand);
  const accent = p.accent_color || theme.accent; // signature, for figures + button
  const { canvas, ink, muted, line, heroBg, heroFg } = theme;
  const accentText = theme.accentText;
  const heroSubtle = readableOn(heroBg) === "#FFFFFF" ? "rgba(255,255,255,0.72)" : "rgba(17,17,17,0.6)";
  const headingStyle: React.CSSProperties = { fontFamily: theme.headingFont, textTransform: theme.headingUppercase ? "uppercase" : "none" };

  const content = p.content;
  const totals = computeTotals(content, p.discount);
  const isLive = p.status === "sent" || p.status === "viewed";
  const dateLabel = fmtDate(p.sent_at || p.created_at);
  const preparedFor = p.client_contact_name || p.client_name || "";

  const oneTimeItems = content.lineItems.filter((li) => !li.recurring);
  const recurringItems = content.lineItems.filter((li) => li.recurring);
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
          <p className="mt-4 text-[16px] md:text-[18px]" style={{ color: heroSubtle }}>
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
      ) : p.status === "declined" ? (
        <div style={{ backgroundColor: canvas, borderColor: line }} className="border-b">
          <div className="mx-auto max-w-[860px] px-6 py-4 text-[14px]" style={{ color: muted }}>This proposal is no longer active. Please reach out if you would like us to revisit it.</div>
        </div>
      ) : p.status === "draft" ? (
        <div style={{ backgroundColor: "#fffbeb", borderColor: "#fde68a" }} className="border-b">
          <div className="mx-auto max-w-[860px] px-6 py-4 text-[13px] text-amber-800">Draft preview. This proposal has not been sent yet, so opens are not tracked and it cannot be accepted.</div>
        </div>
      ) : null}

      {/* Body */}
      <main className="mx-auto max-w-[860px] px-6 py-14 md:py-20">
        {content.intro ? <p className="text-[18px] leading-[1.7] md:text-[20px]" style={{ color: ink }}>{content.intro}</p> : null}

        {content.sections.map((s, i) => (
          <section key={s.id} data-proposal-section={s.id} className="mt-14 border-t pt-10 first:mt-10" style={{ borderColor: line }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: accentText }}>{String(i + 1).padStart(2, "0")}</div>
            <h2 className="mt-3 text-[26px] font-semibold tracking-tight md:text-[30px]" style={{ ...headingStyle, color: ink }}>{s.title}</h2>
            {s.body ? <p className="mt-4 whitespace-pre-wrap text-[16px] leading-[1.75] md:text-[17px]" style={{ color: ink, opacity: 0.85 }}>{s.body}</p> : null}
          </section>
        ))}

        {/* Investment */}
        {content.lineItems.length > 0 ? (
          <section data-proposal-section="investment" className="mt-14 border-t pt-10" style={{ borderColor: line }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: accentText }}>{String(content.sections.length + 1).padStart(2, "0")}</div>
            <h2 className="mt-3 text-[26px] font-semibold tracking-tight md:text-[30px]" style={{ ...headingStyle, color: ink }}>Investment</h2>

            <div className="mt-6 overflow-hidden rounded-2xl border" style={{ borderColor: line }}>
              {content.lineItems.map((li, i) => {
                const lineAmt = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
                return (
                  <div key={li.id} className="flex items-start justify-between gap-4 px-5 py-4" style={{ borderTop: i > 0 ? `1px solid ${line}` : undefined }}>
                    <div className="min-w-0">
                      <div className="text-[15px] font-medium" style={{ color: ink }}>{li.label || "Item"}</div>
                      {li.description ? <div className="mt-0.5 text-[13px]" style={{ color: muted }}>{li.description}</div> : null}
                      {li.qty !== 1 ? <div className="mt-0.5 text-[12px]" style={{ color: muted }}>{li.qty} x {money(li.unitPrice, p.currency)}</div> : null}
                    </div>
                    <div className="flex-none text-right text-[15px] font-semibold" style={{ color: ink }}>
                      {money(lineAmt, p.currency)}
                      {li.recurring ? <span className="ml-1 text-[12px] font-normal" style={{ color: muted }}>{li.cadence || "per month"}</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 ml-auto max-w-sm space-y-1.5 text-[15px]">
              {oneTimeItems.length > 0 ? (
                <>
                  {totals.discount > 0 ? (
                    <>
                      <Row label="Subtotal" value={money(totals.subtotal, p.currency)} muted={muted} />
                      <Row label="Discount" value={`-${money(totals.discount, p.currency)}`} muted={muted} />
                    </>
                  ) : null}
                  <div className="flex items-center justify-between border-t pt-2" style={{ borderColor: line }}>
                    <span className="font-semibold" style={{ color: ink }}>{recurringItems.length > 0 ? "One-time total" : "Total"}</span>
                    <span className="text-[20px] font-bold" style={{ color: accentText }}>{money(totals.total, p.currency)}</span>
                  </div>
                </>
              ) : null}
              {recurringItems.length > 0 ? (
                <div className="flex items-center justify-between border-t pt-2" style={{ borderColor: line }}>
                  <span className="font-semibold" style={{ color: ink }}>Monthly</span>
                  <span className="text-[20px] font-bold" style={{ color: accentText }}>
                    {money(totals.recurring, p.currency)}<span className="text-[13px] font-normal" style={{ color: muted }}>/mo</span>
                  </span>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Terms */}
        {content.terms ? (
          <section className="mt-14 border-t pt-10" style={{ borderColor: line }}>
            <h2 className="text-[16px] font-semibold" style={{ ...headingStyle, color: ink }}>Terms</h2>
            <p className="mt-3 whitespace-pre-wrap text-[14px] leading-[1.7]" style={{ color: muted }}>{content.terms}</p>
          </section>
        ) : null}

        {/* Accept */}
        {isLive ? (
          <section className="mt-14">
            <AcceptPanel token={p.share_token} accent={accent} fg={readableOn(accent)} ink={ink} line={line} muted={muted} contactName={p.client_contact_name} contactEmail={p.client_contact_email} />
          </section>
        ) : null}

        <footer className="mt-16 border-t pt-8 text-center text-[12px]" style={{ borderColor: line, color: muted }}>
          Prepared by {theme.name}
          {dateLabel ? ` · ${dateLabel}` : ""}
        </footer>
      </main>
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted: string }) {
  return (
    <div className="flex items-center justify-between" style={{ color: muted }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
