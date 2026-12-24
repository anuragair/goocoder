# GitHub App and repository indexing

## Run locally

Set MONGODB_URI and REDIS_URL in the root .env and use the same database and configuration for the API and worker. Run npm ci and npm run dev from the root. Open /repos as an owner or admin. Select Connect Repository, choose a public URL and submit. For example, use https://github.com/octocat/Hello-World. Public URLs use manual sync.

For development without a provider key, set LOCAL_INDEX=true in both processes. This profile hashes word counts into 768 buckets for local similarity search. AI answer generation still requires a provider. With LOCAL_INDEX=false, configure AI_PROVIDER, its API key and compatible models. Sync again after a profile change. Legacy chunks without snapshot IDs are excluded from retrieval. Resync public repositories and reconnect private ones through an authorized installation. Retire old PATs and review any legacy stored source before production use.

## Register an App

1. In GitHub developer settings, create a GitHub App. Configure the browser callback as the exact frontend origin followed by /repos. Enable request user authorization during installation. The browser must return to the same signed-in host. Use a public HTTPS endpoint for the API webhook at /api/v1/integrations/github/webhooks. Choose JSON and generate a strong webhook secret.
2. Give read access to repository contents and metadata. For organization installations also enable read access to organization members to verify the installing user is an organization owner. Subscribe to push and repository events. Handle installation and installation repository events. Select specific repositories during installation.
3. Set GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GITHUB_PRIVATE_KEY and GITHUB_WEBHOOK_SECRET in server configuration. Use a PEM signing key with escaped newlines or a multiline quoted value. Set APP_ORIGIN in production. Keep signing keys and secrets out of client builds and version control. Restart both services.
4. The RepoBrain workspace owner selects Install GitHub App. After authorization, choose the linked account in the source selector and select a repository. Admins can connect from an existing workspace installation. Private repositories are hidden by default. Enable ALLOW_PRIVATE_INDEXING=true in both services only after approving the source and provider data flows. Path and text filters are heuristic.
5. Push a change to the default branch. In GitHub's delivery log confirm a 204. Check the active commit in RepoBrain, inspect the revision list and replay the delivery to check deduplication. Test removal on a disposable repository. Disconnect removes its chunks and associated query logs. Unlinking in RepoBrain clears the workspace binding. Uninstall in GitHub to revoke the App there.

## Operations

The repository record contains the pending generation, active snapshot, recent history, and up to 200 push or request receipts. A worker polls pending generations every three seconds and sends deterministic jobs to BullMQ. Each attempt stages a separate snapshot, checks the lease and atomically updates the active pointer. Failed attempts retry up to three times with backoff. An expired three-minute lease allows a replacement generation. A later push resolves the current GitHub default branch head. Prior snapshots remain outside retrieval. Hourly cleanup removes inactive chunks older than seven days from creation. History shows up to ten publication records.

The pilot accepts up to 1,000 eligible files and 10 MB of eligible blobs per import. It skips oversized files above 256 KB, sensitive paths, likely binary data and excessively long lines. Inspect ingestionProgress for exclusions and errors. On failure check GitHub access, provider configuration and worker logs before requesting another sync.

The browser uses /api/repos. The alias /api/v1/repositories accepts installationId and providerRepoId on POST. POST /api/v1/repositories/{id}/index-runs with an empty JSON object and Idempotency-Key returns a runId. GET /api/v1/index-runs/{runId} returns the current run or superseded status while its receipt remains available.

## Atlas configuration

For Atlas set ATLAS_VECTOR_INDEX=true on both processes after creating both indexes on codechunks. Create vector_index with a cosine vector field on embedding matching the selected dimensions and filter fields on organizationId and snapshotId. Create the Atlas Search index source_index with snapshotId mapped as objectId and content and filePath mapped as strings. Publication probes both indexes for snapshot visibility. The default local mode uses MongoDB reads and process-local cosine scoring for small projects.

## Verification

Run node --test packages/server/test-access.js packages/server/test-index.js. Tests use an isolated MongoDB instance, simulated GitHub and model responses, and signed fixture deliveries. Use MONGOMS_SYSTEM_BINARY to select an installed mongod.

GitHub references for [registration](https://docs.github.com/en/apps/maintaining-github-apps/modifying-a-github-app-registration), [installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) and [webhook validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries).
