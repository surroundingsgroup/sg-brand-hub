import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  // All of a session's cookies are written together. The session is split
  // over two cookies; writing them one at a time (a new response per cookie)
  // kept only the last one, so a renewed session never fully reached the
  // browser and was renewed again, with a trip to the auth server, on every
  // request.
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // Verify the session token locally (its signature against the project's
  // public key) instead of a round trip to the auth server on every request.
  // Refreshes an expired session the same way getUser did.
  let user: { id: string; email: string | undefined } | null = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    const c = data?.claims as { sub?: string; email?: string } | undefined;
    if (!error && c?.sub) user = { id: c.sub, email: c.email };
  } catch {
    user = null;
  }
  if (!user) {
    const { data } = await supabase.auth.getUser();
    user = data.user ? { id: data.user.id, email: data.user.email } : null;
  }

  return { response, user };
}
