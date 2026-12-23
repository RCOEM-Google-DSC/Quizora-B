CREATE OR REPLACE FUNCTION public.is_quiz_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role IN ('super_admin', 'quiz_admin', 'quiz_host')
  );
$$;

REVOKE ALL ON FUNCTION public.is_quiz_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_quiz_admin() TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.quiz_api_rate_limits (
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

CREATE OR REPLACE FUNCTION public.get_published_quiz_question_counts()
RETURNS TABLE (quiz_id uuid, question_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT quiz.id, count(question.id)
  FROM public.quizzes AS quiz
  LEFT JOIN public.questions AS question ON question.quiz_id = quiz.id
  WHERE quiz.is_published
  GROUP BY quiz.id;
$$;

REVOKE ALL ON FUNCTION public.get_published_quiz_question_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_published_quiz_question_counts()
  TO anon, authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_read_authenticated ON public.profiles;
CREATE POLICY profiles_read_authenticated
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS quizzes_read_available ON public.quizzes;
CREATE POLICY quizzes_read_available
  ON public.quizzes
  FOR SELECT
  TO anon, authenticated
  USING (
    is_published
    OR created_by = (SELECT auth.uid())
    OR (SELECT public.is_quiz_admin())
  );

DROP POLICY IF EXISTS quizzes_insert_admin ON public.quizzes;
CREATE POLICY quizzes_insert_admin
  ON public.quizzes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.is_quiz_admin())
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS quizzes_update_before_live ON public.quizzes;
CREATE POLICY quizzes_update_before_live
  ON public.quizzes
  FOR UPDATE
  TO authenticated
  USING (
    (created_by = (SELECT auth.uid()) OR (SELECT public.is_quiz_admin()))
    AND NOT (is_published AND statement_timestamp() >= starts_at)
  )
  WITH CHECK (
    (created_by = (SELECT auth.uid()) OR (SELECT public.is_quiz_admin()))
    AND NOT (is_published AND statement_timestamp() >= starts_at)
  );

DROP POLICY IF EXISTS quizzes_delete_before_live ON public.quizzes;
CREATE POLICY quizzes_delete_before_live
  ON public.quizzes
  FOR DELETE
  TO authenticated
  USING (
    (created_by = (SELECT auth.uid()) OR (SELECT public.is_quiz_admin()))
    AND NOT (is_published AND statement_timestamp() >= starts_at)
  );

DROP POLICY IF EXISTS questions_read_available_quizzes ON public.questions;
CREATE POLICY questions_read_available_quizzes
  ON public.questions
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.quizzes AS quiz
      WHERE quiz.id = questions.quiz_id
        AND (
          (
            quiz.is_published
            AND statement_timestamp() >= quiz.starts_at
            AND statement_timestamp() < quiz.ends_at
          )
          OR quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
    )
  );

DROP POLICY IF EXISTS questions_insert_before_live ON public.questions;
CREATE POLICY questions_insert_before_live
  ON public.questions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.quizzes AS quiz
      WHERE quiz.id = questions.quiz_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  );

DROP POLICY IF EXISTS questions_update_before_live ON public.questions;
CREATE POLICY questions_update_before_live
  ON public.questions
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.quizzes AS quiz
      WHERE quiz.id = questions.quiz_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.quizzes AS quiz
      WHERE quiz.id = questions.quiz_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  );

DROP POLICY IF EXISTS questions_delete_before_live ON public.questions;
CREATE POLICY questions_delete_before_live
  ON public.questions
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.quizzes AS quiz
      WHERE quiz.id = questions.quiz_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  );

DROP POLICY IF EXISTS question_options_read_available_quizzes
  ON public.question_options;
CREATE POLICY question_options_read_available_quizzes
  ON public.question_options
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.questions AS question
      JOIN public.quizzes AS quiz ON quiz.id = question.quiz_id
      WHERE question.id = question_options.question_id
        AND (
          (
            quiz.is_published
            AND statement_timestamp() >= quiz.starts_at
            AND statement_timestamp() < quiz.ends_at
          )
          OR quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
    )
  );

DROP POLICY IF EXISTS question_options_insert_before_live
  ON public.question_options;
CREATE POLICY question_options_insert_before_live
  ON public.question_options
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.questions AS question
      JOIN public.quizzes AS quiz ON quiz.id = question.quiz_id
      WHERE question.id = question_options.question_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  );

DROP POLICY IF EXISTS question_options_update_before_live
  ON public.question_options;
CREATE POLICY question_options_update_before_live
  ON public.question_options
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.questions AS question
      JOIN public.quizzes AS quiz ON quiz.id = question.quiz_id
      WHERE question.id = question_options.question_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.questions AS question
      JOIN public.quizzes AS quiz ON quiz.id = question.quiz_id
      WHERE question.id = question_options.question_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  );

DROP POLICY IF EXISTS question_options_delete_before_live
  ON public.question_options;
CREATE POLICY question_options_delete_before_live
  ON public.question_options
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.questions AS question
      JOIN public.quizzes AS quiz ON quiz.id = question.quiz_id
      WHERE question.id = question_options.question_id
        AND (
          quiz.created_by = (SELECT auth.uid())
          OR (SELECT public.is_quiz_admin())
        )
        AND NOT (quiz.is_published AND statement_timestamp() >= quiz.starts_at)
    )
  );

DROP POLICY IF EXISTS attempts_read_own ON public.attempts;
CREATE POLICY attempts_read_own
  ON public.attempts
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS attempts_insert_own ON public.attempts;
CREATE POLICY attempts_insert_own
  ON public.attempts
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS answers_read_own ON public.answers;
CREATE POLICY answers_read_own
  ON public.answers
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attempts AS attempt
      WHERE attempt.id = answers.attempt_id
        AND attempt.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS answers_insert_during_own_attempt
  ON public.answers;
CREATE POLICY answers_insert_during_own_attempt
  ON public.answers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.attempts AS attempt
      JOIN public.questions AS question
        ON question.id = answers.question_id
       AND question.quiz_id = attempt.quiz_id
      JOIN public.quizzes AS quiz ON quiz.id = attempt.quiz_id
      WHERE attempt.id = answers.attempt_id
        AND attempt.user_id = (SELECT auth.uid())
        AND attempt.status = 'in_progress'
        AND statement_timestamp()
          < attempt.started_at + quiz.duration_seconds * interval '1 second'
    )
    AND (
      option_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.question_options AS answer_option
        WHERE answer_option.id = answers.option_id
          AND answer_option.question_id = answers.question_id
      )
    )
  );

DROP POLICY IF EXISTS answers_update_during_own_attempt
  ON public.answers;
CREATE POLICY answers_update_during_own_attempt
  ON public.answers
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attempts AS attempt
      WHERE attempt.id = answers.attempt_id
        AND attempt.user_id = (SELECT auth.uid())
        AND attempt.status = 'in_progress'
        AND EXISTS (
          SELECT 1
          FROM public.quizzes AS quiz
          WHERE quiz.id = attempt.quiz_id
            AND statement_timestamp()
              < attempt.started_at
                + quiz.duration_seconds * interval '1 second'
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.attempts AS attempt
      JOIN public.questions AS question
        ON question.id = answers.question_id
       AND question.quiz_id = attempt.quiz_id
      JOIN public.quizzes AS quiz ON quiz.id = attempt.quiz_id
      WHERE attempt.id = answers.attempt_id
        AND attempt.user_id = (SELECT auth.uid())
        AND attempt.status = 'in_progress'
        AND statement_timestamp()
          < attempt.started_at + quiz.duration_seconds * interval '1 second'
    )
    AND (
      option_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.question_options AS answer_option
        WHERE answer_option.id = answers.option_id
          AND answer_option.question_id = answers.question_id
      )
    )
  );

DROP POLICY IF EXISTS scores_read_authenticated ON public.scores;
CREATE POLICY scores_read_authenticated
  ON public.scores
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON TABLE
  public.profiles,
  public.quizzes,
  public.questions,
  public.question_options,
  public.attempts,
  public.answers,
  public.scores
FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (id, role, created_at)
  ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE SELECT (explanation)
  ON TABLE public.questions FROM PUBLIC, anon, authenticated;
REVOKE SELECT (is_correct)
  ON TABLE public.question_options FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (username, full_name, avatar_url)
  ON TABLE public.profiles TO authenticated;

GRANT SELECT ON TABLE public.quizzes TO anon, authenticated;
GRANT INSERT (
  title, description, category, instructions,
  marks_per_question, seconds_per_question, duration_seconds, difficulty,
  starts_at, ends_at, is_published, is_featured, created_by
)
  ON TABLE public.quizzes TO authenticated;
GRANT UPDATE (
  title, description, category, instructions,
  marks_per_question, seconds_per_question, duration_seconds, difficulty,
  starts_at, ends_at, is_published, is_featured
)
  ON TABLE public.quizzes TO authenticated;
GRANT DELETE ON TABLE public.quizzes TO authenticated;

GRANT SELECT (id, quiz_id, text, position)
  ON TABLE public.questions TO anon, authenticated;
GRANT DELETE ON TABLE public.questions TO authenticated;
GRANT INSERT (quiz_id, text, position, explanation)
  ON TABLE public.questions TO authenticated;
GRANT UPDATE (quiz_id, text, position, explanation)
  ON TABLE public.questions TO authenticated;

GRANT SELECT (id, question_id, text, position)
  ON TABLE public.question_options TO anon, authenticated;
GRANT INSERT (question_id, text, is_correct, position)
  ON TABLE public.question_options TO authenticated;
GRANT UPDATE (question_id, text, is_correct, position)
  ON TABLE public.question_options TO authenticated;
GRANT DELETE ON TABLE public.question_options TO authenticated;

GRANT SELECT ON TABLE public.attempts TO authenticated;
GRANT INSERT (quiz_id, user_id) ON TABLE public.attempts TO authenticated;

GRANT SELECT ON TABLE public.answers TO authenticated;
GRANT INSERT (attempt_id, question_id, option_id)
  ON TABLE public.answers TO authenticated;
GRANT UPDATE (option_id) ON TABLE public.answers TO authenticated;

GRANT SELECT ON TABLE public.scores TO authenticated;

GRANT ALL ON TABLE
  public.profiles,
  public.quizzes,
  public.questions,
  public.question_options,
  public.attempts,
  public.answers,
  public.scores
TO service_role;

CREATE OR REPLACE FUNCTION public.get_submitted_quiz_review(
  target_attempt_id uuid
)
RETURNS TABLE (
  question_id uuid,
  explanation text,
  option_id uuid,
  option_text text,
  is_correct boolean,
  option_position integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    question.id,
    question.explanation,
    answer_option.id,
    answer_option.text,
    answer_option.is_correct,
    answer_option.position
  FROM public.attempts AS attempt
  JOIN public.questions AS question
    ON question.quiz_id = attempt.quiz_id
  JOIN public.question_options AS answer_option
    ON answer_option.question_id = question.id
  WHERE attempt.id = target_attempt_id
    AND attempt.user_id = auth.uid()
    AND attempt.status = 'submitted'
  ORDER BY question.position, answer_option.position;
$$;

REVOKE ALL ON FUNCTION public.get_submitted_quiz_review(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_submitted_quiz_review(uuid)
  TO authenticated;

-- Function: submit_quiz_attempt
-- Provides atomic, server-authoritative quiz submission and score calculation.
CREATE OR REPLACE FUNCTION public.submit_quiz_attempt(
  target_attempt_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_attempt record;
  v_quiz record;
  v_total_questions integer;
  v_answered_count integer;
  v_correct_count integer;
  v_calculated_score integer;
  v_total_points integer;
  v_time_taken integer;
  v_submitted_at timestamptz;
  v_percentage numeric;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Serialize submissions and answer writes for this attempt.
  SELECT * INTO v_attempt
  FROM public.attempts
  WHERE id = target_attempt_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found or access denied' USING ERRCODE = 'no_data_found';
  END IF;

  -- 2. Idempotency: if already submitted, return existing submission
  IF v_attempt.status = 'submitted' THEN
    SELECT count(*)::int INTO v_total_questions
    FROM public.questions
    WHERE quiz_id = v_attempt.quiz_id;

    SELECT count(*)::int INTO v_answered_count
    FROM public.answers
    WHERE attempt_id = target_attempt_id AND option_id IS NOT NULL;

    SELECT count(*)::int INTO v_correct_count
    FROM public.answers
    WHERE attempt_id = target_attempt_id AND is_correct = true;

    v_percentage := CASE
      WHEN v_attempt.total_points > 0 THEN ROUND((v_attempt.score::numeric / v_attempt.total_points::numeric) * 100, 2)
      ELSE 0
    END;

    RETURN jsonb_build_object(
      'attempt_id', v_attempt.id,
      'quiz_id', v_attempt.quiz_id,
      'user_id', v_attempt.user_id,
      'status', 'submitted',
      'score', v_attempt.score,
      'total_points', v_attempt.total_points,
      'time_taken_seconds', v_attempt.time_taken_seconds,
      'submitted_at', v_attempt.submitted_at,
      'total_questions', v_total_questions,
      'answered_count', v_answered_count,
      'correct_count', v_correct_count,
      'percentage', v_percentage,
      'is_duplicate', true
    );
  END IF;

  -- 3. Fetch quiz metadata
  SELECT * INTO v_quiz
  FROM public.quizzes
  WHERE id = v_attempt.quiz_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz not found' USING ERRCODE = 'no_data_found';
  END IF;

  v_submitted_at := statement_timestamp();

  -- Calculate elapsed time capped at quiz duration
  v_time_taken := GREATEST(1, EXTRACT(EPOCH FROM (v_submitted_at - v_attempt.started_at))::int);
  IF v_time_taken > v_quiz.duration_seconds THEN
    v_time_taken := v_quiz.duration_seconds;
  END IF;

  -- 4. Calculate total questions and maximum points
  SELECT count(*)::int INTO v_total_questions
  FROM public.questions
  WHERE quiz_id = v_attempt.quiz_id;

  v_total_points := v_total_questions * v_quiz.marks_per_question;

  -- 5. Mark each answer's correctness based on question_options.is_correct
  UPDATE public.answers a
  SET is_correct = COALESCE(qo.is_correct, false)
  FROM public.question_options qo
  WHERE a.attempt_id = target_attempt_id
    AND a.option_id = qo.id;

  -- 6. Count answered and correct answers
  SELECT count(*)::int INTO v_answered_count
  FROM public.answers
  WHERE attempt_id = target_attempt_id AND option_id IS NOT NULL;

  SELECT count(*)::int INTO v_correct_count
  FROM public.answers
  WHERE attempt_id = target_attempt_id AND is_correct = true;

  v_calculated_score := v_correct_count * v_quiz.marks_per_question;

  -- 7. Update attempt to submitted atomically
  UPDATE public.attempts
  SET status = 'submitted',
      score = v_calculated_score,
      total_points = v_total_points,
      submitted_at = v_submitted_at,
      time_taken_seconds = v_time_taken
  WHERE id = target_attempt_id;

  -- 8. Insert or update into public.scores (for leaderboard & Realtime)
  INSERT INTO public.scores (attempt_id, quiz_id, user_id, score, total_points, time_taken_seconds, submitted_at)
  VALUES (target_attempt_id, v_attempt.quiz_id, v_user_id, v_calculated_score, v_total_points, v_time_taken, v_submitted_at)
  ON CONFLICT (attempt_id) DO UPDATE
  SET score = EXCLUDED.score,
      total_points = EXCLUDED.total_points,
      time_taken_seconds = EXCLUDED.time_taken_seconds,
      submitted_at = EXCLUDED.submitted_at;

  v_percentage := CASE
    WHEN v_total_points > 0 THEN ROUND((v_calculated_score::numeric / v_total_points::numeric) * 100, 2)
    ELSE 0
  END;

  RETURN jsonb_build_object(
    'attempt_id', target_attempt_id,
    'quiz_id', v_attempt.quiz_id,
    'user_id', v_user_id,
    'status', 'submitted',
    'score', v_calculated_score,
    'total_points', v_total_points,
    'time_taken_seconds', v_time_taken,
    'submitted_at', v_submitted_at,
    'total_questions', v_total_questions,
    'answered_count', v_answered_count,
    'correct_count', v_correct_count,
    'percentage', v_percentage,
    'is_duplicate', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_quiz_attempt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_quiz_attempt(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_quiz_attempt_answer(
  target_attempt_id uuid,
  target_question_id uuid,
  target_option_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_attempt public.attempts%ROWTYPE;
  v_duration_seconds integer;
  v_answered_at timestamptz;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT attempt.* INTO v_attempt
  FROM public.attempts AS attempt
  WHERE attempt.id = target_attempt_id
    AND attempt.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found or access denied' USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Cannot modify answers for a submitted attempt'
      USING ERRCODE = '55000';
  END IF;

  SELECT quiz.duration_seconds INTO v_duration_seconds
  FROM public.quizzes AS quiz
  WHERE quiz.id = v_attempt.quiz_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz not found' USING ERRCODE = 'P0002';
  END IF;

  IF statement_timestamp() >=
    v_attempt.started_at + v_duration_seconds * interval '1 second' THEN
    RAISE EXCEPTION 'Time limit has expired' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.questions AS question
    WHERE question.id = target_question_id
      AND question.quiz_id = v_attempt.quiz_id
  ) THEN
    RAISE EXCEPTION 'Invalid question for attempt' USING ERRCODE = '22023';
  END IF;

  IF target_option_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.question_options AS answer_option
    WHERE answer_option.id = target_option_id
      AND answer_option.question_id = target_question_id
  ) THEN
    RAISE EXCEPTION 'Invalid option for question' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.answers (attempt_id, question_id, option_id, answered_at)
  VALUES (target_attempt_id, target_question_id, target_option_id, statement_timestamp())
  ON CONFLICT (attempt_id, question_id) DO UPDATE
  SET option_id = EXCLUDED.option_id,
      answered_at = EXCLUDED.answered_at
  RETURNING answered_at INTO v_answered_at;

  RETURN jsonb_build_object(
    'question_id', target_question_id,
    'option_id', target_option_id,
    'answered_at', v_answered_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_quiz_attempt_answer(uuid, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_quiz_attempt_answer(uuid, uuid, uuid)
  TO authenticated;

-- Admin Console RPC: Safely fetch full authoring quiz details (including explanations & is_correct)
CREATE OR REPLACE FUNCTION public.get_admin_quiz_details(
  target_quiz_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_role text;
  v_quiz record;
  v_questions jsonb;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT role INTO v_role
  FROM public.profiles
  WHERE id = v_user_id;

  IF v_role IS NULL OR v_role NOT IN ('super_admin', 'quiz_admin', 'quiz_host') THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_quiz
  FROM public.quizzes
  WHERE id = target_quiz_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz not found' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'quizId', q.quiz_id,
        'text', q.text,
        'position', q.position,
        'explanation', q.explanation,
        'options', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'id', o.id,
                'questionId', o.question_id,
                'text', o.text,
                'isCorrect', o.is_correct,
                'position', o.position
              )
              ORDER BY o.position ASC
            ),
            '[]'::jsonb
          )
          FROM public.question_options o
          WHERE o.question_id = q.id
        )
      )
      ORDER BY q.position ASC
    ),
    '[]'::jsonb
  )
  INTO v_questions
  FROM public.questions q
  WHERE q.quiz_id = target_quiz_id;

  RETURN jsonb_build_object(
    'quiz', jsonb_build_object(
      'id', v_quiz.id,
      'title', v_quiz.title,
      'description', v_quiz.description,
      'category', v_quiz.category,
      'instructions', v_quiz.instructions,
      'marksPerQuestion', v_quiz.marks_per_question,
      'secondsPerQuestion', v_quiz.seconds_per_question,
      'durationSeconds', v_quiz.duration_seconds,
      'startsAt', v_quiz.starts_at,
      'endsAt', v_quiz.ends_at,
      'isPublished', v_quiz.is_published,
      'isFeatured', v_quiz.is_featured,
      'createdBy', v_quiz.created_by,
      'createdAt', v_quiz.created_at,
      'updatedAt', v_quiz.updated_at
    ),
    'questions', v_questions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_quiz_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_quiz_details(uuid) TO authenticated;

-- Admin Console RPC: Allow super_admin to manage user roles securely
CREATE OR REPLACE FUNCTION public.admin_update_user_role(
  target_user_id uuid,
  new_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_target record;
  v_super_admin_count integer;
  v_updated record;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_role IS NULL OR v_caller_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only super_admin can manage user roles' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF new_role IS NULL OR new_role NOT IN ('super_admin', 'quiz_admin', 'quiz_host', 'participant') THEN
    RAISE EXCEPTION 'Invalid role: %', COALESCE(new_role, 'NULL') USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE id = target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user profile not found' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_target.role = 'super_admin' AND new_role <> 'super_admin' THEN
    SELECT count(*)::int INTO v_super_admin_count
    FROM public.profiles
    WHERE role = 'super_admin';

    IF v_super_admin_count <= 1 THEN
      RAISE EXCEPTION 'Cannot demote the last remaining super_admin' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  UPDATE public.profiles
  SET role = new_role
  WHERE id = target_user_id
  RETURNING id, username, full_name, avatar_url, role, created_at
  INTO v_updated;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'username', v_updated.username,
    'fullName', v_updated.full_name,
    'avatarUrl', v_updated.avatar_url,
    'role', v_updated.role,
    'createdAt', v_updated.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user_role(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_user_role(uuid, text) TO authenticated;

-- Admin Invite Signup Table & RPC: allow invite-code verified admin signup without exposing hashes
CREATE TABLE IF NOT EXISTS public.admin_invite_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL DEFAULT 'default',
  code_hash text NOT NULL UNIQUE,
  assigned_role text NOT NULL DEFAULT 'quiz_admin' CHECK (assigned_role IN ('quiz_admin', 'quiz_host')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_invite_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_invite_codes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.claim_admin_role_with_code(
  p_invite_code text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_current_role text;
  v_target_role text;
  v_code_hash text;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_invite_code IS NULL OR btrim(p_invite_code) = '' THEN
    RAISE EXCEPTION 'Admin invite code is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  v_code_hash := encode(sha256(convert_to(btrim(p_invite_code), 'UTF8')), 'hex');

  SELECT assigned_role INTO v_target_role
  FROM public.admin_invite_codes
  WHERE code_hash = v_code_hash
    AND is_active = true
  LIMIT 1;

  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Invalid or inactive admin invite code' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT role INTO v_current_role
  FROM public.profiles
  WHERE id = v_user_id;

  IF v_current_role IS NULL THEN
    RAISE EXCEPTION 'User profile not found' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_current_role = 'participant' THEN
    UPDATE public.profiles
    SET role = v_target_role
    WHERE id = v_user_id;
    RETURN v_target_role;
  END IF;

  RETURN v_current_role;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_admin_role_with_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_admin_role_with_code(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_admin_invite_code(
  p_invite_code text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code_hash text;
  v_exists boolean;
BEGIN
  IF p_invite_code IS NULL OR btrim(p_invite_code) = '' THEN
    RETURN false;
  END IF;

  v_code_hash := encode(sha256(convert_to(btrim(p_invite_code), 'UTF8')), 'hex');

  SELECT EXISTS (
    SELECT 1
    FROM public.admin_invite_codes
    WHERE code_hash = v_code_hash
      AND is_active = true
  ) INTO v_exists;

  RETURN COALESCE(v_exists, false);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_admin_invite_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_admin_invite_code(text) TO anon, authenticated;
