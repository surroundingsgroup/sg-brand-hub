-- Native proposal tool — replaces Proposify. A proposal is built FROM a deal on
-- the Monday Deals board (9889817939). Monday stays the source of truth: the deal
-- id links every proposal back to its deal; the proposal pulls client / services /
-- value from the deal and never owns that data.
--
-- Three tables:
--   proposal_templates  reusable starting points (One Time, Retainer, ...)
--   proposals           a client-facing proposal tied to one deal
--   proposal_views      individual open events for the client-link tracking
--
-- Internal reads/writes are gated to the sales team in the server actions /
-- API routes (same pattern as the pipeline). The client-facing share page,
-- open tracking, and the accept/sign flow all run through the service-role
-- admin client (the share token is the auth), so no anon policies are needed.

-- ── Templates ─────────────────────────────────────────────────────────────────
create table if not exists public.proposal_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  deal_type text,                         -- maps to the deal's Deal type (nullable = any)
  brand text,                             -- Surroundings / Nautical / Hive (nullable = any)
  description text,
  content jsonb not null default '{}'::jsonb,  -- { intro, sections[], lineItems[], terms }
  is_active boolean not null default true,
  sort int not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists proposal_templates_active_idx on public.proposal_templates(is_active, sort);

drop trigger if exists proposal_templates_set_updated_at on public.proposal_templates;
create trigger proposal_templates_set_updated_at
  before update on public.proposal_templates
  for each row execute function public.set_updated_at();

-- ── Proposals ─────────────────────────────────────────────────────────────────
create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  deal_id text not null,                  -- Monday Deals item id (source of truth link)
  template_id uuid references public.proposal_templates(id) on delete set null,
  client_brand_id uuid references public.brands(id) on delete set null,  -- optional client-brand link

  title text not null,
  brand text,                             -- SG sub-brand doing the work (for theming)
  accent_color text,                      -- per-brand accent override (hex)

  client_name text,                       -- pulled from the deal (company / property)
  client_contact_name text,
  client_contact_email text,

  status text not null default 'draft',   -- draft | sent | viewed | accepted | declined
  content jsonb not null default '{}'::jsonb,  -- { intro, sections[], lineItems[], terms, notes }

  currency text not null default 'USD',
  subtotal numeric not null default 0,
  discount numeric not null default 0,
  total numeric not null default 0,
  recurring_total numeric not null default 0,  -- sum of recurring (retainer) line items

  share_token text not null unique default replace(gen_random_uuid()::text, '-', ''),

  -- Content frozen at send: a hash of the sections + line items + discount. The
  -- editor locks once sent; acceptance recomputes this and refuses if it drifted.
  content_hash text,

  sent_at timestamptz,
  first_viewed_at timestamptz,
  last_viewed_at timestamptz,
  view_count int not null default 0,

  accepted_at timestamptz,
  accepted_by_name text,
  accepted_by_email text,
  signature_name text,                    -- typed e-signature
  signature_ip text,
  declined_at timestamptz,
  decline_reason text,

  -- Agency countersignature: the SG side signs after the client accepts, so a
  -- fully-executed proposal carries both signatures.
  countersigned_at timestamptz,
  countersigned_by_name text,
  countersign_signature text,

  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint proposals_status_chk
    check (status in ('draft', 'sent', 'viewed', 'accepted', 'declined'))
);

create index if not exists proposals_deal_idx on public.proposals(deal_id);
create index if not exists proposals_status_idx on public.proposals(status);
create index if not exists proposals_updated_idx on public.proposals(updated_at desc);
create unique index if not exists proposals_share_token_idx on public.proposals(share_token);

drop trigger if exists proposals_set_updated_at on public.proposals;
create trigger proposals_set_updated_at
  before update on public.proposals
  for each row execute function public.set_updated_at();

-- ── Open tracking ─────────────────────────────────────────────────────────────
create table if not exists public.proposal_views (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  user_agent text,
  referrer text
);

create index if not exists proposal_views_proposal_idx on public.proposal_views(proposal_id, viewed_at desc);

-- Per-section engagement: append-only dwell samples flushed from the client
-- page (how long the client spent on each section). Aggregated on read.
create table if not exists public.proposal_section_views (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  section_id text not null,
  section_title text,
  seconds numeric not null default 0,
  viewed_at timestamptz not null default now()
);

create index if not exists proposal_section_views_proposal_idx on public.proposal_section_views(proposal_id);

-- ── RLS ───────────────────────────────────────────────────────────────────────
-- Internal tool: any signed-in SG user (sales gate enforced in the app layer).
-- Public share / tracking / accept run through the admin client, which bypasses RLS.
alter table public.proposal_templates enable row level security;
alter table public.proposals enable row level security;
alter table public.proposal_views enable row level security;
alter table public.proposal_section_views enable row level security;

drop policy if exists "proposal_templates_rw" on public.proposal_templates;
create policy "proposal_templates_rw"
  on public.proposal_templates for all
  to authenticated using (true) with check (true);

drop policy if exists "proposals_rw" on public.proposals;
create policy "proposals_rw"
  on public.proposals for all
  to authenticated using (true) with check (true);

drop policy if exists "proposal_views_ro" on public.proposal_views;
create policy "proposal_views_ro"
  on public.proposal_views for select
  to authenticated using (true);

drop policy if exists "proposal_section_views_ro" on public.proposal_section_views;
create policy "proposal_section_views_ro"
  on public.proposal_section_views for select
  to authenticated using (true);

-- ── Seed templates ────────────────────────────────────────────────────────────
-- The real SG template set (SOP AM-CONTRACT): General Proposal, One-Time
-- Package, Change Order. A proposal is created in the brand variant of the deal.
-- {{client}} and {{brand}} are filled in at creation. Reps edit scope, services,
-- and line items; the terms summary is protected. Section bodies are scaffolding
-- the AI draft rewrites against the deal's services. Line items are left empty so
-- the deal's value (the source of truth) seeds the first one.
insert into public.proposal_templates (name, deal_type, description, sort, content)
select * from (values
  (
    'General Proposal',
    'Retainer',
    'Ongoing monthly engagement (retainer). Built in the Surroundings or Nautical variant.',
    1,
    jsonb_build_object(
      'intro', 'Thank you for the opportunity to partner with {{client}}. The following outlines our recommended engagement, the scope of services, and the monthly investment for our work together.',
      'sections', jsonb_build_array(
        jsonb_build_object('id', 'overview',   'title', 'Brand Overview',         'body', 'A short summary of your goals and how our partnership helps you reach them.'),
        jsonb_build_object('id', 'scope',      'title', 'Scope of Services',      'body', 'The services and deliverables included in your monthly engagement.'),
        jsonb_build_object('id', 'cadence',    'title', 'Cadence and Reporting',  'body', 'How we work together month to month, from planning through delivery, and how we report on results.'),
        jsonb_build_object('id', 'investment', 'title', 'Monthly Investment',     'body', 'The recurring monthly investment for the services outlined above.')
      ),
      'lineItems', jsonb_build_array(),
      'terms', 'This agreement runs month to month. Either party may cancel with 30 days written notice. The first month is due on acceptance, and billing recurs on the same date each month. Signed acceptance below authorizes {{brand}} to begin work. Full terms, including the Statement of Work and termination policy, are provided with the executed agreement and are not modified by this summary.'
    )::jsonb
  ),
  (
    'One-Time Package',
    'One Time',
    'Fixed-scope project with a one-time investment. Built in the Surroundings or Nautical variant.',
    2,
    jsonb_build_object(
      'intro', 'Thank you for the opportunity to work with {{client}}. The following outlines the project, the scope of services, and the investment.',
      'sections', jsonb_build_array(
        jsonb_build_object('id', 'overview',   'title', 'Brand Overview',    'body', 'A short summary of your goals and what this project delivers.'),
        jsonb_build_object('id', 'scope',      'title', 'Scope of Services', 'body', 'The specific deliverables included in this project.'),
        jsonb_build_object('id', 'timeline',   'title', 'Timeline',          'body', 'Key milestones and the expected delivery schedule.'),
        jsonb_build_object('id', 'investment', 'title', 'Investment',        'body', 'A breakdown of the investment for the work outlined above.')
      ),
      'lineItems', jsonb_build_array(),
      'terms', 'This proposal is valid for 30 days. A 50% deposit is due on acceptance, with the balance due on delivery. Signed acceptance below authorizes {{brand}} to begin work. Full terms, including the Statement of Work, are provided with the executed agreement and are not modified by this summary.'
    )::jsonb
  ),
  (
    'Change Order',
    null::text,
    'Add to or adjust the scope of a current engagement.',
    3,
    jsonb_build_object(
      'intro', 'This change order adjusts the scope of our current engagement with {{client}}. The following outlines the change and its investment.',
      'sections', jsonb_build_array(
        jsonb_build_object('id', 'summary',    'title', 'Summary of Change', 'body', 'What is changing and why.'),
        jsonb_build_object('id', 'scope',      'title', 'Updated Scope',     'body', 'The deliverables added or adjusted by this change.'),
        jsonb_build_object('id', 'investment', 'title', 'Investment',        'body', 'The investment for this change.')
      ),
      'lineItems', jsonb_build_array(),
      'terms', 'This change order amends the existing agreement between {{client}} and {{brand}}. All other terms of the current agreement remain in effect. Signed acceptance below authorizes the change.'
    )::jsonb
  )
) as v(name, deal_type, description, sort, content)
where not exists (select 1 from public.proposal_templates);
