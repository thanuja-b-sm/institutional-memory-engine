# Institutional Memory Engine frontend

The React and TypeScript interface runs on Vite. Start the FastAPI backend and database by following the [team setup guide](../docs/TEAM_SETUP.md).

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to `http://127.0.0.1:8000` in development. The API base path defaults to `/api/v1` and reads `VITE_API_BASE_URL` from the repository root `.env`. Browser requests use the application session cookie. Gemini and database credentials belong on the server.

Sign in and open **Sources** to upload a text-based PDF, UTF-8 TXT, or UTF-8 CSV. The selected source shows its extracted text and an original download. Viewers can inspect existing sources. Ask Memory is unavailable in this build.

Run `npm run typecheck`, `npm test`, and `npm run build` before integrating changes.
