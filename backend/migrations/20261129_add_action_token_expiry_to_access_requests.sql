-- ============================================================================
-- Migration: Action-Token Issuance & 7-Day Expiration for Access Requests
-- Purpose:   Persist explicit token issuance and expiration timestamps so
--            email action links expire reliably after 7 days even if tokens
--            are later reissued.
-- Safe:      Additive only. Backfills existing pending/historical rows.
-- ============================================================================

ALTER TABLE public.access_requests
  ADD COLUMN IF NOT EXISTS action_token_issued_at timestamp with time zone NULL,
  ADD COLUMN IF NOT EXISTS action_token_expires_at timestamp with time zone NULL;

UPDATE public.access_requests
SET
  action_token_issued_at = COALESCE(action_token_issued_at, created_at),
  action_token_expires_at = COALESCE(action_token_expires_at, created_at + interval '7 days')
WHERE action_token IS NOT NULL
  AND (action_token_issued_at IS NULL OR action_token_expires_at IS NULL);

CREATE INDEX IF NOT EXISTS idx_access_requests_action_token
  ON public.access_requests USING btree (action_token)
  WHERE action_token IS NOT NULL;
