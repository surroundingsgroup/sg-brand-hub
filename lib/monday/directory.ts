// The team directory: enabled Monday users you can tag in a comment from the
// Hub. Cached ten minutes — the roster barely moves and a type-ahead shouldn't
// hit Monday on every keystroke.

import { unstable_cache } from "next/cache";

const API = "https://api.monday.com/v2";

export type DirectoryUser = { id: string; name: string };

async function readDirectory(): Promise<DirectoryUser[]> {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) return [];
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token, "API-Version": "2024-10" },
      body: JSON.stringify({ query: `query { users(limit: 500, kind: non_guests) { id name enabled } }` }),
      next: { revalidate: 600 },
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: { users?: { id: string; name: string; enabled: boolean }[] } };
    return (body.data?.users ?? [])
      .filter((u) => u.enabled && u.name?.trim())
      .map((u) => ({ id: String(u.id), name: u.name.trim() }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export const fetchTaggableUsers = unstable_cache(() => readDirectory(), ["monday-taggable-users"], { revalidate: 600 });
