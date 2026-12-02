// Shared types for Footage Finder.

export type FootageSource = "dropbox" | "nas";
export type FootageStatus = "active" | "inactive";

// A place we index. `priority` orders locations within a grouped result
// (lower first) so NAS Client Archive 2 shows before the older main archive.
export type FootageRoot = {
  source: FootageSource;
  root: string; // label stored on the row, e.g. "Client Archive 2/Active Clients"
  status: FootageStatus;
  basePath: string; // the absolute path to list the clients under
  priority: number;
  // A short human label for where this lives, shown on result cards.
  locationLabel: string;
};

// One indexed project folder in one location.
export type FootageProjectRow = {
  id: string;
  source: FootageSource;
  root: string;
  status: FootageStatus;
  client: string;
  year: number | null;
  project: string;
  path: string;
  created_on: string | null;
  modified_at: string | null;
  monday_item_id: string | null;
  monday_project_name: string | null;
  search_text: string;
  search_squash: string;
};

// One place a grouped project lives.
export type FootageLocation = {
  id: string;
  source: FootageSource;
  root: string;
  path: string;
  priority: number;
  locationLabel: string;
};

// A search result: one project, with every location it was found in.
export type FootageResult = {
  key: string;
  client: string;
  project: string;
  year: number | null;
  status: FootageStatus;
  createdOn: string | null;
  mondayItemId: string | null;
  mondayUrl: string | null;
  score: number;
  locations: FootageLocation[];
};
