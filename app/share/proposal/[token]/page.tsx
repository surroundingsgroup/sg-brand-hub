import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { CheckCircle2, FileText } from "lucide-react";
import { getProposalByToken } from "@/lib/proposals/store";
import { brandTheme, readableOn } from "@/lib/proposals/branding";
import { computeTotals, money } from "@/lib/proposals/totals";
import { parseBody } from "@/lib/proposals/richtext";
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
  const { canvas, ink, muted, line, heroBg, heroFg, headingColor, tableHeadBg, tableHeadFg, tableTotalBg, discountText } = theme;
  const accentText = theme.accentText;
  const tableTotalFg = readableOn(tableTotalBg);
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
            <h2 className="mt-3 text-[28px] font-extrabold tracking-tight md:text-[34px]" style={{ ...headingStyle, color: headingColor }}>{s.title}</h2>
            <SectionBody body={s.body} ink={ink} muted={muted} accent={accent} headingColor={headingColor} />
          </section>
        ))}

        {/* Investment */}
        {content.lineItems.length > 0 ? (
          <section data-proposal-section="investment" className="mt-14 border-t pt-10" style={{ borderColor: line }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: accentText }}>{String(content.sections.length + 1).padStart(2, "0")}</div>
            <h2 className="mt-3 text-[28px] font-extrabold tracking-tight md:text-[34px]" style={{ ...headingStyle, color: headingColor }}>Investment</h2>

            <div className="mt-7 overflow-hidden rounded-2xl" style={{ backgroundColor: "#ffffff", boxShadow: "0 26px 64px -30px rgba(15,30,45,0.55)" }}>
              {/* Table header */}
              <div className="flex items-center px-6 py-3.5 text-[11px] font-bold uppercase tracking-[0.16em]" style={{ backgroundColor: tableHeadBg, color: tableHeadFg }}>
                <div className="flex-1">Item</div>
                <div className="w-12 flex-none text-right">Qty</div>
                <div className="w-36 flex-none text-right">Price</div>
              </div>

              {/* Line items */}
              {content.lineItems.map((li, idx) => {
                const lineAmt = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
                return (
                  <div key={li.id} className="flex items-start px-6 py-5" style={{ borderTop: idx > 0 ? `1px solid ${line}` : undefined }}>
                    <div className="min-w-0 flex-1 pr-4">
                      <div className="text-[16px] font-bold leading-snug" style={{ color: ink }}>{li.label || "Item"}</div>
                      {li.description ? <div className="mt-1.5 text-[13.5px] leading-[1.55]" style={{ color: muted }}>{li.description}</div> : null}
                    </div>
                    <div className="w-12 flex-none pt-1 text-right text-[14px]" style={{ color: muted }}>{li.qty}</div>
                    <div className="w-36 flex-none pt-0.5 text-right">
                      <span className="text-[17px] font-bold" style={{ color: ink }}>{money(lineAmt, p.currency)}</span>
                      {li.recurring ? <span className="block text-[11px] font-medium" style={{ color: muted }}>{li.cadence || "per month"}</span> : null}
                    </div>
                  </div>
                );
              })}

              {/* Subtotal + discount */}
              {oneTimeItems.length > 0 && totals.discount > 0 ? (
                <div className="px-6 py-4" style={{ borderTop: `1px solid ${line}`, backgroundColor: "rgba(15,30,45,0.02)" }}>
                  <div className="ml-auto max-w-[300px] space-y-2">
                    <div className="flex items-center justify-between text-[14px]"><span style={{ color: muted }}>Subtotal</span><span style={{ color: ink }}>{money(totals.subtotal, p.currency)}</span></div>
                    <div className="flex items-center justify-between text-[14px] font-semibold"><span style={{ color: discountText }}>Discount</span><span style={{ color: discountText }}>-{money(totals.discount, p.currency)}</span></div>
                  </div>
                </div>
              ) : null}

              {/* Total rows */}
              {oneTimeItems.length > 0 ? (
                <div className="flex items-center px-6 py-5" style={{ backgroundColor: tableTotalBg, color: tableTotalFg }}>
                  <div className="flex-1 text-[12px] font-bold uppercase tracking-[0.18em]">{recurringItems.length > 0 ? "One-time Total" : "Total"}</div>
                  <div className="flex-none text-right text-[26px] font-extrabold tracking-tight">{money(totals.total, p.currency)}</div>
                </div>
              ) : null}
              {recurringItems.length > 0 ? (
                <div className="flex items-center px-6 py-5" style={{ backgroundColor: tableTotalBg, color: tableTotalFg, borderTop: oneTimeItems.length > 0 ? "1px solid rgba(255,255,255,0.14)" : undefined }}>
                  <div className="flex-1 text-[12px] font-bold uppercase tracking-[0.18em]">Monthly Total</div>
                  <div className="flex-none text-right text-[26px] font-extrabold tracking-tight">{money(totals.recurring, p.currency)}<span className="text-[13px] font-semibold opacity-80">/mo</span></div>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Terms */}
        {content.terms ? (
          <section className="mt-14 border-t pt-10" style={{ borderColor: line }}>
            <h2 className="text-[16px] font-bold tracking-wide" style={{ ...headingStyle, color: headingColor }}>Terms</h2>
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

function SectionBody({ body, ink, muted, accent, headingColor }: { body: string; ink: string; muted: string; accent: string; headingColor: string }) {
  const blocks = parseBody(body);
  if (!blocks.length) return null;
  return (
    <div className="mt-4">
      {blocks.map((b, i) => {
        if (b.kind === "label") {
          return (
            <div key={i} className={i === 0 ? "text-[15px] font-bold" : "mt-7 text-[15px] font-bold"} style={{ color: headingColor }}>
              <span className="inline-block border-b-2 pb-1" style={{ borderColor: accent }}>{b.text}</span>
            </div>
          );
        }
        if (b.kind === "para") {
          return (
            <p key={i} className={i === 0 ? "text-[16px] leading-[1.75] md:text-[17px]" : "mt-4 text-[16px] leading-[1.75] md:text-[17px]"} style={{ color: ink, opacity: 0.9 }}>
              {b.text}
            </p>
          );
        }
        const sub = b.level === 1;
        return (
          <div key={i} className={`flex gap-3 ${i === 0 ? "" : "mt-2.5"} ${sub ? "ml-7" : "ml-1"}`}>
            <span className="mt-[9px] flex-none rounded-full" style={{ width: sub ? 5 : 6, height: sub ? 5 : 6, backgroundColor: sub ? muted : accent }} />
            <span className={sub ? "text-[15px] leading-[1.6]" : "text-[16px] leading-[1.65]"} style={{ color: ink, opacity: sub ? 0.82 : 0.92 }}>{b.text}</span>
          </div>
        );
      })}
    </div>
  );
}
