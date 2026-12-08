-- Nudge markers for the proposal reminder cron (/api/proposals/nudges).
-- Each is stamped once the rep has been emailed, so re-runs don't re-send:
--   countersign_nudged_at — accepted-but-not-countersigned reminder sent
--   follow_up_nudged_at    — opened-but-unsigned follow-up sent
-- Read only by the cron path (lib/proposals/store.findProposalsToNudge), never
-- in the hot proposal reads (PROPOSAL_COLS), so a lagging apply can't break a
-- proposal page — only this internal schedule.
alter table public.proposals
  add column if not exists countersign_nudged_at timestamptz,
  add column if not exists follow_up_nudged_at timestamptz;
