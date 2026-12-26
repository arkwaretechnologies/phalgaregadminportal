-- Split regdep.deposit_datetime into dateofdeposit (date) and timeofdeposit (time, hh:mm:ss).
-- Safe to re-run: columns are added only when missing, and backfill skips already-filled values.

ALTER TABLE public.regdep
  ADD COLUMN IF NOT EXISTS dateofdeposit date,
  ADD COLUMN IF NOT EXISTS timeofdeposit time;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'regdep'
      AND column_name = 'deposit_datetime'
  ) THEN
    UPDATE public.regdep
    SET
      dateofdeposit = COALESCE(dateofdeposit, deposit_datetime::date),
      timeofdeposit = COALESCE(timeofdeposit, deposit_datetime::time)
    WHERE deposit_datetime IS NOT NULL;

    ALTER TABLE public.regdep
      DROP COLUMN deposit_datetime;
  END IF;
END $$;
