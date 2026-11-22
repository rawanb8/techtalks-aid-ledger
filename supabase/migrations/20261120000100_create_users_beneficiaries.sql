
-- Staff profiles (linked to Supabase Auth)
CREATE TABLE public.users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
    full_name VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL
        CHECK (role IN ('coordinator', 'volunteer')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Registered beneficiary households
CREATE TABLE public.beneficiaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    family_name VARCHAR(150) NOT NULL,
    phone VARCHAR(20),
    area VARCHAR(100) NOT NULL,
    qr_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive', 'duplicate')),
    registered_by UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
