import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "@/components/ui/toaster";
import { SG_MARK_AMBER } from "@/lib/pwa-mark";
import "./globals.css";

// Self-hosted variable fonts (bundled woff2, latin subset) so a deploy never
// depends on a Google Fonts fetch at build time — that fetch was flaky and
// failed the build intermittently. Same families and weights as before.
const inter = localFont({
  src: "./fonts/inter-var.woff2",
  variable: "--font-inter",
  display: "swap",
  weight: "100 900",
});

// LUXE skin fonts — used by the sales command card's forced-charcoal island
// (Outfit = geometric display + figures, Manrope = body). Scoped there only.
const outfit = localFont({
  src: "./fonts/outfit-var.woff2",
  variable: "--font-outfit",
  display: "swap",
  weight: "100 900",
});
const manrope = localFont({
  src: "./fonts/manrope-var.woff2",
  variable: "--font-manrope",
  display: "swap",
  weight: "200 800",
});

// Icons point at versioned URLs we control (the real S-mark). Bump `?v=` to
// force iOS/Safari to re-fetch — they cache the apple-touch-icon hard, so a new
// URL is the only reliable way to update a home-screen icon.
const ICON_VER = "amber1";

export const metadata: Metadata = {
  title: "Surroundings",
  description: "The Surroundings Group workspace: your clients, your team, your processes.",
  // Add-to-Home-Screen: launch full-screen like an app.
  appleWebApp: { capable: true, title: "Surroundings", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: `/pwa-icon/64?v=${ICON_VER}`, type: "image/png", sizes: "64x64" }],
    apple: [{ url: `/pwa-icon/180?v=${ICON_VER}`, sizes: "180x180" }],
  },
};

// viewport-fit=cover lets the layout run edge to edge; the shell pads itself
// with the safe-area insets. Zoom is left enabled for accessibility.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

const THEME_SCRIPT = `(function(){try{if(/^\\/(intake|thanks|share|login)(\\/|$)/.test(location.pathname))return;if(localStorage.getItem("sg-theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}})();`;

// Client-facing pages (intake forms, share links, thank-you) skip the branded
// launch splash — set before first paint so it never flashes there.
const NOSPLASH_SCRIPT = `(function(){try{if(/^\\/(intake|thanks|share)(\\/|$)/.test(location.pathname))document.documentElement.setAttribute("data-nosplash","1")}catch(e){}})();`;

// Launch router — a fresh home-screen launch opens My Surroundings. iOS caches
// the manifest's start_url when the app is first added and can resume the last
// tab, so a cold launch may land on whatever page it saved (e.g. Clients). This
// runs only once per app session (sessionStorage clears on a full relaunch) and
// only in standalone/PWA mode, so in-app navigation and browser tabs are never
// touched. Runs before paint, so there is no flash of the wrong page.
const LAUNCH_ROUTER = `(function(){try{var s=(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)||window.navigator.standalone===true;if(!s)return;if(sessionStorage.getItem("sg-launched"))return;sessionStorage.setItem("sg-launched","1");var p=location.pathname;if(p==="/"||/^\\/(my|login|intake|thanks|share|auth)(\\/|$)/.test(p))return;location.replace("/my")}catch(e){}})();`;

// Fade the splash out once the app is up — after a short minimum so the grow +
// fill + pulse actually plays, and no later than a hard cap. Removed only after
// hydration has settled, so React never fights it.
const SPLASH_FADE = `(function(){var el=document.getElementById("sg-splash");if(!el)return;if(document.documentElement.hasAttribute("data-nosplash"))return;var MIN=950,MAX=3200,start=Date.now(),done=false;function hide(){if(done)return;done=true;el.classList.add("is-hiding");setTimeout(function(){if(el&&el.parentNode)el.parentNode.removeChild(el)},600)}function go(){setTimeout(hide,Math.max(0,MIN-(Date.now()-start)))}if(document.readyState!=="loading")go();else document.addEventListener("DOMContentLoaded",go,{once:true});setTimeout(hide,MAX)})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable} ${manrope.variable}`} suppressHydrationWarning>
      <head>
        {/* Apply the saved dark theme before the page paints. Team pages only:
            client-facing pages (intake, share links, sign-in) stay light. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: NOSPLASH_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: LAUNCH_ROUTER }} />
      </head>
      <body>
        {/* Branded launch splash — paints on first load, fades out by SPLASH_FADE. */}
        <div id="sg-splash" aria-hidden="true" style={{ ["--sgsp-mark" as string]: `url(${SG_MARK_AMBER})` } as React.CSSProperties}>
          <span className="sgsp-glow" />
          <span className="sgsp-mark">
            <span className="sgsp-inner">
              <span className="sgsp-base" />
              <span className="sgsp-fill" />
            </span>
          </span>
        </div>
        {children}
        <Toaster />
        <script dangerouslySetInnerHTML={{ __html: SPLASH_FADE }} />
      </body>
    </html>
  );
}
