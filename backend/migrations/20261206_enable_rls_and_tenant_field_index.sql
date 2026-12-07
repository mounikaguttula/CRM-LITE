-- ============================================================================
-- Migration: Tenant-Scoped Field Definitions Index, Core RLS & Function Hardening
-- Purpose:   1. Fix and enforce tenant-scoped uniqueness on field_definitions
--               (object_type_id, organization_id, api_name).
--            2. Enable Row Level Security (RLS) on all multi-tenant and OAuth
--               tables so direct anon/authenticated client access is blocked
--               while backend service_role (supabaseAdmin) retains full access.
--            3. Fix public.current_company_id() to read organization_id.
--            4. Harden public.validate_lookup_fields() for tenant isolation,
--               target object validation, and safe UUID parsing.
-- Safe:      Idempotent. Safe to run on existing databases.
-- ============================================================================

-- 1. Replace non-tenant-scoped field_definitions unique index with tenant-scoped index
DROP INDEX IF EXISTS public.idx_field_definitions_object_api;

CREATE UNIQUE INDEX IF NOT EXISTS idx_field_definitions_object_org_api
  ON public.field_definitions (
    object_type_id,
    COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
    api_name
  );

-- 2. Enable Row Level Security on all core multi-tenant, audit, auth, and OAuth tables
ALTER TABLE IF EXISTS public.organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.object_type_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.object_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.field_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.universal_table ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.validation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.organization_field_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.page_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.user_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.oauth_pending_auth ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.oauth_auth_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.oauth_tokens ENABLE ROW LEVEL SECURITY;

-- Ensure service_role has explicit access where policies are evaluated
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'organization_field_overrides' AND policyname = 'service_role_all'
  ) THEN
    CREATE POLICY service_role_all ON public.organization_field_overrides
      AS PERMISSIVE FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 3. Fix current_company_id() to resolve organization_id from public.users
CREATE OR REPLACE FUNCTION public.current_company_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path = public
AS $function$
  SELECT organization_id
  FROM public.users
  WHERE id = auth.uid()
  LIMIT 1;
$function$;

-- 4. Harden validate_lookup_fields() for tenant isolation, safe UUID cast, and target type check
CREATE OR REPLACE FUNCTION public.validate_lookup_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path = public
AS $function$
DECLARE
    fld RECORD;
    raw_val text;
    target_id uuid;
BEGIN
    FOR fld IN
        SELECT
            api_name,
            lookup_target_object_type_id
        FROM public.field_definitions
        WHERE object_type_id = NEW.object_type_id
          AND field_type = 'lookup'
          AND (organization_id = NEW.organization_id OR organization_id IS NULL)
    LOOP
        raw_val := NULLIF(btrim(NEW.data ->> fld.api_name), '');

        IF raw_val IS NOT NULL AND raw_val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            target_id := raw_val::uuid;

            IF NOT EXISTS (
                SELECT 1
                FROM public.universal_table ut
                WHERE ut.id = target_id
                  AND ut.organization_id = NEW.organization_id
                  AND ut.is_deleted = false
                  AND (fld.lookup_target_object_type_id IS NULL OR ut.object_type_id = fld.lookup_target_object_type_id)
            ) THEN
                RAISE EXCEPTION
                    'Lookup field "%" references a non-existent or unauthorized record (%).',
                    fld.api_name,
                    target_id;
            END IF;
        END IF;
    END LOOP;

    RETURN NEW;
END;
$function$;
