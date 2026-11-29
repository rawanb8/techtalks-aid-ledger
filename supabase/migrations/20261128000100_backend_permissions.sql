-- AID-72 (S2-03): Backend permissions.
-- Follows the TDD 6.2 permission matrix. See docs/permissions.md for the audit
-- of the Sprint 1 policies (AID-87) and the reasons behind each change.
--
-- Model:
--   * Browser (anon key + session): SELECT only, filtered by RLS. No direct writes.
--   * Every write goes through an Edge Function, which verifies the session and
--     calls a SECURITY DEFINER function that re-checks the caller's role.
--     Those functions can be executed by service_role only.

-- ---------------------------------------------------------------------------
-- 1. Private schema for helpers. It is not exposed by the Supabase API.
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
-- RLS policies run as the signed-in user, so it needs to reach the role helper.
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- Role of the signed-in staff member, or NULL for guests and unknown users.
-- SECURITY DEFINER: reads public.users without going through its RLS policy,
-- which avoids per-row policy recursion.
CREATE OR REPLACE FUNCTION private.current_staff_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT u.role::text
    FROM public.users u
    WHERE u.id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION private.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(private.current_staff_role() IN ('volunteer', 'coordinator'), false);
$$;

CREATE OR REPLACE FUNCTION private.is_coordinator()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(private.current_staff_role() = 'coordinator', false);
$$;

-- Role of a given staff id, for SECURITY DEFINER functions called with the
-- user id the Edge Function verified (service_role has no auth.uid()).
CREATE OR REPLACE FUNCTION private.staff_role_of(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT u.role::text FROM public.users u WHERE u.id = p_user_id;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.current_staff_role(), private.is_staff(), private.is_coordinator()
    TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.staff_role_of(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Table privileges: read-only for signed-in users, nothing for guests.
--    Sprint 1 removed INSERT/UPDATE/DELETE but left TRUNCATE, TRIGGER and
--    REFERENCES. TRUNCATE ignores RLS, so remove everything and grant SELECT.
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;

-- Future objects: Supabase grants everything new in "public" to anon and
-- authenticated by default. Stop that, so each migration grants explicitly.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Policies: same rules as Sprint 1, rewritten with the helpers.
--    "(SELECT private.x())" is evaluated once per query, not once per row.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Read own profile" ON public.users;
DROP POLICY IF EXISTS "Staff view beneficiaries" ON public.beneficiaries;
DROP POLICY IF EXISTS "Coordinator view duplicates" ON public.duplicate_reviews;
DROP POLICY IF EXISTS "Staff view rounds" ON public.distribution_rounds;
DROP POLICY IF EXISTS "Coordinator view items" ON public.round_items;
DROP POLICY IF EXISTS "Staff view assignments" ON public.round_beneficiaries;
DROP POLICY IF EXISTS "Coordinator view pickups" ON public.pickups;

-- Staff read their own profile; coordinators read all staff profiles
-- (to show who registered or reviewed a household). Nobody can change roles.
CREATE POLICY "Staff read own profile"
ON public.users FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()));

CREATE POLICY "Coordinators read staff profiles"
ON public.users FOR SELECT TO authenticated
USING ((SELECT private.is_coordinator()));

-- Volunteers and coordinators view beneficiary records (matrix row 2).
CREATE POLICY "Staff view beneficiaries"
ON public.beneficiaries FOR SELECT TO authenticated
USING ((SELECT private.is_staff()));

-- Only coordinators see duplicate reviews (matrix row 5).
CREATE POLICY "Coordinators view duplicate reviews"
ON public.duplicate_reviews FOR SELECT TO authenticated
USING ((SELECT private.is_coordinator()));

-- Coordinators see every round; volunteers see active rounds (matrix row 9).
CREATE POLICY "Staff view permitted rounds"
ON public.distribution_rounds FOR SELECT TO authenticated
USING (
    (SELECT private.is_coordinator())
    OR ((SELECT private.is_staff()) AND status = 'active')
);

-- Planned aid items: coordinators only (matrix row 8).
CREATE POLICY "Coordinators view round items"
ON public.round_items FOR SELECT TO authenticated
USING ((SELECT private.is_coordinator()));

-- Assignments: coordinators all; volunteers only within active rounds.
CREATE POLICY "Staff view permitted assignments"
ON public.round_beneficiaries FOR SELECT TO authenticated
USING (
    (SELECT private.is_coordinator())
    OR (
        (SELECT private.is_staff())
        AND EXISTS (
            SELECT 1 FROM public.distribution_rounds r
            WHERE r.id = round_id AND r.status = 'active'
        )
    )
);

-- Pickup records: coordinators only for now. Volunteer pickup status (API-11)
-- is decided with the R4 work in Sprint 5.
CREATE POLICY "Coordinators view pickups"
ON public.pickups FOR SELECT TO authenticated
USING ((SELECT private.is_coordinator()));
