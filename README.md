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

Edit `server/.env` and set `JWT_SECRET` to a private random value of at least 32 characters. Set a strong `ADMIN_PASSWORD` (at least 12 characters). Never commit `.env`.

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
