-- Store the date and time a registration was approved.
-- Existing approved rows stay null because the original approval instant was not recorded.

ALTER TABLE public.regh
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;
