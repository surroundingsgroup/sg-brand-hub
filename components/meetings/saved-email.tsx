"use client";

// The follow-up email on a saved meeting: read it, open it in Gmail, or refine
// it. A refined version (and an undo) is saved to the meeting, so the next
// visit and Open in Gmail use it.

import { useState } from "react";
import { toast } from "sonner";
import { EmailPreview } from "@/components/meetings/email-preview";
import { OpenInGmail } from "@/components/meetings/open-in-gmail";
import { RefineEmail } from "@/components/meetings/refine-email";

export function SavedEmail({
  brandId,
  meetingId,
  subject: initialSubject,
  body: initialBody,
  pocEmail,
  pocName,
  clientName,
  rawNotes,
}: {
  brandId: string;
  meetingId: string;
  subject: string;
  body: string;
  pocEmail: string | null;
  pocName: string | null;
  clientName: string;
  rawNotes: string;
}) {
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);

  async function apply(next: { subject: string; body: string }) {
    const before = { subject, body };
    setSubject(next.subject);
    setBody(next.body);
    const res = await fetch(`/api/brand/${brandId}/meeting-notes/${meetingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ followup_email_subject: next.subject, followup_email_body: next.body }),
    }).catch(() => null);
    if (!res?.ok) {
      setSubject(before.subject);
      setBody(before.body);
      toast.error("Couldn't save the new version. Try again.");
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {subject ? (
          <div className="min-w-0 text-[12px]">
            <span className="font-medium text-foreground">Subject:</span> <span className="text-foreground/90">{subject}</span>
          </div>
        ) : (
          <span />
        )}
        {body ? <OpenInGmail to={pocEmail} subject={subject} body={body} /> : null}
      </div>
      {body ? <EmailPreview body={body} /> : null}
      {body ? (
        <RefineEmail brandId={brandId} subject={subject} body={body} rawNotes={rawNotes} clientName={clientName} pocName={pocName} onApply={apply} />
      ) : null}
    </div>
  );
}
