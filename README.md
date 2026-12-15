# Anika backend and Admin

This repository contains the Node.js API, PostgreSQL access, and the React Admin app served by the API at `/admin`. The API is the only application that connects to the database. Deploy this repository as one Render web service.

## Local setup

Use Node.js 22.12 or newer. From this directory:

```powershell
npm ci
```

If `.env` does not exist yet, create it with `Copy-Item .env.example .env`. Set `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and a unique `SESSION_SECRET` of at least 32 characters in `.env`. The API uses PostgreSQL. Never commit `.env`.

To run the API and built Admin together on one server (recommended for local verification):

```powershell
npm run dev:combined
```

Open the Admin at `http://localhost:4000/admin`; the API health check is `http://localhost:4000/health`. `dev:combined` builds the Admin once and starts the API with file watching. If you are actively changing Admin UI code and want Vite hot reload, run `npm run dev` for the API and `npm run dev --workspace anika-admin` in another terminal; the Admin dev server is then at `http://localhost:5173`.

The local API initializes and migrates the configured database and adds the illustrative sample listings in development. Check that `DATABASE_URL` in `.env` points to a database you intend to use for local testing before starting it. To run the combined production build, use `npm run build` followed by `npm start`.

## Checks

```powershell
npm test
npm run build
```

## Render settings

Use `render.yaml` as the service blueprint. Set `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `ADMIN_ORIGIN`, and `PUBLIC_ORIGIN` in Render. During the transition, set `LEGACY_ADMIN_ORIGIN` to the old Vercel Admin origin; remove it after cutover. Production does not seed sample inventory unless `SEED_SAMPLE_DATA=true` is explicitly configured.
# backendCraneService
