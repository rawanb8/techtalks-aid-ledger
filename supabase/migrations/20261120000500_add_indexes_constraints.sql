
-- Beneficiary indexes
CREATE INDEX idx_beneficiaries_registered_by
ON public.beneficiaries(registered_by);

CREATE INDEX idx_beneficiaries_family_name
ON public.beneficiaries(family_name);

-- Duplicate review indexes
CREATE INDEX idx_duplicate_reviews_beneficiary
ON public.duplicate_reviews(beneficiary_id);

CREATE INDEX idx_duplicate_reviews_matched
ON public.duplicate_reviews(matched_beneficiary_id);

CREATE INDEX idx_duplicate_reviews_status
ON public.duplicate_reviews(status);

-- Prevent duplicate review pairs in either order
CREATE UNIQUE INDEX idx_unique_duplicate_pair
ON public.duplicate_reviews (
    LEAST(beneficiary_id, matched_beneficiary_id),
    GREATEST(beneficiary_id, matched_beneficiary_id)
);

-- Distribution round indexes
CREATE INDEX idx_rounds_status_date
ON public.distribution_rounds(status, distribution_date);

-- Assignment index
CREATE INDEX idx_round_beneficiaries_beneficiary
ON public.round_beneficiaries(beneficiary_id);

-- Pickup index
CREATE INDEX idx_pickups_verified_by
ON public.pickups(verified_by);
