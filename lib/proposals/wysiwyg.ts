// Bridge between the proposal section's stored marker text (**bold**, *italic*,
// __underline__, "- " bullets, "  - " sub-bullets, heading-like lines) and a
// contenteditable WYSIWYG surface. Storage stays the exact same marker text that
// parseBody/parseInline, the share page, and the PDF already consume — the editor
// is only a nicer way to write it, so nothing downstream changes.
//
//  markersToEditorHtml  marker text -> HTML for the contenteditable (pure string).
//  editorHtmlToMarkers  the live DOM  -> marker text (walks the element; browser).
//
// The round-trip (both directions, incl. real execCommand output) is covered by
// scratchpad/wysiwyg-proto.html and the markersToEditorHtml unit probe.

import { parseBody, parseInline, type BodyBlock } from "@/lib/proposals/richtext";

// ── marker text -> editor HTML (deserialize) ────────────────────────────────

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Render a line's inline marks as <b>/<i>/<u>. skipBold omits the <b> (used for a
// group label, which is already wrapped in a bold block) while keeping any italic
// / underline inside it.
function inlineHtml(text: string, skipBold = false): string {
  return parseInline(text)
    .map((t) => {
      let h = esc(t.text);
      if (t.bold && !skipBold) h = `<b>${h}</b>`;
      if (t.italic) h = `<i>${h}</i>`;
      if (t.underline) h = `<u>${h}</u>`;
      return h;
    })
    .join("");
}

function bulletsHtml(items: Array<{ text: string; level: 0 | 1 }>): string {
  let html = "<ul>";
  let i = 0;
  while (i < items.length) {
    const it = items[i];
    if (it.level === 0) {
      const subs: Array<{ text: string; level: 0 | 1 }> = [];
      let j = i + 1;
      while (j < items.length && items[j].level === 1) {
        subs.push(items[j]);
        j++;
      }
      html += `<li>${inlineHtml(it.text)}`;
      if (subs.length) html += `<ul>${subs.map((s) => `<li>${inlineHtml(s.text)}</li>`).join("")}</ul>`;
      html += `</li>`;
      i = j;
    } else {
      // A stray sub-bullet with no parent: keep it as a plain item.
      html += `<li>${inlineHtml(it.text)}</li>`;
      i++;
    }
  }
  return `${html}</ul>`;
}

export function markersToEditorHtml(text: string): string {
  const blocks: BodyBlock[] = parseBody(text);
  let html = "";
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.kind === "bullet") {
      const items: Array<{ text: string; level: 0 | 1 }> = [];
      while (i < blocks.length) {
        const bb = blocks[i];
        if (bb.kind !== "bullet") break;
        items.push({ text: bb.text, level: bb.level });
        i++;
      }
      html += bulletsHtml(items);
      continue;
    }
    if (b.kind === "label") html += `<div><b>${inlineHtml(b.text, true)}</b></div>`;
    else html += `<div>${inlineHtml(b.text) || "<br>"}</div>`;
    i++;
  }
  return html || "<div><br></div>";
}

// ── editor DOM -> marker text (serialize) ───────────────────────────────────

// Wrap inner in a marker, keeping any leading/trailing whitespace OUTSIDE the
// marker and never wrapping empty content — so markers always hug real text and
// a stray **** / ** can never appear.
function wrapMark(inner: string, marker: string): string {
  const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m) return inner;
  const [, lead, core, trail] = m;
  if (!core) return inner;
  return lead + marker + core + marker + trail;
}

// Serialize a list of inline child nodes, wrapping each element by its own tag.
// Nested lists are skipped here (handled at block level).
function serInline(nodes: ArrayLike<ChildNode>): string {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const c = nodes[i];
    if (c.nodeType === 3) {
      out += c.textContent ?? "";
      continue;
    }
    if (c.nodeType !== 1) continue;
    const el = c as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") {
      out += "\n";
      continue;
    }
    if (tag === "ul" || tag === "ol") continue;
    let inner = serInline(el.childNodes);
    const st = el.getAttribute("style") ?? "";
    const bold = tag === "b" || tag === "strong" || /font-weight:\s*(bold|[6-9]00)/.test(st);
    const ital = tag === "i" || tag === "em" || /font-style:\s*italic/.test(st);
    const und = tag === "u" || /text-decoration[^;]*underline/.test(st);
    if (bold) inner = wrapMark(inner, "**");
    if (ital) inner = wrapMark(inner, "*");
    if (und) inner = wrapMark(inner, "__");
    out += inner;
  }
  return out;
}

function serList(ul: Element, depth: number, lines: string[]): void {
  Array.from(ul.children).forEach((li) => {
    if (li.tagName.toLowerCase() !== "li") return;
    const inline = serInline(li.childNodes).replace(/\s+/g, " ").trim();
    if (inline) lines.push(`${"  ".repeat(depth)}- ${inline}`);
    Array.from(li.children).forEach((ch) => {
      if (/^(ul|ol)$/i.test(ch.tagName)) serList(ch, depth + 1, lines);
    });
  });
}

function serBlocks(container: Node, depth: number, lines: string[]): void {
  container.childNodes.forEach((node) => {
    if (node.nodeType === 3) {
      const t = (node.textContent ?? "").replace(/\s+/g, " ").trim();
      if (t) lines.push(`${"  ".repeat(depth)}${t}`);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "ul" || tag === "ol") {
      serList(el, depth, lines);
      return;
    }
    if (tag === "br") return;
    if (tag === "div" || tag === "p") {
      // A wrapper div may hold a list (execCommand nests <ul> inside a <div>): recurse.
      if (el.querySelector("ul,ol")) {
        serBlocks(el, depth, lines);
        return;
      }
      serInline(el.childNodes)
        .split("\n")
        .forEach((l) => lines.push(`${"  ".repeat(depth)}${l.replace(/\s+$/, "")}`));
      return;
    }
    // A bare inline element at block level (e.g. <b>…</b>) → its own line.
    const t = serInline([node as ChildNode]).trim();
    if (t) lines.push(`${"  ".repeat(depth)}${t}`);
  });
}

export function editorHtmlToMarkers(root: HTMLElement): string {
  const lines: string[] = [];
  serBlocks(root, 0, lines);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]+$/gm, "").trim();
}
