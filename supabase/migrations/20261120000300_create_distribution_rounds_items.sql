
-- Table 1: Distribution rounds
CREATE TABLE public.distribution_rounds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name VARCHAR(150) NOT NULL,
    distribution_date DATE NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'planned'
        CHECK (status IN (
            'planned', 'active', 'completed', 'cancelled'
        )),

    created_by UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Table 2: Aid items within each round
CREATE TABLE public.round_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    round_id UUID NOT NULL
        REFERENCES public.distribution_rounds(id) ON DELETE RESTRICT,

    item_name VARCHAR(100) NOT NULL,

    quantity_per_family INTEGER NOT NULL
        CHECK (quantity_per_family > 0),

    CONSTRAINT unique_item_per_round
        UNIQUE (round_id, item_name)
);
