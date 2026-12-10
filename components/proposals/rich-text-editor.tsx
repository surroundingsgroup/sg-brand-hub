"use client";

// A small WYSIWYG editor for a proposal section body. It shows bold / italic /
// underline / bullets as real formatting (no visible ** or __ markers), but reads
// and writes the exact same marker text the rest of the app stores — so the share
// page, the PDF, and "Clean up" are all unchanged. See lib/proposals/wysiwyg.ts.

import { useCallback, useEffect, useRef } from "react";
import { Bold, Italic, Underline, List, IndentIncrease, IndentDecrease } from "lucide-react";
import { editorHtmlToMarkers, markersToEditorHtml } from "@/lib/proposals/wysiwyg";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  // Compact variant for short fields (e.g. a line-item sub-header): only B/I/U,
  // no bullet/indent buttons and a shorter box.
  inlineOnly?: boolean;
};

export function RichTextEditor({ value, onChange, placeholder, className, inlineOnly = false }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // The marker text we last pushed up, so we only rewrite innerHTML when `value`
  // changes from OUTSIDE (mount, Clean up, Undo) — never on our own keystrokes,
  // which would blow away the caret.
  const lastEmitted = useRef<string>(value);
  const initialised = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (initialised.current && value === lastEmitted.current) return;
    initialised.current = true;
    lastEmitted.current = value;
    el.innerHTML = markersToEditorHtml(value);
  }, [value]);

  // Prefer <b>/<i>/<u> tags over inline styles from execCommand.
  useEffect(() => {
    try {
      document.execCommand("styleWithCSS", false, "false");
    } catch {
      /* not supported — the serializer also reads inline styles */
    }
  }, []);

  const emit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const markers = editorHtmlToMarkers(el);
    lastEmitted.current = markers;
    onChange(markers);
  }, [onChange]);

  const run = useCallback(
    (command: string) => {
      ref.current?.focus();
      document.execCommand(command, false);
      emit();
    },
    [emit],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      const cmd = k === "b" ? "bold" : k === "i" ? "italic" : k === "u" ? "underline" : null;
      if (cmd) {
        e.preventDefault();
        run(cmd);
        return;
      }
    }
    // Tab / Shift+Tab indents a bullet into a sub-bullet (and back) when inside a list.
    if (e.key === "Tab" && insideList()) {
      e.preventDefault();
      run(e.shiftKey ? "outdent" : "indent");
    }
  };

  const insideList = () => {
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    let node: Node | null = sel?.anchorNode ?? null;
    const root = ref.current;
    while (node && node !== root) {
      if (node.nodeType === 1 && (node as Element).tagName.toLowerCase() === "li") return true;
      node = node.parentNode;
    }
    return false;
  };

  const btn =
    "flex h-7 w-7 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-secondary hover:text-foreground";

  const isEmpty = !value.trim();

  return (
    <div className={className}>
      <div className="mb-1 flex items-center gap-1">
        <button type="button" title="Bold (⌘B)" aria-label="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => run("bold")} className={btn}>
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button type="button" title="Italic (⌘I)" aria-label="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => run("italic")} className={btn}>
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button type="button" title="Underline (⌘U)" aria-label="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => run("underline")} className={btn}>
          <Underline className="h-3.5 w-3.5" />
        </button>
        {!inlineOnly ? (
          <>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <button type="button" title="Bullet list" aria-label="Bullet list" onMouseDown={(e) => e.preventDefault()} onClick={() => run("insertUnorderedList")} className={btn}>
              <List className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="Indent (sub-bullet)" aria-label="Indent" onMouseDown={(e) => e.preventDefault()} onClick={() => run("indent")} className={btn}>
              <IndentIncrease className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="Outdent" aria-label="Outdent" onMouseDown={(e) => e.preventDefault()} onClick={() => run("outdent")} className={btn}>
              <IndentDecrease className="h-3.5 w-3.5" />
            </button>
          </>
        ) : null}
      </div>
      <div className="relative">
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          onInput={emit}
          onBlur={emit}
          onKeyDown={onKeyDown}
          className={cn(
            "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] leading-relaxed text-foreground outline-none transition-colors focus:border-foreground/45",
            inlineOnly ? "min-h-[46px]" : "min-h-[120px]",
            "[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-0.5 [&_b]:font-semibold [&_strong]:font-semibold",
          )}
        />
        {isEmpty && placeholder ? (
          <p className="pointer-events-none absolute left-3 top-2 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground/70">{placeholder}</p>
        ) : null}
      </div>
    </div>
  );
}
