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

  SELECT * INTO v_attempt
  FROM public.attempts
  WHERE id = target_attempt_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found or access denied' USING ERRCODE = 'no_data_found';
  END IF;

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
      WHEN v_attempt.total_points > 0
        THEN ROUND((v_attempt.score::numeric / v_attempt.total_points::numeric) * 100, 2)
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

  SELECT * INTO v_quiz
  FROM public.quizzes
  WHERE id = v_attempt.quiz_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz not found' USING ERRCODE = 'no_data_found';
  END IF;

  v_submitted_at := statement_timestamp();
  v_time_taken := GREATEST(
    1,
    EXTRACT(EPOCH FROM (v_submitted_at - v_attempt.started_at))::int
  );
  IF v_time_taken > v_quiz.duration_seconds THEN
    v_time_taken := v_quiz.duration_seconds;
  END IF;

  SELECT count(*)::int INTO v_total_questions
  FROM public.questions
  WHERE quiz_id = v_attempt.quiz_id;

  v_total_points := v_total_questions * v_quiz.marks_per_question;

  UPDATE public.answers AS answer
  SET is_correct = COALESCE(option.is_correct, false)
  FROM public.question_options AS option
  WHERE answer.attempt_id = target_attempt_id
    AND answer.option_id = option.id;

  SELECT count(*)::int INTO v_answered_count
  FROM public.answers
  WHERE attempt_id = target_attempt_id AND option_id IS NOT NULL;

  SELECT count(*)::int INTO v_correct_count
  FROM public.answers
  WHERE attempt_id = target_attempt_id AND is_correct = true;

  v_calculated_score := v_correct_count * v_quiz.marks_per_question;

  UPDATE public.attempts
  SET status = 'submitted',
      score = v_calculated_score,
      total_points = v_total_points,
      submitted_at = v_submitted_at,
      time_taken_seconds = v_time_taken
  WHERE id = target_attempt_id;

  INSERT INTO public.scores (
    attempt_id, quiz_id, user_id, score, total_points, time_taken_seconds, submitted_at
  )
  VALUES (
    target_attempt_id, v_attempt.quiz_id, v_user_id, v_calculated_score,
    v_total_points, v_time_taken, v_submitted_at
  )
  ON CONFLICT (attempt_id) DO UPDATE
  SET score = EXCLUDED.score,
      total_points = EXCLUDED.total_points,
      time_taken_seconds = EXCLUDED.time_taken_seconds,
      submitted_at = EXCLUDED.submitted_at;

  v_percentage := CASE
    WHEN v_total_points > 0
      THEN ROUND((v_calculated_score::numeric / v_total_points::numeric) * 100, 2)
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
