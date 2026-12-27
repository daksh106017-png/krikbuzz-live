# Krikbuzz Live

A full-stack demo cricket experience with a React/Vite frontend, Express API, SQLite persistence, WebSocket live updates, fan chat, predictions, leaderboard, and admin controls.

## Requirements

- Node.js 20.19+ or 22.12+ (required by Vite 8)
- npm

## Run in GitHub Codespaces

Open two terminal tabs.

### 1. Configure the backend

```bash
cd server
cp .env.example .env
```

Edit `server/.env` and set `JWT_SECRET` to a private random value of at least 32 characters. Set a strong `ADMIN_PASSWORD` (at least 12 characters). Never commit `.env`. The server refuses to start if `JWT_SECRET` is missing or shorter than 32 characters. For a separate frontend/API deployment, set `CORS_ORIGINS` to the exact frontend origin(s), separated by commas; leave it blank when using the same-origin Vite proxy.

Install dependencies and create the first admin account:

```bash
npm ci
npm run create:admin
```

Start the API and WebSocket server:

```bash
npm run dev
```

The backend listens on port 5000.

### 2. Run the frontend

In a second terminal:

```bash
cd client
npm ci
npm run dev -- --host 0.0.0.0
```

Open the forwarded port 5173 in Codespaces. Vite proxies `/api` and `/ws` to port 5000.

## Production build check

From `client/` run:

```bash
npm ci
npm run build
```

## Important notes

- The match is a simulated demo match, not a live external cricket data feed.
- SQLite data is stored under `server/data/` and is ignored by Git.
- Admin routes require an account created with `npm run create:admin`.
- Keep credentials and `.env` files private.
- Login attempts are limited to 10 per IP per 15 minutes; signup attempts are limited to 5 per IP per 15 minutes. The current limiter is in-memory and intended for a single server instance; use a shared store (for example Redis) before running multiple API replicas.
- Configure `CORS_ORIGINS` with the deployed frontend origin(s) when the frontend and API are hosted on different domains. Same-origin deployments need no CORS allowlist.


## Evaluation contract

The backend exposes the match-centre API under `/api`:

- `GET /api/health`
- `POST /api/auth/signup` with `{ name, email, password }`; `POST /api/auth/login`
- `GET /api/matches`; `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`; `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`; `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin role required)
- WebSocket `/ws?matchId=demo&since=<seq>`

The demo simulator persists every delivery before broadcasting it and emits one delivery every 2.5 seconds. Sequence numbers are kept in a separate counter table so they remain monotonic when a demo innings or match is reset. Reconnecting WebSocket clients replay all stored deliveries after their supplied sequence before receiving later live deliveries.

Prediction buckets accept `0-5`, `6-10`, or `11+` (the existing numeric aliases 0, 1, and 2 are also accepted). Predictions lock as soon as an over begins and are scored when that over finishes.

Chat is available over HTTP and WebSocket. Both paths share the same authenticated per-user limit of five messages per ten seconds and AI moderation; blocked HTTP messages return 422. Ask the Match only uses stored match facts and refuses player-level questions because this demo data model does not record batter or bowler identities.

Set `GROQ_API_KEY` and optionally `GROQ_MODEL` to enable AI commentary, moderation and Ask the Match. Delivery persistence and WebSocket fan-out do not wait for AI commentary; the generated line is delivered as a later commentary update. If the model is unavailable, the feed remains live and uses the deterministic delivery fallback.

## Verification

The GitHub Actions workflow builds the client, checks backend JavaScript syntax, and runs the backend integration smoke test. The smoke test also checks the documented API fields, chat moderation, role enforcement, missed-ball replay, and a 50-client WebSocket fan-out timing check.
