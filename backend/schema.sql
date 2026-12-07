-- =========================================================
-- CRMNow — Reconciled Production Supabase PostgreSQL Schema
-- =========================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ---------------------------------------------------------
-- 1. ORGANIZATION TABLE
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organization (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_name text NOT NULL,
  organization_code text NOT NULL,
  subscription_plan text NOT NULL DEFAULT 'trial'::text,
  status text NOT NULL DEFAULT 'active'::text,
  organization_email text NULL,
  industry text NULL,
  company_size text NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT organization_pkey PRIMARY KEY (id),
  CONSTRAINT organization_code_key UNIQUE (organization_code),
  CONSTRAINT organization_organization_email_key UNIQUE (organization_email),
  CONSTRAINT organization_status_check CHECK (
    status = ANY (ARRAY['active'::text, 'suspended'::text, 'cancelled'::text])
  ),
  CONSTRAINT organization_subscription_plan_check CHECK (
    subscription_plan = ANY (ARRAY['trial'::text, 'basic'::text, 'pro'::text, 'enterprise'::text])
  )
) TABLESPACE pg_default;

-- ---------------------------------------------------------
-- 2. OBJECT TYPE DEFINITIONS TABLE
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.object_type_definitions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NULL,
  api_name text NOT NULL,
  display_name text NOT NULL,
  description text NULL,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT object_type_definitions_pkey PRIMARY KEY (id),
  CONSTRAINT object_type_definitions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE
) TABLESPACE pg_default;

CREATE UNIQUE INDEX IF NOT EXISTS idx_company_object_api
  ON public.object_type_definitions USING btree (organization_id, api_name)
  WHERE (organization_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS idx_system_object_api
  ON public.object_type_definitions USING btree (api_name)
  WHERE (organization_id IS NULL);

-- ---------------------------------------------------------
-- 3. FIELD DEFINITIONS TABLE
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.field_definitions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NULL,
  object_type_id uuid NOT NULL,
  api_name text NOT NULL,
  display_name text NOT NULL,
  field_type text NOT NULL,
  required boolean NOT NULL DEFAULT false,
  default_value text NULL,
  searchable boolean NOT NULL DEFAULT false,
  filterable boolean NOT NULL DEFAULT false,
  sortable boolean NOT NULL DEFAULT false,
  is_unique boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  is_system boolean NOT NULL DEFAULT false,
  help_text text NULL,
  placeholder text NULL,
  readonly boolean NULL DEFAULT false,
  hidden boolean NULL DEFAULT false,
  is_active boolean NULL DEFAULT true,
  picklist_values jsonb NULL,
  formula_expression text NULL,
  lookup_target_object_type_id uuid NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT field_definitions_pkey PRIMARY KEY (id),
  CONSTRAINT field_definitions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT field_definitions_lookup_target_object_type_id_fkey FOREIGN KEY (lookup_target_object_type_id) REFERENCES public.object_type_definitions (id),
  CONSTRAINT field_definitions_object_type_id_fkey FOREIGN KEY (object_type_id) REFERENCES public.object_type_definitions (id) ON DELETE CASCADE,
  CONSTRAINT field_definitions_field_type_check CHECK (
    field_type = ANY (ARRAY['text'::text, 'number'::text, 'date'::text, 'boolean'::text, 'dropdown'::text, 'email'::text, 'phone'::text, 'lookup'::text, 'datetime'::text])
  )
) TABLESPACE pg_default;

CREATE UNIQUE INDEX IF NOT EXISTS idx_field_definitions_object_org_api
  ON public.field_definitions (
    object_type_id,
    COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
    api_name
  );

-- ---------------------------------------------------------
-- 4. ROLES TABLE
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NULL,
  role_name text NOT NULL,
  description text NULL,
  is_system boolean NOT NULL DEFAULT false,
  parent_role_id uuid NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT roles_pkey PRIMARY KEY (id),
  CONSTRAINT roles_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT roles_parent_role_id_fkey FOREIGN KEY (parent_role_id) REFERENCES public.roles (id) ON DELETE SET NULL
) TABLESPACE pg_default;

-- ---------------------------------------------------------
-- 5. USERS TABLE
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  email text NOT NULL,
  role_id uuid NULL,
  status text NOT NULL DEFAULT 'active'::text,
  password_hash text NULL,
  password_reset_token_hash text NULL,
  password_reset_expires_at timestamp with time zone NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT users_pkey PRIMARY KEY (id),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT users_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles (id),
  CONSTRAINT users_status_check CHECK (
    status = ANY (ARRAY['active'::text, 'invited'::text, 'disabled'::text])
  )
) TABLESPACE pg_default;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_organization_email
  ON public.users USING btree (organization_id, lower(email));

CREATE INDEX IF NOT EXISTS idx_users_password_reset_token_hash
  ON public.users USING btree (password_reset_token_hash)
  WHERE (password_reset_token_hash IS NOT NULL);

-- ---------------------------------------------------------
-- 6. UNIVERSAL TABLE (Storage Engine for CRM Records)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.universal_table (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  object_type_id uuid NOT NULL,
  name text NULL,
  status text NULL,
  owner_id uuid NULL,
  parent_id uuid NULL,
  secondary_parent_id uuid NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by uuid NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_by uuid NULL,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamp with time zone NULL,
  deleted_by uuid NULL,
  template_id text NULL,
  template_name text NULL,
  subject text NULL,
  body text NULL,
  target_emails text[] NULL,
  total_sent integer NULL DEFAULT 0,
  opened_count integer NULL DEFAULT 0,
  sent_at timestamp with time zone NULL,
  tracking jsonb NULL DEFAULT '[]'::jsonb,
  CONSTRAINT objects_pkey PRIMARY KEY (id),
  CONSTRAINT objects_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users (id),
  CONSTRAINT objects_deleted_by_fkey FOREIGN KEY (deleted_by) REFERENCES public.users (id),
  CONSTRAINT objects_object_type_id_fkey FOREIGN KEY (object_type_id) REFERENCES public.object_type_definitions (id),
  CONSTRAINT objects_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users (id),
  CONSTRAINT objects_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.universal_table (id),
  CONSTRAINT objects_secondary_parent_id_fkey FOREIGN KEY (secondary_parent_id) REFERENCES public.universal_table (id),
  CONSTRAINT objects_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT objects_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users (id)
) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS idx_universal_table_active
  ON public.universal_table USING btree (organization_id, object_type_id, created_at DESC)
  WHERE (is_deleted = false);

CREATE INDEX IF NOT EXISTS idx_universal_table_org_owner
  ON public.universal_table USING btree (organization_id, owner_id)
  WHERE (is_deleted = false);

-- ---------------------------------------------------------
-- 7. VALIDATION RULES TABLE
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.validation_rules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NULL,
  object_name text NOT NULL,
  rule_name text NOT NULL,
  error_message text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  condition_groups jsonb NOT NULL DEFAULT '[]'::jsonb,
  rule_key text NOT NULL,
  created_by uuid NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT validation_rules_pkey PRIMARY KEY (id),
  CONSTRAINT validation_rules_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT validation_rules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users (id) ON DELETE SET NULL
) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS idx_validation_rules_org_object_active
  ON public.validation_rules USING btree (organization_id, object_name, is_active);

CREATE UNIQUE INDEX IF NOT EXISTS uq_validation_rules_org_rule_key
  ON public.validation_rules USING btree (rule_key, organization_id)
  WHERE (organization_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS uq_validation_rules_system_rule_key
  ON public.validation_rules USING btree (rule_key)
  WHERE (organization_id IS NULL);

-- ---------------------------------------------------------
-- 8. OBJECT & FIELD PERMISSIONS TABLES
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.object_permissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  role_id uuid NOT NULL,
  object_type_id uuid NOT NULL,
  can_create boolean NULL DEFAULT false,
  can_read boolean NULL DEFAULT false,
  can_update boolean NULL DEFAULT false,
  can_delete boolean NULL DEFAULT false,
  view_all boolean NULL DEFAULT false,
  modify_all boolean NULL DEFAULT false,
  CONSTRAINT object_permissions_pkey PRIMARY KEY (id),
  CONSTRAINT object_permissions_org_role_object_key UNIQUE (organization_id, role_id, object_type_id),
  CONSTRAINT object_permissions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT object_permissions_object_type_id_fkey FOREIGN KEY (object_type_id) REFERENCES public.object_type_definitions (id) ON DELETE CASCADE,
  CONSTRAINT object_permissions_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles (id) ON DELETE CASCADE
) TABLESPACE pg_default;

CREATE TABLE IF NOT EXISTS public.field_permissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  role_id uuid NOT NULL,
  field_definition_id uuid NOT NULL,
  can_read boolean NOT NULL DEFAULT true,
  can_create boolean NOT NULL DEFAULT true,
  can_update boolean NOT NULL DEFAULT true,
  CONSTRAINT field_permissions_pkey PRIMARY KEY (id),
  CONSTRAINT field_permissions_org_role_field_key UNIQUE (organization_id, role_id, field_definition_id),
  CONSTRAINT field_permissions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT field_permissions_field_definition_id_fkey FOREIGN KEY (field_definition_id) REFERENCES public.field_definitions (id) ON DELETE CASCADE,
  CONSTRAINT field_permissions_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles (id) ON DELETE CASCADE
) TABLESPACE pg_default;

-- ---------------------------------------------------------
-- 9. AUDIT LOGS, ACCESS REQUESTS, INVITATIONS, LAYOUTS & OVERRIDES
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_pkey PRIMARY KEY (id),
  CONSTRAINT audit_logs_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE
) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_event
  ON public.audit_logs USING btree (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.access_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  organization_name text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL DEFAULT ''::text,
  email text NOT NULL,
  password_hash text NULL,
  reason text NULL,
  status text NOT NULL DEFAULT 'pending'::text,
  action_token text NOT NULL,
  approved_by text NULL,
  approved_at timestamp with time zone NULL,
  rejected_at timestamp with time zone NULL,
  review_reason text NULL,
  action_token_issued_at timestamp with time zone NULL,
  action_token_expires_at timestamp with time zone NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT access_requests_pkey PRIMARY KEY (id),
  CONSTRAINT access_requests_action_token_key UNIQUE (action_token),
  CONSTRAINT access_requests_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT access_requests_status_check CHECK (
    status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])
  )
) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS idx_access_requests_action_token
  ON public.access_requests USING btree (action_token)
  WHERE (action_token IS NOT NULL);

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
  CONSTRAINT user_invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.users (id) ON DELETE SET NULL,
  CONSTRAINT user_invitations_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT user_invitations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE
) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS idx_user_invitations_active_hash
  ON public.user_invitations USING btree (token_hash)
  WHERE (used_at IS NULL AND revoked_at IS NULL);

CREATE TABLE IF NOT EXISTS public.page_layouts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NULL,
  object_type_id uuid NOT NULL,
  layout_name text NOT NULL DEFAULT 'Default Layout'::text,
  layout_type text NOT NULL DEFAULT 'view'::text,
  is_default boolean NOT NULL DEFAULT true,
  layout_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT page_layouts_pkey PRIMARY KEY (id),
  CONSTRAINT page_layouts_org_object_type_unique UNIQUE (organization_id, object_type_id, layout_type),
  CONSTRAINT page_layouts_object_type_id_fkey FOREIGN KEY (object_type_id) REFERENCES public.object_type_definitions (id) ON DELETE CASCADE,
  CONSTRAINT page_layouts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE
) TABLESPACE pg_default;

CREATE TABLE IF NOT EXISTS public.organization_field_overrides (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  field_id uuid NOT NULL,
  picklist_values jsonb NULL,
  field_label text NULL,
  help_text text NULL,
  created_by uuid NULL,
  updated_by uuid NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT organization_field_overrides_pkey PRIMARY KEY (id),
  CONSTRAINT organization_field_overrides_org_field_unique UNIQUE (organization_id, field_id),
  CONSTRAINT organization_field_overrides_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users (id) ON DELETE SET NULL,
  CONSTRAINT organization_field_overrides_field_id_fkey FOREIGN KEY (field_id) REFERENCES public.field_definitions (id) ON DELETE CASCADE,
  CONSTRAINT organization_field_overrides_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT organization_field_overrides_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users (id) ON DELETE SET NULL
) TABLESPACE pg_default;

-- ---------------------------------------------------------
-- 10. OAUTH TABLES (MCP Server)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.oauth_clients (
  client_id text NOT NULL,
  client_secret_hash text NULL,
  client_name text NULL,
  redirect_uris text[] NOT NULL,
  grant_types text[] NOT NULL DEFAULT ARRAY['authorization_code'::text, 'refresh_token'::text],
  response_types text[] NOT NULL DEFAULT ARRAY['code'::text],
  token_endpoint_auth_method text NOT NULL DEFAULT 'none'::text,
  scope text NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT oauth_clients_pkey PRIMARY KEY (client_id)
) TABLESPACE pg_default;

CREATE TABLE IF NOT EXISTS public.oauth_pending_auth (
  state text NOT NULL,
  client_id text NOT NULL,
  code_challenge text NOT NULL,
  code_challenge_method text NOT NULL DEFAULT 'S256'::text,
  redirect_uri text NOT NULL,
  scopes text[] NULL DEFAULT ARRAY[]::text[],
  resource text NULL,
  original_state text NULL,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT oauth_pending_auth_pkey PRIMARY KEY (state),
  CONSTRAINT fk_pending_client FOREIGN KEY (client_id) REFERENCES public.oauth_clients (client_id) ON DELETE CASCADE
) TABLESPACE pg_default;

CREATE TABLE IF NOT EXISTS public.oauth_auth_codes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  client_id text NOT NULL,
  user_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  code_challenge text NOT NULL,
  redirect_uri text NOT NULL,
  scopes text[] NULL DEFAULT ARRAY[]::text[],
  resource text NULL,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT oauth_auth_codes_pkey PRIMARY KEY (id),
  CONSTRAINT oauth_auth_codes_code_key UNIQUE (code),
  CONSTRAINT fk_auth_client FOREIGN KEY (client_id) REFERENCES public.oauth_clients (client_id) ON DELETE CASCADE,
  CONSTRAINT fk_auth_org FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT fk_auth_user FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE
) TABLESPACE pg_default;

CREATE TABLE IF NOT EXISTS public.oauth_tokens (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  client_id text NOT NULL,
  user_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  auth_code_id uuid NULL,
  scopes text[] NULL DEFAULT ARRAY[]::text[],
  resource text NULL,
  access_expires_at timestamp with time zone NOT NULL,
  refresh_expires_at timestamp with time zone NOT NULL,
  revoked boolean NOT NULL DEFAULT false,
  last_used_at timestamp with time zone NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT oauth_tokens_pkey PRIMARY KEY (id),
  CONSTRAINT oauth_tokens_access_token_key UNIQUE (access_token),
  CONSTRAINT oauth_tokens_refresh_token_key UNIQUE (refresh_token),
  CONSTRAINT fk_token_authcode FOREIGN KEY (auth_code_id) REFERENCES public.oauth_auth_codes (id) ON DELETE SET NULL,
  CONSTRAINT fk_token_client FOREIGN KEY (client_id) REFERENCES public.oauth_clients (client_id) ON DELETE CASCADE,
  CONSTRAINT fk_token_org FOREIGN KEY (organization_id) REFERENCES public.organization (id) ON DELETE CASCADE,
  CONSTRAINT fk_token_user FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE
) TABLESPACE pg_default;

-- ---------------------------------------------------------
-- 11. FUNCTIONS & TRIGGERS
-- ---------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.update_validation_rules_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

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

DROP TRIGGER IF EXISTS trg_validate_lookups ON public.universal_table;
CREATE TRIGGER trg_validate_lookups
  BEFORE INSERT OR UPDATE ON public.universal_table
  FOR EACH ROW EXECUTE FUNCTION public.validate_lookup_fields();

DROP TRIGGER IF EXISTS trg_update_validation_rules_updated_at ON public.validation_rules;
CREATE TRIGGER trg_update_validation_rules_updated_at
  BEFORE UPDATE ON public.validation_rules
  FOR EACH ROW EXECUTE FUNCTION public.update_validation_rules_updated_at();

-- ---------------------------------------------------------
-- 12. ROW LEVEL SECURITY (RLS)
-- ---------------------------------------------------------
ALTER TABLE public.organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.object_type_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.object_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.universal_table ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.validation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_field_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_pending_auth ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_auth_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_tokens ENABLE ROW LEVEL SECURITY;
