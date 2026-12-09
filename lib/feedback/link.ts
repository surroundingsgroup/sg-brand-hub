// The client feedback survey on the website (surroundingsgroup.com/feedback,
// sg-website app/feedback). It reads ?name=&company=&project=&date= to fill
// itself in, and its thank-you screen asks every client for a Google review.
// Client-safe: the Projects tile builds the copyable link with it, and the
// server action builds the emailed one the same way.

export const FEEDBACK_URL = "https://surroundingsgroup.com/feedback";
/** brand_activity_log metadata.source for every ask. */
export const FEEDBACK_SOURCE = "hub.projects_tile.feedback_request";

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** "Amara Bay | November Content Shoot" -> "November Content Shoot" when the
 *  part before the bar is the client; any other name is kept whole. */
export function projectTitle(projectName: string, company: string): string {
  const name = projectName.trim();
  const i = name.indexOf("|");
  if (i <= 0) return name;
  const before = plain(name.slice(0, i));
  const client = plain(company);
  if (before && client && (before === client || client.includes(before) || before.includes(client))) {
    return name.slice(i + 1).trim() || name;
  }
  return name;
}

export function feedbackLink(o: { company: string; project: string; name?: string | null; date?: string | null }): string {
  const u = new URL(FEEDBACK_URL);
  u.searchParams.set("company", o.company.trim());
  if (o.project.trim()) u.searchParams.set("project", o.project.trim());
  if (o.name?.trim()) u.searchParams.set("name", o.name.trim());
  const d = (o.date ?? "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) u.searchParams.set("date", d);
  return u.toString();
}

export const firstName = (full: string | null | undefined) => (full ?? "").trim().split(/\s+/)[0] ?? "";

/** The editable part of the email: the AM's note above the button. */
export function defaultFeedbackNote(project: string): string {
  return `Thank you for trusting us with ${project}. We'd love to hear how it went, both what worked and what we can do better. It takes about two minutes and goes straight to our team.`;
}

/** What a project row knows about the last time feedback was asked for. */
export type FeedbackAsk = { at: string; by: string | null; to: string | null; via: "email" | "link" };
