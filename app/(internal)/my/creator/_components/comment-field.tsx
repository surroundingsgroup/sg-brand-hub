"use client";

// A small note field for a clip or photo. The text is written to Dropbox as a
// sidecar `<filename>.txt` next to the file on upload, so the editor sees it
// right by the footage (Dropbox has no API to post a native file comment).

import { MessageSquarePlus } from "lucide-react";
import { cn } from "@/lib/utils";

export function CommentField({
  value,
  onChange,
  dark,
  placeholder = "Add a note for the editor",
}: {
  value: string;
  onChange: (v: string) => void;
  dark?: boolean;
  placeholder?: string;
}) {
  return (
    <label
      className={cn(
        "flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[13px]",
        dark ? "border-white/15 bg-white/10 text-white" : "border-border bg-canvas text-foreground"
      )}
    >
      <MessageSquarePlus className={cn("mt-0.5 h-4 w-4 flex-shrink-0", dark ? "text-white/60" : "text-muted-foreground")} />
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={1}
        onInput={(e) => {
          const t = e.currentTarget;
          t.style.height = "auto";
          t.style.height = `${t.scrollHeight}px`;
        }}
        className={cn(
          "w-full resize-none bg-transparent leading-snug focus:outline-none",
          dark ? "placeholder:text-white/40" : "placeholder:text-muted-foreground"
        )}
      />
    </label>
  );
}
