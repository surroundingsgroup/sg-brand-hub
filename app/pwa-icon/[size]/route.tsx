import { hubIcon } from "@/lib/pwa-icon";

// PNG app icons for the manifest + the <link> icons: /pwa-icon/64, /180,
// /192, /512. Any size is clamped to a sane range.
export function GET(_req: Request, { params }: { params: { size: string } }) {
  const n = Number.parseInt(params.size, 10);
  const size = Number.isFinite(n) ? Math.min(1024, Math.max(16, n)) : 512;
  return hubIcon(size);
}
