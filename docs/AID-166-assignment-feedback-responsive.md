# AID-166 | Improve assignment feedback and responsive views

Check mobile and desktop, including empty and error states. Attach this evidence before Done.

`BeneficiaryAssignment` accepts a protected `SubmitAssignments` callback at the
existing review boundary. The demo callback still serves the labelled workspace.
The injected path locks requests while in flight, validates the disposition of
every submitted ID, clears confirmed IDs only, and keeps rejected IDs selected.
Known safe failures and retryable rejections allow explicit retry. Throws,
unclassifiable results and interrupted requests require checking stored assignments
before submitting again. The review shows progress and disables navigation and removal
controls during submission. Alerts expose generic, actionable messages.

The list filters collapse at narrow widths. Round titles and review summaries can
wrap long names. The request adapter remains Aya's responsibility. If API-05
creation and API-08 assignment are separate, retain the confirmed round UUID and
the unresolved selection when assignment fails. Report "Round created" and the
distinct assignment outcome. Retry only the assignment step once its outcome and
retry policy have been reconciled. An uncertain creation requires reconciliation
before another create request. The protected workflow and its creation feedback
still need Aya's AID-134/AID-135 contract.

See [AID-167](AID-167-distribution-usability-testing.md) for actual checks and
viewport evidence. Assessment: implemented for assignment review, pending protected
mutation and split creation workflow integration. Recommended Jira status: In Progress.

Representative captures: [360px list](evidence/AID-166/distributions-360-list.png),
[390px creation review](evidence/AID-166/distributions-390-review.png),
[768px picker](evidence/AID-166/distributions-768-households.png),
[1024px list and local creation notice](evidence/AID-166/distributions-1024-long-round-list.png),
[1440px list](evidence/AID-166/distributions-1440-list.png) and
[1440px creation review](evidence/AID-166/distributions-1440-review.png).
The captures show the demo workspace with synthetic records. Protected
submission outcomes were exercised in component tests.
