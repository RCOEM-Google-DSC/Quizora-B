-- Add persisted quiz difficulty to existing databases.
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
    WHERE conrelid = 'public.quizzes'::regclass
      AND conname = 'quizzes_difficulty_valid'
  ) THEN
    ALTER TABLE public.quizzes
      ADD CONSTRAINT quizzes_difficulty_valid
      CHECK (difficulty IN ('easy', 'medium', 'hard'));
  END IF;
END;
$$;
