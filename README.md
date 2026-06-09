# 🧠 RepoBrain

> AI-powered codebase intelligence for engineering teams.

RepoBrain ingests your repositories, infrastructure files, and commit history — then lets your team query everything in natural language.

## Features

- **🔗 GitHub Integration** — Connect repos via URL, automatic file tree traversal
- **🧩 Smart Code Chunking** — AST-based extraction of functions, classes, and methods
- **🏗️ Infrastructure Awareness** — Parses Dockerfiles, K8s manifests, Nginx configs 
- **🤖 AI-Powered Q&A** — RAG pipeline with Gemini embeddings + Gemini 2.5 Flash
- **🔍 Vector Search** — MongoDB Atlas Vector Search for semantic code discovery
- **📊 Dashboard** — Beautiful dark-mode UI with real-time ingestion progress
- **🔐 Auth & Teams** — JWT auth, organizations, role-based access

## Quick Start

### Prerequisites

- Node.js 20+
- MongoDB Atlas account (free M0 cluster works)
- Google AI Studio API key ([aistudio.google.com](https://aistudio.google.com))
- Docker & Docker Compose (optional, for local MongoDB/Redis)

### 1. Clone & Install

```bash
git clone <repo-url>
cd repobrain
cp .env.example .env
# Edit .env with your keys
npm install
```

### 2. Configure Environment

Edit `.env` with your credentials:

```env
MONGODB_URI=mongodb+srv://...
JWT_SECRET=your-secret-key
GEMINI_API_KEY=your-gemini-api-key
GITHUB_PAT=ghp_your-token  # optional, for private repos
REDIS_URL=redis://localhost:6379
```

### 3. Start Development

```bash
# Start MongoDB + Redis via Docker
docker compose up mongo redis -d

# Start both server and client
npm run dev
```

- **Client**: http://localhost:5173
- **Server**: http://localhost:5000
- **API Health**: http://localhost:5000/api/health

### 4. Using Docker Compose (Full Stack)

```bash
docker compose up --build
```

## Architecture

```
Client (React + Tailwind) → API (Express) → Ingestion Pipeline
                                           ├── GitHub API
                                           ├── Code Chunker (AST)
                                           ├── Infra Parser
                                           └── Embeddings (Gemini)
                                                    ↓
                                           MongoDB Atlas
                                           (Vector Search + Operational)
                                                    ↓
                                           RAG Query → Gemini LLM → Response
```

## Tech Stack

| Layer | Technology |
|:------|:-----------|
| Frontend | React 19, Tailwind CSS v4, Vite 6 |
| Backend | Node.js 20, Express |
| Database | MongoDB Atlas (Vector Search) |
| AI | Gemini Embeddings + Gemini 2.5 Flash |
| Queue | BullMQ + Redis |
| Auth | JWT + bcrypt |
| Container | Docker |

## API Endpoints

| Method | Path | Description |
|:-------|:-----|:------------|
| POST | `/api/auth/register` | Register + create org |
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/me` | Current user |
| GET | `/api/repos` | List connected repos |
| POST | `/api/repos` | Connect a repo |
| POST | `/api/repos/:id/sync` | Re-ingest a repo |
| DELETE | `/api/repos/:id` | Delete a repo |
| POST | `/api/query` | Ask a question (RAG) |
| GET | `/api/query/history` | Query history |
| GET | `/api/admin/stats` | Dashboard stats |

## License

MIT
