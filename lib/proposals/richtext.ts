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

// If the whole line is a single emphasis span (**bold**, __underline__, or
// ***bold+italic***), return the text inside it; otherwise null. Deliberately
// emphasising an entire line is the explicit "this is a heading" gesture — so
// such a line becomes a heading regardless of length (keeping long section
// headings like "Part 1 Session 1: …" styled the same as short ones), and the
// outer marker is stripped so the heading's accent rule is its only underline
// (no doubled line from a __…__ wrapper).
function wholeLineEmphasisInner(text: string): string | null {
  const t = text.trim();
  for (const mk of ["**", "__"] as const) {
    if (t.length >= mk.length * 2 + 1 && t.startsWith(mk) && t.endsWith(mk)) {
      const inner = t.slice(mk.length, t.length - mk.length);
      if (inner.length > 0 && !inner.includes(mk)) return inner; // one span, not "**a** **b**"
    }
  }
  return null;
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
    const emphasisInner = wholeLineEmphasisInner(line);
    if (isHeadingLike(line) || emphasisInner !== null) {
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
    // A heading made by emphasising a whole line keeps only its inner text (the
    // accent rule replaces the marker); everything else keeps its markers.
    const text = isLabel && emphasisInner !== null ? emphasisInner : line.trim();
    blocks.push({ kind: isLabel ? "label" : "para", text });
  }

  return blocks;
}

/** True when a body uses any bullet/label structure (vs. plain prose). */
export function hasStructure(body: string | null | undefined): boolean {
  return parseBody(body).some((b) => b.kind !== "para");
}

// ── Inline formatting ─────────────────────────────────────────────────────────
// A light inline syntax layered on top of the block parser so a rep can bold /
// italic / underline a span without a rich editor. The toolbar inserts these
// markers, but they can also be typed:
//   **bold**        __underline__        *italic*
// A marker that never closes is left as literal text. Parsing runs per block, so
// it composes with the bullet/label structure above (a bold word inside a bullet,
// an italic phrase inside a paragraph, etc.).

export type InlineToken = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
};

type InlineMark = Omit<InlineToken, "text">;

/** Split a block's text into styled runs. Non-empty input yields at least one
 *  token; unmatched markers stay literal. */
export function parseInline(input: string | null | undefined): InlineToken[] {
  return parseInlineRuns(input ?? "", {});
}

/** True when the text uses any inline marker (so callers can skip the richer
 *  render path for plain prose). */
export function hasInlineMarks(input: string | null | undefined): boolean {
  return parseInline(input).some((t) => t.bold || t.italic || t.underline);
}

/** Apply — or toggle off — an inline marker across a selection for the editor
 *  toolbar. Formats line by line so a marker never crosses a line break (the
 *  renderer parses per line), and leaves a leading bullet marker / indent
 *  outside the emphasis so a bulleted line stays a bullet. Re-applying the same
 *  marker to already-wrapped text removes it. */
export function toggleInlineMarker(selection: string, marker: string): string {
  return selection
    .split("\n")
    .map((line) => {
      if (!line.trim()) return line;
      const lead = line.match(/^\s*(?:[-*•◦▪·]\s+)?/)?.[0] ?? "";
      const rest = line.slice(lead.length);
      const trail = rest.match(/\s*$/)?.[0] ?? "";
      const content = rest.slice(0, rest.length - trail.length);
      if (!content) return line;
      const next = isExactlyWrapped(content, marker)
        ? content.slice(marker.length, content.length - marker.length)
        : marker + content + marker;
      return lead + next + trail;
    })
    .join("\n");
}

function isExactlyWrapped(content: string, marker: string): boolean {
  if (content.length < marker.length * 2) return false;
  if (!content.startsWith(marker) || !content.endsWith(marker)) return false;
  // Don't mistake the edge of a **bold** / __underline__ run for an italic wrap.
  if (marker === "*" && (content[1] === "*" || content[content.length - 2] === "*")) return false;
  return true;
}

function parseInlineRuns(input: string, mark: InlineMark): InlineToken[] {
  const tokens: InlineToken[] = [];
  let buf = "";
  const flush = () => {
    if (buf) tokens.push({ text: buf, ...mark });
    buf = "";
  };

  let i = 0;
  while (i < input.length) {
    const three = input.slice(i, i + 3);
    const two = input.slice(i, i + 2);

    // ***bold + italic*** — matched before ** so the triple isn't read as **+*.
    if (three === "***" && !(mark.bold && mark.italic)) {
      const close = input.indexOf("***", i + 3);
      if (close > i + 2) {
        flush();
        tokens.push(...parseInlineRuns(input.slice(i + 3, close), { ...mark, bold: true, italic: true }));
        i = close + 3;
        continue;
      }
    }

    // **bold** / __underline__ — skip if we're already inside that same mark.
    if ((two === "**" && !mark.bold) || (two === "__" && !mark.underline)) {
      const close = input.indexOf(two, i + 2);
      if (close > i + 1) {
        flush();
        const key = two === "**" ? "bold" : "underline";
        tokens.push(...parseInlineRuns(input.slice(i + 2, close), { ...mark, [key]: true }));
        i = close + 2;
        continue;
      }
    }

    // *italic* — a lone asterisk, never part of a ** pair.
    if (input[i] === "*" && input[i + 1] !== "*" && !mark.italic) {
      let close = -1;
      for (let j = i + 1; j < input.length; j++) {
        if (input[j] === "*" && input[j - 1] !== "*" && input[j + 1] !== "*") {
          close = j;
          break;
        }
      }
      if (close > i + 1) {
        flush();
        tokens.push(...parseInlineRuns(input.slice(i + 1, close), { ...mark, italic: true }));
        i = close + 1;
        continue;
      }
    }

    buf += input[i];
    i++;
  }
  flush();
  return tokens;
}
