# Krikbuzz Live

Krikbuzz Live is a full-stack **simulated cricket match experience**. It includes a React/Vite frontend, an Express API, SQLite storage, WebSocket score updates, fan chat, over-by-over predictions, a leaderboard, an AI match analyst, Ask the Match, and admin match controls.

> **Demo disclaimer:** Match scores, deliveries, lineups, player names, and player statistics are generated for this project. This application is not connected to an official live cricket data provider and must not be presented as a real-world live score service.

## Technology

- Frontend: React 19 and Vite 8
- Backend: Node.js, Express 5, and WebSocket (ws)
- Database: SQLite using better-sqlite3
- AI features: Groq API (optional; configured on the backend)
- Password-reset email: Resend (optional; configured on the backend)
- Hosting: Vercel frontend and Render backend

## Requirements

- Node.js 20.19+ or 22.12+
- npm

## Run locally

Open two terminal windows from the repository root.

### 1. Configure and start the backend

    cd server
    cp .env.example .env

Edit server/.env and set:

- JWT_SECRET: a private random value of at least 32 characters.
- CORS_ORIGINS: leave blank for the local Vite proxy, or provide comma-separated frontend origins when using separate origins.
- GROQ_API_KEY: optional; enables generated AI match analysis, commentary, Ask the Match responses, and AI-assisted chat moderation where supported.
- GROQ_MODEL: optional; defaults to openai/gpt-oss-20b.
- RESEND_API_KEY and EMAIL_FROM: optional; required for password-reset email delivery. EMAIL_FROM must use a sender/domain accepted by your Resend account.
- FRONTEND_URL: frontend URL used to build password-reset links.

Keep all secrets in the backend environment. Do not commit .env, put private API keys in Vercel frontend variables, or share them in screenshots.

Install dependencies and start the API:

    npm install
    npm run dev

The API and WebSocket server listen on port 5000 by default. The backend creates its SQLite database under server/data/ unless DATABASE_DIR is configured.

### 2. Start the frontend

In the second terminal, from the repository root:

    cd client
    npm install
    npm run dev -- --host 0.0.0.0

Open the Vite URL shown in the terminal (normally http://localhost:5173). The local Vite configuration proxies API and WebSocket traffic to the backend.

### Optional: create an admin account

Configure ADMIN_USERNAME, ADMIN_EMAIL, and ADMIN_PASSWORD in the backend environment, then run this from the server/ directory:

    npm run create:admin

Use the resulting admin credentials to access admin-only controls. Keep the admin password private.

## AI and email configuration

### Groq features

Set GROQ_API_KEY on the backend to enable the optional Groq-powered features. GROQ_MODEL selects the model and defaults to openai/gpt-oss-20b. AI features may be rate-limited or temporarily unavailable depending on provider limits. The AI Analyst has a match-data fallback for provider rate limits; the match simulator and basic score feed do not depend on AI availability.

### Password reset email

The forgot-password flow uses Resend. Configure RESEND_API_KEY, EMAIL_FROM, and FRONTEND_URL on the backend. Use a sender address/domain that Resend permits for your account. Without valid email configuration, password-reset email delivery will be unavailable. Signup creates an account immediately and does **not** require email verification.

## Production deployment

### Backend on Render

The repository includes render.yaml. It defines a Render web service named krikbuzz-live-api using the free plan, with server/ as its root directory and /api/health as its health-check endpoint.

Configure these backend environment variables in Render:

- JWT_SECRET: private random value of at least 32 characters.
- CORS_ORIGINS: exact frontend origin(s), comma-separated.
- GROQ_API_KEY: optional Groq API key.
- GROQ_MODEL: optional model name.
- RESEND_API_KEY, EMAIL_FROM, and FRONTEND_URL: for password-reset email.
- ADMIN_USERNAME, ADMIN_EMAIL, and ADMIN_PASSWORD: if creating an admin account.

Do not commit or expose secret values.

**Important storage limitation:** The current Render Blueprint uses the free web-service plan and does not attach a persistent disk. The SQLite database is stored on the service filesystem, which is ephemeral on this deployment. User accounts, predictions, and chat history may be lost when the service restarts, spins down, or is redeployed. This setup is suitable for a demo, not reliable long-term storage. Persistent storage or a migration to a managed PostgreSQL database is needed before relying on saved user data.

### Frontend on Vercel

Set the Vercel project environment variable VITE_API_BASE_URL to the backend's public Render URL (for example, https://your-service.onrender.com), then redeploy the frontend. The frontend derives its WebSocket URL from this API base URL unless VITE_WS_URL is explicitly configured.

Set the backend CORS_ORIGINS to the exact deployed frontend origin, for example https://your-project.vercel.app.

## Main API routes

All routes below are relative to the backend origin.

| Method | Route | Purpose |
|---|---|---|
| GET | /api/health | Backend health check |
| POST | /api/auth/signup | Create a fan account (no signup email verification) |
| POST | /api/auth/login | Sign in and receive a bearer token |
| GET | /api/auth/me | Get the authenticated user's profile |
| POST | /api/auth/forgot-password | Request a password-reset email |
| POST | /api/auth/reset-password | Set a new password using a reset token |
| GET | /api/matches | Get the demo match |
| GET | /api/matches/live | Get live demo match list and count |
| GET | /api/matches/:id/snapshot | Get match state and recorded deliveries |
| GET | /api/matches/:id/balls?since=:seq | Get deliveries after a sequence number |
| POST | /api/matches/:id/predictions | Submit an authenticated user's over prediction |
| GET | /api/matches/:id/predictions/me | Get the authenticated user's current prediction |
| GET | /api/matches/:id/leaderboard | Get the match leaderboard |
| POST | /api/matches/:id/ai-insights | Request an AI Analyst insight |
| POST | /api/matches/:id/ask | Ask a question about available match data |
| POST | /api/matches/:id/chat | Send an authenticated Fan Zone message |
| GET | /api/chat/history | Get recent Fan Zone messages |
| POST | /api/matches/:id/simulate | Generate a delivery manually (admin only) |

The WebSocket endpoint is /ws?matchId=demo&since=:seq. It streams match updates and replays recorded deliveries after the supplied sequence. Guests can connect to view the match; sending Fan Zone messages requires authentication. Authenticated WebSocket connections use a short-lived ticket from POST /api/auth/ws-ticket.

## Demo behaviour and rules

- The demo match simulator generates a delivery every **5.5 seconds**.
- The match automatically transitions between innings and starts a new cycle after completion. Historical deliveries are retained by cycle.
- Predictions are for the upcoming over and use the score buckets 0-5, 6-10, and 11+. A fan can submit one prediction per over; predictions lock when the over begins.
- Correct prediction buckets score 10 points; an adjacent bucket scores 3 points; the remaining bucket scores 0 points.
- Fan Zone messages are limited to five per user per ten seconds and are subject to moderation.
- Ask the Match answers using recorded demo match data. Player names and figures are simulated, not real player statistics.
- The WebSocket hub and in-memory rate limits are designed for a single backend instance. Additional infrastructure is required before horizontal scaling.

## Build and lint checks

From client/:

    npm install
    npm run build
    npm run lint

The server's current npm test script is a placeholder; automated backend tests have not yet been added.

## Security reminders

- Never commit .env files or API keys.
- Keep JWT, Groq, and Resend credentials on the backend only.
- Use strong, unique passwords for fan and admin accounts.
- Do not use this demo as a source of official cricket scores or real player statistics.
