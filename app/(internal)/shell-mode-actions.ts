"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SHELL_COOKIE } from "@/lib/shell/mode";

const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Flip this browser between the classic top-nav and the new left-rail shell.
 * Per-browser (a cookie), so one admin trying it out doesn't change what
 * anyone else sees. Invoked from the account menu's "layout" item. Redirects
 * back to the current page so the new shell swaps in immediately.
 */
export async function toggleShellMode() {
  const current = cookies().get(SHELL_COOKIE)?.value === "rail" ? "rail" : "classic";
  const next = current === "rail" ? "classic" : "rail";
  cookies().set(SHELL_COOKIE, next, { path: "/", maxAge: ONE_YEAR, sameSite: "lax" });

  let dest = "/my";
  try {
    const u = new URL(headers().get("referer") ?? "");
    if (u.pathname) dest = u.pathname + u.search;
  } catch {
    /* no/invalid referer — fall back to /my */
  }
  redirect(dest);
}
