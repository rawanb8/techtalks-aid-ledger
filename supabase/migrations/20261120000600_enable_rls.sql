
-- Enable RLS on all 7 tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beneficiaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duplicate_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.distribution_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.round_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.round_beneficiaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickups ENABLE ROW LEVEL SECURITY;

-- Block direct client writes for now
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
FROM authenticated;

GRANT SELECT ON ALL TABLES IN SCHEMA public
TO authenticated;

-- Staff can read only their own profile
CREATE POLICY "Read own profile"
ON public.users FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()));

-- Staff with approved roles can view beneficiaries
CREATE POLICY "Staff view beneficiaries"
ON public.beneficiaries FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = (SELECT auth.uid())
        AND u.role IN ('volunteer', 'coordinator')
    )
);

-- Coordinators can view duplicate reviews
CREATE POLICY "Coordinator view duplicates"
ON public.duplicate_reviews FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = (SELECT auth.uid())
        AND u.role = 'coordinator'
    )
);

-- Coordinators see all rounds; volunteers see active rounds
CREATE POLICY "Staff view rounds"
ON public.distribution_rounds FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = (SELECT auth.uid())
        AND (
            u.role = 'coordinator'
            OR (u.role = 'volunteer' AND status = 'active')
        )
    )
);

-- Coordinators view planned aid items
CREATE POLICY "Coordinator view items"
ON public.round_items FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = (SELECT auth.uid())
        AND u.role = 'coordinator'
    )
);

-- Staff view assignments in permitted rounds
CREATE POLICY "Staff view assignments"
ON public.round_beneficiaries FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.distribution_rounds r
          ON r.id = round_id
        WHERE u.id = (SELECT auth.uid())
        AND (
            u.role = 'coordinator'
            OR (u.role = 'volunteer' AND r.status = 'active')
        )
    )
);

-- Coordinators view pickup records
CREATE POLICY "Coordinator view pickups"
ON public.pickups FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = (SELECT auth.uid())
        AND u.role = 'coordinator'
    )
);
