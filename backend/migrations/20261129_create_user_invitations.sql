-- ============================================================================
-- Migration: Persistent User Invitations & Atomic Consumption RPC
-- Purpose:   Replace ephemeral in-memory invitation tokens with PostgreSQL
--            persistence so invite links survive Render restarts, spin-downs,
--            and multi-instance deployments.
-- Safe:      Additive only. Does NOT alter existing users email uniqueness.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_invitations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  invited_by uuid NULL,
  token_hash text NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  used_at timestamp with time zone NULL,
  revoked_at timestamp with time zone NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT user_invitations_pkey PRIMARY KEY (id),
  CONSTRAINT user_invitations_token_hash_key UNIQUE (token_hash),
  CONSTRAINT user_invitations_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT user_invitations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE,
  CONSTRAINT user_invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_user_invitations_user_id
  ON public.user_invitations USING btree (user_id);

CREATE INDEX IF NOT EXISTS idx_user_invitations_org_user
  ON public.user_invitations USING btree (organization_id, user_id);

CREATE INDEX IF NOT EXISTS idx_user_invitations_active_hash
  ON public.user_invitations USING btree (token_hash)
  WHERE used_at IS NULL AND revoked_at IS NULL;

-- Lock down table from direct anon/authenticated client access;
-- backend accesses via service_role (supabaseAdmin).
ALTER TABLE public.user_invitations ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- Atomic Invitation Consumption Function
-- Enforces single-use, expiration, revocation, organization match, password
-- update, and user activation within a single ACID transaction with FOR UPDATE.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.consume_user_invitation(
  p_token_hash text,
  p_password_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.user_invitations%ROWTYPE;
  v_user public.users%ROWTYPE;
BEGIN
  IF p_token_hash IS NULL OR length(trim(p_token_hash)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_TOKEN', 'message', 'Invitation token is required.');
  END IF;

  IF p_password_hash IS NULL OR length(trim(p_password_hash)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PASSWORD', 'message', 'Password hash is required.');
  END IF;

  -- Row-level lock prevents concurrent consumption of the same invitation
  SELECT *
  INTO v_inv
  FROM public.user_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_TOKEN', 'message', 'Invalid invitation link.');
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'REVOKED_TOKEN', 'message', 'This invitation link is no longer valid because a newer invitation was sent.');
  END IF;

  IF v_inv.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_USED', 'message', 'This invitation link has already been used.');
  END IF;

  IF v_inv.expires_at <= now() THEN
    RETURN jsonb_build_object('success', false, 'code', 'EXPIRED_TOKEN', 'message', 'This invitation link has expired. Please ask your administrator to resend it.');
  END IF;

  SELECT *
  INTO v_user
  FROM public.users
  WHERE id = v_inv.user_id
    AND organization_id = v_inv.organization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'USER_NOT_FOUND', 'message', 'Invited user account could not be found.');
  END IF;

  IF v_user.status = 'disabled' THEN
    RETURN jsonb_build_object('success', false, 'code', 'USER_DISABLED', 'message', 'This user account has been disabled.');
  END IF;

  IF v_user.status <> 'invited' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_USER_STATUS', 'message', 'This user account is already active or not eligible for invitation setup.');
  END IF;

  -- Atomically set password, activate user, and mark invitation used
  UPDATE public.users
  SET password_hash = p_password_hash,
      status = 'active',
      updated_at = now()
  WHERE id = v_inv.user_id
    AND organization_id = v_inv.organization_id;

  UPDATE public.user_invitations
  SET used_at = now()
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', v_inv.user_id,
    'organization_id', v_inv.organization_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_user_invitation(text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.consume_user_invitation(text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_user_invitation(text, text) TO service_role;
