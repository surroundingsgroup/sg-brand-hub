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
  const accent = p.accent_color || theme.accent;
  const fg = readableOn(accent);
  const subtle = fg === "#FFFFFF" ? "rgba(255,255,255,0.72)" : "rgba(17,17,17,0.6)";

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
    <div>
      {isLive ? (
        <>
          <ViewPing token={p.share_token} />
          <SectionDwellTracker token={p.share_token} sections={trackedSections} />
        </>
      ) : null}

      {/* Top bar */}
      <div className="border-b border-black/5">
        <div className="mx-auto flex max-w-[860px] items-center justify-between px-6 py-4">
          <span className="text-[13px] font-semibold tracking-tight text-neutral-900">{theme.name}</span>
          <a href={`${APP_URL}/api/share/proposal/${p.share_token}/pdf`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-black/10 px-3 py-1.5 text-[12px] font-medium text-neutral-600 hover:bg-neutral-50">
            <FileText className="h-3.5 w-3.5" /> Download PDF
          </a>
        </div>
      </div>

      {/* Hero */}
      <section style={{ backgroundColor: accent, color: fg }}>
        <div className="mx-auto max-w-[860px] px-6 py-16 md:py-24">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: subtle }}>
            <span>Proposal</span>
            <span>{dateLabel}</span>
          </div>
          <h1 className="mt-6 text-[40px] font-bold leading-[1.02] tracking-tight md:text-[64px]" style={{ letterSpacing: "-0.03em" }}>
            {p.client_name}
          </h1>
          {preparedFor ? (
            <p className="mt-4 text-[16px] md:text-[18px]" style={{ color: subtle }}>
              Prepared for {preparedFor} by {theme.name}
            </p>
          ) : (
            <p className="mt-4 text-[16px] md:text-[18px]" style={{ color: subtle }}>
              Prepared by {theme.name}
            </p>
          )}
        </div>
      </section>

      {/* Status banners */}
      {p.status === "accepted" ? (
        <div className="border-b border-emerald-200 bg-emerald-50">
          <div className="mx-auto flex max-w-[860px] items-center gap-2.5 px-6 py-4 text-[14px] text-emerald-800">
            <CheckCircle2 className="h-5 w-5 flex-none" />
            <span>
              Accepted by {p.accepted_by_name} on {fmtDate(p.accepted_at)}. Thank you. Our team has been notified.
              {p.countersigned_at ? ` Countersigned by ${p.countersigned_by_name} on ${fmtDate(p.countersigned_at)}.` : ""}
            </span>
          </div>
        </div>
      ) : p.status === "declined" ? (
        <div className="border-b border-black/10 bg-neutral-100">
          <div className="mx-auto max-w-[860px] px-6 py-4 text-[14px] text-neutral-600">This proposal is no longer active. Please reach out if you would like us to revisit it.</div>
        </div>
      ) : p.status === "draft" ? (
        <div className="border-b border-amber-200 bg-amber-50">
          <div className="mx-auto max-w-[860px] px-6 py-4 text-[13px] text-amber-800">Draft preview. This proposal has not been sent yet, so opens are not tracked and it cannot be accepted.</div>
        </div>
      ) : null}

      {/* Body */}
      <main className="mx-auto max-w-[860px] px-6 py-14 md:py-20">
        {content.intro ? <p className="text-[18px] leading-[1.7] text-neutral-700 md:text-[20px]">{content.intro}</p> : null}

        {content.sections.map((s, i) => (
          <section key={s.id} data-proposal-section={s.id} className="mt-14 border-t border-black/10 pt-10 first:mt-10">
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">{String(i + 1).padStart(2, "0")}</div>
            <h2 className="mt-3 text-[26px] font-semibold tracking-tight text-neutral-900 md:text-[30px]">{s.title}</h2>
            {s.body ? <p className="mt-4 whitespace-pre-wrap text-[16px] leading-[1.75] text-neutral-700 md:text-[17px]">{s.body}</p> : null}
          </section>
        ))}

        {/* Investment */}
        {content.lineItems.length > 0 ? (
          <section data-proposal-section="investment" className="mt-14 border-t border-black/10 pt-10">
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">{String(content.sections.length + 1).padStart(2, "0")}</div>
            <h2 className="mt-3 text-[26px] font-semibold tracking-tight text-neutral-900 md:text-[30px]">Investment</h2>

            <div className="mt-6 overflow-hidden rounded-2xl border border-black/10">
              {content.lineItems.map((li, i) => {
                const line = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
                return (
                  <div key={li.id} className={`flex items-start justify-between gap-4 px-5 py-4 ${i > 0 ? "border-t border-black/10" : ""}`}>
                    <div className="min-w-0">
                      <div className="text-[15px] font-medium text-neutral-900">{li.label || "Item"}</div>
                      {li.description ? <div className="mt-0.5 text-[13px] text-neutral-500">{li.description}</div> : null}
                      {li.qty !== 1 ? <div className="mt-0.5 text-[12px] text-neutral-400">{li.qty} x {money(li.unitPrice, p.currency)}</div> : null}
                    </div>
                    <div className="flex-none text-right text-[15px] font-semibold text-neutral-900">
                      {money(line, p.currency)}
                      {li.recurring ? <span className="ml-1 text-[12px] font-normal text-neutral-400">{li.cadence || "per month"}</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Totals */}
            <div className="mt-5 ml-auto max-w-sm space-y-1.5 text-[15px]">
              {oneTimeItems.length > 0 ? (
                <>
                  {totals.discount > 0 ? (
                    <>
                      <Row label="Subtotal" value={money(totals.subtotal, p.currency)} />
                      <Row label="Discount" value={`-${money(totals.discount, p.currency)}`} />
                    </>
                  ) : null}
                  <div className="flex items-center justify-between border-t border-black/10 pt-2">
                    <span className="font-semibold text-neutral-900">{recurringItems.length > 0 ? "One-time total" : "Total"}</span>
                    <span className="text-[20px] font-bold" style={{ color: accent }}>{money(totals.total, p.currency)}</span>
                  </div>
                </>
              ) : null}
              {recurringItems.length > 0 ? (
                <div className="flex items-center justify-between border-t border-black/10 pt-2">
                  <span className="font-semibold text-neutral-900">Monthly</span>
                  <span className="text-[20px] font-bold" style={{ color: accent }}>
                    {money(totals.recurring, p.currency)}<span className="text-[13px] font-normal text-neutral-400">/mo</span>
                  </span>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Terms */}
        {content.terms ? (
          <section className="mt-14 border-t border-black/10 pt-10">
            <h2 className="text-[16px] font-semibold text-neutral-900">Terms</h2>
            <p className="mt-3 whitespace-pre-wrap text-[14px] leading-[1.7] text-neutral-500">{content.terms}</p>
          </section>
        ) : null}

        {/* Accept */}
        {isLive ? (
          <section className="mt-14">
            <AcceptPanel token={p.share_token} accent={accent} fg={fg} contactName={p.client_contact_name} contactEmail={p.client_contact_email} />
          </section>
        ) : null}

        <footer className="mt-16 border-t border-black/10 pt-8 text-center text-[12px] text-neutral-400">
          Prepared by {theme.name}
          {dateLabel ? ` · ${dateLabel}` : ""}
        </footer>
      </main>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-neutral-500">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
