// Client-facing proposals render on their own brand canvas (set by the page),
// independent of the team app's light/dark theme.
export default function ProposalShareLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen">{children}</div>;
}
