git add .\src\app\api\attempts\route.ts '.\src\app\api\attempts\[id]\answers\route.ts' '.\src\app\api\attempts\[id]\submit\route.ts' .\src\services\attempts.service.ts .\supabase\README.md .\supabase\policies.sql .\supabase\migrations\20261222020000_player_api_rate_limits.sql .\tests\backend-integration.test.ts
if ($LASTEXITCODE -ne 0) { throw "git add failed" }

git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw "Staged diff check failed" }

git commit -m "fix: rate limit player attempt actions"
if ($LASTEXITCODE -ne 0) { throw "Commit failed" }

git push upstream HEAD:refs/heads/fix/supabase-attempt-integrity
if ($LASTEXITCODE -ne 0) { throw "Push failed" }

gh pr create --repo RCOEM-Google-DSC/Quizora-B --base main --head fix/supabase-attempt-integrity --title "fix: rate limit player attempt actions" --body @'
## Changes
- [x] Limit attempt starts to 5 per user per 10 minutes
- [x] Limit answer writes to 60 per minute and submissions to 10 per minute
- [x] Enforce limits in the database and return HTTP 429 responses
- [x] Document that Supabase Auth sign-in limits are managed separately

## Validation
- [x] Tests: 50 passed; 3 optional live-Supabase tests skipped
- [x] Lint and TypeScript checks passed
- [x] Migration and limits verified on Quizora-B-test
'@CREATE TABLE IF NOT EXISTS public.quiz_api_rate_limits (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  action text NOT NULL CHECK (
    action IN ('attempt_start', 'answer_save', 'attempt_submit')
  ),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (user_id, action)
);

ALTER TABLE public.quiz_api_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.quiz_api_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_quiz_api_rate_limit(target_action text)
RETURNS TABLE (is_allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_limit integer;
  v_window_seconds integer;
  v_now timestamptz;
  v_window_started_at timestamptz;
  v_request_count integer;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  CASE target_action
    WHEN 'attempt_start' THEN
      v_limit := 5;
      v_window_seconds := 600;
    WHEN 'answer_save' THEN
      v_limit := 60;
      v_window_seconds := 60;
    WHEN 'attempt_submit' THEN
      v_limit := 10;
      v_window_seconds := 60;
    ELSE
      RAISE EXCEPTION 'Invalid rate limit action' USING ERRCODE = '22023';
  END CASE;

  v_now := clock_timestamp();

  INSERT INTO public.quiz_api_rate_limits AS current_limit (
    user_id,
    action,
    window_started_at,
    request_count
  )
  VALUES (v_user_id, target_action, v_now, 1)
  ON CONFLICT (user_id, action) DO UPDATE
  SET window_started_at = CASE
        WHEN current_limit.window_started_at
          + make_interval(secs => v_window_seconds) <= v_now
          THEN v_now
        ELSE current_limit.window_started_at
      END,
      request_count = CASE
        WHEN current_limit.window_started_at
          + make_interval(secs => v_window_seconds) <= v_now
          THEN 1
        ELSE LEAST(current_limit.request_count + 1, v_limit + 1)
      END
  RETURNING current_limit.window_started_at, current_limit.request_count
  INTO v_window_started_at, v_request_count;

  is_allowed := v_request_count <= v_limit;
  retry_after_seconds := CASE
    WHEN is_allowed THEN 0
    ELSE GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM (
        v_window_started_at + make_interval(secs => v_window_seconds) - v_now
      )))::integer
    )
  END;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_quiz_api_rate_limit(text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_quiz_api_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_allowed boolean;
  v_retry_after_seconds integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'answers' AND TG_OP = 'INSERT' THEN
    IF EXISTS (
      SELECT 1
      FROM public.answers AS existing_answer
      WHERE existing_answer.attempt_id = NEW.attempt_id
        AND existing_answer.question_id = NEW.question_id
    ) THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT rate_limit.is_allowed, rate_limit.retry_after_seconds
  INTO v_allowed, v_retry_after_seconds
  FROM public.consume_quiz_api_rate_limit(TG_ARGV[0]) AS rate_limit;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Rate limit exceeded. Retry after % seconds.',
      v_retry_after_seconds
      USING ERRCODE = 'P0003';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_quiz_api_rate_limit()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS quiz_attempt_start_rate_limit ON public.attempts;
CREATE TRIGGER quiz_attempt_start_rate_limit
  BEFORE INSERT ON public.attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_quiz_api_rate_limit('attempt_start');

DROP TRIGGER IF EXISTS quiz_answer_save_rate_limit ON public.answers;
CREATE TRIGGER quiz_answer_save_rate_limit
  BEFORE INSERT OR UPDATE ON public.answers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_quiz_api_rate_limit('answer_save');

DROP TRIGGER IF EXISTS quiz_attempt_submit_rate_limit ON public.attempts;
CREATE TRIGGER quiz_attempt_submit_rate_limit
  BEFORE UPDATE OF status ON public.attempts
  FOR EACH ROW
  WHEN (OLD.status = 'in_progress' AND NEW.status = 'submitted')
  EXECUTE FUNCTION public.enforce_quiz_api_rate_limit('attempt_submit');
