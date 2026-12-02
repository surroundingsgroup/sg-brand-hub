"use client";

// Client-facing accept / decline for a proposal, plus the open-tracking ping.
// Rendered only while the proposal is live (sent or viewed).

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
}: {
  token: string;
  accent: string;
  fg: string;
  ink: string;
  line: string;
  muted: string;
  contactName: string | null;
  contactEmail: string | null;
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
    const r = await acceptProposalAction(token, { name: name.trim(), email: email.trim() || null, signature: signature.trim() });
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
