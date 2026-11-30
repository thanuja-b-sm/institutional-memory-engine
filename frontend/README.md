# Institutional Memory Engine — Frontend

React + TypeScript + Vite + Tailwind CSS v4 + Cytoscape.js web interface for **Institutional Memory Engine**.

## Prerequisites

- **Node.js** (`v24+` or current LTS) and **npm** (`11+`)
- **FastAPI Backend** running locally on `http://127.0.0.1:8000` (for future API integration)

## Installation

From the `frontend/` directory:

```powershell
npm install
```

## Development Startup

Start the Vite development server on `http://127.0.0.1:5173`:

```powershell
npm run dev
```

Vite runs strictly on port `5173` (`--strictPort`) and proxies `/api` requests to the FastAPI backend at `http://127.0.0.1:8000` (preserving the `/api/v1` prefix).

## Available Scripts

- `npm run dev` — Start Vite dev server at `http://127.0.0.1:5173`
- `npm run build` — Build production bundle into `frontend/dist/`
- `npm run preview` — Preview the production build locally
- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)
- `npm test` — Run unit tests (`tsx --test src/**/*.test.ts`)

## Backend Connection & Environment Configuration

The frontend operates exclusively against the authenticated FastAPI + PostgreSQL backend via `HttpMemoryApi` (there is no client-side mock/demo mode).

Public frontend environment variables (optional; safe defaults apply automatically):

- `VITE_API_BASE_URL` — Base URL prefix for FastAPI requests (default: `/api/v1`).

Security rules:

- The frontend communicates **exclusively** with the Python FastAPI backend using relative `/api/v1` URLs.
- **Never** add `GEMINI_API_KEY`, `VITE_GEMINI_API_KEY`, `@google/genai`, database credentials, or browser-side Gemini API calls to this frontend.
- All Gemini credentials and backend environment configuration live strictly in the repository root `.env` (see root `.env.example`).
