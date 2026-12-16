# OmniDoc AI

Ask questions about your own PDFs and get streamed answers with document and page references.

OmniDoc AI is a Retrieval-Augmented Generation (RAG) application built with a **FastAPI** backend and a **React** frontend. It combines ChromaDB vector search, BM25 keyword search, Reciprocal Rank Fusion and CrossEncoder reranking.

> **Naming:** the repository is `OMNIDOC-AI`, but the API and web UI currently display **DocInsight AI**. The legacy Streamlit prototype calls itself **Cognis**.

> [!WARNING]
> **A fresh clone does not run end to end without extra steps.**
> 1. `backend/app/db/schema.sql` does not match the SQL queries in the backend, so registration fails with HTTP 500. Use the [compatible local schema](#3-create-the-database) below.
> 2. The React registration form sends `name`, but the API requires `full_name`, so sign-up from the UI returns HTTP 422. [Register through the API](#7-create-your-first-account) instead.
> 3. `backend/requirements.txt` omits `rank_bm25` and `sentence-transformers`. [Install them separately](#2-install-backend-dependencies).
> 4. Deleting a document does **not** remove its chunks from ChromaDB or BM25, so it can still be retrieved and cited.

---

## Contents

- [Overview](#overview)
- [Technology stack](#technology-stack)
- [System architecture](#system-architecture)
- [Backend architecture](#backend-architecture)
- [Frontend architecture](#frontend-architecture)
- [Document ingestion](#document-ingestion)
- [Retrieval pipeline](#retrieval-pipeline)
- [Prompting and generation](#prompting-and-generation)
- [Streaming with SSE](#streaming-with-sse)
- [Authentication](#authentication)
- [Database](#database)
- [API reference](#api-reference)
- [Installation](#installation)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [Feature status](#feature-status)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Engineering decisions](#engineering-decisions)
- [Legacy Streamlit prototype](#legacy-streamlit-prototype)
- [Verification notes](#verification-notes)

---

## Overview

### Objectives

- Answer questions using **only** the content of the user's uploaded PDFs.
- Attach source filename and page number to answers.
- Combine meaning-based and exact-term retrieval, so identifiers such as `E-1043` are not lost.
- Scope documents, search results and conversations to the authenticated user.
- Stream answers as they are generated.

### Two applications in one repository

| Application | Location | Status |
|---|---|---|
| **FastAPI + React** | `backend/`, `frontend/` | Current. This README describes it. |
| **Streamlit prototype** | Root-level `*.py` files | Legacy and independent. See [Legacy Streamlit prototype](#legacy-streamlit-prototype). |

The two do not share code, accounts or databases.

---

## Technology stack

| Layer | Technology |
|---|---|
| API | FastAPI, Uvicorn, Pydantic v2, pydantic-settings |
| Database | PostgreSQL, `psycopg` 3 (hand-written SQL, no ORM) |
| Authentication | PyJWT (HS256), `pwdlib` with Argon2 |
| PDF processing | PyMuPDF; optional Tesseract OCR (`pytesseract`, Pillow) |
| Chunking | LangChain `RecursiveCharacterTextSplitter` |
| Embeddings | `text-embedding-3-small` (1536 dimensions) via OpenRouter, using the `openai` SDK |
| Vector store | ChromaDB (persistent, cosine space) |
| Keyword search | `rank_bm25` (`BM25Okapi`) |
| Reranking | `sentence-transformers` CrossEncoder, `cross-encoder/ms-marco-MiniLM-L-6-v2`, CPU |
| Answer generation | OpenAI-compatible Chat Completions API (intended: OpenRouter), via `urllib` |
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS 4 |
| Frontend libraries | TanStack Query, React Router 6, react-markdown, remark-gfm, sonner, lucide-react |

---

## System architecture

```mermaid
flowchart LR
    U["User"] --> FE["React SPA<br/>Vite, port 5173"]
    FE -->|"REST + JWT"| API["FastAPI<br/>port 8000"]
    API -->|"SSE stream"| FE

    API --> PG[("PostgreSQL<br/>users, documents,<br/>conversations, messages")]
    API --> FS[("Local disk<br/>PDF files")]
    API --> CH[("ChromaDB<br/>chunks + vectors")]
    API --> BM["BM25 index<br/>in process memory"]
    API --> CE["CrossEncoder<br/>local CPU"]

    API -->|"embeddings"| OR["OpenRouter"]
    API -->|"chat completions"| LLM["OpenAI-compatible<br/>LLM endpoint"]
```

---

## Backend architecture

| Layer | Path (under `backend/app/`) | Responsibility |
|---|---|---|
| Entry point | `main.py` | App creation, CORS, router mounting under `/api/v1` |
| API | `api/v1/` | HTTP routes: health, auth, documents, chat |
| Core | `core/` | Settings, password hashing, JWT, current-user dependency |
| Schemas | `schemas/` | Pydantic request and response models |
| Services | `services/` | File storage, ingestion task, RAG orchestration, LLM provider |
| Repositories | `repositories/` | Parameterized SQL |
| RAG | `rag/` | Parsing, chunking, embeddings, vector store, BM25, hybrid retrieval, prompts |
| Database | `db/` | Connection dependency, schema, initializer |

Design points:

- `get_db` opens a **new PostgreSQL connection per request**. There is no pool.
- Ingestion runs as a FastAPI `BackgroundTasks` job in the API process. There is no external queue.
- Settings are read from the `.env` file in the **repository root**.

---

## Frontend architecture

| Path (under `frontend/src/`) | Responsibility |
|---|---|
| `main.tsx` | Auth bootstrap, routes, React Query provider, error boundary, toasts |
| `pages/AuthPage.tsx` | Login and registration form |
| `pages/ChatPage.tsx` | Layout: sidebar, chat, documents panel, upload dialog |
| `components/Chat.tsx` | History, pending answer, streaming, stop and retry |
| `components/Composer.tsx` | Input box (Enter sends, Shift+Enter adds a line) |
| `components/Message.tsx` | Markdown rendering, source chips, copy button |
| `components/Sidebar.tsx` | Conversation list, search, date grouping, delete, logout |
| `components/Documents.tsx` | Document list, status, index or retry, delete |
| `components/Upload.tsx` | Drag-and-drop multi-PDF upload with progress |
| `components/Welcome.tsx` | Starter prompts |
| `services/` | Endpoint map, fetch wrapper, API functions, SSE parser, types |

### User flow

```mermaid
flowchart TD
    A["Open app"] --> B{"Stored token<br/>valid via /auth/me?"}
    B -->|No| C["/login or /register"]
    C --> D["Chat page"]
    B -->|Yes| D
    D --> E["Upload PDFs"]
    E --> F["Ingestion starts automatically"]
    F --> G["Documents panel polls every 2 s<br/>while processing"]
    D --> H["Ask a question"]
    H --> I["Answer streams with source chips"]
    I --> J["URL becomes /c/:id"]
```

- **Routes:** `/login`, `/register`, `/`, `/c/:id`.
- **Token storage:** `sessionStorage` by default, or `localStorage` when "Remember me" is checked (key `docinsight_token`).
- **Session expiry:** a 401 on an authenticated request clears the token and returns to login.
- **Upload limit:** the UI enforces 25 MB, matching the backend default. It is hardcoded in `Upload.tsx`.

---

## Document ingestion

Upload and ingestion are **separate API calls**. The React UI makes both.

```mermaid
flowchart TD
    A["POST /documents/upload"] --> B{"Valid .pdf name, content type,<br/>%PDF- header, within size limit?"}
    B -->|No| X["400 or 413<br/>partial file removed"]
    B -->|Yes| C["Save as data/pdfs/USER_ID/DOC_ID.pdf<br/>compute SHA-256"]
    C --> D["Insert row, status = uploaded"]
    D --> E["POST /documents/ID/ingest"]
    E --> F["status = processing<br/>return 202"]
    F --> G["Background task"]
    G --> H["PyMuPDF: extract text page by page"]
    H --> I["Clean text, append table rows"]
    I --> J{"Page has no text<br/>and OCR enabled?"}
    J -->|Yes| K["Tesseract OCR"]
    J -->|No| L["Chunk each page"]
    K --> L
    L --> M["Extract regex metadata"]
    M --> N["Embed in batches of 64"]
    N --> O["Upsert into ChromaDB"]
    O --> P["Rebuild this user's BM25 index"]
    P --> Q["status = indexed"]
    G -.->|"any exception"| R["status = failed"]
```

### PDF parsing

`rag/document_parser.py` works page by page:

1. `page.get_text()` extracts the text layer.
2. Cleanup removes null bytes, rejoins hyphenated line breaks, joins wrapped lines and collapses extra whitespace.
3. If `TABLE_EXTRACTION_ENABLED` (default `true`), rows from PyMuPDF's `find_tables()` are appended as `cell | cell | cell`. Table text can therefore appear twice.
4. If `OCR_ENABLED` (default `false`) and the page is still empty, it is rendered at 180 DPI and passed to Tesseract. OCR failures are silent.

The cleaner also contains one **document-specific rule**: if a page mentions "percentage absorption by weight", fixed absorption formulas are appended to its text. This injects content that may not be in the PDF and should be removed for general use.

### Chunking

| Parameter | Value |
|---|---|
| Splitter | `RecursiveCharacterTextSplitter` |
| Chunk size | 800 **characters** |
| Overlap | 100 characters |
| Separators | `"\n\n"`, `"\n"`, `". "`, `" "`, `""` |

Chunks never cross page boundaries, which keeps page citations simple. Each chunk stores `document_id`, `user_id`, `source` (original filename), `page` and `chunk_index`. Its ID is `{document_id}:p{page}:c{chunk_index}`.

### Metadata extraction

Regular expressions look for `plant`, `floor`, `asset_type`, `department`, `machine`, `document_type` and `date` on each page and attach the values to its chunks. The chat API **does not currently apply these as query filters**.

### Embeddings and ChromaDB

| Item | Value |
|---|---|
| Provider | OpenRouter (`https://openrouter.ai/api/v1`, hardcoded in `rag/embeddings.py`) |
| Model | `OPENAI_EMBEDDING_MODEL` |
| Dimensions | 1536 (hardcoded and validated) |
| Batch size | 64 |
| Storage | `PersistentClient` at `CHROMA_PATH` |
| Collection | `omnidoc_openai_v1` |
| Distance | Cosine (`hnsw:space`); similarity is computed as `1 - distance` |

`OPENAI_API_KEY` must therefore be an **OpenRouter key**, despite its name. Set the model to `openai/text-embedding-3-small`, which is OpenRouter's ID for it. The code default is misspelled (`opeanai/...`).

---

## Retrieval pipeline

```mermaid
flowchart TD
    Q["Question"] --> E["Query expansion<br/>original + 4 variants"]
    E --> P["Up to 4 parallel workers"]
    P --> V["Vector search<br/>20 candidates per query"]
    P --> B["BM25 search<br/>20 candidates per query"]
    V --> R["Reciprocal Rank Fusion<br/>k = 60"]
    B --> R
    R --> C{"Reranking enabled?"}
    C -->|Yes| X["CrossEncoder scores every<br/>fused candidate against the<br/>original question"]
    C -->|No| T["Take top K"]
    X --> T
    T --> G{"Evidence gate passes?"}
    G -->|No| N["Fixed 'I don't know' reply<br/>no LLM call"]
    G -->|Yes| PR["Build prompt and call LLM"]
```

"Candidates per query" is `max(RETRIEVE_CANDIDATES, top_k)`. The final `top_k` defaults to 6, and a request may set 1 to 30.

### Query expansion

Expansion is **deterministic template expansion**, not LLM paraphrasing:

```text
{question}
Details about {question}
Information related to {question}
Explain {question}
Technical information about {question}
```

With default settings each question produces 5 queries, 10 ranked lists and 5 embedding API calls. `QUERY_EXPANSION_MODE=llm` raises `NotImplementedError` in the backend, and `disabled` turns expansion off.

### BM25 keyword retrieval

BM25 ranks chunks by the query terms they contain, favouring rare terms and normalizing for chunk length:

$$
\text{score}(D,Q)=\sum_{q\in Q}\text{IDF}(q)\cdot\frac{f(q,D)\,(k_1+1)}{f(q,D)+k_1\left(1-b+b\,\dfrac{|D|}{\text{avgdl}}\right)}
$$

$$
\text{IDF}(q)=\ln\frac{N-n(q)+0.5}{n(q)+0.5}
$$

`f(q,D)` is the term frequency in the chunk, `|D|` the chunk length in tokens, `avgdl` the average length, `N` the number of chunks and `n(q)` the number containing the term. The library defaults apply (`k1 = 1.5`, `b = 0.75`, `epsilon = 0.25`); negative IDF values are replaced with `epsilon × average IDF`.

Implementation details:

- The tokenizer lowercases text and keeps `-`, `_` and `/` compounds together, so `E-1043` stays one token.
- There is no stemming or stop-word removal.
- Each user has a separate in-memory index, built on first use from ChromaDB and rebuilt after ingestion.
- Zero-score chunks are not filtered out and can enter fusion.

### Semantic vector retrieval

Each query is embedded and searched in ChromaDB with a mandatory `user_id` filter. Vector search can match paraphrases that share no words with the question.

### Hybrid retrieval and RRF

BM25 scores and cosine similarities are on different scales. RRF avoids comparing them by using only rank positions:

$$
\text{RRF}(d)=\sum_{r\in R}\frac{1}{k+\text{rank}_r(d)}
$$

`R` is the set of ranked lists containing chunk `d`, ranks start at 1, and `k = 60`. A chunk that ranks well across several methods and query variants rises to the top. For example, ranks 1 and 3 give `1/61 + 1/63 ≈ 0.0323`.

Duplicates are identified by `document_id`, page and chunk index.

### CrossEncoder reranking

Embedding search encodes the question and chunk separately. A CrossEncoder reads each **(question, chunk)** pair together, which is usually more accurate but too slow to run over a whole corpus. It is therefore applied only to the fused candidates.

- Model: `cross-encoder/ms-marco-MiniLM-L-6-v2`, on CPU.
- Loaded on first use and cached; the first request downloads it.
- Uses the original question, not the expanded variants.
- Affects ordering only. Its scores are not used by the evidence gate.

### Evidence gate

The final chunks pass if **any one** of them has:

- a semantic similarity of at least `MIN_RELEVANCE_SCORE` (0.45), **or**
- only a BM25 score to go on, and that score is above 0.

A chunk keeps the scores from the first list in which it appeared, so the BM25 condition applies to chunks first found by BM25. Because there is no stop-word removal, a shared common word can produce a positive score and let an unrelated question through.

---

## Prompting and generation

### Context construction

Each selected chunk is formatted as a labelled block, and blocks are joined by blank lines:

```text
[manual.pdf p.3]
<chunk text>
```

There is no token-budget trimming.

### Prompt design

`rag/prompt_builder.py` builds a single prompt that instructs the model to:

- answer using **only** the supplied context;
- use relevant values, table rows, formulas and worked steps;
- show inputs, substitution and units for calculations;
- name a missing value instead of inventing it;
- cite claims like `(file.pdf, p.3)`.

It is sent as one `user` message, with no system message and **no conversation history**. Follow-up questions such as "explain that further" have no context from earlier turns.

Continuation helpers (`build_continuation_prompt`, `needs_continuation`) exist but are not called by the backend.

The source chips list **every page in the final context**, not only those the model cited. Citations in the answer text are not validated.

### LLM integration

`services/llm_provider.py` posts to `{HOSTED_BASE_URL}/chat/completions` with `stream: true`.

| Parameter | Default |
|---|---|
| `temperature` | `0.0` |
| `max_tokens` | `2500` |
| Timeout | 60 s |

To use OpenRouter, set `HOSTED_BASE_URL=https://openrouter.ai/api/v1`, an OpenRouter key and a model ID. **Do this explicitly:** the code default is `https://api.openrouter.com/v1`, and `.env.example` points to OpenAI.

`MODEL_PROVIDER=local` is accepted by settings validation but not implemented in the backend.

---

## Streaming with SSE

`POST /api/v1/chat/stream` returns `text/event-stream`. The frontend reads it with `fetch` and a stream reader, because the browser's `EventSource` cannot send a POST body or an `Authorization` header.

| Event | Data |
|---|---|
| `meta` | `{ "conversation_id": "...", "sources": [{ "document_id", "source", "page" }] }` |
| `token` | `{ "content": "..." }` |
| `done` | `{ "message_id": "...", "conversation_id": "..." }` |
| `error` | `{ "detail": "..." }` |

```mermaid
sequenceDiagram
    participant UI as React
    participant API as FastAPI
    participant DB as PostgreSQL
    participant RAG as RAGService
    participant LLM as LLM API

    UI->>API: POST /chat/stream (Bearer JWT)
    API->>DB: Verify user, get or create conversation
    API->>DB: Save user message and commit
    API->>RAG: prepare_answer(question, user_id)
    RAG-->>API: prompt and sources
    API-->>UI: event: meta
    alt Evidence found
        API->>LLM: chat/completions (stream)
        loop Each delta
            LLM-->>API: content piece
            API-->>UI: event: token
        end
    else No evidence
        API-->>UI: event: token (fixed reply)
    end
    alt Non-empty answer
        API->>DB: Save assistant message and sources
        API-->>UI: event: done
        UI->>API: GET /chat/conversations/ID
    else Empty or failed
        API-->>UI: event: error
    end
```

Retrieval finishes **before** the stream opens. A retrieval or embedding failure therefore returns HTTP 503, after the user message has already been saved.

---

## Authentication

1. **Register:** the password (8 to 128 characters) is hashed with `PasswordHash.recommended()` (Argon2). Emails are trimmed and lowercased.
2. **Login:** an OAuth2 password form (`username` is the email) returns a bearer token.
3. **Token:** HS256 JWT with `sub` (user ID), `iat` and `exp`; 60-minute lifetime by default.
4. **Protected routes:** the token is decoded, the user is loaded from PostgreSQL, and inactive accounts receive 403.

There are no refresh tokens, server-side logout, token revocation, password reset, email verification or rate limiting. Logout removes the token from the browser only.

> [!CAUTION]
> `core/config.py` contains a **hardcoded fallback JWT secret** that is visible to anyone with the source. Always set your own `JWT_SECRET_KEY`, and treat the committed value as compromised.

---

## Database

This ER diagram shows the schema **the backend code queries**.

```mermaid
erDiagram
    users ||--o{ documents : owns
    users ||--o{ conversations : owns
    users ||--o{ conversation_messages : authors
    conversations ||--o{ conversation_messages : contains

    users {
        uuid id PK
        varchar full_name
        varchar email
        varchar hashed_password
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    documents {
        uuid id PK
        uuid user_id FK
        varchar filename
        varchar original_filename
        text storage_path
        varchar content_type
        bigint file_size
        varchar sha256
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }
    conversations {
        uuid id PK
        uuid user_id FK
        varchar title
        timestamptz created_at
        timestamptz updated_at
    }
    conversation_messages {
        uuid id PK
        uuid conversation_id FK
        uuid user_id FK
        varchar role
        text content
        jsonb sources
        timestamptz created_at
    }
```

Chunks and vectors live in ChromaDB, not PostgreSQL.

### Mismatch with the committed `schema.sql`

| In `schema.sql` | Expected by the repositories |
|---|---|
| `users.name` | `users.full_name` |
| `users.password_hash` | `users.hashed_password` |
| `documents.storage_key` | `documents.storage_path` |
| `documents.file_size_bytes` | `documents.file_size` |
| No `documents.filename` | `documents.filename` |
| Table `messages` | Table `conversation_messages` |

---

## API reference

Base path: `/api/v1`. Interactive docs: `/docs` and `/redoc`.

| Method | Path | Auth | Request | Success | Main errors |
|---|---|---|---|---|---|
| GET | `/` (no base path) | No | | 200 | |
| GET | `/health` | No | | 200 liveness | |
| GET | `/health/ready` | No | | 200, `ready` or `not_ready` | |
| POST | `/auth/register` | No | JSON `full_name`, `email`, `password` | 201 user | 409, 422 |
| POST | `/auth/login` | No | Form `username`, `password` | 200 token | 401, 403 |
| GET | `/auth/me` | Yes | | 200 user | 401, 403 |
| POST | `/documents/upload` | Yes | Multipart field `file` | 201 document | 400, 413 |
| GET | `/documents` | Yes | | 200 `{documents, total}` | |
| GET | `/documents/{document_id}` | Yes | | 200 document | 404 |
| DELETE | `/documents/{document_id}` | Yes | | 204 | 404 |
| POST | `/documents/{document_id}/ingest` | Yes | | 202 | 404, 409 |
| POST | `/chat/stream` | Yes | JSON, see below | 200 SSE | 404, 422, 503 |
| GET | `/chat/conversations` | Yes | | 200 array | |
| GET | `/chat/conversations/{conversation_id}` | Yes | | 200 `{conversation, messages}` | 404 |
| DELETE | `/chat/conversations/{conversation_id}` | Yes | | 204 | 404 |

Document statuses are `uploaded`, `processing`, `indexed` and `failed`.

### Chat request

```json
{
  "question": "What does error E-1043 mean?",
  "conversation_id": null,
  "top_k": 6
}
```

`question` is 1 to 20,000 characters. `conversation_id` and `top_k` (1 to 30) are optional. A new conversation takes its title from the first question, cut to 200 characters.

### Example session

```bash
BASE=http://127.0.0.1:8000/api/v1

curl -X POST $BASE/auth/login \
  -d "username=you@example.com" -d "password=YOUR_PASSWORD"

TOKEN=PASTE_ACCESS_TOKEN

curl -X POST $BASE/documents/upload \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@manual.pdf;type=application/pdf"

curl -X POST $BASE/documents/DOCUMENT_ID/ingest \
  -H "Authorization: Bearer $TOKEN"

curl -N -X POST $BASE/chat/stream \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"question":"Summarize the maintenance steps"}'
```

---

## Installation

### Prerequisites

- Python 3.10 or newer (checked with 3.12)
- Node.js 18, 20 or 22+ (checked with 22)
- PostgreSQL
- An OpenRouter API key
- Tesseract, only if you enable OCR

### 1. Clone

```bash
git clone https://github.com/adityakumbhar19/OMNIDOC-AI.git
cd OMNIDOC-AI
```

### 2. Install backend dependencies

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
pip install rank_bm25==0.2.2 sentence-transformers
```

`sentence-transformers` installs PyTorch and is a large download. To skip it, set `RERANK_ENABLED=false`.

### 3. Create the database

```sql
CREATE DATABASE omnidoc_ai ENCODING 'UTF8' TEMPLATE template0;
```

Save the following as `local_schema.sql` and apply it to an **empty** database:

```bash
psql -U postgres -d omnidoc_ai -f local_schema.sql
```

Do not run `app.db.init_db` first. It creates the incompatible tables, and `IF NOT EXISTS` would keep them.

<details>
<summary><strong>local_schema.sql</strong> (matches the current repository queries)</summary>

```sql
CREATE TABLE users (
    id UUID PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(320) NOT NULL,
    hashed_password VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX users_email_unique_idx ON users (LOWER(TRIM(email)));

CREATE TABLE documents (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    filename VARCHAR(255) NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    storage_path TEXT NOT NULL UNIQUE,
    content_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
    file_size BIGINT NOT NULL CHECK (file_size > 0),
    sha256 VARCHAR(64) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'uploaded'
        CHECK (status IN ('uploaded', 'processing', 'indexed', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_documents_user_created ON documents (user_id, created_at DESC);

CREATE TABLE conversations (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL DEFAULT 'New conversation',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_conversations_user_updated ON conversations (user_id, updated_at DESC);

CREATE TABLE conversation_messages (
    id UUID PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL CHECK (LENGTH(TRIM(content)) > 0),
    sources JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_conv_messages_created
    ON conversation_messages (conversation_id, created_at);
```

</details>

### 4. Configure

Create `.env` in the repository root:

```dotenv
DATABASE_URL=postgresql://postgres:YOUR_DB_PASSWORD@localhost:5432/omnidoc_ai
JWT_SECRET_KEY=YOUR_LONG_RANDOM_SECRET

HOSTED_BASE_URL=https://openrouter.ai/api/v1
HOSTED_API_KEY=YOUR_OPENROUTER_API_KEY
HOSTED_MODEL=YOUR_OPENROUTER_MODEL_ID

OPENAI_API_KEY=YOUR_OPENROUTER_API_KEY
OPENAI_EMBEDDING_MODEL=openai/text-embedding-3-small
CHROMA_COLLECTION=omnidoc_openai_v1
```

Generate a secret with `python -c "import secrets; print(secrets.token_urlsafe(48))"`.

If you start from `.env.example`, change `CHROMA_COLLECTION`. Its value `pdfs` is also the legacy app's collection, which holds embeddings from a different model.

### 5. Start the backend

```bash
cd backend
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Check `http://127.0.0.1:8000/api/v1/health/ready`. This tests database connectivity, not the schema or API keys.

### 6. Start the frontend

In a second terminal:

```bash
cd frontend
npm ci
cp .env.example .env               # Windows: Copy-Item .env.example .env
npm run dev
```

Open `http://localhost:5173`.

### 7. Create your first account

Because of the registration field mismatch, use Swagger UI at `http://127.0.0.1:8000/docs` or:

```bash
curl -X POST http://127.0.0.1:8000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"full_name":"Your Name","email":"you@example.com","password":"YOUR_PASSWORD"}'
```

Then sign in through the web UI.

### Build

```bash
cd frontend
npm run build
```

---

## Environment variables

### Backend (root `.env`)

| Variable | Code default | Notes |
|---|---|---|
| `APP_NAME` | `DocInsight AI API` | |
| `APP_VERSION` | `0.1.0` | |
| `API_V1_PREFIX` | `/api/v1` | |
| `FRONTEND_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | CORS, comma-separated |
| `DATABASE_URL` | A private-network address | Always set it |
| `JWT_SECRET_KEY` | Insecure hardcoded value | Always set it |
| `JWT_ALGORITHM` | `HS256` | |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `60` | |
| `MODEL_PROVIDER` | `hosted` | `local` is not implemented |
| `HOSTED_BASE_URL` | `https://api.openrouter.com/v1` | Override as shown above |
| `HOSTED_API_KEY` | empty | Required |
| `HOSTED_MODEL` | empty | Required |
| `HOSTED_TIMEOUT_SECONDS` | `60` | |
| `TEMPERATURE` | `0.0` | |
| `MAX_NEW_TOKENS` | `2500` | |
| `EMBEDDING_PROVIDER` | `openai` | Only `openai` works |
| `OPENAI_API_KEY` | empty | Required; OpenRouter key |
| `OPENAI_EMBEDDING_MODEL` | `opeanai/text-embedding-3-small` | Override the typo |
| `EMBEDDING_BATCH_SIZE` | `64` | |
| `CHROMA_PATH` | `./chroma_db` | Relative to repository root |
| `CHROMA_COLLECTION` | `omnidoc_openai_v1` | |
| `PDF_STORAGE_PATH` | `./data/pdfs` | Relative to repository root |
| `MAX_UPLOAD_SIZE_MB` | `25` | Keep in step with `Upload.tsx` |
| `CHUNK_SIZE` | `800` | Characters |
| `CHUNK_OVERLAP` | `100` | Characters |
| `TOP_K` | `6` | |
| `RETRIEVE_CANDIDATES` | `20` | |
| `RERANK_ENABLED` | `true` | |
| `RERANK_MODEL` | `cross-encoder/ms-marco-MiniLM-L-6-v2` | |
| `QUERY_EXPANSION_MODE` | `deterministic` | Or `disabled` |
| `QUERY_EXPANSION_COUNT` | `4` | Variants besides the original |
| `MIN_RELEVANCE_SCORE` | `0.45` | |
| `OCR_ENABLED` | `false` | |
| `OCR_LANG` | `eng` | |
| `OCR_DPI` | `180` | |
| `TABLE_EXTRACTION_ENABLED` | `true` | |

`APP_ENV`, `REDIS_URL`, `CACHE_ENABLED`, `CACHE_TTL_SECONDS` and `MAX_CHATS_LOADED` are declared but have no effect in the backend.

### Frontend (`frontend/.env`)

| Variable | Value |
|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000/api/v1` |

---

## Project structure

```text
OMNIDOC-AI/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── api/v1/          # auth, chat, documents, health, router
│   │   ├── core/            # config, security, dependencies
│   │   ├── db/              # schema.sql, init_db, session
│   │   ├── rag/             # parser, chunker, embeddings, vector store,
│   │   │                    # BM25, hybrid retrieval, expansion, prompts
│   │   ├── repositories/    # users, documents, conversations
│   │   ├── schemas/         # auth, documents, chat
│   │   └── services/        # storage, ingestion, RAG, LLM provider
│   ├── requirements.txt
│   └── README.md
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
├── app.py, rag.py, ingest.py, ...   # legacy Streamlit prototype
├── tests/test_core.py               # tests the legacy modules
├── evaluate.py, evaluation/         # legacy retrieval evaluation
├── requirements.txt                 # legacy dependencies
└── .env.example
```

Runtime data (`chroma_db/`, `data/`) and `.env` files are ignored by Git.

---

## Feature status

### Implemented (FastAPI + React)

These exist in code. See the setup workarounds above.

- Registration and login with Argon2 and JWT (UI registration is broken)
- PDF upload with validation, size limit and SHA-256 recording
- Per-user document listing and file deletion
- Background ingestion with status tracking
- Page-aware chunking and table row extraction
- OpenRouter embeddings and persistent ChromaDB storage
- Per-user BM25, vector search, RRF and CrossEncoder reranking
- Evidence gate with a fixed fallback reply
- Streaming answers with page references
- Conversation history: create, list, open, delete
- React UI: conversation search, upload progress, stop, retry, copy, Markdown

### Partially implemented

| Feature | What exists | What is missing |
|---|---|---|
| Document deletion | Database row and file are removed | ChromaDB and BM25 cleanup |
| Query expansion | Fixed templates | LLM or synonym expansion |
| Metadata filtering | Extraction at ingestion, filter support in retrieval | The API never passes filters |
| OCR | Optional Tesseract fallback | Off by default; only for pages with no text |
| Method selection | Retriever accepts a `methods` set | Not exposed by API or UI |
| Source restriction | Retriever accepts a `sources` set | Not exposed by API or UI |
| Local LLM | Setting is validated | Backend provider |

### Planned (not in the code)

- LlamaParse integration
- Multimodal diagram and image extraction and understanding

---

## Known limitations

**Setup blockers**

- `schema.sql` does not match the repository queries.
- The frontend registration payload does not match the API.
- Two required Python packages are missing from `backend/requirements.txt`.

**Data correctness**

- Deleted documents remain searchable.
- The document-specific formula injection in the parser can add text that is not in the PDF.
- No conversation memory is given to the model.
- The evidence gate can be permissive on BM25 matches.
- Listed sources are retrieved pages, not verified citations.

**Scaling and reliability**

- BM25 indexes live in one process. Multiple Uvicorn workers can hold stale indexes.
- A restart during ingestion can leave a document in `processing`, and re-ingesting it returns 409.
- No database pool, job queue or migrations.
- Re-ingesting after changing chunk settings can leave old chunks behind.
- The SHA-256 is stored but not used to reject duplicate uploads.

**Security and operations**

- Hardcoded fallback JWT secret.
- No rate limiting, refresh tokens or token revocation.
- Uploaded document text is placed directly in the prompt, with no prompt-injection defence.
- Document text is sent to OpenRouter and your LLM provider.
- No Docker setup, CI workflow or backend tests.

---

## Roadmap

Items 1 to 8 are **suggested priorities** based on the gaps found in the code, not commitments recorded in the repository.

1. Align `schema.sql` with the repositories and add migrations.
2. Fix the registration field and complete the requirements file.
3. Remove vectors and BM25 entries when a document is deleted.
4. Remove the hardcoded JWT fallback and fail at startup without a secret.
5. Remove the document-specific formula injection.
6. Add conversation-aware query rewriting.
7. Add backend tests and a labelled retrieval evaluation set.
8. Use a job queue and a persistent or shared keyword index.

Also planned:

9. LlamaParse for complex layouts.
10. Multimodal diagram and image extraction.

---

## Engineering decisions

The explanations below describe the effect of choices visible in the code. The repository does not record the author's reasons.

| Decision | Benefit | Trade-off |
|---|---|---|
| Hybrid vector + BM25 search | Covers both paraphrases and exact identifiers | Two indexes to keep in sync |
| RRF instead of weighted scores | No score normalization or weight tuning | Ignores how large the score gaps are |
| Rerank only fused candidates | Better ordering at bounded cost | CPU latency, large dependency |
| Per-page chunking | Unambiguous page references | Ideas spanning pages are split |
| `user_id` filter plus per-user BM25 | Tenant isolation in retrieval | Memory grows with active users |
| Deterministic expansion | No LLM cost, reproducible | Little real query diversity; 5× embedding calls |
| Evidence gate before the LLM | Skips generation for weak matches | A fixed threshold needs tuning |
| SSE over `fetch` | Simple one-way streaming with POST and JWT | Manual event parsing |
| Raw SQL repositories | Transparent queries | Schema drift is not caught automatically |

---

## Legacy Streamlit prototype

The root-level code is a separate, earlier application. It uses:

- local `BAAI/bge-small-en-v1.5` embeddings;
- a local `Qwen/Qwen2.5-1.5B-Instruct` model by default, with a hosted option;
- SQLite accounts with PBKDF2, optional PostgreSQL chat history and optional Redis answer caching;
- metadata query filters, synonym or LLM query expansion, and answer continuation;
- a retrieval evaluation script (`evaluate.py`).

These features **do not automatically exist in the FastAPI backend**.

```bash
pip install -r requirements.txt
streamlit run app.py --server.port 8502
```

The unit tests in `tests/` cover legacy modules only:

```bash
python -m unittest discover -s tests
```

---

## Verification notes

Checked against commit `97faa8e` on 16 December 2026:

- **Passed:** frontend type-check and production build; 6 legacy unit tests.
- **Passed with the compatible schema:** register, login, upload, ingest, chat streaming, conversation list and document delete. Embeddings and the LLM were stubbed, and reranking was off.
- **Reproduced:** the schema failure, the registration payload rejection and retrieval of a deleted document.
- **Not tested:** live OpenRouter calls, answer quality, the CrossEncoder, OCR, the UI in a browser, and the Streamlit app.

---

## License

The repository has no license file, so no reuse license is granted by default. Add one if you want others to use the code.