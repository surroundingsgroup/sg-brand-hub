-- Creator footage uploads (Phase 1 of the Creator tool).
--
-- When a creator drops a card into the hub, the browser uploads the footage
-- straight to Dropbox and keeps a manifest here so a closed tab or dropped
-- connection can resume and skip finished files. The per-file rows are also
-- the seed for the later archive-tagging index, so we keep the metadata we
-- read off the card (camera, fps, gamma) even though Phase 1 does not sort on
-- a camera flag (the A7 III / A7S III / FX3 bodies do not write one).
--
-- No roles system. Each creator sees and writes their own rows; Billy and
-- Justin (leadership) can read all, matching how the rest of the hub grants
-- company-wide visibility (lib/access.ts SEES_EVERYTHING, hardcoded emails).

-- One row per drop. status: 'in_progress' while uploading, 'done' on finish,
-- 'error' if it was abandoned. Keyed to the monday All Projects item.
create table if not exists public.creator_uploads (
  id uuid primary key default gen_random_uuid(),
  monday_project_id text not null,
  client_name text,
  project_name text,
  dropbox_path text,                      -- the project folder the footage landed in
  dropbox_url text,                        -- shareable link to that folder
  creator_email text not null,
  creator_initials text,
  status text not null default 'in_progress'
    check (status in ('in_progress', 'done', 'error')),
  file_count integer not null default 0,
  total_bytes bigint not null default 0,
  skipped jsonb not null default '[]'::jsonb,   -- [{ relativePath, reason, bytes }]
  notes text,
  -- Guards the single monday update: set true once it has been posted so a
  -- resumed tab never double-posts.
  monday_update_posted boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists creator_uploads_project_idx
  on public.creator_uploads (monday_project_id, started_at desc);
create index if not exists creator_uploads_creator_idx
  on public.creator_uploads (creator_email, started_at desc);

-- One row per source file in a drop. Carries the resume state (the Dropbox
-- upload session) and the metadata read off the card. A file is 'pending'
-- until bytes start, 'uploading' mid-session, 'done' once finished and the
-- content hash is verified, 'skipped' for NG / photo-skip / thumbnails.
create table if not exists public.creator_upload_files (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references public.creator_uploads(id) on delete cascade,
  source_relative_path text not null,
  dest_path text,                          -- null when skipped
  bytes bigint not null default 0,
  content_hash text,                       -- Dropbox content_hash, verified after finish
  category text,                           -- On-Camera | B-Roll Selects | Unflagged | Drone | Audio | Photos | Photo Selects | Sidecar | NG | Skipped
  flag text,                               -- on-camera | b-roll | select | ng | skip | null
  camera text,
  fps text,
  gamma text,
  hdr_group text,                          -- bracket-set id so HDR frames stay adjacent in the manifest
  status text not null default 'pending'
    check (status in ('pending', 'uploading', 'done', 'skipped', 'error')),
  dropbox_session jsonb,                   -- { session_id, offset } for resume
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists creator_upload_files_unique
  on public.creator_upload_files (upload_id, source_relative_path);
create index if not exists creator_upload_files_upload_idx
  on public.creator_upload_files (upload_id, status);

-- Keep updated_at honest.
create or replace function public.touch_creator_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists creator_uploads_touch on public.creator_uploads;
create trigger creator_uploads_touch before update on public.creator_uploads
  for each row execute function public.touch_creator_updated_at();

drop trigger if exists creator_upload_files_touch on public.creator_upload_files;
create trigger creator_upload_files_touch before update on public.creator_upload_files
  for each row execute function public.touch_creator_updated_at();

-- Row level security -------------------------------------------------------

alter table public.creator_uploads enable row level security;
alter table public.creator_upload_files enable row level security;

-- Who the signed-in user is, by email on the JWT, lowercased.
-- Leadership (Billy, Justin) can read everything, matching lib/access.ts.
-- These two emails are already hardcoded as leadership elsewhere in the app
-- (app/(internal)/my/page.tsx), so no roles table is introduced here.

drop policy if exists "creator_uploads_select" on public.creator_uploads;
create policy "creator_uploads_select"
  on public.creator_uploads for select
  to authenticated
  using (
    lower(creator_email) = lower(auth.jwt() ->> 'email')
    or lower(auth.jwt() ->> 'email') in ('billy@surroundingsgroup.com', 'justin@surroundingsgroup.com')
  );

drop policy if exists "creator_uploads_insert" on public.creator_uploads;
create policy "creator_uploads_insert"
  on public.creator_uploads for insert
  to authenticated
  with check (lower(creator_email) = lower(auth.jwt() ->> 'email'));

drop policy if exists "creator_uploads_update" on public.creator_uploads;
create policy "creator_uploads_update"
  on public.creator_uploads for update
  to authenticated
  using (lower(creator_email) = lower(auth.jwt() ->> 'email'))
  with check (lower(creator_email) = lower(auth.jwt() ->> 'email'));

-- Per-file rows inherit their owner from the parent upload.
drop policy if exists "creator_upload_files_select" on public.creator_upload_files;
create policy "creator_upload_files_select"
  on public.creator_upload_files for select
  to authenticated
  using (
    exists (
      select 1 from public.creator_uploads u
      where u.id = upload_id
        and (
          lower(u.creator_email) = lower(auth.jwt() ->> 'email')
          or lower(auth.jwt() ->> 'email') in ('billy@surroundingsgroup.com', 'justin@surroundingsgroup.com')
        )
    )
  );

drop policy if exists "creator_upload_files_insert" on public.creator_upload_files;
create policy "creator_upload_files_insert"
  on public.creator_upload_files for insert
  to authenticated
  with check (
    exists (
      select 1 from public.creator_uploads u
      where u.id = upload_id
        and lower(u.creator_email) = lower(auth.jwt() ->> 'email')
    )
  );

drop policy if exists "creator_upload_files_update" on public.creator_upload_files;
create policy "creator_upload_files_update"
  on public.creator_upload_files for update
  to authenticated
  using (
    exists (
      select 1 from public.creator_uploads u
      where u.id = upload_id
        and lower(u.creator_email) = lower(auth.jwt() ->> 'email')
    )
  )
  with check (
    exists (
      select 1 from public.creator_uploads u
      where u.id = upload_id
        and lower(u.creator_email) = lower(auth.jwt() ->> 'email')
    )
  );
