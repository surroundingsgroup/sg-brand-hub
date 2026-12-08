// Surroundings Group's real protected contract language, transcribed from the
// "SG - 2026" Proposify template's "Statement of Work & Contract" section. These
// are the protected terms (SOP AM-CONTRACT): reps never edit them. The composer
// assembles the clauses that match the agreement kind. Dollar amounts are not
// inlined here; the Investment section carries the numbers.
//
// RETAINER terms were updated 2026-12-08 per leadership QC (the "R_" clauses /
// retainer* functions below): 3-month liability cap, prevailing-party fees, 120-
// day fee-change notice, 15-day past-due suspension, no roll-over of unused
// months, a Notices clause, and an optional "delivered under the Nautical Network
// brand" sentence toggled per proposal. The Service Provider is always
// "Surroundings Group, LLC"; the Nautical DBA is that optional sentence now.
//
// ONE-TIME project terms are intentionally LEFT ON the prior language (the un-
// prefixed constants: HEADER, SCOPE, IP, PAYMENT_ONE_TIME, etc.). Only the
// retainer SOW uses the updated clauses, so a one-time proposal is unchanged.
//
// The agreement kind is driven by the TEMPLATE the rep picks (General Proposal =>
// retainer, One-Time Package => one-time, Change Order => amendment), falling back
// to the deal type. That one rule removes the old "mix" double-payment-clause bug
// and the "renewal" one-time/monthly mismatch.
//
// Reference language: docs/proposal-contract-terms.md.
// {{client}}, {{brand}}, and {{entity}} are filled in at creation; the retainer
// client address and Nautical toggle are baked into the composed text here.

const HEADER = `STATEMENT OF WORK & CONTRACT

This General Service Agreement (the "Agreement") is made between {{client}} and {{entity}}, located at 4600 W Cypress St., Suite 500, Tampa, FL 33607, collectively referred to as the "Parties."`;

const SCOPE = `SCOPE OF SERVICE
The Service Provider agrees to provide the Services to the Client as described in the Scope of Services outlined in this proposal.`;

const CONFIDENTIALITY = `CONFIDENTIALITY
Both Parties agree to treat all non-public information received during the course of this Agreement as confidential. They shall not disclose or use such information for any purpose other than fulfilling their obligations under this Agreement, except with the prior written consent of the disclosing party.`;

// Client owns the final Deliverables on payment in full; SG keeps raw/source files
// and portfolio rights, and withholds everything until paid.
const IP = `INTELLECTUAL PROPERTY
Upon receipt of payment in full for the applicable Services, the Service Provider assigns to the Client all ownership rights in the final delivered creative assets produced under this Agreement (the "Deliverables"). Until payment has been received in full, all Deliverables and any associated intellectual property remain the sole property of the Service Provider, and the Client has no right to use, reproduce, or distribute them. The Service Provider retains ownership of all raw and source files, project files, unused footage, and pre-production materials, which are not part of the Deliverables unless expressly included in the Scope of Services. The Client shall not resell, sublicense, or transfer the Deliverables to any third party for resale without the Service Provider's prior written consent. The Service Provider retains the right to display and use the Deliverables and the work performed for its own portfolio, case studies, and marketing, unless the Parties agree otherwise in writing.`;

const INDEMNIFICATION = `INDEMNIFICATION
The Client agrees to indemnify and hold the Service Provider harmless from any claims, liabilities, damages, or expenses arising from the Client's use of the Services or any breach of this Agreement, except to the extent arising from the gross negligence, willful misconduct, or material breach of this Agreement by the Service Provider.`;

const LIABILITY = `LIMITATION OF LIABILITY
In no event shall either Party be liable to the other Party for any indirect, incidental, consequential, or punitive damages arising out of or in connection with this Agreement, regardless of the cause of action, except to the extent arising from the gross negligence, willful misconduct, or material breach of this Agreement by the Service Provider.`;

const GOVERNING_LAW = `GOVERNING LAW
This Agreement shall be governed by and construed in accordance with the laws of the state of Florida. Any disputes arising from this Agreement shall be subject to the exclusive jurisdiction of the courts located in Hillsborough County, Florida.`;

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
This Agreement shall commence on ${commence} and shall remain in effect for an Initial Term of ${m} months${through}, unless earlier terminated as provided herein. Upon expiration of the Initial Term, this Agreement will automatically renew for successive ${m} month Renewal Terms unless either Party provides written notice of non-renewal at least ${n} days prior to the end of the then-current term. The Service Provider may adjust fees for any Renewal Term upon at least one hundred twenty (120) days' written notice prior to the start of the Renewal Term.`;
}

function terminationClause(v: RetainerVariant): string {
  const n = numWord(retainerSpec(v).notice);
  return `TERMINATION
This Agreement may be terminated by either Party with ${n} days' written notice. The Client will not be subject to early termination fees but remains responsible for payment of all Services rendered and any approved expenses incurred up to the effective termination date. The Service Provider may terminate immediately in the event of a material breach by the Client, including non-payment.`;
}

const NON_SOLICITATION = `NON-SOLICITATION
During the term of this Agreement and for a period of twelve months after its termination or expiration, neither party shall directly or indirectly solicit, hire, or engage the services of any employee, contractor, or agent of the other party involved in the performance of this Agreement, without prior written consent. This clause shall not prohibit general employment advertisements or the hiring of individuals who respond to such advertisements through publicly available channels.`;

const SPECIALIZED = `PRODUCTION REQUIREMENTS AND SPECIALIZED SERVICES
Project pricing is based upon the scope, schedule, and deliverables outlined in this Agreement and assumes standard production conditions. Any hour beyond the allocated scheduled time will be billed to the Client at $350 per hour. Requests for specialized production services, additional deliverables, or non-standard production requirements, including but not limited to sunrise or sunset filming hours, weekend productions, 360 degree photography, FPV drone footage, underwater housing and underwater capture, lifestyle scenes requiring talent or models, micro-content or iPhone content creation, or other specialized equipment, personnel, or production techniques, are considered additional services and are not included unless expressly stated in the Scope of Work. Such services may be subject to additional fees and will be quoted and approved by the Client in writing prior to commencement.`;

const TRAVEL = `TRAVEL AND LOCATION EXPENSES
Unless otherwise specified in writing, project pricing assumes production within Central, South, and West Florida. Projects requiring travel outside of these service regions may incur additional expenses, including but not limited to mileage, airfare, lodging, meals, ground transportation, permits, and other reasonable travel-related costs. Any applicable travel expenses or location-related fees will be communicated to the Client and approved in writing prior to scheduling or production. Travel charges previously agreed to in writing and incorporated into the Scope of Work shall supersede this provision.`;

// One-time: valid 30 days, full project total due on execution.
const VALIDITY = `VALIDITY
This proposal is valid for thirty (30) days from the date issued.`;

const PAYMENT_ONE_TIME = `COMPENSATION AND PAYMENT TERMS
The full project total shown in this proposal is due upon execution of this Agreement to secure production or service dates and to commence work. The Service Provider is not obligated to schedule, begin, or deliver any work until payment has been received in full, or a documented payment arrangement has been approved by the Service Provider in writing. Past-due balances under any such arrangement accrue a late charge of one and one-half percent (1.5%) per month, or the maximum rate permitted by law if lower. The Service Provider reserves the right to withhold any and all Deliverables, including raw files, edited assets, final media, and reports, until all payment obligations have been satisfied.`;

const CANCELLATION_PROJECT = `CANCELLATION OF PROJECT
Because the project fee secures dedicated production dates and resources, the project fee is non-refundable once scheduling or pre-production has begun. If the Client cancels before any work or scheduling has commenced, the Service Provider will refund the project fee less any costs already incurred and a reasonable charge for time expended.`;

const PAYMENT_MONTHLY = `COMPENSATION AND PAYMENT TERMS
The monthly fee shown in this proposal shall be due on or before the first day of each month. All payments are non-refundable and are not subject to chargebacks. Payment must be received, or a documented payment arrangement approved by the Service Provider in place, prior to the release of any Deliverables. Monthly Services not used in a given month due to Client delay or scheduling do not roll over and are not credited or refunded.

Past-due balances accrue a late charge of one and one-half percent (1.5%) per month, or the maximum rate permitted by law if lower, from the due date until paid. The Client shall be responsible for reasonable attorneys' fees and costs incurred in collecting past-due amounts.

In the event that the Client's account becomes fifteen (15) or more days past due, the Service Provider reserves the right to suspend services, postpone or decline future scheduling requests, pause active projects, and withhold any outstanding Deliverables until the account has been brought current. Such suspension shall not constitute a breach of this Agreement, and the Client shall remain responsible for all fees and obligations incurred under the Agreement.`;

const CANCELLATION = `CANCELLATION
If the Client cancels a scheduled shoot for reasons within their control less than three (3) days prior to the agreed shoot date, the Client agrees to pay a cancellation penalty of 10% to {{brand}}. This fee compensates for the preparatory costs and lost opportunities resulting from the late cancellation. Should the Client decide to proceed with a shoot on the originally scheduled date despite {{brand}}'s recommendation to reschedule due to adverse weather or other negatively impacting factors, and subsequently cancel the shoot on the day of the scheduled event, the Client shall be required to pay the same cancellation penalty of 10%.`;

const CLOSING = `ENTIRE AGREEMENT
This Agreement constitutes the entire agreement between the Parties and supersedes all prior oral or written agreements, understandings, or representations relating to the subject matter hereof.

IN WITNESS WHEREOF, the Parties have executed this General Service Agreement as of the Effective Date.`;

// ── Retainer clauses (updated 2026-12-08 per NN QC) ────────────────────────────
// Retainer-only language. One-time proposals keep the un-prefixed clauses above.

// The retainer header names the Service Provider as "Surroundings Group, LLC" and
// (optionally) the client's mailing address. {{client}} is filled at creation. The
// Nautical Network sentence is included only when toggled on for the proposal.
function retainerHeader(opts: { clientAddress?: string | null; nauticalNote?: boolean }): string {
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

const R_CANCELLATION = `CANCELLATION
If the Client cancels a scheduled shoot for reasons within its control less than three (3) business days prior to the agreed shoot date, the Client agrees to pay a cancellation fee equal to ten percent (10%) of the monthly fee, plus any non-refundable travel or third-party costs already incurred. This fee compensates for the preparatory costs and lost opportunities resulting from the late cancellation.

Should the Client decide to proceed with a shoot on the originally scheduled date despite the Service Provider's recommendation to reschedule due to adverse weather or other negatively impacting factors, and subsequently cancel the shoot on the day of the scheduled event, the Client shall be required to pay the same cancellation fee.`;

const R_NOTICES = `NOTICES
Written notice under this Agreement may be delivered by email to the primary contact each Party has designated for this Agreement.`;

const R_CLOSING = `ENTIRE AGREEMENT
This Agreement constitutes the entire agreement between the Parties and supersedes all prior oral or written agreements, understandings, or representations relating to the subject matter hereof. This Agreement may be amended only in writing signed by both Parties.

IN WITNESS WHEREOF, the Parties have executed this General Service Agreement as of the Effective Date.`;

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
 *  variant (term length + notice) defaults to standard. */
export function statementOfWork(
  kind: ContractKind,
  opts?: { retainerVariant?: RetainerVariant; startDate?: string | null; clientAddress?: string | null; nauticalBrandNote?: boolean }
): string {
  if (kind === "change_order") return CHANGE_ORDER_TERMS;
  const variant = opts?.retainerVariant ?? "standard";

  // Retainer: the 2026-12 updated clauses, in the QC'd order, with the client
  // address and optional Nautical Network sentence baked into the header.
  if (kind === "retainer") {
    return [
      retainerHeader({ clientAddress: opts?.clientAddress, nauticalNote: opts?.nauticalBrandNote }),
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

  // One-time project: unchanged prior language.
  const parts: string[] = [HEADER, SCOPE, CONFIDENTIALITY, IP, INDEMNIFICATION, LIABILITY, GOVERNING_LAW];
  parts.push(NON_SOLICITATION, SPECIALIZED, TRAVEL);
  parts.push(VALIDITY, PAYMENT_ONE_TIME, CANCELLATION_PROJECT);
  parts.push(CANCELLATION, CLOSING);
  return parts.join("\n\n");
}

/** Best-effort recovery of the kind from already-composed terms text, for
 *  proposals created before the kind was stored on the content. */
export function inferKindFromTerms(terms: string | null | undefined): ContractKind {
  const t = terms ?? "";
  if (/This Change Order amends/i.test(t)) return "change_order";
  if (/SERVICE AGREEMENT TERM/i.test(t)) return "retainer"; // only the retainer has this clause
  return "one_time";
}

// A change order amends an existing agreement; it does not restate the full SOW.
export const CHANGE_ORDER_TERMS = `This Change Order amends the existing General Service Agreement between {{client}} and {{entity}}. It adds to or adjusts the scope and investment described above. All other terms of the current Agreement, including confidentiality, intellectual property, payment, and termination, remain in full force and effect. Signed acceptance below authorizes the change and the associated investment.`;

/** Protected terms for a new proposal, chosen by template (deal type as fallback). */
export function proposalContractTerms(opts: { dealType?: string | null; templateName?: string | null }): string {
  return statementOfWork(contractKind(opts));
}
