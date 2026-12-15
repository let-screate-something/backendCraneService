import "dotenv/config";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { resolve } from "node:path";
import { fillVehicleImageDefaults, initializeDatabase, migrateLegacyInventory, seedDatabase } from "./database.js";
import { createApiApp } from "./app.js";

const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;
const sessionSecret = process.env.SESSION_SECRET;
if (!adminEmail || !adminPassword || !sessionSecret || sessionSecret.length < 32) {
  throw new Error("Set ADMIN_EMAIL, ADMIN_PASSWORD, and a SESSION_SECRET of at least 32 characters in backend/.env.");
}
if (process.env.NODE_ENV === "production" && (!process.env.ADMIN_ORIGIN || !process.env.PUBLIC_ORIGIN)) {
  throw new Error("Set ADMIN_ORIGIN and PUBLIC_ORIGIN to the deployed Admin/API and public website HTTPS origins.");
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Set DATABASE_URL to your Neon PostgreSQL connection string.");
const configuredAdminEmail = adminEmail;
const configuredAdminPassword = adminPassword;
const configuredSessionSecret = sessionSecret;

const db = new Pool({ connectionString: databaseUrl, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
const port = Number(process.env.PORT ?? 4000);
const adminDistCandidates = [resolve(process.cwd(), "admin/dist"), resolve(process.cwd(), "backend/admin/dist")];
const adminDistPath = adminDistCandidates.find(existsSync) ?? adminDistCandidates[1];
const defaultVehicleImagePath = resolve(process.cwd(), "assets", "default-vehicle.jpeg");

async function start(): Promise<void> {
  await initializeDatabase(db);
  await migrateLegacyInventory(db);
  if (process.env.NODE_ENV !== "production" || process.env.SEED_SAMPLE_DATA === "true") await seedDatabase(db);
  const defaultVehicleImage = await readFile(defaultVehicleImagePath);
  const imageDefaults = await fillVehicleImageDefaults(db, defaultVehicleImage);
  if (imageDefaults.rentals || imageDefaults.sales) {
    console.log(`Added default AE logo to ${imageDefaults.rentals} rental and ${imageDefaults.sales} sale vehicle records.`);
  }
  const app = createApiApp({ db, adminEmail: configuredAdminEmail, adminPassword: configuredAdminPassword,
    sessionSecret: configuredSessionSecret,
    adminOrigin: process.env.ADMIN_ORIGIN, legacyAdminOrigin: process.env.LEGACY_ADMIN_ORIGIN,
    publicOrigin: process.env.PUBLIC_ORIGIN,
    adminDistPath,
    defaultVehicleImagePath,
    defaultVehicleImage,
    production: process.env.NODE_ENV === "production" });
  const server = app.listen(port, () => console.log(`Anika API listening on port ${port}`));
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => server.close(() => { void db.end().finally(() => process.exit(0)); }));
  }
}

void start().catch((error: unknown) => {
  console.error("API failed to start", error);
  void db.end().finally(() => { process.exitCode = 1; });
});
