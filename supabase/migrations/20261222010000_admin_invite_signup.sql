-- Migration: Secure Admin Invite Signup Table & RPC
-- Stores SHA-256 hashes of admin invite codes without exposing any direct
-- SELECT/INSERT/UPDATE/DELETE access to anon or authenticated clients.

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
