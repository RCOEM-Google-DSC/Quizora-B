-- Migration: Admin Console & Quiz Authoring RPCs
-- 1. public.get_admin_quiz_details(target_quiz_id uuid):
--    Safely exposes draft/authoring question explanations and is_correct flags to authorized admins/hosts
--    without weakening column-level SELECT protections for participants.
-- 2. public.admin_update_user_role(target_user_id uuid, new_role text):
--    Allows super_admin to manage user roles while keeping column-level UPDATE(role) revoked for regular users.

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
