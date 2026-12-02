import { renderToBuffer } from "@react-pdf/renderer";
import { ProposalPdf } from "@/components/pdf/proposal-pdf";
import { getProposalByToken } from "./store";

/** Render a proposal PDF by its public share token (admin-client read). */
export async function generateProposalPdfByToken(token: string): Promise<Buffer> {
  const proposal = await getProposalByToken(token);
  if (!proposal) throw new Error("Proposal not found");
  return renderToBuffer(ProposalPdf({ proposal }));
}
