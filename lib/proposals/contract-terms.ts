// Surroundings Group's real protected contract language, transcribed from the
// "SG - 2026" Proposify template's "Statement of Work & Contract" section. These
// are the protected terms (SOP AM-CONTRACT): reps never edit them. The composer
// assembles the clauses that match the agreement kind. Dollar amounts are not
// inlined here; the Investment section carries the numbers.
//
// There are six terms templates = three agreement kinds × two brands:
//   retainer / one-time / change order  ×  Nautical Network / Surroundings Group.
// The Service Provider is always "Surroundings Group, LLC". The only brand
// difference is a single appended sentence — "Services may be delivered under the
// Nautical Network brand." — included for the Nautical versions and omitted for the
// Surroundings Group versions. That sentence is toggled per proposal via the
// nauticalBrandNote flag (set from the delivering brand at creation).
//
// RETAINER and ONE-TIME share the updated 2026-12 clauses (the "R_" constants and
// the agreement* / term* functions): the agreement header with the Client /
// Service Provider split, 3-month (retainer) vs full-contract (one-time) liability
// cap, prevailing-party fees, a Notices clause, and the 15-day past-due language.
// One-time adds its own Project Term, 14-day termination, project-fee payment,
// Revisions and Approval, and cancellation clauses (the "OT_" constants).
// CHANGE ORDER is a short standalone amendment (changeOrderTerms).
//
// The agreement kind is driven by the TEMPLATE the rep picks (General Proposal =>
// retainer, One-Time Package => one-time, Change Order => amendment), falling back
// to the deal type. That one rule removes the old "mix" double-payment-clause bug
// and the "renewal" one-time/monthly mismatch.
//
// Reference language: docs/proposal-contract-terms.md.
// {{client}} is filled at creation; the client address and Nautical toggle are
// baked into the composed text here.

const INDEMNIFICATION = `INDEMNIFICATION
The Client agrees to indemnify and hold the Service Provider harmless from any claims, liabilities, damages, or expenses arising from the Client's use of the Services or any breach of this Agreement, except to the extent arising from the gross negligence, willful misconduct, or material breach of this Agreement by the Service Provider.`;

// Retainer term variants. Standard is 12 months with 90-day notice; shorter
// commitments (6 months / 60 or 30 days) are used case-by-case and picked in the
// editor's terms control.
// A deal's value on the Monday board is the ANNUAL contract value (e.g. $67,200
// for a $5,600/mo retainer). Proposal retainer line items are priced per month,
// so we convert between the two with this factor: monthly = annual / 12 when
// seeding, annual = monthly × 12 when syncing an accepted retainer back.
export const DEAL_VALUE_MONTHS = 12;

export type RetainerVariant = "standard" | "six_sixty" | "six_thirty";
export const RETAINER_VARIANTS: { value: RetainerVariant; label: string; months: number; notice: number }[] = [
  { value: "standard", label: "Standard — 12 months, 90-day notice", months: 12, notice: 90 },
  { value: "six_sixty", label: "6 months, 60-day notice", months: 6, notice: 60 },
  { value: "six_thirty", label: "6 months, 30-day notice", months: 6, notice: 30 },
];

function numWord(n: number): string {
  const map: Record<number, string> = { 6: "six (6)", 12: "twelve (12)", 30: "thirty (30)", 60: "sixty (60)", 90: "ninety (90)" };
  return map[n] ?? `${n}`;
}

function retainerSpec(v: RetainerVariant) {
  return RETAINER_VARIANTS.find((x) => x.value === v) ?? RETAINER_VARIANTS[0];
}

// ── Start date ───────────────────────────────────────────────────────────────
// A retainer can name the day it starts (a renewal from January 1, say). The
// date is written into the term clause as the Effective Date, with the end of
// the initial term spelled out; with no date the clause reads as before.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "2027-01-01" → "January 1, 2027". */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The last day of an initial term: start + months, less a day. */
export function termEndDate(startIso: string, months: number): string {
  const [y, m, d] = startIso.split("-").map(Number);
  // Same day N months on, clamped to that month's length (Aug 31 + 6 → Feb 28).
  const firstOfTarget = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth() + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth(), Math.min(d, lastDay)));
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}

/** "January 1, 2027 – December 31, 2027 (12-month initial term)" for a
 *  retainer with a start date; null otherwise. */
export function serviceTermLine(opts: { startDate?: string | null; variant?: string | null; kind?: string | null }): string | null {
  const start = opts.startDate;
  if (!start || !ISO_DAY.test(start) || (opts.kind && opts.kind !== "retainer")) return null;
  const s = retainerSpec((opts.variant as RetainerVariant) || "standard");
  return `${longDate(start)} – ${longDate(termEndDate(start, s.months))} (${s.months}-month initial term)`;
}

function termClause(v: RetainerVariant, startDate?: string | null): string {
  const s = retainerSpec(v);
  const m = numWord(s.months);
  const n = numWord(s.notice);
  const dated = !!startDate && ISO_DAY.test(startDate);
  const commence = dated ? `${longDate(startDate!)} (the "Effective Date")` : "the Effective Date";
  const through = dated ? `, through ${longDate(termEndDate(startDate!, s.months))}` : "";
  return `SERVICE AGREEMENT TERM
This Agreement shall commence on ${commence} and shall remain in effect for an Initial Term of ${m} months${through}, unless earlier terminated as provided herein. Upon expiration of the Initial Term, this Agreement will automatically renew for successive ${m} month Renewal Terms unless either Party provides written notice of non-renewal at least ${n} days prior to the end of the then-current term. The Service Provider may adjust fees for any Renewal Term upon at least thirty (30) days' written notice prior to the start of the Renewal Term.`;
}

function terminationClause(v: RetainerVariant): string {
  const n = numWord(retainerSpec(v).notice);
  return `TERMINATION
This Agreement may be terminated by either Party with ${n} days' written notice. The Client will not be subject to early termination fees but remains responsible for payment of all Services rendered and any approved expenses incurred up to the effective termination date. The Service Provider may terminate immediately in the event of a material breach by the Client, including non-payment.`;
}

// ── Shared clauses (retainer + one-time), updated 2026-12 per NN QC ─────────────

// The agreement header (shared by retainer and one-time) names the Service Provider
// as "Surroundings Group, LLC" and (optionally) the client's mailing address.
// {{client}} is filled at creation. The Nautical Network sentence is included only
// when toggled on for the proposal.
function agreementHeader(opts: { clientAddress?: string | null; nauticalNote?: boolean }): string {
  const addr = (opts.clientAddress ?? "").trim();
  const located = addr ? `, located at ${addr}` : "";
  const nautical = opts.nauticalNote ? ` Services may be delivered under the Nautical Network brand.` : "";
  return `STATEMENT OF WORK & CONTRACT

This General Service Agreement (the "Agreement") is made between {{client}}${located} (the "Client"), and Surroundings Group, LLC, located at 4600 W Cypress St., Suite 500, Tampa, FL 33607 (the "Service Provider"), collectively referred to as the "Parties."${nautical}`;
}

const R_SCOPE = `SCOPE OF SERVICES
The Service Provider agrees to provide the services described in the Scope of Services outlined in this proposal (the "Services") to the Client.`;

const R_CONFIDENTIALITY = `CONFIDENTIALITY
Both Parties agree to treat all non-public information received during the course of this Agreement as confidential. They shall not disclose or use such information for any purpose other than fulfilling their obligations under this Agreement, except with the prior written consent of the disclosing party. This section does not restrict the Service Provider's portfolio rights described under Intellectual Property.`;

const R_IP = `INTELLECTUAL PROPERTY
Upon receipt of payment in full of all amounts then due under this Agreement, the Service Provider assigns to the Client all ownership rights in the final delivered creative assets produced under this Agreement (the "Deliverables"). Until such payment has been received, all Deliverables and any associated intellectual property remain the sole property of the Service Provider, and the Client has no right to use, reproduce, or distribute them.

The Service Provider retains ownership of all raw and source files, project files, unused footage, and pre-production materials, which are not part of the Deliverables unless expressly included in the Scope of Services. Third-party materials incorporated into the Deliverables, including licensed music, stock media, and fonts, remain subject to their respective license terms and are not assigned.

The Client shall not resell, sublicense, or transfer the Deliverables to any third party for resale without the Service Provider's prior written consent. The Service Provider retains the right to display and use the Deliverables and the work performed for its own portfolio, case studies, and marketing, unless the Parties agree otherwise in writing.`;

const R_LIABILITY = `LIMITATION OF LIABILITY
In no event shall either Party be liable to the other Party for any indirect, incidental, consequential, or punitive damages arising out of or in connection with this Agreement, regardless of the cause of action. The Service Provider's total liability under this Agreement shall not exceed the fees paid by the Client in the three (3) months preceding the claim. These limits do not apply to a Party's gross negligence or willful misconduct, or to the Client's payment obligations.`;

const R_GOVERNING_LAW = `GOVERNING LAW
This Agreement shall be governed by and construed in accordance with the laws of the state of Florida. Any disputes arising from this Agreement shall be subject to the exclusive jurisdiction of the courts located in Hillsborough County, Florida. The prevailing Party in any dispute shall be entitled to recover its reasonable attorneys' fees and costs.`;

const R_NON_SOLICITATION = `NON-SOLICITATION
During the term of this Agreement and for a period of twelve (12) months after its termination or expiration, neither Party shall directly or indirectly solicit, hire, or engage the services of any employee, contractor, or agent of the other Party involved in the performance of this Agreement, without prior written consent. This clause shall not prohibit general employment advertisements or the hiring of individuals who respond to such advertisements through publicly available channels.`;

const R_SPECIALIZED = `PRODUCTION REQUIREMENTS AND SPECIALIZED SERVICES
Pricing is based upon the scope, schedule, and deliverables outlined in the Scope of Services and assumes standard production conditions. Any hour beyond the allocated scheduled time will be billed to the Client at $350 per hour.

Requests for specialized production services, additional deliverables, or non-standard production requirements are considered additional services and are not included unless expressly stated in the Scope of Services. These include, but are not limited to, sunrise or sunset filming hours, weekend productions, 360 degree photography, FPV drone footage, underwater housing and underwater capture, lifestyle scenes requiring talent or models, micro-content or iPhone content creation, or other specialized equipment, personnel, or production techniques. Such services may be subject to additional fees and will be quoted and approved by the Client in writing prior to commencement.`;

const R_TRAVEL = `TRAVEL AND LOCATION EXPENSES
Unless otherwise specified in writing, pricing assumes production within Central, South, and West Florida. Projects requiring travel outside of these service regions may incur additional expenses, including but not limited to mileage, airfare, lodging, meals, ground transportation, permits, and other reasonable travel-related costs. Any applicable travel expenses or location-related fees will be communicated to the Client and approved in writing prior to scheduling or production. Travel charges previously agreed to in writing and incorporated into the Scope of Services shall supersede this provision.`;

const PAYMENT_MONTHLY = `COMPENSATION AND PAYMENT TERMS
The monthly fee shown in this proposal shall be due on or before the first day of each month. All payments are non-refundable and are not subject to chargebacks. Payment must be received, or a documented payment arrangement approved by the Service Provider in place, prior to the release of any Deliverables. Monthly Services not used in a given month due to Client delay or scheduling do not roll over and are not credited or refunded.

Past-due balances accrue a late charge of one and one-half percent (1.5%) per month, or the maximum rate permitted by law if lower, from the due date until paid. The Client shall be responsible for reasonable attorneys' fees and costs incurred in collecting past-due amounts.

In the event that the Client's account becomes fifteen (15) or more days past due, the Service Provider reserves the right to suspend services, postpone or decline future scheduling requests, pause active projects, and withhold any outstanding Deliverables until the account has been brought current. Such suspension shall not constitute a breach of this Agreement, and the Client shall remain responsible for all fees and obligations incurred under the Agreement.`;

const R_CANCELLATION = `CANCELLATION
If the Client cancels a scheduled shoot for reasons within its control less than three (3) business days prior to the agreed shoot date, the Client agrees to pay a cancellation fee equal to ten percent (10%) of the monthly fee, plus any non-refundable travel or third-party costs already incurred. This fee compensates for the preparatory costs and lost opportunities resulting from the late cancellation.

Should the Client decide to proceed with a shoot on the originally scheduled date despite the Service Provider's recommendation to reschedule due to adverse weather or other negatively impacting factors, and subsequently cancel the shoot on the day of the scheduled event, the Client shall be required to pay the same cancellation fee.`;

const R_NOTICES = `NOTICES
Written notice under this Agreement may be delivered by email to the primary contact each Party has designated for this Agreement.`;

const R_CLOSING = `ENTIRE AGREEMENT
This Agreement constitutes the entire agreement between the Parties and supersedes all prior oral or written agreements, understandings, or representations relating to the subject matter hereof. This Agreement may be amended only in writing signed by both Parties.

IN WITNESS WHEREOF, the Parties have executed this General Service Agreement as of the Effective Date.`;

// ── One-time project clauses ───────────────────────────────────────────────────
// A one-time project shares the clauses above but replaces the recurring-specific
// ones: a full-contract (not 3-month) liability cap, a project term that does not
// renew, a 14-day termination, project-fee payment terms, a revisions allowance,
// and a project-fee cancellation fee.

const OT_LIABILITY = `LIMITATION OF LIABILITY
In no event shall either Party be liable to the other Party for any indirect, incidental, consequential, or punitive damages arising out of or in connection with this Agreement, regardless of the cause of action. The Service Provider's total liability under this Agreement shall not exceed the fees paid by the Client under this Agreement. These limits do not apply to a Party's gross negligence or willful misconduct, or to the Client's payment obligations.`;

const OT_PROJECT_TERM = `PROJECT TERM
This Agreement shall commence on the date of signature (the "Effective Date") and shall remain in effect until the Services are completed and the final Deliverables are delivered, unless earlier terminated as provided herein. This Agreement does not renew.`;

const OT_TERMINATION = `TERMINATION
Either Party may terminate this Agreement with fourteen (14) days' written notice. Upon termination, the Client remains responsible for payment of all Services rendered and any approved expenses incurred up to the effective termination date. The Service Provider may terminate immediately in the event of a material breach by the Client, including non-payment.`;

const OT_PAYMENT = `COMPENSATION AND PAYMENT TERMS
The project fee shown in this proposal is due according to the payment schedule shown in this proposal. If no payment schedule is shown, the project fee is due in full prior to the first scheduled production date. Payment in full must be received prior to the release of final Deliverables. All payments are non-refundable and are not subject to chargebacks.

Past-due balances accrue a late charge of one and one-half percent (1.5%) per month, or the maximum rate permitted by law if lower, from the due date until paid. The Client shall be responsible for reasonable attorneys' fees and costs incurred in collecting past-due amounts.

In the event that the Client's account becomes fifteen (15) or more days past due, the Service Provider reserves the right to suspend services, postpone or decline future scheduling requests, pause active projects, and withhold any outstanding Deliverables until the account has been brought current. Such suspension shall not constitute a breach of this Agreement, and the Client shall remain responsible for all fees and obligations incurred under the Agreement.

If the project is delayed more than thirty (30) days due to the Client's failure to provide access, materials, feedback, or approvals, the remaining balance becomes due and rescheduling is subject to the Service Provider's availability.`;

const OT_REVISIONS = `REVISIONS AND APPROVAL
The project fee includes [two (2)] rounds of revisions per Deliverable. Additional revisions will be billed at $[Revision Rate] per hour. Deliverables are deemed approved if the Client does not provide feedback within [ten (10)] business days of delivery.`;

const OT_CANCELLATION = `CANCELLATION
If the Client cancels a scheduled shoot for reasons within its control less than three (3) business days prior to the agreed shoot date, the Client agrees to pay a cancellation fee equal to ten percent (10%) of the project fee, plus any non-refundable travel or third-party costs already incurred. This fee compensates for the preparatory costs and lost opportunities resulting from the late cancellation.

Should the Client decide to proceed with a shoot on the originally scheduled date despite the Service Provider's recommendation to reschedule due to adverse weather or other negatively impacting factors, and subsequently cancel the shoot on the day of the scheduled event, the Client shall be required to pay the same cancellation fee.`;

// ── Change order ───────────────────────────────────────────────────────────────
// A change order amends an existing agreement; it does not restate the full SOW.
// [Original Agreement Date] and [Change Effective Date] stay as fillable brackets
// (no matching proposal field yet); {{client}} is filled at creation.
function changeOrderTerms(opts: { nauticalNote?: boolean }): string {
  const nautical = opts.nauticalNote ? ` Services may be delivered under the Nautical Network brand.` : "";
  return `CHANGE ORDER

This Change Order (the "Change Order") amends the General Service Agreement between {{client}} (the "Client") and Surroundings Group, LLC (the "Service Provider") dated [Original Agreement Date] (the "Agreement").${nautical}

DESCRIPTION OF CHANGES
The Service Provider will provide the additional or modified Services described in the Scope of Services outlined in this Change Order.

FEES AND PAYMENT
The fees for this Change Order are shown in this proposal. One-time fees are due upon signing and before the additional work begins. Any change to a monthly fee takes effect on [Change Effective Date] and is due with each monthly payment thereafter.

SCHEDULE
Any changes to delivery dates or production schedules resulting from this Change Order are stated in the Scope of Services. Otherwise, delivery timelines adjust as reasonably required to complete the additional work.

EFFECT ON AGREEMENT
Except as expressly modified by this Change Order, all terms of the Agreement remain in full force and effect and apply to the Services under this Change Order. If there is a conflict between this Change Order and the Agreement, this Change Order controls as to the changes described herein.

AUTHORIZATION
Work under this Change Order will begin once it has been signed by both Parties and any payment due upon signing has been received.

IN WITNESS WHEREOF, the Parties have executed this Change Order as of the date of the last signature below.`;
}

export type ContractKind = "retainer" | "one_time" | "change_order";

/** Classify the agreement kind. The template the rep picked wins; the deal type
 *  is only a fallback for an unnamed template. This is the single source of truth
 *  that keeps the seeded line item and the contract clauses in agreement. */
export function contractKind(opts: { dealType?: string | null; templateName?: string | null }): ContractKind {
  const name = (opts.templateName ?? "").toLowerCase();
  if (name.includes("change order")) return "change_order";
  if (name.includes("one-time") || name.includes("one time")) return "one_time";
  if (name.includes("general") || name.includes("retainer")) return "retainer";
  // Fallback: classify by the Monday deal type when the template name is unknown.
  const dt = (opts.dealType ?? "").toLowerCase();
  if (/retainer|recurring|renewal|upsell/.test(dt)) return "retainer";
  return "one_time";
}

/** The composed Statement of Work & Contract for an agreement kind (protected
 *  terms). A change order is a short amendment, not the full SOW. The retainer
 *  variant (term length + notice) defaults to standard. The Nautical Network
 *  sentence in the header is included when nauticalBrandNote is set. */
export function statementOfWork(
  kind: ContractKind,
  opts?: { retainerVariant?: RetainerVariant; startDate?: string | null; clientAddress?: string | null; nauticalBrandNote?: boolean }
): string {
  const nauticalNote = !!opts?.nauticalBrandNote;
  if (kind === "change_order") return changeOrderTerms({ nauticalNote });

  const variant = opts?.retainerVariant ?? "standard";
  const header = agreementHeader({ clientAddress: opts?.clientAddress, nauticalNote });

  // Retainer: the 2026-12 updated clauses, in the QC'd order, with the client
  // address and optional Nautical Network sentence baked into the header.
  if (kind === "retainer") {
    return [
      header,
      R_SCOPE,
      R_CONFIDENTIALITY,
      R_IP,
      INDEMNIFICATION,
      R_LIABILITY,
      R_GOVERNING_LAW,
      termClause(variant, opts?.startDate),
      terminationClause(variant),
      R_NON_SOLICITATION,
      R_SPECIALIZED,
      R_TRAVEL,
      PAYMENT_MONTHLY,
      R_CANCELLATION,
      R_NOTICES,
      R_CLOSING,
    ].join("\n\n");
  }

  // One-time project: the shared clauses with one-time-specific liability, project
  // term, termination, payment, revisions, and cancellation, in the QC'd order.
  return [
    header,
    R_SCOPE,
    R_CONFIDENTIALITY,
    R_IP,
    INDEMNIFICATION,
    OT_LIABILITY,
    R_GOVERNING_LAW,
    OT_PROJECT_TERM,
    OT_TERMINATION,
    R_NON_SOLICITATION,
    R_SPECIALIZED,
    R_TRAVEL,
    OT_PAYMENT,
    OT_REVISIONS,
    OT_CANCELLATION,
    R_NOTICES,
    R_CLOSING,
  ].join("\n\n");
}

// ── Mixed agreements (tabbed proposals) ─────────────────────────────────────────
// A tabbed proposal can mix engagement kinds — e.g. a one-time project tab plus a
// retainer tab — under one signature. Rather than stack two full contracts (which
// would repeat the ~8 shared clauses and show two conflicting liability caps /
// payment terms), the composer writes ONE agreement: the shared clauses once,
// then a labeled "engagement-specific terms" group per distinct kind. Clause
// wording is never rewritten — the group header sets the scope each block applies
// to. A uniform set (every engagement the same kind) falls back to the single
// statementOfWork, so non-mixed proposals are byte-identical to before.

/** The clauses shared verbatim by the retainer and one-time SOWs. */
const SHARED_GENERAL_CLAUSES = [R_SCOPE, R_CONFIDENTIALITY, R_IP, INDEMNIFICATION, R_GOVERNING_LAW, R_NON_SOLICITATION, R_SPECIALIZED, R_TRAVEL];

/** The clauses specific to a one-time project (differ from the retainer ones). */
function oneTimeSpecificClauses(): string[] {
  return [OT_PROJECT_TERM, OT_TERMINATION, OT_LIABILITY, OT_PAYMENT, OT_REVISIONS, OT_CANCELLATION];
}

/** The clauses specific to a retainer (differ from the one-time ones). */
function retainerSpecificClauses(variant: RetainerVariant, startDate?: string | null): string[] {
  return [termClause(variant, startDate), terminationClause(variant), R_LIABILITY, PAYMENT_MONTHLY, R_CANCELLATION];
}

export type MixedEngagement = { kind: ContractKind; retainerVariant?: RetainerVariant; startDate?: string | null; label?: string | null };

/** Infer an engagement's kind from its line items: any recurring item makes it a
 *  retainer, otherwise it is a one-time project. Used when a tab has no explicit
 *  termsKind set. */
export function inferKindFromItems(items: ReadonlyArray<{ recurring?: boolean }>): ContractKind {
  return (items ?? []).some((li) => li?.recurring) ? "retainer" : "one_time";
}

/** Compose ONE Statement of Work covering a set of engagements (one per tab).
 *  Uniform kind → the plain single SOW. Mixed kinds → shared clauses once, then a
 *  labeled engagement-specific group for each distinct kind, then notices +
 *  closing once. Protected clause wording is used verbatim; only group headers and
 *  framing sentences are added. {{client}} stays a placeholder, filled by callers. */
export function mixedStatementOfWork(
  engagements: MixedEngagement[],
  opts?: { clientAddress?: string | null; nauticalBrandNote?: boolean }
): string {
  const nauticalNote = !!opts?.nauticalBrandNote;

  // Collapse engagements to the distinct kinds present, in first-seen order,
  // carrying the first variant/start date and collecting the tab labels.
  const order: ContractKind[] = [];
  const byKind = new Map<ContractKind, { variant?: RetainerVariant; startDate?: string | null; labels: string[] }>();
  for (const e of engagements) {
    let g = byKind.get(e.kind);
    if (!g) { g = { variant: undefined, startDate: undefined, labels: [] }; byKind.set(e.kind, g); order.push(e.kind); }
    if (g.variant == null && e.retainerVariant != null) g.variant = e.retainerVariant;
    if (g.startDate == null && e.startDate != null) g.startDate = e.startDate;
    if (e.label) g.labels.push(e.label);
  }

  // Uniform (or empty) → the standard single SOW; keeps existing output + hashes.
  if (order.length <= 1) {
    const k = order[0] ?? "one_time";
    const g = byKind.get(k);
    return statementOfWork(k, { retainerVariant: g?.variant, startDate: g?.startDate, clientAddress: opts?.clientAddress, nauticalBrandNote: nauticalNote });
  }

  const labelSuffix = (labels: string[]) => {
    const l = labels.filter(Boolean);
    return l.length ? ` (${l.join(", ")})` : "";
  };

  const parts: string[] = [
    agreementHeader({ clientAddress: opts?.clientAddress, nauticalNote }),
    `GENERAL TERMS\nThe following general terms apply to all Services provided under this Agreement.`,
    ...SHARED_GENERAL_CLAUSES,
  ];

  for (const k of order) {
    const g = byKind.get(k)!;
    if (k === "one_time") {
      parts.push(`ENGAGEMENT-SPECIFIC TERMS — PROJECT SERVICES${labelSuffix(g.labels)}\nThe following terms apply to the one-time project Services described in this proposal.`);
      parts.push(...oneTimeSpecificClauses());
    } else if (k === "retainer") {
      parts.push(`ENGAGEMENT-SPECIFIC TERMS — RECURRING SERVICES${labelSuffix(g.labels)}\nThe following terms apply to the ongoing, recurring Services described in this proposal.`);
      parts.push(...retainerSpecificClauses(g.variant ?? "standard", g.startDate));
    } else {
      // Change order mixed with new work is unusual; include its amendment block
      // verbatim under its own label rather than drop it.
      parts.push(`ENGAGEMENT-SPECIFIC TERMS — CHANGE ORDER${labelSuffix(g.labels)}`);
      parts.push(changeOrderTerms({ nauticalNote }));
    }
  }

  parts.push(R_NOTICES, R_CLOSING);
  return parts.join("\n\n");
}

/** Best-effort recovery of the kind from already-composed terms text, for
 *  proposals created before the kind was stored on the content. */
export function inferKindFromTerms(terms: string | null | undefined): ContractKind {
  const t = terms ?? "";
  if (/This Change Order/i.test(t)) return "change_order";
  if (/SERVICE AGREEMENT TERM/i.test(t)) return "retainer"; // only the retainer has this clause
  return "one_time";
}

/** Protected terms for a new proposal, chosen by template (deal type as fallback). */
export function proposalContractTerms(opts: { dealType?: string | null; templateName?: string | null }): string {
  return statementOfWork(contractKind(opts));
}
