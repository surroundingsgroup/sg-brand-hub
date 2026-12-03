-- Separate signer for a proposal. The point of contact (client_contact_*) is who
-- the proposal is addressed to; the signer is who actually accepts and signs, when
-- that is a different person. Both optional. The accept page pre-fills with the
-- signer (falling back to the contact); the recorded signature is still whatever the
-- signer types.
alter table public.proposals
  add column if not exists signer_name text,
  add column if not exists signer_email text;
