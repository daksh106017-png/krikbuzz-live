# Krikbuzz Live

A full-stack cricket demo built with React/Vite, an Express API, WebSockets, fan chat, over predictions, a leaderboard, AI-assisted match Q&A, and admin controls.

## Requirements

- Node.js 20.19+ or 22.12+
- npm

## Run locally

### Backend

```bash
cd server
cp .env.example .env
npm install
npm run create:admin
npm run dev
```

Set `JWT_SECRET` to a private random value of at least 32 characters. For persistent account storage, set `DATABASE_URL` to a Neon PostgreSQL connection string. Without it, the backend uses local SQLite. Keep all secrets in `server/.env`; never commit the file.

### Frontend

In another terminal:

```bash
cd client
npm install
npm run dev
```

Vite proxies API and WebSocket requests to the local backend.

## Production deployment

The frontend is hosted on Vercel and the Express API on Render. Configure these backend environment variables in Render:

- `JWT_SECRET`: private random value, at least 32 characters.
- `DATABASE_URL`: Neon PostgreSQL pooled connection string. This stores user accounts and password-reset tokens persistently.
- `CORS_ORIGINS`: exact Vercel frontend origin.
- `GROQ_API_KEY` and `GROQ_MODEL`: optional AI features.
- `RESEND_API_KEY`, `EMAIL_FROM`, and `FRONTEND_URL`: password-reset email delivery.

Do not put backend secrets in Vercel or in frontend variables. After changing backend variables, wait for the Render deployment to become live. Confirm the Vercel production deployment points to the intended Git commit.

## Features and API

- `GET /api/health` — backend health check.
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me` — account and session endpoints.
- `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` — one-time password-reset flow.
- `GET /api/matches`, `GET /api/matches/:id/snapshot`, `GET /api/matches/:id/balls?since=<seq>` — match data and delivery history.
- WebSocket `/ws?matchId=demo&since=<seq>` — live delivery updates and replay.
- Prediction endpoints provide over predictions and leaderboard results.
- Fan Zone supports live chat and message moderation.
- Ask the Match answers questions using the recorded match context, with AI fallback where configured.
- Admin endpoints control the demo simulator.

## Important demo limitations

- This is a **simulated cricket match**, not an official live-data feed. Player names and statistics are demo data.
- Render's free web service has an ephemeral local filesystem. Neon PostgreSQL is used for persistent user accounts and password-reset tokens when `DATABASE_URL` is configured. Other app data currently remains in SQLite and can reset when the Render instance restarts or redeploys.
- WebSocket broadcasts and in-memory rate limits are single-instance features; horizontal multi-instance scaling needs shared coordination.
- AI and email features depend on their respective provider keys and account limits. The core demo should remain usable when optional AI services are unavailable.

## Submission checks

1. Open the deployed site and verify signup, login, logout, and login again.
2. Confirm the health endpoint returns `{"status":"ok"}`.
3. Verify the live demo score advances and reconnecting resumes delivery history.
4. Test Ask the Match, chat, predictions, leaderboard, and admin-only controls.
5. Test the main pages at desktop and mobile widths.
6. Keep screenshots of the working deployed app and note that the match is simulated.

Never commit passwords, API keys, database connection strings, or `.env` files.
