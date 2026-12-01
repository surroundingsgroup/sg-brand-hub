// Per-client intake links.
//
// The problem: the brand intake form (/intake) creates a NEW record on submit.
// When a client already has a record (we won their deal, or they filled the
// form pre-sale and then got sold), a fresh submission makes a DUPLICATE.
//
// The fix: a per-client link /intake?t=<token> that carries a signed token for
// an existing brand. On submit the server fills THAT record's empty fields and
// the client's logos attach to it — no second record. The client still fills in
// everything themselves; only where their answers land changes.
//
// The token is an HMAC over the brand id with a server-only secret, so it can't
// be forged and the raw id isn't exposed. No database column or new env var:
// it reuses the service-role key the admin client already needs. Server-only
// (never import into a client component — the secret must not reach the browser).

import crypto from "crypto";

function secret(): string {
  return process.env.INTAKE_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
}

function mac(id: string): string {
  return crypto.createHmac("sha256", secret()).update(`intake:${id}`).digest("base64url").slice(0, 24);
}

/** Signed token for a brand's intake link. */
export function intakeTokenFor(brandId: string): string {
  return `${Buffer.from(brandId).toString("base64url")}.${mac(brandId)}`;
}

/** The brand id a token is valid for, or null if it is missing/forged. */
export function verifyIntakeToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [b64, sig] = token.split(".");
  if (!b64 || !sig) return null;
  let id: string;
  try {
    id = Buffer.from(b64, "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!id) return null;
  const expected = mac(id);
  if (sig.length !== expected.length) return null;
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
  } catch {
    return null;
  }
}

const APP_ORIGIN = process.env.NEXT_PUBLIC_APP_URL || "https://sg-brand-hub.vercel.app";

/** Relative tied-intake path (for in-app links). */
export function intakePath(brandId: string): string {
  return `/intake?t=${encodeURIComponent(intakeTokenFor(brandId))}`;
}

/** Absolute tied-intake URL (for a link the team copies and sends the client). */
export function intakeUrl(brandId: string): string {
  return `${APP_ORIGIN}${intakePath(brandId)}`;
}
