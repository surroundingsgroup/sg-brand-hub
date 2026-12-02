// Public proposal PDF, accessed via share token. The token is the auth.

import { NextResponse } from "next/server";
import { generateProposalPdfByToken } from "@/lib/proposals/pdf";

// The PDF must always reflect the proposal's current content (it carries the
// no-store header), so never serve it from Next's route cache.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(_request: Request, { params }: { params: { token: string } }) {
  try {
    const pdf = await generateProposalPdfByToken(params.token);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": "inline",
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
}
