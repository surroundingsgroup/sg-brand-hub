// Lightweight structure parser for proposal section bodies. Reps write a plain
// textarea; this turns it into grouped bullet lists + paragraphs so a scope reads
// like the real deck (group label, deliverables, sub-points) without a rich editor.
//
// Conventions (all optional - plain prose still renders as paragraphs):
//   "- " / "* " / "• "      -> a top-level bullet
//   "  - " (indented) / "◦ " -> a sub-bullet under the previous bullet
//   a line directly above a bullet, itself not a bullet -> a group label
// Blank lines are swallowed; spacing comes from block margins.

export type BodyBlock =
  | { kind: "label"; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullet"; text: string; level: 0 | 1 };

const BULLET_RE = /^(\s*)([-*••◦▪·])\s+(.*\S)\s*$/;

/** Parse a section body into labels, paragraphs, and (sub-)bullets. */
export function parseBody(body: string | null | undefined): BodyBlock[] {
  const lines = (body ?? "").split(/\r?\n/);
  const blocks: BodyBlock[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, "");
    if (!line.trim()) continue;

    const m = line.match(BULLET_RE);
    if (m) {
      const indent = m[1].replace(/\t/g, "  ").length;
      const marker = m[2];
      const sub = indent >= 2 || marker === "◦" || marker === "▪";
      blocks.push({ kind: "bullet", text: m[3].trim(), level: sub ? 1 : 0 });
      continue;
    }

    // Not a bullet: a group label if the next non-blank line is a bullet.
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    const nextIsBullet = j < lines.length && BULLET_RE.test(lines[j].replace(/\s+$/, ""));
    blocks.push({ kind: nextIsBullet ? "label" : "para", text: line.trim() });
  }

  return blocks;
}

/** True when a body uses any bullet/label structure (vs. plain prose). */
export function hasStructure(body: string | null | undefined): boolean {
  return parseBody(body).some((b) => b.kind !== "para");
}
