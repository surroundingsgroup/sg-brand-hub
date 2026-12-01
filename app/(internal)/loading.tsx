// Branded loading splash — the real Surroundings Group S-mark, masked in the
// brand amber, with a soft glow that breathes behind it. Shown while an
// internal page is fetching (e.g. /my pulling the pipeline on a cold load).
// Theme-aware (the amber reads on both canvases), respects reduced motion.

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
    <div className="flex min-h-[78vh] flex-col items-center justify-center gap-7 px-6">
      <div className="relative flex h-[120px] w-[120px] items-center justify-center">
        <span className="sg-glow absolute h-[120px] w-[120px] rounded-full bg-accent/55 blur-[30px]" aria-hidden />
        <div className="sg-pulse-mark relative h-[104px] w-[104px] bg-gradient-to-br from-accent-2 to-accent" style={MASK} aria-hidden />
      </div>
      <div className="text-[11.5px] font-semibold uppercase tracking-[0.34em] text-muted-foreground">Surroundings Group</div>
    </div>
  );
}
