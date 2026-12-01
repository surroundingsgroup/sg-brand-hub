import { cookies } from "next/headers";

export type ShellMode = "rail" | "classic";

/**
 * Which app shell this browser gets.
 *
 *   • "rail"    — the new charcoal left icon rail + animated dashboards
 *                 (the default for everyone since 2026-11-29).
 *   • "classic" — the original sticky top-nav, now an opt-out.
 *
 * It's a per-browser cookie. Admins can flip either way from the account menu
 * ("Try the new layout" / "Back to classic layout"); anyone else gets the
 * default. To put the whole team back on classic, flip the default below.
 */
export const SHELL_COOKIE = "sg-shell";

export function shellMode(): ShellMode {
  try {
    // Shipped to the whole team 2026-11-29: rail is the default. Anyone who
    // explicitly chose "Back to classic layout" (cookie === "classic") keeps it.
    return cookies().get(SHELL_COOKIE)?.value === "classic" ? "classic" : "rail";
  } catch {
    return "rail";
  }
}
