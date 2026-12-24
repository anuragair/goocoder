# RepoBrain

**[Open the live app](https://repobrain-handover.vercel.app/) · [Inspect a repository](#try-it-with-a-real-repository) · [Architecture](#architecture) · [Run locally](#run-locally)**

RepoBrain turns a GitHub commit into a handover that a receiving developer can verify and a client can accept. Engineers can trace documentation back to source lines, record setup problems and publish a reviewed copy that keeps internal notes private.

[![RepoBrain public repository inspector with a GitHub URL input and an overview of the delivery workflow](docs/screenshots/home.png)](https://repobrain-handover.vercel.app/)

## Try it with a real repository

1. Open [RepoBrain](https://repobrain-handover.vercel.app/) and paste `https://github.com/sindresorhus/p-limit`. Click **Inspect repo**. You can open matching setup guides, manifests, workflows and tests without an account.
2. Choose **Start a handover**, create a workspace and confirm the import. When the repository is ready, open **Ask RepoBrain** and ask **What does clearQueue do?**
3. Follow a citation to the exact source lines. Open **Documentation** to generate a six-section draft for the same snapshot.

The public inspector checks filenames. The signed-in workspace indexes source code. The hosted app returns source excerpts by default. To generate prose, add a personal OpenAI, Google Gemini or Anthropic key in [Settings](https://repobrain-handover.vercel.app/settings). The selected provider receives relevant excerpts and bills your account.

![A query about clearQueue with citations to index.js, recipes.md and readme.md in p-limit](docs/screenshots/chat.png)

<details>
<summary>More screenshots from the live app</summary>

| Public inspection | Workspace activity |
| --- | --- |
| [![The inspector lists files at a specific GitHub commit](docs/screenshots/inspect.png)](docs/screenshots/inspect.png) | [![Workspace dashboard showing an indexed repository and recent questions](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png) |

The screenshots use [p-limit at a8a6fbec](https://github.com/sindresorhus/p-limit/tree/a8a6fbec4e0e866d6d779b10889bb4f5567e70eb). A new import resolves the current default branch, so counts and line numbers can change.

</details>

## From code review to client acceptance

| Participant | Responsibility |
| --- | --- |
| Workspace owner | Invite teammates, assign roles and grant repository access. |
| Author | Draft architecture, setup, deployment, two workflows and troubleshooting. Check the citations and surface missing information. |
| Owner or admin | Review each section, separate client text from private notes and publish a frozen revision. |
| Receiving developer | Verify a clean checkout, record elapsed time and flag missing steps or blockers. |
| Client approver | Confirm account transfers, acknowledge exceptions and accept the revision or return it for changes. |

Critical setup blockers and unconfirmed transfers prevent acceptance. An accepted delivery includes the commit, approvals, verification history and decision. The client can download JSON or print a PDF. Later commits mark earlier deliveries as superseded while preserving the accepted copy.

## Architecture

The React app and Express API share an origin. The browser can inspect public GitHub metadata directly. Workspace requests go through session, role and repository checks before the server retrieves source.

![Hosted architecture connecting React, the Express API, leased background tasks, GitHub, Turso and optional model providers](docs/diagrams/hosted.svg)

| Component | Public deployment | Self-hosted deployment |
| --- | --- | --- |
| Web client | React, Vite, Tailwind CSS | Same client |
| API | Express on Vercel | Node.js and Express |
| Persistence | Turso / libSQL with BSON documents and conditional writes | MongoDB and Mongoose |
| Background work | Vercel `waitUntil` with database leases | BullMQ worker and Redis |
| Search | Keyword ranking and cosine similarity over hashed term counts | Local development mode or provider embeddings with optional Atlas Search |

The hosted app supports manual sync for public GitHub repositories. Each workspace can connect five repositories. Each import allows up to 150 eligible files, 1.5 MB of source and 600 chunks. Self-hosted installations can configure a [GitHub App](docs/phase-2-indexing.md) for webhook sync and repository-specific permissions.

### How citations work

![Two retrieval rankings feed reciprocal rank fusion, bounded evidence selection, response generation and source verification](docs/diagrams/retrieval.svg)

The retriever combines two rankings, removes overlapping line ranges and assigns evidence IDs to up to ten chunks. The model must cite those IDs. Invalid output gets one repair attempt. Reviewers still check whether a cited passage supports the claim.

Explore the [indexer](packages/server/src/services/ingestion.service.js), [retrieval and validation logic](packages/server/src/services/grounding.js), [draft worker](packages/server/src/services/documentation.js) and [delivery checks](packages/server/src/routes/deliveries.routes.js).

## Run locally

Use Node.js 24, npm, MongoDB and Redis. Start the two database services on their default local ports, then run these commands from a terminal.

```sh
git clone https://github.com/anuragair/goocoder.git
cd goocoder
npm ci
cp .env.example .env
npm run dev
```

Open [localhost:5173](http://127.0.0.1:5173/). The development command starts the client, API and worker. The default `LOCAL_INDEX=true` configuration supports indexing and source extraction without a paid model.

To enable personal provider keys, generate a secret with `openssl rand -hex 32`, set `PROVIDER_ENCRYPTION_KEY` in the root `.env` and restart the API and worker. Keep this value private and persistent. Users manage their own model credentials in Settings.

## Verification

| Command | What it checks |
| --- | --- |
| `npm run build` | Production frontend build |
| `npm test` | Access, indexing, provider adapters, review and delivery on a temporary MongoDB database |
| `npm run test:sql` | The same regression suite against in-memory libSQL on macOS or Linux |
| `npm run eval:offline` | Retrieval, abstention and citation structure on 60 synthetic questions |

Set `MONGOMS_SYSTEM_BINARY` to the absolute path of an installed `mongod` to avoid downloading a test binary. Provider tests use simulated responses. The [evaluation guide](docs/phase-3-documentation.md) separates offline checks from live model and human review.

## Engineering guides

- [Workspace roles, invitations and session access](docs/access.md)
- [GitHub App setup and revision indexing](docs/phase-2-indexing.md)
- [AI providers, evidence and evaluation](docs/phase-3-documentation.md)
- [Client review, API permissions and acceptance](docs/phase-4-delivery.md)
- [Hosting, limits and release verification](docs/hosted-release.md)
