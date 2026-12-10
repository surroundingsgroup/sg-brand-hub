import { Fragment, type ReactNode } from "react";
import { parseInline } from "@/lib/proposals/richtext";

// Render a block's text with inline bold / italic / underline. Pure (no hooks),
// so it's safe in both the client editor preview and the server-rendered share
// page. Pairs with parseInline in lib/proposals/richtext.ts.
export function renderInline(text: string): ReactNode {
  return parseInline(text).map((t, i) => {
    let node: ReactNode = t.text;
    if (t.bold) node = <strong>{node}</strong>;
    if (t.italic) node = <em>{node}</em>;
    if (t.underline) node = <u>{node}</u>;
    return <Fragment key={i}>{node}</Fragment>;
  });
}

// Same inline formatting, but keep line breaks (for short multi-line fields like a
// line-item sub-header, which a <div> would otherwise collapse to one line).
export function renderInlineMultiline(text: string): ReactNode {
  const lines = (text ?? "").split("\n");
  return lines.map((line, i) => (
    <Fragment key={i}>
      {i > 0 ? <br /> : null}
      {renderInline(line)}
    </Fragment>
  ));
}
