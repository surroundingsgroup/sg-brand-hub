// Tidy a to-do's text: one line, no list markers pasted in from notes or docs
// ("- [ ] ", "- ", "* ", "• ", "1. ", "[x] "), at most 300 characters. Shared by
// the To-dos card (to split a pasted list) and /api/my/todos (on add and edit).

const MARKER = /^(?:[-*•–—+]\s*(?=\[)|[-*•–—+]\s+|\d{1,2}[.)]\s+)?(?:\[[ xX✓✔]?\]\s*)?/;

export function cleanTodoText(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().replace(MARKER, "").trim().slice(0, 300);
}

/** A pasted block with two or more lines becomes one to-do per line. */
export function splitPastedTodos(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map(cleanTodoText)
    .filter(Boolean)
    .slice(0, 30);
}
