# Netlify Deployment Guide – Apex Motors Tycoon

This project is now configured for production deployment on **Netlify** without changing any signup, login, account protection, wallet balance, Firebase, database, or multiplayer logic.

## Important Architecture Note

Netlify hosts **static frontend files (`dist/`)**. It does **not** run persistent Node.js processes, WebSocket servers (`/ws`), or SQLite databases (`.data/accounts.db`).

Because Apex Motors Tycoon uses:
- **Firebase Auth + Firestore + Realtime Database** (works directly from Netlify once the domain is authorized)
- **Live Express + WebSocket + SQLite backend (`server.ts`)** for `/ws` multiplayer lobbies, `/api/auth/email`, `/api/auth/session`, `/api/health`, and `/api/offline`

You have two production deployment choices:
1. **Recommended (Zero-Split Full Stack)**: Run `npm run start` (`tsx server.ts`) on a persistent Node 22 host (Cloud Run, Railway, Render, Fly.io, or VPS) with a persistent disk for `.data/`, and point your custom domain there.
2. **Netlify Frontend + Existing Backend (`server.ts`)**: Deploy `dist/` to Netlify **and** connect it to your running `server.ts` backend using the environment variables below.

---

## Step 1: Netlify Build Settings (Auto-detected from `netlify.toml`)

- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **Node version:** `22` (set in `netlify.toml` and `.nvmrc`)

Both `netlify.toml` and `public/_redirects` / `public/_headers` are included so Git-connected deploys and manual `dist/` drag-and-drop uploads both work with SPA routing (`/* -> /index.html 200`), Google Sign-In popup headers (`Cross-Origin-Opener-Policy: same-origin-allow-popups`), and proper asset caching.

---

## Step 2: Connect Netlify to Your Live Backend (Required for Multiplayer & Email Login)

In **Netlify → Site configuration → Environment variables**, set:

```text
VITE_API_BASE_URL=https://YOUR-BACKEND-DOMAIN
VITE_WS_URL=wss://YOUR-BACKEND-DOMAIN/ws
```

On your running `server.ts` backend host, set:

```text
CORS_ALLOWED_ORIGINS=https://your-site.netlify.app,https://yourcustomdomain.com
APP_URL=https://yourcustomdomain.com
```

> When `VITE_API_BASE_URL` and `VITE_WS_URL` are unset (default), the app uses the exact original same-origin `/api/*` and `/ws` paths.

---

## Step 3: Authorize Your Netlify Domain in Firebase Authentication

1. Open **Firebase Console** → Project `gen-lang-client-0507589029`.
2. Go to **Authentication → Settings → Authorized domains**.
3. Click **Add domain** and add:
   - Your Netlify subdomain (e.g. `your-site.netlify.app`)
   - Your custom domain (if using one)

Do **not** create a new Firebase project or change the Firestore database (`ai-studio-remixremixremixr-07895e7d-0ba4-4914-9143-bda473f36431`).

---

## Existing Account & Data Protection Checklist

- Existing Gmail/Google users keep the exact same Firebase UID, showroom, balance, cars, plots, and transactions.
- Existing Email/Password accounts stored in `.data/accounts.db` keep the exact same UID, balance, and progress—always mount persistent storage for `.data/` on your Node host so restarts/redeploys never wipe SQLite data.
- Never commit `.env` or private service-account credentials to Git or put them in Netlify `VITE_*` variables.
