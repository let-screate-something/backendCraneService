import express, { type ErrorRequestHandler } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import type { Pool } from "pg";
import { ZodError } from "zod";
import { join } from "node:path";
import { clearSession, issueSession, requireAdmin, safeEqual } from "./auth.js";
import { createCanonicalEnquiry, createVehicleListing, deleteLinkedVehicleListings, getVehicleListing, listCanonicalEnquiries, listVehicleListings, updateCanonicalEnquiryStatus, updateVehicleListing } from "./database.js";
import { enquiryInputSchema, machineInputSchema, vehicleInputSchema } from "./validation.js";

export type ApiOptions = {
  db: Pool;
  adminEmail: string;
  adminPassword: string;
  sessionSecret: string;
  adminOrigin?: string;
  legacyAdminOrigin?: string;
  publicOrigin?: string;
  adminDistPath?: string;
  defaultVehicleImagePath?: string;
  production?: boolean;
};

export function createApiApp(options: ApiOptions) {
  const app = express();
  const adminOnly = requireAdmin(options.sessionSecret, options.adminEmail);
  const secure = options.production ?? false;

  app.disable("x-powered-by");
  app.use(helmet());
  const allowedOrigins = new Set([options.adminOrigin, options.legacyAdminOrigin, options.publicOrigin, ...(options.production ? [] : ["http://localhost:5173"])]
    .filter((origin): origin is string => Boolean(origin)));
  app.use(cors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)), credentials: true }));
  if (secure) {
    const allowedAdminOrigins = new Set([options.adminOrigin, options.legacyAdminOrigin].filter(Boolean));
    app.use("/api/admin", (req, res, next) => {
      if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !allowedAdminOrigins.has(req.get("origin"))) {
        res.status(403).json({ error: "Request origin is not allowed." });
        return;
      }
      next();
    });
  }
  app.use(express.json({ limit: "20mb" }));
  app.use(cookieParser());

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many sign-in attempts. Try again in 15 minutes." },
  });
  const enquiryLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 12,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many enquiries. Please try again later." },
  });

  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/default-vehicle-image", (_req, res, next) => {
    res.set("Cache-Control", "public, max-age=86400").sendFile(
      options.defaultVehicleImagePath ?? join(process.cwd(), "assets", "default-vehicle.jpeg"),
      (error) => { if (error) next(error); },
    );
  });

  const presentVehicle = (vehicle: Awaited<ReturnType<typeof getVehicleListing>>) => vehicle && ({
    ...vehicle,
    vehicleImages: undefined,
    brochurePdf: undefined,
    photos: vehicle.vehicleImages.length
      ? vehicle.vehicleImages.map((_image, index) => `/api/vehicles/${vehicle.id}/images/${index}?mode=${vehicle.mode}`)
      : ["/api/default-vehicle-image"],
    brochureUrl: vehicle.brochurePdf ? `/api/vehicles/${vehicle.id}/brochure?mode=${vehicle.mode}` : null,
    modelId: vehicle.id, brand: vehicle.companyName, name: vehicle.vehicleName ?? vehicle.registrationNumber,
    branch: "", year: new Date(vehicle.createdAt).getFullYear(), hours: vehicle.operationalHours, condition: "used",
    salePrice: vehicle.price,
    forRent: vehicle.mode === "rent", forSale: vehicle.mode === "sale",
  });
  app.get("/api/vehicles", async (req, res) => {
    const mode = req.query.mode;
    if (mode !== undefined && mode !== "rent" && mode !== "sale") { res.status(400).json({ error: "Mode must be rent or sale." }); return; }
    const vehicles = await listVehicleListings(options.db, { mode: mode as "rent" | "sale" | undefined,
      category: typeof req.query.category === "string" ? req.query.category : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined });
    res.json({ vehicles: vehicles.map((vehicle) => presentVehicle(vehicle)) });
  });
  app.get("/api/vehicles/:id", async (req, res) => {
    const mode = req.query.mode === "rent" || req.query.mode === "sale" ? req.query.mode : undefined;
    const vehicle = await getVehicleListing(options.db, req.params.id, mode);
    if (!vehicle) { res.status(404).json({ error: "Vehicle not found." }); return; }
    res.json({ vehicle: presentVehicle(vehicle) });
  });
  app.get("/api/vehicles/:id/images/:index", async (req, res) => {
    const mode = req.query.mode === "sale" ? "sale" : "rent";
    const vehicle = await getVehicleListing(options.db, req.params.id, mode);
    const image = vehicle?.vehicleImages[Number(req.params.index)];
    if (!image || !Number.isInteger(Number(req.params.index))) { res.status(404).end(); return; }
    const mime = image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "image/png"
      : image.subarray(0,4).toString() === "RIFF" && image.subarray(8,12).toString() === "WEBP" ? "image/webp" : "image/jpeg";
    res.type(mime).set("Cache-Control", "public, max-age=300").send(image);
  });
  app.get("/api/vehicles/:id/brochure", async (req, res) => {
    const mode = req.query.mode === "sale" ? "sale" : "rent";
    const vehicle = await getVehicleListing(options.db, req.params.id, mode);
    if (!vehicle?.brochurePdf) { res.status(404).end(); return; }
    res.type("application/pdf").set("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(vehicle.brochureFilename ?? "brochure.pdf")}`).send(vehicle.brochurePdf);
  });
  app.get("/api/admin/vehicles", adminOnly, async (_req, res) => {
    const vehicles = await listVehicleListings(options.db, { includeUnavailable: true });
    res.json({ vehicles: vehicles.map((vehicle) => presentVehicle(vehicle)) });
  });
  const saveVehicle = async (req: express.Request, res: express.Response, mode: "rent" | "sale", id?: string) => {
    const parsed = vehicleInputSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Vehicle details are invalid.", details: parsed.error.flatten() }); return; }
    const input = parsed.data;
    const existing = id ? await getVehicleListing(options.db, id, mode) : null;
    if (id && !existing) { res.status(404).json({ error: "Vehicle not found." }); return; }
    const images = (input.vehicleImagesBase64 ?? []).map((value) => Buffer.from(value, "base64"));
    if (images.some((image) => !image.length || image.length > 5 * 1024 * 1024)) { res.status(413).json({ error: "Each image must be under 5 MB." }); return; }
    const brochure = input.brochureBase64 ? Buffer.from(input.brochureBase64, "base64") : undefined;
    if (brochure && (brochure.length > 10 * 1024 * 1024 || brochure.subarray(0, 5).toString() !== "%PDF-")) { res.status(400).json({ error: "Brochure must be a valid PDF under 10 MB." }); return; }
    const data = { registrationNumber: input.registrationNumber, companyName: input.companyName, vehicleName: input.vehicleName,
      category: input.category, specifications: input.specifications, operationalHours: input.operationalHours, description: input.description,
      rentPerHour: mode === "rent" ? input.rentPerHour ?? null : null, price: mode === "sale" ? input.price ?? null : null,
      unitsAvailable: mode === "sale" ? input.unitsAvailable ?? 1 : null, status: input.status,
      vehicleImages: images.length ? images : existing?.vehicleImages ?? [],
      brochurePdf: brochure ?? existing?.brochurePdf ?? null,
      brochureFilename: input.brochureFilename ?? existing?.brochureFilename ?? null };
    const vehicle = id ? await updateVehicleListing(options.db, id, mode, data) : await createVehicleListing(options.db, mode, data);
    if (!vehicle) { res.status(404).json({ error: "Vehicle not found." }); return; }
    if (id && (images.length || brochure)) {
      const otherMode = mode === "rent" ? "sale" : "rent";
      const otherTable = otherMode === "rent" ? "rental_vehicles" : "sale_vehicles";
      const paired = await options.db.query<{id:string}>(`SELECT id FROM ${otherTable} WHERE registration_number=$1`,[vehicle.registrationNumber]);
      if (paired.rows[0]) {
        const other = await getVehicleListing(options.db,paired.rows[0].id,otherMode);
        if (other) await updateVehicleListing(options.db,other.id,otherMode,{...other,
          vehicleImages:images.length ? images : other.vehicleImages,
          brochurePdf:brochure ?? other.brochurePdf,
          brochureFilename:input.brochureFilename ?? other.brochureFilename});
      }
    }
    res.status(id ? 200 : 201).json({ vehicle: presentVehicle(vehicle) });
  };
  app.post("/api/admin/vehicles", adminOnly, async (req, res) => {
    const mode = req.query.mode;
    if (mode !== "rent" && mode !== "sale") { res.status(400).json({ error: "Mode must be rent or sale." }); return; }
    await saveVehicle(req, res, mode);
  });
  app.put("/api/admin/vehicles/:id", adminOnly, async (req, res) => {
    const mode = req.query.mode;
    if (mode !== "rent" && mode !== "sale") { res.status(400).json({ error: "Mode must be rent or sale." }); return; }
    await saveVehicle(req, res, mode, req.params.id);
  });
  app.delete("/api/admin/vehicles/:id", adminOnly, async (req, res) => {
    const result=await deleteLinkedVehicleListings(options.db,req.params.id);
    if(result==="not_found"){res.status(404).json({error:"Vehicle not found."});return;}
    if(result==="has_history"){res.status(409).json({error:"This vehicle has rental or sale history and cannot be deleted."});return;}
    res.status(204).end();
  });

  app.get("/api/machines", async (req, res) => {
    const mode = req.query.mode;
    if (mode !== undefined && mode !== "rent" && mode !== "sale") {
      res.status(400).json({ error: "Mode must be rent or sale." });
      return;
    }
    const vehicles = await listVehicleListings(options.db, {
      mode: mode as "rent" | "sale" | undefined,
      category: typeof req.query.category === "string" ? req.query.category : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.json({ machines: vehicles.map((vehicle) => presentVehicle(vehicle)) });
  });

  app.post("/api/admin/vehicles/:id/files", adminOnly, async (req, res) => {
    const upload = req.body as { files?: Array<{kind?: string;name?: string;mimeType?: string;dataBase64?: string}> };
    if (!Array.isArray(upload.files) || upload.files.length < 1 || upload.files.length > 13) { res.status(400).json({ error: "Choose up to 12 photos and one brochure." }); return; }
    const existing = await getVehicleListing(options.db, req.params.id);
    if (!existing) { res.status(404).json({ error: "Vehicle not found." }); return; }
    const accepted = [];
    for (const file of upload.files) {
      const kind = file.kind === "brochure" ? "brochure" : file.kind === "image" ? "image" : null;
      const allowedMime = kind === "brochure" ? file.mimeType === "application/pdf" : Boolean(file.mimeType && ["image/jpeg","image/png","image/webp"].includes(file.mimeType));
      if (!kind || !allowedMime || typeof file.name !== "string" || typeof file.dataBase64 !== "string") { res.status(400).json({ error: "Only JPEG, PNG, WebP photos and PDF brochures are accepted." }); return; }
      const data = Buffer.from(file.dataBase64, "base64");
      if (!data.length || data.length > (kind === "brochure" ? 10 : 5) * 1024 * 1024) { res.status(413).json({ error: "Each photo must be under 5 MB and each PDF under 10 MB." }); return; }
      if ((kind === "brochure" && data.subarray(0,5).toString() !== "%PDF-") || (kind === "image" && !(["image/jpeg","image/png","image/webp"].includes(file.mimeType!)))) { res.status(400).json({ error: "File contents do not match the selected file type." }); return; }
      accepted.push({ fileKind: kind as "image" | "brochure", mimeType: file.mimeType!, originalName: file.name.slice(0,180), data });
    }
    const imageBuffers = accepted.filter((file) => file.fileKind === "image").map((file) => file.data);
    if (existing.mode === "rent" && imageBuffers.length > 1) { res.status(400).json({ error: "Rental listings accept one photo." }); return; }
    const brochureFile = accepted.find((file) => file.fileKind === "brochure");
    const mediaInput = { registrationNumber: existing.registrationNumber,
      companyName: existing.companyName, vehicleName: existing.vehicleName, category: existing.category, specifications: existing.specifications,
      operationalHours: existing.operationalHours, description: existing.description, rentPerHour: existing.rentPerHour, price: existing.price,
      unitsAvailable: existing.unitsAvailable, vehicleImages: imageBuffers.length ? imageBuffers : existing.vehicleImages,
      brochurePdf: brochureFile?.data ?? existing.brochurePdf, brochureFilename: brochureFile?.originalName ?? existing.brochureFilename,
      status: existing.status };
    await updateVehicleListing(options.db, existing.id, existing.mode, mediaInput);
    const otherTable = existing.mode === "rent" ? "sale_vehicles" : "rental_vehicles";
    const counterpart = await options.db.query<{id:string}>(`SELECT id FROM ${otherTable} WHERE registration_number=$1`,[existing.registrationNumber]);
    if(counterpart.rows[0]){
      const otherMode = existing.mode === "rent" ? "sale" : "rent";
      const other = await getVehicleListing(options.db,counterpart.rows[0].id,otherMode);
      if(other) await updateVehicleListing(options.db,other.id,otherMode,{...mediaInput,rentPerHour:other.rentPerHour,price:other.price,unitsAvailable:other.unitsAvailable});
    }
    res.status(201).json({ files: accepted.map((file, index) => ({ id: `${existing.id}-${index}`, fileKind: file.fileKind,
      originalName: file.originalName, url: file.fileKind === "brochure" ? `/api/vehicles/${existing.id}/brochure?mode=${existing.mode}` : `/api/vehicles/${existing.id}/images/${index}?mode=${existing.mode}` })) });
  });

  app.post("/api/enquiries", enquiryLimiter, async (req, res) => {
    const parsed = enquiryInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please check the enquiry details and try again.", details: parsed.error.flatten() });
      return;
    }
    try {
      const enquiry = await createCanonicalEnquiry(options.db, parsed.data);
      res.status(201).json({ enquiry: { id: enquiry.id, status: enquiry.status } });
    } catch (error) {
      if (error instanceof Error && error.message.includes("machine could not be found")) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  });

  app.post("/api/admin/login", loginLimiter, (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!safeEqual(email.toLowerCase(), options.adminEmail.trim().toLowerCase()) || !safeEqual(password, options.adminPassword)) {
      res.status(401).json({ error: "Email or password is incorrect." });
      return;
    }
    const sameSite = secure && req.get("origin") === options.legacyAdminOrigin ? "none" : secure ? "lax" : "strict";
    issueSession(res, options.adminEmail, options.sessionSecret, secure, sameSite);
    res.json({ email: options.adminEmail });
  });

  app.get("/api/admin/me", adminOnly, (_req, res) => res.json({ email: options.adminEmail }));
  app.post("/api/admin/logout", adminOnly, (req, res) => {
    const sameSite = secure && req.get("origin") === options.legacyAdminOrigin ? "none" : secure ? "lax" : "strict";
    clearSession(res, secure, sameSite);
    res.status(204).end();
  });

  app.get("/api/admin/machines", adminOnly, async (_req, res) => {
    const vehicles = await listVehicleListings(options.db, { includeUnavailable: true });
    res.json({ machines: vehicles.map((vehicle) => presentVehicle(vehicle)) });
  });

  app.get("/api/admin/enquiries", adminOnly, async (_req, res) => {
    res.json({ enquiries: await listCanonicalEnquiries(options.db) });
  });

  app.patch("/api/admin/enquiries/:id/status", adminOnly, async (req, res) => {
    const status = req.body?.status;
    if (status !== "live" && status !== "solved") {
      res.status(400).json({ error: "Status must be live or solved." });
      return;
    }
    const enquiry = await updateCanonicalEnquiryStatus(options.db, req.params.id, status);
    if (!enquiry) {
      res.status(404).json({ error: "Enquiry not found." });
      return;
    }
    res.json({ enquiry });
  });

  app.post("/api/admin/machines", adminOnly, async (req, res) => {
    const parsed = machineInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Machine details are invalid.", details: parsed.error.flatten() });
      return;
    }
    const input = parsed.data;
    const shared = { registrationNumber: input.registrationNumber || `${input.brand}-${Date.now()}`, companyName: input.brand,
      vehicleName: input.name, category: input.category, specifications: input.specifications, operationalHours: input.hours,
      description: input.description, status: input.status, vehicleImages: [], brochurePdf: null, brochureFilename: null,
      rentPerHour: null, price: null, unitsAvailable: input.unitsAvailable };
    const created = [];
    if (input.forRent) created.push(await createVehicleListing(options.db, "rent", { ...shared, rentPerHour: input.rentPerHour }));
    if (input.forSale) created.push(await createVehicleListing(options.db, "sale", { ...shared, price: input.salePrice }));
    res.status(201).json({ machine: presentVehicle(created[0]) });
  });

  app.put("/api/admin/machines/:id", adminOnly, async (req, res) => {
    const parsed = machineInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Machine details are invalid.", details: parsed.error.flatten() });
      return;
    }
    const current = await getVehicleListing(options.db, req.params.id);
    if (!current) { res.status(404).json({ error: "Machine not found." }); return; }
    const input = parsed.data;
    const base = { registrationNumber: input.registrationNumber || current.registrationNumber, companyName: input.brand, vehicleName: input.name,
      category: input.category, specifications: input.specifications, operationalHours: input.hours, description: input.description,
      status: input.status, vehicleImages: current.vehicleImages, brochurePdf: current.brochurePdf, brochureFilename: current.brochureFilename,
      rentPerHour: current.rentPerHour, price: current.price, unitsAvailable: input.unitsAvailable };
    const machine = await updateVehicleListing(options.db, req.params.id, current.mode, { ...base,
      rentPerHour: current.mode === "rent" ? input.rentPerHour : null, price: current.mode === "sale" ? input.salePrice : null });
    if (!machine) {
      res.status(404).json({ error: "Machine not found." });
      return;
    }
    res.json({ machine });
  });

  app.patch("/api/admin/machines/:id/status", adminOnly, async (req, res) => {
    const current = await getVehicleListing(options.db, req.params.id);
    if (!current) {
      res.status(404).json({ error: "Machine not found." });
      return;
    }
    const parsed = machineInputSchema.safeParse({ registrationNumber: current.registrationNumber, brand: current.companyName, name: current.vehicleName,
      category: current.category, description: current.description, specifications: current.specifications, photos: [], branch: "", year: 2024,
      hours: current.operationalHours, condition: "used", status: req.body?.status, rentPerHour: current.rentPerHour, salePrice: current.price,
      forRent: current.mode === "rent", forSale: current.mode === "sale" });
    if (!parsed.success) {
      res.status(400).json({ error: "Status must be available, maintenance, sold, or archived." });
      return;
    }
    const machine = await updateVehicleListing(options.db, req.params.id, current.mode, { registrationNumber: current.registrationNumber,
      companyName: current.companyName, vehicleName: current.vehicleName, category: current.category, specifications: current.specifications,
      operationalHours: current.operationalHours, description: current.description, rentPerHour: current.rentPerHour, price: current.price,
      unitsAvailable: current.unitsAvailable, vehicleImages: current.vehicleImages, brochurePdf: current.brochurePdf,
      brochureFilename: current.brochureFilename, status: req.body.status });
    res.json({ machine });
  });

  if (options.adminDistPath) {
    app.use("/admin", express.static(options.adminDistPath, { index: false, redirect: false }));
    app.get(/^\/admin(?:\/.*)?\/?$/, (_req, res, next) => {
      res.sendFile(join(options.adminDistPath!, "index.html"), (error) => { if (error) next(error); });
    });
  }

  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    console.error("API request failed", error);
    if (error instanceof ZodError) {
      res.status(400).json({ error: "Request is invalid.", details: error.flatten() });
      return;
    }
    res.status(500).json({ error: "Unexpected API error." });
  };
  app.use(errors);
  return app;
}
