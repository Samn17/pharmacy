-- MediCare Pharmacy - Grants, RLS Policies & Role Fix
-- Safe, idempotent migration (never drops tables or deletes data)
-- Run this in your Supabase SQL Editor.

-- 1. Grant schema, table, sequence, and function privileges to authenticated users
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO authenticated;

-- Keep anon blocked from business tables (only authenticated staff can access)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- 2. Enable RLS on role/permission tables too
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

-- 3. Secure RLS policies for profiles, roles, permissions, role_permissions, and audit_logs
DROP POLICY IF EXISTS "authenticated_read_profiles" ON public.profiles;
CREATE POLICY "authenticated_read_profiles"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_insert_own_profile" ON public.profiles;
CREATE POLICY "authenticated_insert_own_profile"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "authenticated_update_profiles" ON public.profiles;
CREATE POLICY "authenticated_update_profiles"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid() AND p.is_active = true AND r.code IN ('OWNER', 'ADMIN')
    )
  )
  WITH CHECK (
    auth.uid() = id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid() AND p.is_active = true AND r.code IN ('OWNER', 'ADMIN')
    )
  );

DROP POLICY IF EXISTS "authenticated_read_roles" ON public.roles;
CREATE POLICY "authenticated_read_roles"
  ON public.roles FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_read_permissions" ON public.permissions;
CREATE POLICY "authenticated_read_permissions"
  ON public.permissions FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_read_role_permissions" ON public.role_permissions;
CREATE POLICY "authenticated_read_role_permissions"
  ON public.role_permissions FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_read_audit_logs" ON public.audit_logs;
CREATE POLICY "authenticated_read_audit_logs"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_insert_audit_logs" ON public.audit_logs;
CREATE POLICY "authenticated_insert_audit_logs"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- 4. Ensure standard pharmacy roles exist
INSERT INTO public.roles (id, code, name, description) VALUES
  ('role_owner', 'OWNER', 'Owner / Super Admin', 'Full pharmacy system access'),
  ('role_admin', 'ADMIN', 'Store Admin', 'Full store management access'),
  ('role_pharmacist', 'PHARMACIST', 'Pharmacist', 'Inventory, batches, purchases, and POS access'),
  ('role_cashier', 'CASHIER', 'Cashier', 'Point of sale and customer billing access')
ON CONFLICT (code) DO NOTHING;

-- 5. Backfill profiles for any auth.users missing a profile row
INSERT INTO public.profiles (id, username, full_name, email, role_id, is_active)
SELECT
  u.id,
  split_part(u.email, '@', 1),
  COALESCE(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1)),
  u.email,
  'role_owner',
  true
FROM auth.users u
ON CONFLICT (id) DO NOTHING;
