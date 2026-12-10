-- A second contact for a proposal. The point of contact (client_contact_*) is the
-- primary person the proposal is addressed to; the secondary contact is an optional
-- additional recipient so a rep can email the proposal to two people at once (e.g.
-- both decision-makers on the client side) without copying the link by hand. Both
-- optional. This does not affect who signs — the signer (signer_*) still drives the
-- accept page; the secondary contact only ever receives the email.
alter table public.proposals
  add column if not exists secondary_contact_name text,
  add column if not exists secondary_contact_email text;
