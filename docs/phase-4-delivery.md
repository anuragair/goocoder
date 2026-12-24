# Phase 4 pilot guide

The public portfolio deployment is available for evaluation. Review the rollout checks below before using it with customer data.

## Run a handover

1. In Workspaces the owner invites the client as a viewer with no repository grants. Share the one-time invitation privately. Invite the receiving developer as a member if needed. Both must join before assignment.
2. In Documentation, choose the active snapshot and inspect each citation. Fill in Client text with verified instructions. Resolve questions in the internal note and mark each section reviewed. Reopen a section to edit it. Save note clears approval. If a concurrent edit wins, copy outstanding edits before reloading.
3. An owner or admin opens Prepare client delivery, checks all six sections, and supplies client and developer emails, support contact and required providers. The publisher is the outgoing party. An owner can also verify setup for a rehearsal. Assign a separate developer for an independent check.
4. Share in portal creates a frozen delivery. The app sends no emails. Recipients sign in to the same workspace and open Deliveries. Select Refresh to see work performed by another user. A later draft edit cannot retract an existing copy. Withdraw outstanding copies before sharing corrections.
5. The developer checks out the displayed commit in a fresh environment. Record elapsed minutes, prerequisites, undocumented steps, and findings. A critical blocker requires a new successful check documenting its resolution. A remaining noncritical exception needs client acknowledgment. All check history is retained.
6. Transfer accounts at each provider. The assigned client records ticket references, checks the guide and either returns it with reasons or explicitly accepts. Returned copies are closed. For corrections publish another reviewed copy. The last setup result governs readiness.
7. Download the accepted JSON receipt or use Print / Save PDF. The delivery ID distinguishes copies even if the draft revision number matches. Save the receipt with the customer record. An earlier commit becomes superseded when the repository advances. Regenerate and manually review all sections for the new snapshot.

## Boundaries and API

The API stores deliveries separately from drafts. The shared record contains approved client text, names, support contact, commit, revision, dates, transfer records, verification history and decision. It excludes generated excerpts, internal notes, source links and provider keys. All participant-entered fields in the delivery are shared. Common secret patterns are rejected, but human review is essential. Never paste credentials, private links or code. The receipt records an in-app decision and has no cryptographic signature.

All paths below are relative to `/api/v1/deliveries`. Use the existing session, workspace and browser request headers.

| Method and path | Permission and effect |
| --- | --- |
| GET / | Managers see workspace copies. Other users see only deliveries assigned to their active membership. |
| GET /pilot | Managers see retained draft counts, reported draft tokens, pending and accepted totals, average minutes from sharing to acceptance and warnings. |
| POST / | Manager sends draftId, clientEmail, developerEmail, support and transfers as an array of provider names. If-Match is the draft version. |
| POST /{id}/verify | Assigned developer sends outcome (passed, blocked or exception), minutes and details. |
| POST /{id}/confirm | Assigned client sends transferId and reference. |
| POST /{id}/return | Assigned client sends reason. |
| POST /{id}/accept | Assigned client sends confirmed set to true and exceptions set to true if required. |
| POST /{id}/withdraw | Manager closes an outstanding delivery and removes recipient access. |
| GET /{id}/export | Current authorized participants download an accepted receipt directly. |

Action requests use If-Match with the delivery version. A conditional MongoDB save protects concurrent decisions. A 412 requires refreshing the record. A 409 indicates a state conflict. A membership replacement invalidates the old assignment. Repository currency and membership are checked separately from the delivery write. Production hardening should address concurrent cross-collection changes.

Disconnect removes source drafts. Separately shared records survive disconnect and become historical. To revoke recipient access remove their membership. Agree retention, purge and exported-file handling with the customer before rollout.

## Operating the pilot

Set DELIVERY_WORKSPACES to a comma-separated list of approved workspace IDs on API instances and restart them. Unset enables local development and the hosted Vercel app. Other production installations default to disabled. Set it to off and restart to pause publication and decisions everywhere. Managers can still withdraw pending copies. Confirm that a new share fails and previously accepted exports remain accessible to authorized users. This switch governs deliveries only.

Review Deliveries as a manager. For three consecutive failed drafts, pause rollout and inspect provider configuration, worker health and index readiness. For critical setup blockers contact the assigned developer. These are in-app warnings on refresh. Draft token counts exclude chat, embedding charges and unreported calls. Check actual spend with the provider.

## Local verification and release gates

Run npm run build and the following from the repository root with MongoDB available to mongodb-memory-server.

```sh
node --test packages/server/test-access.js packages/server/test-index.js packages/server/test-docs.js
node packages/server/evals/run.js
```

The six automated tests passed locally. Coverage includes access isolation, frozen content, review conflicts, paused rollout, transfer ownership, exception consent, return, withdrawal, historical reads and unauthorized downloads. Twelve concurrent reads of a synthetic accepted receipt completed in 24 ms in one local run. A BSON round trip in an isolated temporary database reproduced the accepted export and retained access restrictions. Chrome exercised desktop publication and mobile-sized client acceptance with synthetic accounts and a public fixture.

Before production, rehearse a full backup restore in isolated staging, reapply revoked memberships, compare receipts, exercise realistic concurrent loads, test rollback and record recovery times. Complete live AI evaluation, customer review, cost limits, a named support owner and the founder's rollout decision. The local drill measures a single record and cannot establish production capacity or recovery objectives.
