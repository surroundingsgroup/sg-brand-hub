-- Footage Finder (Find footage).
--
-- A searchable index of PROJECT folders across Dropbox (the working copy) and
-- the Synology NAS (the archive). A team member types what they remember about
-- a shoot and gets the matching projects, where they live, and a link to open
-- them. This indexes to project-folder level only; it does not look inside
-- footage (that is the later archive-tagging build), but the table is shaped so
-- clip-level rows can be added next to it later.
--
-- Written and read server-side with the service-role client, so RLS is enabled
-- with no policies for the anon/authenticated keys (service role bypasses RLS).
-- The data is internal folder metadata, never shipped to the browser directly.

create extension if not exists pg_trgm;

-- One row per project folder per location. The same project can exist in
-- several places (Dropbox, NAS Client Archive 2, NAS main archive); each is its
-- own row and the search groups them back into one result.
create table if not exists public.footage_projects (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('dropbox', 'nas')),
  root text not null,                        -- e.g. 'Client Archive 2/Active Clients'
  status text not null check (status in ('active', 'inactive')),
  client text not null,                      -- second-level folder (client or person)
  year integer,                              -- third level when it is a 4-digit year, else null
  project text not null,                     -- project folder name (as on disk)
  path text not null,                        -- full path, unique per source
  created_on date,                           -- parsed from a 'Created On MM.DD.YYYY' suffix
  modified_at timestamptz,                   -- folder mtime when the source reports one
  monday_item_id text,                       -- matched All Projects item, when found
  monday_project_name text,                  -- the matched item's name (feeds search_text)
  -- lowercased client + project + monday name + creator names, punctuation
  -- stripped to spaces. The thing search ranks against.
  search_text text not null default '',
  -- same as search_text with all spaces removed, so 'sanlorenzo' matches a
  -- 'San Lorenzo' folder (mirrors lib/monday/projects.ts squashName).
  search_squash text not null default '',
  stale boolean not null default false,      -- not seen in the last 3 nights
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, path)
);

create index if not exists footage_projects_trgm
  on public.footage_projects using gin (search_text gin_trgm_ops);
create index if not exists footage_projects_squash_trgm
  on public.footage_projects using gin (search_squash gin_trgm_ops);
create index if not exists footage_projects_group_idx
  on public.footage_projects (client, year, project);
create index if not exists footage_projects_live_idx
  on public.footage_projects (stale, last_seen_at);

-- Share links we have made, for reuse and for the record. A link is reused
-- when the same requester asks for the same path again before it expires.
create table if not exists public.footage_links (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('dropbox', 'nas')),
  path text not null,
  url text not null,
  requester_email text not null,
  requester_name text,
  client_facing boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists footage_links_reuse_idx
  on public.footage_links (path, requester_email, expires_at);

-- Single-row cursor for the resumable, chunked reindex. A full NAS pass is a
-- thousand-plus folder listings, which does not fit one function run, so the
-- cron processes a batch per invocation and resumes from here.
create table if not exists public.footage_index_state (
  id boolean primary key default true check (id),  -- only ever one row
  root_index integer not null default 0,           -- which configured root we reached
  client_index integer not null default 0,         -- which client under that root
  pass_started_at timestamptz,
  last_batch_at timestamptz,
  last_full_complete_at timestamptz,
  rows_seen_this_pass integer not null default 0
);

insert into public.footage_index_state (id) values (true)
  on conflict (id) do nothing;

-- Keep updated_at honest on footage_projects.
create or replace function public.touch_footage_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists footage_projects_touch on public.footage_projects;
create trigger footage_projects_touch before update on public.footage_projects
  for each row execute function public.touch_footage_updated_at();

-- RLS: service-role only (no authenticated policies). All reads and writes go
-- through the server with the service-role client.
alter table public.footage_projects enable row level security;
alter table public.footage_links enable row level security;
alter table public.footage_index_state enable row level security;
