"use client";

// Dashboard header button: send a client their brand intake. Opens the
// picker (choose the client or deal first) instead of handing out the old
// general /intake link, so every answer lands on the right record.

import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandFormPickerDialog } from "@/components/brand-form/brand-form-picker";

export function IntakeFormShare() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Send className="h-4 w-4" />
        Send brand intake
      </Button>
      <BrandFormPickerDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
