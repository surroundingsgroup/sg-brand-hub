// Where Footage Finder indexes.
//
// Dropbox (working copy) holds the current client folders; the Synology NAS
// (archive) holds the same client / year / project layout in four shares. A
// project can exist in several of these; the NAS "Client Archive 2" shares are
// kept current by a Dropbox->NAS sync, so they are preferred (shown first).
//
// Out of scope and never indexed: /Client Archive Pre 2024/ on the NAS (a
// different layout, treated as read-only and off-limits).

import type { FootageRoot } from "./types";

// Dropbox team root ("/NN x SG"); the Dropbox client roots hang off it.
const DROPBOX_TEAM_ROOT = (process.env.DROPBOX_ROOT_PATH || "/NN x SG").replace(/\/+$/, "").replace(/\/Active Clients$/i, "");

export const FOOTAGE_ROOTS: FootageRoot[] = [
  // Dropbox working copy.
  {
    source: "dropbox",
    root: "Active Clients",
    status: "active",
    basePath: `${DROPBOX_TEAM_ROOT}/Active Clients`,
    priority: 2,
    locationLabel: "Dropbox",
  },
  {
    source: "dropbox",
    root: "Inactive Clients",
    status: "inactive",
    basePath: `${DROPBOX_TEAM_ROOT}/Inactive Clients`,
    priority: 2,
    locationLabel: "Dropbox",
  },
  // NAS archive, Client Archive 2 (kept current by the sync) — preferred.
  {
    source: "nas",
    root: "Client Archive 2/Active Clients",
    status: "active",
    basePath: "/Client Archive 2/Active Clients",
    priority: 0,
    locationLabel: "NAS Archive 2",
  },
  {
    source: "nas",
    root: "Client Archive 2/Inactive Clients",
    status: "inactive",
    basePath: "/Client Archive 2/Inactive Clients",
    priority: 0,
    locationLabel: "NAS Archive 2",
  },
  // NAS archive, older main shares.
  {
    source: "nas",
    root: "Active Clients",
    status: "active",
    basePath: "/Active Clients",
    priority: 1,
    locationLabel: "NAS main",
  },
  {
    source: "nas",
    root: "Inactive Clients",
    status: "inactive",
    basePath: "/Inactive Clients",
    priority: 1,
    locationLabel: "NAS main",
  },
];
