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

Edit `server/.env` and set `JWT_SECRET` to a private random value of at least 32 characters. Set a strong `ADMIN_PASSWORD` (at least 12 characters). To enable AI match analysis, add your OpenAI API key as `OPENAI_API_KEY` in `server/.env` and optionally choose a Responses API model with `OPENAI_MODEL` (defaults to `gpt-6.3-astra`). The AI key is used only by the backend and must never be added to frontend variables or committed. Never commit `.env`. The server refuses to start if `JWT_SECRET` is missing or shorter than 32 characters. For a separate frontend/API deployment, set `CORS_ORIGINS` to the exact frontend origin(s), separated by commas; leave it blank when using the same-origin Vite proxy.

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

## AI match insights setup

1. Create an API key in the OpenAI platform.
2. Put it only in `server/.env` as `OPENAI_API_KEY=...`.
3. Optionally set `OPENAI_MODEL` to a model enabled for your API project.
4. Restart the backend. In the match centre, use **Generate AI insight** to request an analysis. Insights are generated on demand rather than on every delivery to control API usage.

## Production build check

From `client/` run:

```bash
npm ci
npm run build
```

## Important notes

- The match is a simulated demo match, not a live external cricket data feed.
- AI Match Analyst is an on-demand feature. It sends a compact, factual snapshot of the demo match to the OpenAI Responses API, caches the result briefly, and limits requests. Without `OPENAI_API_KEY`, the endpoint returns a clear configuration response and the rest of the app continues to work. API usage may incur charges on your OpenAI account.
- SQLite data is stored under `server/data/` and is ignored by Git.
- Admin routes require an account created with `npm run create:admin`.
- Keep credentials and `.env` files private.
- Login attempts are limited to 10 per IP per 15 minutes; signup attempts are limited to 5 per IP per 15 minutes. The current limiter is in-memory and intended for a single server instance; use a shared store (for example Redis) before running multiple API replicas.
- Configure `CORS_ORIGINS` with the deployed frontend origin(s) when the frontend and API are hosted on different domains. Same-origin deployments need no CORS allowlist.


## Deploy the backend on Render

This repository includes a Render Blueprint in `render.yaml`. The current Blueprint uses Render's **free** web-service plan so the app can be tested without entering payment details. In Render, choose **New → Blueprint**, connect this GitHub repository, and select the deployment branch containing this file.

The free service does not include a persistent disk and may spin down after inactivity. Its local SQLite database is ephemeral: user accounts, predictions, and chat history can be lost when the service restarts, spins down, or redeploys. Treat this as a testing deployment, not production storage. Upgrade to a paid service with persistent storage before relying on saved user data.

After the service is created, add these environment variables in its Environment settings:
- `JWT_SECRET`: a private random value of at least 32 characters.
- `OPENAI_API_KEY`: your newly generated OpenAI API key. Add it only in Render's secret environment variable field; never commit it or put it in Vercel.
- `CORS_ORIGINS`: the exact deployed Vercel origin, for example `https://your-project.vercel.app`.
- `OPENAI_MODEL`: optional; defaults to the model configured in the AI controller.

Set the Vercel project's environment variable `VITE_API_BASE_URL` to the Render service URL (for example, `https://your-service.onrender.com`), then redeploy the frontend. The frontend derives its WebSocket URL from this API URL automatically. For a custom WebSocket endpoint, optionally set `VITE_WS_URL`.

Do not paste secrets into GitHub issues, commits, frontend variables, or chat messages.


## Password reset email setup

The forgot-password flow sends one-time reset links through Resend. Configure these environment variables on the Render backend service (never in Vercel or frontend variables):

- `RESEND_API_KEY`: your private Resend API key.
- `EMAIL_FROM`: a sender address on a domain verified in Resend (for example, `Krikbuzz Live <accounts@your-verified-domain.com>`).
- `FRONTEND_URL`: `https://krikbuzz-live-daksh106017-8672.vercel.app`.

Reset tokens are stored only as SHA-256 hashes, expire after 30 minutes, and can be used once. Until Resend is configured, the forgot-password form will clearly report that email delivery is unavailable.


## Match-centre evaluation API

- `GET /api/health`
- `POST /api/auth/signup` accepts `{ name, email, password }`. New accounts continue through the existing Gmail OTP verification flow at `POST /api/auth/verify-signup`.
- `POST /api/auth/login` returns a bearer token and user object.
- `GET /api/matches`; `GET /api/matches/:id/balls?since=<seq>`
- WebSocket: `/ws?matchId=demo&since=<seq>`; missed balls are replayed in sequence before live deliveries.
- `POST /api/matches/:id/predictions`; `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` (authenticated); `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin role required)

The demo match loops automatically. Each delivery is persisted before broadcast, has a monotonically increasing sequence number, and is emitted every 2.5 seconds. Match-cycle identifiers keep the current scoreboard separate from retained historical deliveries. Predictions accept `0-5`, `6-10`, and `11+`, lock when an over starts, and allow only one choice per fan per over.

HTTP and WebSocket chat share the five-messages-per-ten-seconds user limit and AI moderation. Blocked HTTP messages return HTTP 422. Ask the Match answers from stored match facts and refuses unsupported player statistics because batter/bowler identities are not currently captured.

Set `GROQ_API_KEY` to enable generated commentary and model-assisted moderation/Q&A. The score feed does not wait for the model: deterministic commentary is available immediately and AI commentary updates arrive asynchronously. The current WebSocket hub is single-instance; Redis pub/sub is still required before horizontal multi-instance fan-out.
