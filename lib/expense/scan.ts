// Reads an expense receipt (photo or PDF) or a Google Maps route screenshot
// with Claude and returns the fields the expense form fills in. Server-only:
// needs ANTHROPIC_API_KEY.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { EXPENSE_TYPES } from "@/lib/monday/expense";
import type { ReceiptScan } from "@/lib/expense/policy";

const MODEL = "claude-opus-5-5";

export const SCAN_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ImageType = (typeof SCAN_IMAGE_TYPES)[number];

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "kind", "readable", "vendor", "total", "currency", "date", "category", "summary",
    "route_from", "route_to", "route_miles", "route_round_trip", "note",
  ],
  properties: {
    kind: { type: "string", enum: ["receipt", "map_route", "other"] },
    readable: { type: "boolean" },
    vendor: { type: "string" },
    total: { type: "number" },
    currency: { type: "string" },
    date: { type: "string" },
    category: { type: "string", enum: [...EXPENSE_TYPES, "Unknown"] },
    summary: { type: "string" },
    route_from: { type: "string" },
    route_to: { type: "string" },
    route_miles: { type: "number" },
    route_round_trip: { type: "boolean" },
    note: { type: "string" },
  },
} as const;

function systemPrompt(today: string): string {
  return [
    "You read uploads for a creative agency's expense reimbursement form. The upload is a receipt or invoice (photo, screenshot or PDF), or a Google Maps route screenshot for mileage. Return exactly what the document shows; never guess a number you can't read.",
    "",
    "kind: \"receipt\" for any receipt, invoice or order confirmation; \"map_route\" for a map or directions screenshot; \"other\" for anything else.",
    "readable: false if the key figures can't be read with confidence (blurry, cut off, too dark).",
    "vendor: the business name as printed, in normal capitalization. \"\" if none.",
    "total: the final amount actually paid, after tax, tip and discounts. If a tip is handwritten, include it and say so in note. If several totals appear (subtotal, total, balance due, amount paid), use the amount paid. 0 if unknown or not a receipt.",
    "currency: ISO code, \"USD\" unless the receipt clearly shows another currency.",
    `date: the transaction date as YYYY-MM-DD; "" if none. Today is ${today}; read two-digit years as 20xx and, if day and month are ambiguous, prefer the reading that is not in the future.`,
    "category: the best fit from the list. Restaurants, coffee, catering, groceries for a shoot: Food. Airlines: Flight. Uber, Lyft, taxis: Uber/Lyft. Hotels, Airbnb: Stay. Parking garages, meters, parking apps: Parking. Rental cars, U-Haul, rental-car fuel: Vehicle Rental. Tolls, SunPass, fuel, baggage fees, travel visas: Travel Requirements. Camera or lens rentals: Gear Rental. Software subscriptions and app purchases: App. Editing drives, cards, cables and editing hardware: Editing gear. Cameras, lights, audio and other production equipment purchases: Equipment. Map routes: Mileage. Anything else: Other. Use Unknown only for kind \"other\".",
    "summary: up to 10 words on what was bought, e.g. \"Lunch for crew, 4 sandwiches and drinks\" or \"Tampa to Sarasota shoot drive\". \"\" if nothing useful.",
    "route_from / route_to: for map_route, the start and end as shown (short place names); \"\" otherwise.",
    "route_miles: for map_route, the distance of the selected (highlighted) route in miles, converting km if needed; 0 otherwise.",
    "route_round_trip: true only if the route visibly returns to its starting point; false otherwise.",
    "note: one short sentence a reviewer should know (handwritten tip, several receipts in one photo, partially cut off, foreign currency, a refund or partial payment). \"\" if nothing.",
  ].join("\n");
}

export async function scanReceipt(bytes: Buffer, mediaType: string, today: string): Promise<ReceiptScan> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("Receipt reading isn't set up (no ANTHROPIC_API_KEY).");

  const data = bytes.toString("base64");
  const block: Anthropic.ContentBlockParam =
    mediaType === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: mediaType as ImageType, data } };

  const client = new Anthropic({ apiKey: key });
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: 1024,
    system: systemPrompt(today),
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content: [block, { type: "text", text: "Read this upload." }] }],
  });

  if (msg.stop_reason === "refusal") throw new Error("The receipt couldn't be read.");
  if (msg.stop_reason === "max_tokens") throw new Error("The receipt read was cut off.");
  const text = msg.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
  const raw = JSON.parse(text) as Partial<ReceiptScan>;

  // Normalize defensively: the schema guarantees shape, not sense.
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0);
  const str = (s: unknown, max = 200) => (typeof s === "string" ? s.trim().slice(0, max) : "");
  const date = str(raw.date, 10);
  const kind = raw.kind === "receipt" || raw.kind === "map_route" ? raw.kind : "other";
  const category = (EXPENSE_TYPES as readonly string[]).includes(String(raw.category)) ? String(raw.category) : "Unknown";
  return {
    kind,
    readable: raw.readable !== false,
    vendor: str(raw.vendor, 120),
    total: num(raw.total),
    currency: str(raw.currency, 8).toUpperCase() || "USD",
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
    category,
    summary: str(raw.summary, 120),
    route_from: str(raw.route_from, 80),
    route_to: str(raw.route_to, 80),
    route_miles: kind === "map_route" ? num(raw.route_miles) : 0,
    route_round_trip: kind === "map_route" && raw.route_round_trip === true,
    note: str(raw.note, 240),
  };
}

// The scan travels through the browser between reading and submitting, so it
// is signed against the exact file bytes it was read from. On submit the
// server re-hashes the uploaded receipt and only trusts a scan whose signature
// matches; otherwise it reads the receipt again.
function signingKey(): string {
  return process.env.EXPENSE_SCAN_SECRET || process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
}

function fileHash(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function canonical(scan: ReceiptScan): string {
  const keys = Object.keys(scan).sort() as (keyof ReceiptScan)[];
  return JSON.stringify(keys.map((k) => [k, scan[k]]));
}

export function signScan(scan: ReceiptScan, bytes: Buffer): string {
  const key = signingKey();
  if (!key) return "";
  return createHmac("sha256", key).update(fileHash(bytes)).update("|").update(canonical(scan)).digest("hex");
}

export function verifyScan(scan: ReceiptScan, bytes: Buffer, sig: string): boolean {
  if (!sig) return false;
  const expected = signScan(scan, bytes);
  if (!expected || expected.length !== sig.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}
