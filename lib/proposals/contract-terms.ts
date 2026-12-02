// Surroundings Group's real protected contract language, transcribed from the
// "SG - 2026" Proposify template's "Statement of Work & Contract" section. These
// are the protected terms (SOP AM-CONTRACT): reps never edit them. The composer
// assembles the shared clauses plus the payment clause(s) that match the deal
// type. The contracting entity is Surroundings Group LLC regardless of the
// client-facing brand (Nautical Network is a brand of the same entity). Dollar
// amounts are not inlined here; the Investment section carries the numbers.
//
// {{client}} and {{brand}} are filled in at creation.

const HEADER = `STATEMENT OF WORK & CONTRACT

This General Service Agreement (the "Agreement") is made between {{client}} and Surroundings Group LLC, located at 4600 W Cypress St., Suite 500, Tampa, FL 33607, collectively referred to as the "Parties."`;

const SCOPE = `SCOPE OF SERVICE
The Service Provider agrees to provide the Services to the Client as described in the Scope of Services outlined in this proposal.`;

const CONFIDENTIALITY = `CONFIDENTIALITY
Both Parties agree to treat all non-public information received during the course of this Agreement as confidential. They shall not disclose or use such information for any purpose other than fulfilling their obligations under this Agreement, except with the prior written consent of the disclosing party.`;

const IP = `INTELLECTUAL PROPERTY
Any intellectual property rights, including but not limited to copyrights, trademarks, or patents, arising from the provision of the Services shall remain the property of the Service Provider unless otherwise agreed upon in writing. The Licensee shall not sell, transfer, or sublicense the Content to any third party without the prior written consent of the Licensor, and shall not create derivative works based on the Content or use it in any manner that infringes upon the intellectual property rights of the Licensor. The Licensor retains all ownership and intellectual property rights to the Content. This Agreement does not transfer any ownership rights, copyrights, or other intellectual property rights to the Licensee.`;

const INDEMNIFICATION = `INDEMNIFICATION
The Client agrees to indemnify and hold the Service Provider harmless from any claims, liabilities, damages, or expenses arising from the Client's use of the Services or any breach of this Agreement, except to the extent arising from the gross negligence, willful misconduct, or material breach of this Agreement by the Service Provider.`;

const LIABILITY = `LIMITATION OF LIABILITY
In no event shall either Party be liable to the other Party for any indirect, incidental, consequential, or punitive damages arising out of or in connection with this Agreement, regardless of the cause of action, except to the extent arising from the gross negligence, willful misconduct, or material breach of this Agreement by the Service Provider.`;

const GOVERNING_LAW = `GOVERNING LAW
This Agreement shall be governed by and construed in accordance with the laws of the state of Florida. Any disputes arising from this Agreement shall be subject to the exclusive jurisdiction of the courts located in Hillsborough County, Florida.`;

const TERM = `SERVICE AGREEMENT TERM
This Agreement shall commence on the Effective Date and shall remain in effect for a period of 12 months (the "Initial Term"), unless earlier terminated by either party as provided in the Agreement. Upon the expiration of the Initial Term, this Agreement will automatically renew for additional 12-month terms (each a "Renewal Term"), unless the Client provides written notice of termination at least thirty (30) days prior to the expiration of the Initial Term or any Renewal Term. The Service Provider may adjust fees prior to any Renewal Term upon thirty (30) days prior written notice to the Client.`;

const TERMINATION = `TERMINATION
This Agreement may be terminated by the Client at any time with ninety (90) days written notice to Surroundings Group. In the event of termination under this clause, the Client shall not be subject to any early termination fees or penalties. The Client will, however, remain responsible for payment of all services rendered and any approved expenses incurred up to the elective termination date. Surroundings Group may also terminate this Agreement with ninety (90) days written notice to the Client, or immediately in the event of a material breach by the Client.`;

const NON_SOLICITATION = `NON-SOLICITATION
During the term of this Agreement and for a period of twelve months after its termination or expiration, neither party shall directly or indirectly solicit, hire, or engage the services of any employee, contractor, or agent of the other party involved in the performance of this Agreement, without prior written consent. This clause shall not prohibit general employment advertisements or the hiring of individuals who respond to such advertisements through publicly available channels.`;

const SPECIALIZED = `PRODUCTION REQUIREMENTS AND SPECIALIZED SERVICES
Project pricing is based upon the scope, schedule, and deliverables outlined in this Agreement and assumes standard production conditions. Any hour beyond the allocated scheduled time will be billed to the Client at $350 per hour. Requests for specialized production services, additional deliverables, or non-standard production requirements, including but not limited to sunrise or sunset filming hours, weekend productions, 360 degree photography, FPV drone footage, underwater housing and underwater capture, lifestyle scenes requiring talent or models, micro-content or iPhone content creation, or other specialized equipment, personnel, or production techniques, are considered additional services and are not included unless expressly stated in the Scope of Work. Such services may be subject to additional fees and will be quoted and approved by the Client in writing prior to commencement.`;

const TRAVEL = `TRAVEL AND LOCATION EXPENSES
Unless otherwise specified in writing, project pricing assumes production within Central, South, and West Florida. Projects requiring travel outside of these service regions may incur additional expenses, including but not limited to mileage, airfare, lodging, meals, ground transportation, permits, and other reasonable travel-related costs. Any applicable travel expenses or location-related fees will be communicated to the Client and approved in writing prior to scheduling or production. Travel charges previously agreed to in writing and incorporated into the Scope of Work shall supersede this provision.`;

const PAYMENT_ONE_TIME = `COMPENSATION AND PAYMENT TERMS
The project total shown in this proposal is due to commence work and secure any applicable production or service dates, according to the following schedule unless otherwise agreed to in writing. Fifty percent (50%) of the total project fee is due upon execution of this Agreement to secure production dates and commence work. The remaining fifty percent (50%) is due upon completion and delivery of the final edited assets. Payment must be received in full, or a documented payment agreement approved by the Service Provider, prior to the release of any deliverables. The Service Provider reserves the right to withhold any and all deliverables, including raw files, edited assets, final media, reports, and licensed intellectual property, until all contractual payment obligations have been satisfied.`;

const PAYMENT_MONTHLY = `COMPENSATION AND PAYMENT TERMS
The monthly fee shown in this proposal shall be due on or before the first day of each month. All payments are non-refundable and are not subject to chargebacks. Payment must be received, or a documented payment agreement approved by the Service Provider, prior to the release of any deliverables. In the event that the Client's account becomes two (2) or more consecutive months past due, the Service Provider reserves the right to suspend services, postpone or decline future scheduling requests, pause active projects, and withhold any outstanding deliverables until the account has been brought current. Such suspension shall not constitute a breach of this Agreement, and the Client shall remain responsible for all fees and obligations incurred under the Agreement.`;

const CANCELLATION = `CANCELLATION
If the Client cancels a scheduled shoot for reasons within their control less than three (3) days prior to the agreed shoot date, the Client agrees to pay a cancellation penalty of 10% to Surroundings Group. This fee compensates for the preparatory costs and lost opportunities resulting from the late cancellation. Should the Client decide to proceed with a shoot on the originally scheduled date despite Surroundings Group's recommendation to reschedule due to adverse weather or other negatively impacting factors, and subsequently cancel the shoot on the day of the scheduled event, the Client shall be required to pay the same cancellation penalty of 10%.`;

const CLOSING = `ENTIRE AGREEMENT
This Agreement constitutes the entire agreement between the Parties and supersedes all prior oral or written agreements, understandings, or representations relating to the subject matter hereof.

IN WITNESS WHEREOF, the Parties have executed this General Service Agreement as of the Effective Date.`;

function isRetainer(dealType: string): boolean {
  return /retainer|recurring|mix|renewal|upsell/i.test(dealType || "");
}
function isOneTime(dealType: string): boolean {
  return /one\s*time/i.test(dealType || "") || /mix/i.test(dealType || "") || !isRetainer(dealType);
}

/** The composed Statement of Work & Contract for a deal type (protected terms). */
export function statementOfWork(dealType: string): string {
  const parts: string[] = [HEADER, SCOPE, CONFIDENTIALITY, IP, INDEMNIFICATION, LIABILITY, GOVERNING_LAW];
  if (isRetainer(dealType)) parts.push(TERM);
  parts.push(TERMINATION, NON_SOLICITATION, SPECIALIZED, TRAVEL);
  if (isOneTime(dealType)) parts.push(PAYMENT_ONE_TIME);
  if (isRetainer(dealType)) parts.push(PAYMENT_MONTHLY);
  parts.push(CANCELLATION, CLOSING);
  return parts.join("\n\n");
}

// A change order amends an existing agreement; it does not restate the full SOW.
export const CHANGE_ORDER_TERMS = `This change order amends the existing General Service Agreement between {{client}} and Surroundings Group LLC. It adds to or adjusts the scope and investment described above. All other terms of the current Agreement, including confidentiality, intellectual property, termination, and payment terms, remain in full effect. Signed acceptance below authorizes the change.`;

/** Protected terms for a new proposal, chosen by template and deal type. */
export function proposalContractTerms(opts: { dealType: string; templateName?: string | null }): string {
  if ((opts.templateName ?? "").toLowerCase().includes("change order")) return CHANGE_ORDER_TERMS;
  return statementOfWork(opts.dealType);
}
