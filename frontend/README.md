# Institutional Memory Engine frontend

The React and TypeScript interface runs on Vite. Start the FastAPI backend and database by following the [team setup guide](../docs/TEAM_SETUP.md).

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to `http://127.0.0.1:8000` in development. The API base path defaults to `/api/v1` and reads `VITE_API_BASE_URL` from the repository root `.env`. Browser requests use the application session cookie. Gemini and database credentials belong on the server.

Sign in and open **Documents** to upload a text-based PDF, UTF-8 TXT, or UTF-8 CSV. Open a document to read its passages or download the original. The [user guide](../docs/USER_GUIDE.md) covers Search, Findings, and Graph.

When serving the production build, route browser requests for `/login` and `/workspaces/*` to `index.html`. Serve built assets normally and forward `/api/*` to FastAPI. Vite handles the frontend fallback in development.

Run `npm run typecheck`, `npm test`, and `npm run build` before integrating changes.
