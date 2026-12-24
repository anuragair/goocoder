# Hosted release

[RepoBrain](https://repobrain-handover.vercel.app/) serves the client and API from a single HTTPS origin. The public inspector requests a commit and file tree directly from GitHub in the browser. No sample project is loaded.

## Deployment ownership

The live site uses a CLI deployment from the workspace. Publishing a commit to [anuragair/goocoder](https://github.com/anuragair/goocoder) does not automatically deploy the site. For your own deployment, link a Vercel project and a dedicated Turso database.

Keep TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in the project's production environment. The separate, sensitive PROVIDER_ENCRYPTION_KEY is required to recover personal credentials. Preserve it across deployments. Losing or replacing the key requires re-entering saved credentials unless records have been migrated.

Run the checks in the README before deploying from the root. Confirm the linked project with `vercel project inspect`. Publish with `vercel deploy --prod`. Verify the stable domain, signup, import, chat and draft review. Check that /api/health responds successfully and that /api/repos rejects requests without a session.

## Hosted execution

The serverless entry point initializes the SQL adapter before forwarding requests to Express. The adapter uses Mongoose validation and casting, stores BSON with indexed tenant and snapshot keys, and supports the query operations used by RepoBrain. It uses SQL unique constraints and conditional version updates to prevent lost writes. It implements a subset of collection operations. Run both test suites when changing queries. Chunks are compressed at rest and decoded for the requested snapshot. Source ranking runs inside the function.

The hosted API schedules work with waitUntil. Jobs claim leases against the specific repository generation or draft ID. Polling the relevant page can restart abandoned work after a lease expires. Keep the page open during a long import. Self-hosted workers use the MongoDB and Redis path. No local database or local API process is required by the public site.

Public repositories use manual sync. The hosted import budget is five repositories per workspace, 150 eligible files, 1.5 MB of eligible source and 600 chunks per import. Anonymous GitHub requests can be rate limited. A large index can also exceed serverless runtime or response limits. The public inspector can list larger repositories than the import budget.

Use DELIVERY_WORKSPACES=off to pause new delivery writes while keeping historical receipts accessible. An explicit list of comma-separated workspace IDs limits the feature to that cohort. Redeploy after changing variables. To roll back, promote a compatible previously verified deployment and retest authentication and exports. A code rollback does not restore the database.

## Verification evidence

A signed-out Chrome session inspected the real [p-limit revision](https://github.com/sindresorhus/p-limit/tree/a8a6fbec4e0e866d6d779b10889bb4f5567e70eb). The inspector found 16 files. A new account imported that revision, indexed 161 chunks, queried concurrency, followed the citation metadata and generated six sections with 15 source references in extract mode. Dashboard history persisted across navigation.

An isolated second account joined as a viewer. The API denied access to the internal draft. A mobile-sized browser acknowledged a setup exception, accepted the shared copy and downloaded the JSON receipt. The exported sections excluded the internal notes. Both test accounts and their workspace records were removed. These were release checks, not customer usage statistics.

The automated suite passed on MongoDB and libSQL. Provider adapter tests simulate provider responses. A separate production browser run with a personal Gemini key used `gemini-3.1-flash-lite` on the same p-limit revision. It generated all six sections in 35.4 seconds, with 23 claims, 33 citations and 11 open questions. The deployment section asked for missing evidence. All citation links and excerpts matched the pinned source. The browser also exported the draft to PDF, saved a review note, reloaded it and reopened the review.

Review caught a distinction that link checks miss. The first draft treated the [CI matrix](https://github.com/sindresorhus/p-limit/blob/a8a6fbec4e0e866d6d779b10889bb4f5567e70eb/.github/workflows/main.yml) as a runtime requirement. The [package manifest](https://github.com/sindresorhus/p-limit/blob/a8a6fbec4e0e866d6d779b10889bb4f5567e70eb/package.json) declares Node.js `>=20`. The setup query now retrieves runtime declarations and asks the model to report CI versions separately. Check these distinctions during review.

This single repository check leaves broader model quality, private GitHub App access, full database disaster recovery, sustained load and commercial customer onboarding outside the verified scope.

## Résumé wording

Built and deployed a React and Express application that indexes GitHub commits, cites source lines in handover drafts, and enforces role-based client review and acceptance. Integrated optional OpenAI, Gemini and Anthropic generation with encrypted per-user credentials.

For a technical interview, open a cited line and explain how a new commit makes an older handover stale while preserving the accepted receipt.
