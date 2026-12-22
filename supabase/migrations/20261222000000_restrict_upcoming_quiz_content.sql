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
