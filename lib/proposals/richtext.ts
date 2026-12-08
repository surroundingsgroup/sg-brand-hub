// Lightweight structure parser for proposal section bodies. Reps write a plain
// textarea (and often paste from a deck); this turns it into grouped bullet lists
// + paragraphs so a scope reads like the real deck (group label, deliverables,
// sub-points) without a rich editor.
//
// Conventions (all optional - plain prose still renders as paragraphs):
//   "- " / "* " / "• "      -> a top-level bullet
//   "  - " (indented) / "◦ " -> a sub-bullet under the previous bullet
//   a short "heading-like" line that introduces a bullet group -> a group label.
//     This covers both a heading sitting directly above its bullets AND a heading
//     at the top of a run that has a descriptor/intro line before the bullets
//     (e.g. "Social Media Management" over "Instagram, Facebook..." over bullets).
//     Long descriptor sentences and "A | B | C" spec lines stay as paragraphs.
// Blank lines are swallowed; spacing comes from block margins.

export type BodyBlock =
  | { kind: "label"; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullet"; text: string; level: 0 | 1 };

const BULLET_RE = /^(\s*)([-*••◦▪·])\s+(.*\S)\s*$/;

function isBulletLine(line: string): boolean {
  return BULLET_RE.test(line.replace(/\s+$/, ""));
}

// A line reads as a heading (vs. body/descriptor text): short, not a full
// sentence, and not a "Spec A | Spec B" descriptor. Kept deliberately strict so
// prose and caption lines are never bolded by accident.
function isHeadingLike(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (t.length > 60) return false;
  if (t.split(/\s+/).length > 7) return false;
  if (/[.!?|]$/.test(t)) return false; // ends like a sentence or a spec line
  if (t.includes("|")) return false; // "A | B | C" spec/descriptor line
  if (t.includes(",")) return false; // comma lists read as descriptors, not headings
  return true;
}

/** Parse a section body into labels, paragraphs, and (sub-)bullets. */
export function parseBody(body: string | null | undefined): BodyBlock[] {
  const lines = (body ?? "").split(/\r?\n/).map((l) => l.replace(/\s+$/, ""));
  const blocks: BodyBlock[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;

    const m = line.match(BULLET_RE);
    if (m) {
      const indent = m[1].replace(/\t/g, "  ").length;
      const marker = m[2];
      const sub = indent >= 2 || marker === "◦" || marker === "▪";
      blocks.push({ kind: "bullet", text: m[3].trim(), level: sub ? 1 : 0 });
      continue;
    }

    // Not a bullet. It's a group label when it's heading-like AND it introduces a
    // bullet group — either sitting directly above the bullets, or heading a run
    // of lines (a heading + a descriptor/intro line) that leads into bullets.
    let isLabel = false;
    if (isHeadingLike(line)) {
      // (a) directly above a bullet group (skipping blank lines).
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const directlyAboveBullet = j < lines.length && isBulletLine(lines[j]);

      // (b) first line of a run (preceded by a blank/start) whose run of non-bullet
      // lines then leads into a bullet group.
      let introducesRun = false;
      const atRunStart = i === 0 || !lines[i - 1].trim();
      if (atRunStart) {
        let k = i;
        while (k < lines.length && lines[k].trim() && !isBulletLine(lines[k])) k++;
        while (k < lines.length && !lines[k].trim()) k++;
        introducesRun = k < lines.length && isBulletLine(lines[k]);
      }
      isLabel = directlyAboveBullet || introducesRun;
    }
    blocks.push({ kind: isLabel ? "label" : "para", text: line.trim() });
  }

  return blocks;
}

/** True when a body uses any bullet/label structure (vs. plain prose). */
export function hasStructure(body: string | null | undefined): boolean {
  return parseBody(body).some((b) => b.kind !== "para");
}
