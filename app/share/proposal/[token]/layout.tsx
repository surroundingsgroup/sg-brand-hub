// Client-facing proposals always render on a clean light canvas, independent of
// the team app's light/dark theme.
export default function ProposalShareLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-white text-neutral-900">{children}</div>;
}
