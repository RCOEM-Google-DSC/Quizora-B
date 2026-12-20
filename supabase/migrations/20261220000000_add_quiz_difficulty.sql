ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS difficulty text;

UPDATE public.quizzes
SET difficulty = CASE
  WHEN duration_seconds <= 300 THEN 'easy'
  WHEN duration_seconds >= 600 THEN 'hard'
  ELSE 'medium'
END
WHERE difficulty IS NULL;

ALTER TABLE public.quizzes
  ALTER COLUMN difficulty SET DEFAULT 'medium',
  ALTER COLUMN difficulty SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'quizzes_difficulty_check'
      AND conrelid = 'public.quizzes'::regclass
  ) THEN
    ALTER TABLE public.quizzes
      ADD CONSTRAINT quizzes_difficulty_check
      CHECK (difficulty IN ('easy', 'medium', 'hard'));
  END IF;
END;
$$;

GRANT INSERT (difficulty), UPDATE (difficulty)
  ON TABLE public.quizzes TO authenticated;
