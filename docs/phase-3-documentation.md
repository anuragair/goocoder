# Phase 3 operator guide

## Setup

New Gemini configurations use `gemini-3.1-flash-lite`. An existing personal selection keeps its saved model ID. To switch, choose **Replace key** in Settings, enter the new model ID and key, and click **Save and use**. Self-hosted servers can set `LLM_MODEL` to override the server default.

1. Finish [repository indexing](phase-2-indexing.md). Run MongoDB and Redis.
2. Generate a persistent secret with `openssl rand -hex 32` and set `PROVIDER_ENCRYPTION_KEY` in the API and worker environments. Use the same value on every instance. Keep it separate from database backups. Changing it without migrating records requires users to re-enter their keys. Leave the setting empty to disable saving credentials on a fresh installation.
3. Run `npm run dev`. Use HTTPS outside localhost. Exclude request bodies and provider headers from logs and tracing.
4. In Settings choose Add key, check the model ID against your account, enter the key and choose Save and use. Active indicates selection. The first generation checks provider access. Replace key updates both the model and secret. Remove deletes the stored credential and returns to server defaults if it was active. Revoke compromised credentials directly at the provider.

Keys are personal across workspaces. MongoDB stores AES-256-GCM ciphertext with a random IV and authenticated user and provider identifiers. The API returns saved status and model names. Chat and draft generation send the request and retrieved source excerpts to the selected provider, which may charge the user. Only use approved providers for the repository. Indexing and query embeddings retain the server configuration. In development with LOCAL_INDEX=true and no active personal key, retrieval uses local hashed vectors and responses quote source lines.

## Review

Owners, admins and assigned members can generate drafts for an active snapshot. Each request pins the commit and records the prompt hash, schema, topics, retrieval version and model. The worker retrieves up to ten non-overlapping chunks within 12,000 source characters per section. Lexical and vector rankings are combined by reciprocal rank fusion. Atlas deployments need a Search index named source_index with snapshotId as objectId and content and filePath as strings in addition to the vector index.

The worker checks access and snapshot currency throughout generation. It retries invalid structured output once. A valid evidence ID establishes provenance but cannot establish that the text supports a conclusion. Inspect the cited lines, verify commands in an isolated environment, and resolve questions with the owner. Owners and admins can save corrections or mark individual sections reviewed. Reload after a conflicting edit. Regenerate stale drafts against the current snapshot. Print / Save PDF exports the selected draft. Review exported code excerpts before sharing. Client acceptance is separate.

If Gemini returns HTTP 503, the worker retries that section after one second and then two seconds. It rechecks access before each request. Each section has a single formatting repair and up to two additional calls for temporary overload. An exhausted retry budget fails the draft. Quota and authentication errors require separate action.

## Evaluation

Run `node packages/server/evals/run.js` from the repository root. The synthetic pilot has 40 direct questions, ten workflows and ten unknowns. Retrieval recall averages the fraction of expected chunks in the first ten results per answerable question.

| Local baseline | Result |
| --- | --- |
| Hybrid recall at ten | 98% |
| Unknowns correctly left unanswered | 9 of 10 |
| Structurally valid outputs | 60 of 60 |
| Claims quoted from an expected fixture | 52 of 58 |

Two workflows missed required context around invitation checks and cache invalidation. The extractor also answered an unsupported outage question. One answerable workflow had no claims. The precision measure ignores missing claims. These results only cover synthetic data and local extraction.

For an optional paid run, set EVAL_PROVIDER (openai, gemini or anthropic), EVAL_MODEL and EVAL_API_KEY privately in the process environment. Run `node packages/server/evals/run.js --live`. This sends synthetic examples to the model using local retrieval, with up to two calls per example plus the Gemini overload retries described above. Retain the output with the dataset digest and model configuration. Score every claim against its cited lines, count unsupported claims and record missing steps separately.

Before release, repeat on approved representative repositories with production retrieval. Require at least 85% recall and abstention, 100% valid references and at least 90% human-confirmed claim support. Live and human review remain pending.
