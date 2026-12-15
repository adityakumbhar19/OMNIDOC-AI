# DocInsight RAG frontend
Run: `npm install`, `cp .env.example .env`, `npm run dev` (http://localhost:5173).

## Backend
Endpoints are wired to DocInsight AI in `src/services/endpoints.ts`. Allow http://localhost:5173 in the backend's CORS settings.
No refresh, logout, pin, rename or per-chat document selection exists in the backend, so the UI doesn't offer them.
