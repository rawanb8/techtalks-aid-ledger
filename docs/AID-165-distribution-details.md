# AID-165 | Improve detail and assigned beneficiary display

Show stored assignments and accurate statuses. Attach this evidence before Done.

`AuthoritativeDistributionDetails` reads round metadata, then requests stored
membership for a visible round. It displays the exact assignment count, family
name and area where visible, assignment and pickup timestamps in Beirut time,
and assignment paging. Hidden related records leave their stored membership row
intact. No eligibility filter, phone, token or raw identifier appears in the view.
Round and assignment failures have independent retry. Assignment controls are
supplied by the guarded caller and shown only for planned or active rounds.

`RoundAssignmentPage` has optional presentation fields for authorized pickup
visibility and whole-round totals. The current adapter supplies neither.
The view displays visible pickups and labels null pickup rows and missing totals
as unavailable. A verified projection may supply the missing information later.
The number of visible pickups on one page is never used as a whole-round total.

Verification is recorded in [AID-167](AID-167-distribution-usability-testing.md).
Aya's AID-133/AID-136 route integration and a verified pickup projection remain
pending. Assessment: implemented, pending integration.
Recommended Jira status: In Progress.
