"use client";

// Client-facing accept / decline for a proposal, plus the open-tracking ping.
// Rendered only while the proposal is live (sent or viewed).

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { allLineItems, proposalTabs, type ProposalContent, type ProposalLineItem, type ProposalStatus } from "@/lib/proposals/types";
import { renderInline, renderInlineMultiline } from "@/components/proposals/inline-text";
import { parseBody } from "@/lib/proposals/richtext";
import { computeTotals, defaultSelection, isIncluded, money } from "@/lib/proposals/totals";
import { inferKindFromItems, inferKindFromTerms, serviceTermLine } from "@/lib/proposals/contract-terms";
import { recordViewAction, acceptProposalAction, declineProposalAction } from "./actions";

export function ViewPing({ token }: { token: string }) {
  useEffect(() => {
    recordViewAction(token, {
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      referrer: typeof document !== "undefined" ? document.referrer || null : null,
    });
  }, [token]);
  return null;
}

// Tracks how long the client spends on each section. Accumulates a second at a
// time against whichever section is at least half in view, but only while the
// tab is foregrounded (so a page left open overnight does not inflate it).
// Flushes every 10s and on page hide. Glances under 2s are dropped.
export function SectionDwellTracker({ token, sections }: { token: string; sections: Array<{ id: string; title: string }> }) {
  const ratios = useRef(new Map<string, number>());
  const pending = useRef(new Map<string, number>());

  useEffect(() => {
    const url = `/api/share/proposal/${token}/sections`;
    const titleById = new Map(sections.map((s) => [s.id, s.title]));

    const activeSection = (): string | null => {
      let best: string | null = null;
      let bestRatio = 0.5;
      for (const [id, r] of ratios.current) {
        if (r >= bestRatio) {
          bestRatio = r;
          best = id;
        }
      }
      return best;
    };

    const flush = (useBeacon: boolean) => {
      const entries: Array<{ sectionId: string; title: string | null; seconds: number }> = [];
      for (const [id, secs] of pending.current) {
        if (secs >= 2) entries.push({ sectionId: id, title: titleById.get(id) ?? null, seconds: Math.round(secs) });
      }
      pending.current = new Map();
      if (!entries.length) return;
      const body = JSON.stringify({ entries });
      if (useBeacon && typeof navigator !== "undefined" && navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
      } else {
        fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
      }
    };

    const els = sections
      .map((s) => document.querySelector<HTMLElement>(`[data-proposal-section="${CSS.escape(s.id)}"]`))
      .filter((el): el is HTMLElement => !!el);

    const observer = new IntersectionObserver(
      (obsEntries) => {
        for (const e of obsEntries) {
          const id = (e.target as HTMLElement).dataset.proposalSection;
          if (id) ratios.current.set(id, e.isIntersecting ? e.intersectionRatio : 0);
        }
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    els.forEach((el) => observer.observe(el));

    const tick = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const id = activeSection();
      if (id) pending.current.set(id, (pending.current.get(id) ?? 0) + 1);
    }, 1000);
    const flushTimer = window.setInterval(() => flush(false), 10000);

    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush(true);
    };
    const onPageHide = () => flush(true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      flush(true);
      observer.disconnect();
      window.clearInterval(tick);
      window.clearInterval(flushTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
    // sections is a stable per-render list from the server page; token identifies the proposal.
  }, [token, sections]);

  return null;
}

export function AcceptPanel({
  token,
  accent,
  fg,
  ink,
  line,
  muted,
  contactName,
  contactEmail,
  selection,
}: {
  token: string;
  accent: string;
  fg: string;
  ink: string;
  line: string;
  muted: string;
  contactName: string | null;
  contactEmail: string | null;
  selection?: string[];
}) {
  const router = useRouter();
  const [name, setName] = useState(contactName ?? "");
  const [email, setEmail] = useState(contactEmail ?? "");
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");

  async function accept() {
    setError(null);
    if (!name.trim()) return setError("Please enter your name.");
    if (!signature.trim()) return setError("Type your name below to sign and accept.");
    setBusy(true);
    const r = await acceptProposalAction(token, { name: name.trim(), email: email.trim() || null, signature: signature.trim(), selection: selection ?? null });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.refresh();
  }

  async function decline() {
    setBusy(true);
    const r = await declineProposalAction(token, reason.trim() || null);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.refresh();
  }

  const inputStyle = "w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-[15px] text-neutral-900 outline-none focus:border-black/40";

  return (
    <div className="rounded-2xl border bg-white p-5 shadow-sm md:p-7" style={{ borderColor: line }}>
      <h3 className="text-xl font-semibold" style={{ color: ink }}>Approve this proposal</h3>
      <p className="mt-1 text-[14px]" style={{ color: muted }}>Sign below to accept. Your acceptance and the date are recorded and sent to our team.</p>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[12px] font-medium text-neutral-500">Full name</span>
          <input className={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] font-medium text-neutral-500">Email (optional)</span>
          <input className={inputStyle} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
        </label>
      </div>
      <label className="mt-3 block">
        <span className="mb-1 block text-[12px] font-medium text-neutral-500">Signature (type your full name)</span>
        <input className={`${inputStyle} font-signature text-[20px]`} style={{ fontFamily: "Georgia, serif", fontStyle: "italic" }} value={signature} onChange={(e) => setSignature(e.target.value)} placeholder="Type your name to sign" />
      </label>

      {error ? <p className="mt-3 text-[13px] font-medium text-rose-600">{error}</p> : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={accept}
          disabled={busy}
          className="inline-flex items-center justify-center rounded-full px-6 py-3 text-[15px] font-semibold disabled:opacity-50"
          style={{ backgroundColor: accent, color: fg }}
        >
          {busy ? "Submitting..." : "Accept and sign"}
        </button>
        {!declining ? (
          <button type="button" onClick={() => setDeclining(true)} className="text-[14px] text-neutral-500 underline-offset-4 hover:underline">
            Not ready?
          </button>
        ) : null}
      </div>

      {declining ? (
        <div className="mt-4 rounded-xl border border-black/10 bg-neutral-50 p-4">
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-neutral-500">Let us know what to adjust (optional)</span>
            <textarea rows={2} className={inputStyle} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Timing, budget, scope..." />
          </label>
          <div className="mt-3 flex items-center gap-3">
            <button type="button" onClick={decline} disabled={busy} className="rounded-full border border-black/15 bg-white px-4 py-2 text-[14px] font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50">
              Send and decline
            </button>
            <button type="button" onClick={() => setDeclining(false)} className="text-[14px] text-neutral-500 hover:underline">
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Group line items by their `group` label, preserving first-appearance order.
function groupItems(items: ProposalLineItem[]): Array<{ label: string; items: ProposalLineItem[] }> {
  const order: string[] = [];
  const map = new Map<string, ProposalLineItem[]>();
  for (const li of items) {
    const key = li.group ?? "";
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(li);
  }
  return order.map((label) => ({ label, items: map.get(label)! }));
}

export type InvestmentTheme = {
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentText: string;
  accentBold: string;
  headingColor: string;
  tableHeadBg: string;
  tableHeadFg: string;
  tableTotalBg: string;
  tableTotalFg: string;
  discountText: string;
  acceptFg: string;
};

// A proposal section's rich-text body: headings (accent underline), paragraphs,
// and bullets. Pure — pairs with parseBody/renderInline/renderInlineMultiline.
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

// One-time vs recurring sums for a single list of items (one tab's subtotal).
function tabSums(items: ProposalLineItem[], selected: Set<string> | null): { one: number; rec: number } {
  let one = 0;
  let rec = 0;
  for (const li of items) {
    if (!isIncluded(li, selected)) continue;
    const amt = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
    if (li.recurring) rec += amt;
    else one += amt;
  }
  return { one, rec };
}

// The white investment card: header row, grouped line items, and a caller-built
// footer (per-tab subtotal, or the grand total rows when the proposal is flat).
function InvestmentTable({
  items,
  currency,
  theme,
  selected,
  interactive,
  toggle,
  footer,
}: {
  items: ProposalLineItem[];
  currency: string;
  theme: InvestmentTheme;
  selected: Set<string>;
  interactive: boolean;
  toggle: (id: string) => void;
  footer: ReactNode;
}) {
  const { ink, muted, line, accent, headingColor, tableHeadBg, tableHeadFg, acceptFg } = theme;
  const groups = groupItems(items);
  const colQty = "w-12 flex-none text-right";
  const colPrice = "w-36 flex-none text-right";
  return (
    <div className="mt-6 overflow-hidden rounded-2xl" style={{ backgroundColor: "#ffffff", boxShadow: "0 26px 64px -30px rgba(15,30,45,0.55)" }}>
      <div className="flex items-center px-6 py-3.5 text-[11px] font-bold uppercase tracking-[0.16em]" style={{ backgroundColor: tableHeadBg, color: tableHeadFg }}>
        <div className="flex-1">Item</div>
        <div className={colQty}>Qty</div>
        <div className={colPrice}>Price</div>
      </div>
      {groups.map((g, gi) => (
        <div key={g.label || `g${gi}`}>
          {g.label ? (
            <div className="px-6 py-2.5 text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: headingColor, backgroundColor: "rgba(15,30,45,0.035)", borderTop: `1px solid ${line}` }}>{g.label}</div>
          ) : null}
          {g.items.map((li) => {
            const lineAmt = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
            const isChecked = li.selectable ? selected.has(li.id) : true;
            const dim = li.selectable && !isChecked;
            return (
              <div key={li.id} className="flex items-start px-6 py-5" style={{ borderTop: `1px solid ${line}` }}>
                {li.selectable ? (
                  <button
                    type="button"
                    onClick={() => toggle(li.id)}
                    disabled={!interactive}
                    aria-pressed={isChecked}
                    className="mr-3.5 mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-md border transition-colors"
                    style={{ borderColor: isChecked ? accent : line, backgroundColor: isChecked ? accent : "#ffffff", cursor: interactive ? "pointer" : "default" }}
                  >
                    {isChecked ? <Check className="h-3.5 w-3.5" style={{ color: acceptFg }} /> : null}
                  </button>
                ) : null}
                <div className="min-w-0 flex-1 pr-4" style={{ opacity: dim ? 0.5 : 1 }}>
                  <div className="text-[16px] font-bold leading-snug" style={{ color: ink }}>{li.label ? renderInline(li.label) : "Item"}</div>
                  {li.description ? <div className="mt-1.5 text-[13.5px] leading-[1.55]" style={{ color: muted }}>{renderInlineMultiline(li.description)}</div> : null}
                </div>
                <div className={`${colQty} pt-1 text-[14px]`} style={{ color: muted, opacity: dim ? 0.5 : 1 }}>{li.qty}</div>
                <div className={`${colPrice} pt-0.5`} style={{ opacity: dim ? 0.5 : 1 }}>
                  <span className="text-[17px] font-bold" style={{ color: ink }}>{money(lineAmt, currency)}</span>
                  {li.recurring ? <span className="block text-[11px] font-medium" style={{ color: muted }}>{li.cadence || "per month"}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      ))}
      {footer}
    </div>
  );
}

// The scope + investment + terms + accept of a proposal. When the proposal is
// tabbed (content.tabs), a tab bar switches the visible scope + investment and a
// combined-total card sums every tab; the terms, signature, and selection state
// stay shared across all tabs (one agreement, one signature).
export function ProposalBody({
  token,
  status,
  content,
  discount,
  currency,
  expired = false,
  validThroughLabel = null,
  headingStyle,
  theme,
  contactName,
  contactEmail,
  terms,
}: {
  token: string;
  status: ProposalStatus;
  content: ProposalContent;
  discount: number;
  currency: string;
  expired?: boolean;
  validThroughLabel?: string | null;
  headingStyle: CSSProperties;
  theme: InvestmentTheme;
  contactName: string | null;
  contactEmail: string | null;
  terms: ReactNode;
}) {
  const { ink, muted, line, accent, accentText, accentBold, headingColor, tableTotalBg, tableTotalFg, discountText } = theme;

  const tabs = proposalTabs(content);
  const [activeTab, setActiveTab] = useState(0);
  const active = tabs ? Math.min(activeTab, tabs.length - 1) : 0;
  const showTabs = !!(tabs && tabs.length >= 2); // a lone tab renders inline
  const scopeSections = tabs ? tabs[active].sections : content.sections;
  const tabItems = tabs ? tabs[active].lineItems : content.lineItems;

  const allItems = allLineItems(content);
  const hasSelectable = allItems.some((li) => li.selectable);
  const live = status === "sent" || status === "viewed";
  const accepted = status === "accepted";
  const interactive = live && hasSelectable;

  const initial = useMemo(
    () => (accepted && content.acceptedSelection ? new Set(content.acceptedSelection) : defaultSelection(content)),
    [accepted, content]
  );
  const [selected, setSelected] = useState<Set<string>>(initial);
  const selForTotals = hasSelectable ? selected : null;
  const grand = computeTotals(content, discount, selForTotals);
  const grandOneTime = allItems.some((li) => !li.recurring && isIncluded(li, selForTotals));
  const grandRecurring = allItems.some((li) => li.recurring && isIncluded(li, selForTotals));
  // The "Service term" line is a retainer thing — show it only on a retainer tab
  // (or on the flat proposal when it's a retainer). A mixed proposal's one-time
  // tab stays free of the recurring term line.
  const activeKind = tabs
    ? (tabs[active].termsKind || inferKindFromItems(tabs[active].lineItems))
    : (content.termsKind || inferKindFromTerms(content.terms));
  const termLine = serviceTermLine({ startDate: content.startDate, variant: content.termsVariant, kind: activeKind });

  const toggle = (id: string) => {
    if (!interactive) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const sectionNumber = String(scopeSections.length + 1).padStart(2, "0");
  const tabOneTime = tabItems.some((li) => !li.recurring && isIncluded(li, selForTotals));
  const tabRecurring = tabItems.some((li) => li.recurring && isIncluded(li, selForTotals));

  // Tabbed: each tab's table shows just that tab's subtotal (no discount — the
  // discount lands once on the combined card below). Flat: the single table
  // carries the grand total rows exactly as before.
  let tableFooter: ReactNode;
  if (showTabs) {
    const sums = tabSums(tabItems, selForTotals);
    tableFooter = (
      <div className="px-6 py-4" style={{ borderTop: `1px solid ${line}`, backgroundColor: "rgba(15,30,45,0.02)" }}>
        <div className="ml-auto max-w-[300px] space-y-2">
          {tabOneTime ? (
            <div className="flex items-center justify-between text-[14px] font-semibold"><span style={{ color: muted }}>Subtotal</span><span style={{ color: ink }}>{money(sums.one, currency)}</span></div>
          ) : null}
          {tabRecurring ? (
            <div className="flex items-center justify-between text-[14px] font-semibold"><span style={{ color: muted }}>Monthly</span><span style={{ color: ink }}>{money(sums.rec, currency)}<span className="text-[11px] font-normal"> /mo</span></span></div>
          ) : null}
        </div>
      </div>
    );
  } else {
    tableFooter = (
      <>
        {tabOneTime && grand.discount > 0 ? (
          <div className="px-6 py-4" style={{ borderTop: `1px solid ${line}`, backgroundColor: "rgba(15,30,45,0.02)" }}>
            <div className="ml-auto max-w-[300px] space-y-2">
              <div className="flex items-center justify-between text-[14px]"><span style={{ color: muted }}>Subtotal</span><span style={{ color: ink }}>{money(grand.subtotal, currency)}</span></div>
              <div className="flex items-center justify-between text-[14px] font-semibold"><span style={{ color: discountText }}>Discount</span><span style={{ color: discountText }}>-{money(grand.discount, currency)}</span></div>
            </div>
          </div>
        ) : null}
        {tabOneTime ? (
          <div className="flex items-center px-6 py-5" style={{ backgroundColor: tableTotalBg, color: tableTotalFg }}>
            <div className="flex-1 text-[12px] font-bold uppercase tracking-[0.18em]">{tabRecurring ? "One-time Total" : "Total"}</div>
            <div className="flex-none text-right text-[26px] font-extrabold tracking-tight">{money(grand.total, currency)}</div>
          </div>
        ) : null}
        {tabRecurring ? (
          <div className="flex items-center px-6 py-5" style={{ backgroundColor: tableTotalBg, color: tableTotalFg, borderTop: tabOneTime ? "1px solid rgba(255,255,255,0.14)" : undefined }}>
            <div className="flex-1 text-[12px] font-bold uppercase tracking-[0.18em]">Monthly Total</div>
            <div className="flex-none text-right text-[26px] font-extrabold tracking-tight">{money(grand.recurring, currency)}<span className="text-[13px] font-semibold opacity-80">/mo</span></div>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <>
      {/* Tab navigation — only with 2+ tabs (a single tab renders inline). A short
          cue tells the client the tabs are clickable services to browse. */}
      {showTabs ? (
        <div className="mt-8">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: accentBold }}>
            {tabs!.length} services in this proposal
          </div>
          <p className="mt-2 max-w-xl text-[14px]" style={{ color: muted }}>
            Select a tab to view each service, its scope, and its investment. The total below covers everything together.
          </p>
          <nav className="mt-4 flex flex-wrap gap-1 border-b" style={{ borderColor: line }} aria-label="Proposal services">
            {tabs!.map((t, i) => {
              const on = i === active;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(i)}
                  className="relative -mb-px rounded-t-lg px-4 py-3 text-[14px] font-semibold transition-colors hover:bg-black/[0.04]"
                  style={{ color: on ? headingColor : muted, borderBottom: `2px solid ${on ? accent : "transparent"}` }}
                >
                  {t.label || `Tab ${i + 1}`}
                </button>
              );
            })}
          </nav>
        </div>
      ) : null}

      {/* Scope sections of the active tab (or the whole proposal when flat). */}
      {scopeSections.map((s, i) => (
        <section key={s.id} data-proposal-section={s.id} className={`${showTabs && i === 0 ? "mt-10" : "mt-14 border-t pt-10"} ${!showTabs && i === 0 ? "first:mt-10" : ""}`} style={{ borderColor: line }}>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: accentText }}>{String(i + 1).padStart(2, "0")}</div>
          <h2 className="mt-3 text-[28px] font-extrabold tracking-tight md:text-[34px]" style={{ ...headingStyle, color: headingColor }}>{s.title}</h2>
          <SectionBody body={s.body} ink={ink} muted={muted} accent={accent} headingColor={headingColor} />
        </section>
      ))}

      {/* Investment for the active tab (or the whole proposal when flat). */}
      {tabItems.length > 0 ? (
        <section data-proposal-section="investment" className="mt-14 border-t pt-10" style={{ borderColor: line }}>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: accentText }}>{sectionNumber}</div>
          <h2 className="mt-3 text-[28px] font-extrabold tracking-tight md:text-[34px]" style={{ ...headingStyle, color: headingColor }}>Investment</h2>
          {termLine ? (
            <p className="mt-3 text-[14px]" style={{ color: muted }}>
              <span className="font-semibold" style={{ color: ink }}>Service term:</span> {termLine}
            </p>
          ) : null}
          {hasSelectable && live ? (
            <p className="mt-3 text-[14px]" style={{ color: muted }}>Select the package you would like to move forward with. Your choice is saved when you sign below.</p>
          ) : null}
          {live && validThroughLabel && !expired ? (
            <p className="mt-3 text-[14px]" style={{ color: muted }}>
              <span className="font-semibold" style={{ color: ink }}>Offer valid through:</span> {validThroughLabel}
            </p>
          ) : null}
          <InvestmentTable items={tabItems} currency={currency} theme={theme} selected={selected} interactive={interactive} toggle={toggle} footer={tableFooter} />
          {accepted && hasSelectable ? <p className="mt-3 text-[13px]" style={{ color: muted }}>Package selected by the client at acceptance.</p> : null}
        </section>
      ) : null}

      {/* Combined total across all tabs (one agreement, one total). */}
      {showTabs && (grandOneTime || grandRecurring) ? (
        <section className="mt-12">
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: accentText }}>Total</div>
          <h2 className="mt-3 text-[22px] font-extrabold tracking-tight md:text-[26px]" style={{ ...headingStyle, color: headingColor }}>Combined investment</h2>
          <div className="mt-5 overflow-hidden rounded-2xl" style={{ backgroundColor: "#ffffff", boxShadow: "0 26px 64px -30px rgba(15,30,45,0.55)" }}>
            {grandOneTime && grand.discount > 0 ? (
              <div className="px-6 py-4" style={{ backgroundColor: "rgba(15,30,45,0.02)" }}>
                <div className="ml-auto max-w-[300px] space-y-2">
                  <div className="flex items-center justify-between text-[14px]"><span style={{ color: muted }}>Subtotal</span><span style={{ color: ink }}>{money(grand.subtotal, currency)}</span></div>
                  <div className="flex items-center justify-between text-[14px] font-semibold"><span style={{ color: discountText }}>Discount</span><span style={{ color: discountText }}>-{money(grand.discount, currency)}</span></div>
                </div>
              </div>
            ) : null}
            {grandOneTime ? (
              <div className="flex items-center px-6 py-5" style={{ backgroundColor: tableTotalBg, color: tableTotalFg }}>
                <div className="flex-1 text-[12px] font-bold uppercase tracking-[0.18em]">{grandRecurring ? "One-time Total" : "Total"}</div>
                <div className="flex-none text-right text-[26px] font-extrabold tracking-tight">{money(grand.total, currency)}</div>
              </div>
            ) : null}
            {grandRecurring ? (
              <div className="flex items-center px-6 py-5" style={{ backgroundColor: tableTotalBg, color: tableTotalFg, borderTop: grandOneTime ? "1px solid rgba(255,255,255,0.14)" : undefined }}>
                <div className="flex-1 text-[12px] font-bold uppercase tracking-[0.18em]">Monthly Total</div>
                <div className="flex-none text-right text-[26px] font-extrabold tracking-tight">{money(grand.recurring, currency)}<span className="text-[13px] font-semibold opacity-80">/mo</span></div>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {terms}

      {live && !expired ? (
        <section className="mt-14">
          <AcceptPanel
            token={token}
            accent={accent}
            fg={theme.acceptFg}
            ink={ink}
            line={line}
            muted={muted}
            contactName={contactName}
            contactEmail={contactEmail}
            selection={hasSelectable ? Array.from(selected) : undefined}
          />
        </section>
      ) : null}
    </>
  );
}
