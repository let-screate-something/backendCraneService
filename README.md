# Anika backend and Admin

This repository contains the Node.js API, PostgreSQL access, and the React Admin app served by the API at `/admin`. The API is the only application that connects to the database. Deploy this repository as one Render web service.

## Local setup

Use Node.js 22.12 or newer. From this directory:

```powershell
npm ci
Copy-Item .env.example .env
```

Set `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and a unique `SESSION_SECRET` of at least 32 characters in `.env`. The API uses PostgreSQL. Never commit `.env`.

Run the API and Admin together from one terminal:

```powershell
npm run dev
```

The API runs at `http://localhost:4000`; the Admin development server runs separately with `npm run dev --workspace anika-admin` at `http://localhost:5173` and proxies API calls to port 4000. For the production-style combined service, run `npm run build` followed by `npm start`; the Admin is then available at `http://localhost:4000/admin`.

## Checks

```powershell
npm test
npm run build
```

## Render settings

Use `render.yaml` as the service blueprint. Set `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `ADMIN_ORIGIN`, and `PUBLIC_ORIGIN` in Render. During the transition, set `LEGACY_ADMIN_ORIGIN` to the old Vercel Admin origin; remove it after cutover. Production does not seed sample inventory unless `SEED_SAMPLE_DATA=true` is explicitly configured.
# backendCraneService
