// The option lists on the Monday Deals board (kept in step with the website's
// Quick Add Deal form). Plain data, safe to import in the browser.

export const DEAL_BRANDS = ["Surroundings Group", "Nautical Network", "Hive Digital Marketing"] as const;
// How the client is billed (Vendor portal = invoice uploaded to the client's portal).
export const DEAL_BILLING_METHODS = ["Email invoice", "Vendor portal"] as const;
export const DEAL_SOURCES = [
  "Referral", "Returning Client", "Current Retainer / Add-On", "Win Back", "Network", "In-Person", "Event / Show", "Cold Call", "Call In",
  "Text / WhatsApp", "Email — Inbound", "Email — Outbound", "Website Inbound", "LinkedIn", "Instagram — Nautical", "Instagram — Surroundings",
  "IG DM — Inbound", "IG DM — Outbound",
] as const;
export const DEAL_VERTICALS = [
  "Marine", "Real Estate & Development", "Multifamily", "Private Aviation", "Resorts & Travel", "Hospitality & Experiences", "Automotive", "Luxury Goods", "Other",
] as const;

// Deal type (one-time vs recurring) — feeds the recurring-vs-new revenue split.
// Labels match the live Deals board's Deal Type column.
export const DEAL_TYPES = ["Retainer", "One Time", "Mix (One time + Recurring)", "Renewal", "Retainer Upsell"] as const;
// What is being sold. Multi-select on the board.
export const DEAL_SERVICES = [
  "Content", "Social Media", "Website", "Brand Strategy", "Distribution", "Events", "Paid Ads", "Travel Quote", "Influencer",
] as const;
// Pipeline stage. A quick-add deal starts in Discovery Set unless set otherwise.
export const DEAL_STAGES = ["Discovery Set", "Capabilities Review", "Proposal Sent", "Negotiation", "Nurture"] as const;
// Deal rank / triage tier. Default matches the website form.
export const DEAL_RANKS = ["High Urgency - Tier 1", "Active Opp - Tier 2", "Early/Nurture - Tier 3", "Cold/Stalled - Tier 4"] as const;
// Prospect status pipeline. A new prospect defaults to "New Prospect".
export const PROSPECT_STATUSES = ["New Prospect", "Attempted to Engage", "Engaged", "Meeting Set", "Proposal Sent", "Unqualified", "CLOSED"] as const;
// The seven universal company types (single source of truth: lib/brands/vertical-types).
export { TYPES as DEAL_COMPANY_TYPES } from "@/lib/brands/vertical-types";
