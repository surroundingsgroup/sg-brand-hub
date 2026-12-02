// Branded loading splash for the Sales CRM — the same breathing S-mark used
// across the app. The sales page reads the whole live Deals board, so this
// shows instantly on tap instead of a blank wait.

const MASK = {
  WebkitMaskImage: "url(/images/brand/s-mark-white.png)",
  maskImage: "url(/images/brand/s-mark-white.png)",
  WebkitMaskSize: "170%",
  maskSize: "170%",
  WebkitMaskPosition: "center",
  maskPosition: "center",
  WebkitMaskRepeat: "no-repeat",
  maskRepeat: "no-repeat",
} as const;

export default function Loading() {
  return (
    <div className="flex min-h-[78vh] flex-col items-center justify-center gap-6 px-6">
      <div className="relative flex h-[120px] w-[120px] items-center justify-center">
        <span className="sg-glow absolute h-[120px] w-[120px] rounded-full bg-accent/55 blur-[30px]" aria-hidden />
        <div className="sg-pulse-mark relative h-[104px] w-[104px] bg-gradient-to-br from-accent-2 to-accent" style={MASK} aria-hidden />
      </div>
      <div className="text-center">
        <div className="text-[11.5px] font-semibold uppercase tracking-[0.34em] text-muted-foreground">Sales CRM</div>
        <div className="mt-1 text-[12px] text-muted-foreground/70">Reading the live pipeline…</div>
      </div>
    </div>
  );
}
