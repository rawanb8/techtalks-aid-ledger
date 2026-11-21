
-- Table 1: Assign beneficiaries to distribution rounds
CREATE TABLE public.round_beneficiaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    round_id UUID NOT NULL
        REFERENCES public.distribution_rounds(id)
        ON DELETE RESTRICT,

    beneficiary_id UUID NOT NULL
        REFERENCES public.beneficiaries(id)
        ON DELETE RESTRICT,

    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT unique_round_beneficiary
        UNIQUE (round_id, beneficiary_id)
);

-- Table 2: Record successful aid pickups
CREATE TABLE public.pickups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    round_beneficiary_id UUID NOT NULL UNIQUE
        REFERENCES public.round_beneficiaries(id)
        ON DELETE RESTRICT,

    verified_by UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    picked_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
