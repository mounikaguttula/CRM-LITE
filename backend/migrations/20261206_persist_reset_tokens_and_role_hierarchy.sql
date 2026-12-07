-- ============================================================================
-- Migration: Persistent Forgot-Password Tokens & Per-Org Role Hierarchies
-- Purpose:   Eliminate remaining ephemeral in-memory state (activeResetTokens
--            and PERSISTED_HIERARCHY) so reset links and role hierarchies
--            survive Render restarts, spin-downs, and multi-instance scaling.
-- Safe:      Additive only. Does NOT modify user_invitations or roles rows.
-- ============================================================================

-- 1. Password Reset Tokens
CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  email text NOT NULL,
  token_hash text NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  used_at timestamp with time zone NULL,
  revoked_at timestamp with time zone NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id),
  CONSTRAINT password_reset_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT password_reset_tokens_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT password_reset_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
  ON public.password_reset_tokens USING btree (user_id);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_active_hash
  ON public.password_reset_tokens USING btree (token_hash)
  WHERE used_at IS NULL AND revoked_at IS NULL;

ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;

-- 2. Organization Role Hierarchies
CREATE TABLE IF NOT EXISTS public.organization_role_hierarchies (
  organization_id uuid NOT NULL,
  hierarchy jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT organization_role_hierarchies_pkey PRIMARY KEY (organization_id),
  CONSTRAINT organization_role_hierarchies_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT organization_role_hierarchies_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users (id) ON DELETE SET NULL
);

ALTER TABLE public.organization_role_hierarchies ENABLE ROW LEVEL SECURITY;
