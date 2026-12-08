-- Who actually sent the proposal. The creator (created_by) builds it, but a
-- different rep may be the one who sends it to the client. We record the sender
-- so the accept/decline notifications reach them too — not only the creator.
alter table public.proposals
  add column if not exists sent_by text;
