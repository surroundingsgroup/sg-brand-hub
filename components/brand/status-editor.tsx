"use client";
import { useTransition } from "react";
import { Check, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusPill } from "@/components/dashboard/status-pill";
import { STATUS_LABELS, type BrandStatus } from "@/types/brand";
import { approveBrand, updateBrand } from "@/app/(internal)/brand/[id]/actions";

const ORDER: BrandStatus[] = ["draft", "submitted", "in_review", "approved", "archived"];

export function StatusEditor({
  brandId,
  status,
}: {
  brandId: string;
  status: BrandStatus;
}) {
  const [isPending, startTransition] = useTransition();

  function change(next: BrandStatus) {
    if (next === status || isPending) return;
    startTransition(async () => {
      // Picking "approved" from the dropdown must run the FULL approve
      // pipeline (PDF, Dropbox folder creation, Monday Intake sync,
      // approved_at timestamp). A bare status update skips all of
      // that — which is how SI Yachts ended up approved with no
      // Dropbox folder on 2026-12-09.
      if (next === "approved" && status !== "approved") {
        const res = await approveBrand(brandId);
        if (!res.ok) {
          toast.error(`Couldn't approve: ${res.error}`);
          return;
        }
        if (res.warnings && res.warnings.length > 0) {
          toast.warning(
            `Approved with ${res.warnings.length} sync issue${
              res.warnings.length === 1 ? "" : "s"
            }`,
            {
              description: res.warnings.map((w) => `• ${w}`).join("\n"),
              duration: 15000,
            }
          );
        } else {
          toast.success("Approved — PDF, Dropbox folder, and Monday Intake all synced.");
        }
        return;
      }
      const res = await updateBrand(brandId, { status: next });
      if (!res.ok) {
        toast.error(`Couldn't change status: ${res.error}`);
        return;
      }
      toast.success(`Status → ${STATUS_LABELS[next]}`);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group inline-flex items-center gap-1 outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
          aria-label="Change status"
          disabled={isPending}
        >
          <StatusPill status={status} />
          <ChevronDown className="h-3 w-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        {ORDER.map((s) => (
          <DropdownMenuItem
            key={s}
            onClick={() => change(s)}
            className="justify-between"
          >
            <span className="flex items-center gap-2">
              <StatusPill status={s} />
            </span>
            {s === status && <Check className="h-3.5 w-3.5 text-emerald-600" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
