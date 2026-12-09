// Every place in the hub Surroundings IQ can jump to, with the words people
// actually use for it. `gate` mirrors the page's own redirect: a page someone
// can't open never shows up in their results.

export type IqGate = "sales" | "admin";

export type IqPage = {
  label: string;
  path: string;
  hint: string;
  keywords: string;
  gate?: IqGate;
};

export const IQ_PAGES: IqPage[] = [
  { label: "My Surroundings", path: "/my", hint: "Your home: day, to-dos, updates", keywords: "home dashboard my day today" },
  { label: "Clients", path: "/dashboard", hint: "Every client", keywords: "clients brands accounts roster list" },
  { label: "Inbox", path: "/my/inbox", hint: "Monday threads that mention you", keywords: "inbox mentions replies threads notifications" },
  { label: "My day", path: "/my#myday", hint: "Today's calendar", keywords: "calendar schedule meetings today agenda" },
  { label: "To-dos", path: "/my#todos", hint: "Your to-do list", keywords: "todo to-do tasks checklist" },
  { label: "Chat", path: "/my#chat", hint: "Google Chat", keywords: "chat messages google chat dm" },
  { label: "Company updates and events", path: "/my/events", hint: "Dated updates and company invites", keywords: "events updates announcements happy hour holiday office closed all-hands invite calendar" },
  { label: "Team directory", path: "/my/team", hint: "Everyone at Surroundings", keywords: "team people directory staff employees phone email" },
  { label: "Org chart", path: "/my/org", hint: "Who reports to whom", keywords: "org chart reporting structure managers" },
  { label: "Time off", path: "/my/pto", hint: "Request time off, see your balance", keywords: "pto time off vacation sick leave request balance out" },
  { label: "Expense report", path: "/my/expense", hint: "Expense and mileage reimbursement", keywords: "expense reimbursement mileage receipt" },
  { label: "New project request", path: "/my/request", hint: "AI drafts the brief from your notes", keywords: "new project request brief shoot intake create" },
  { label: "Find footage", path: "/my/footage", hint: "Shoot folders across Dropbox and the NAS", keywords: "footage files dropbox nas raw folder shoot archive" },
  { label: "Retention tracker", path: "/my/retention", hint: "Retainer renewals and upsells", keywords: "retention renewals retainers upsell book" },
  { label: "Shout-outs", path: "/my/shoutouts", hint: "Team shout-outs", keywords: "shout outs kudos showcase recognition" },
  { label: "Case study", path: "/my/case-study", hint: "Submit a case study", keywords: "case study portfolio results" },
  { label: "Resources", path: "/my/resources", hint: "Team resources and links", keywords: "resources links sops guides brand kit" },
  { label: "My shoots", path: "/my/creator", hint: "Shoots you're on", keywords: "creator shoots crew call sheet" },
  { label: "My profile", path: "/my/profile", hint: "Your photo, phone, birthday", keywords: "profile account settings photo" },
  { label: "Sales", path: "/my/sales", hint: "Pipeline numbers and goals", keywords: "sales revenue goals won forecast dashboard", gate: "sales" },
  { label: "Pipeline", path: "/my/pipeline", hint: "Every open deal by stage", keywords: "pipeline deals board stages crm", gate: "sales" },
  { label: "New deal", path: "/my/deal", hint: "Add a deal", keywords: "new deal add deal create opportunity", gate: "sales" },
  { label: "Prospects", path: "/my/prospects", hint: "Leads before they're deals", keywords: "prospects leads outreach", gate: "sales" },
  { label: "Contacts", path: "/my/contacts", hint: "Every contact in the CRM", keywords: "contacts people crm phone email", gate: "sales" },
  { label: "Proposals", path: "/my/proposals", hint: "Build and send proposals", keywords: "proposals quotes pricing contract", gate: "sales" },
  { label: "Account health", path: "/accounts", hint: "Contracts, pacing, renewals", keywords: "account health contracts renewals pacing at risk", gate: "admin" },
  { label: "Hours and rates", path: "/accounts/rates", hint: "Real hourly rate per client", keywords: "hours rates hourly margin", gate: "admin" },
  { label: "Invoicing", path: "/accounts/invoicing", hint: "Invoices by client", keywords: "invoicing invoices billing paid owed", gate: "admin" },
  { label: "PTO balances", path: "/accounts/pto", hint: "Everyone's time-off balances", keywords: "pto balances accrual time off ledger", gate: "admin" },
];

export function pagesFor(scope: { sales: boolean; leadership: boolean }): IqPage[] {
  return IQ_PAGES.filter((p) => !p.gate || (p.gate === "sales" ? scope.sales : scope.leadership));
}
