# AID-164 | Integrate distribution search/filter/pagination

Use authoritative reads and paginate only where supported. Attach this evidence before Done.

`AuthoritativeDistributionList` connects the existing controls and table to
`useDistributions`. Search trims the query and commits it after 250 ms. The
adapter escapes regex metacharacters for literal case-insensitive matching.
Status and sort changes submit the current trimmed query and reset the page.
Pagination uses API-06's exact filtered count, clamped page, and 15 rows per page.
The view distinguishes loading, filtered and unfiltered empty results, and failed
requests. Retry retains the query. List-wide status and pickup totals require
an agreed projection and are omitted from authoritative rows.

The guarded route still serves the existing labelled demo workflow until Aya's
AID-133/AID-136 read and write integration can switch the list and detail together.
The reusable view accepts a stable `DistributionReadAdapter` and a create-action
slot for the protected workflow.

Verification and command results are in [AID-167](AID-167-distribution-usability-testing.md).
Assessment: implemented, pending route integration and approved live environment.
Recommended Jira status: In Progress.
