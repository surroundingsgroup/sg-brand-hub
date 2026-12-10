-- Track whether (and when) the brand intake link was emailed to the
-- client. Before this, the only way to know was "ask the AM" — which
-- is how SI Yachts got sold on 2026-12-07 and sat with no brand form
-- for days. Now the state is visible on the client profile and the
-- Needs-You bar can nudge when it hasn't been sent.

alter table public.brands
  add column if not exists intake_sent_at timestamptz,
  add column if not exists intake_sent_to text,
  add column if not exists intake_sent_by uuid references auth.users(id);
