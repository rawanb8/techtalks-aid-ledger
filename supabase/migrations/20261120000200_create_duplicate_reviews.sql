
CREATE TABLE public.duplicate_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    beneficiary_id UUID NOT NULL
        REFERENCES public.beneficiaries(id) ON DELETE RESTRICT,

    matched_beneficiary_id UUID NOT NULL
        REFERENCES public.beneficiaries(id) ON DELETE RESTRICT,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'dismissed', 'confirmed')),

    reviewed_by UUID
        REFERENCES public.users(id) ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    reviewed_at TIMESTAMPTZ,

    CONSTRAINT different_beneficiaries
        CHECK (beneficiary_id <> matched_beneficiary_id),

    CONSTRAINT valid_review_state CHECK (
        (status = 'pending'
            AND reviewed_by IS NULL
            AND reviewed_at IS NULL)
        OR
        (status IN ('dismissed', 'confirmed')
            AND reviewed_by IS NOT NULL
            AND reviewed_at IS NOT NULL)
    )
);
