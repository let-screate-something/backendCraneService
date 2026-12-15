import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCanonicalEnquiry, createVehicleListing, fillVehicleImageDefaults, initializeDatabase, listCanonicalEnquiries, listVehicleListings, migrateLegacyInventory, seedDatabase, updateVehicleListing } from "./database.js";
import { createTestPool } from "./test-db.js";

const db = createTestPool();
beforeAll(async () => { await initializeDatabase(db); });
beforeEach(async () => { await seedDatabase(db); });
afterEach(async () => { await db.query("DROP TABLE IF EXISTS machine_units; DROP TABLE IF EXISTS machine_models; DELETE FROM enquiries; DELETE FROM rented_history; DELETE FROM sale_history; DELETE FROM users; DELETE FROM rental_vehicles; DELETE FROM sale_vehicles;"); });
afterAll(async () => { await db.end(); });

describe("approved PostgreSQL schema", () => {
  it("creates only the six approved application tables on a fresh database", async () => {
    const result = await db.query<{table_name:string}>("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'");
    expect(result.rows.map((row)=>row.table_name).sort()).toEqual([
      "enquiries","rental_vehicles","rented_history","sale_history","sale_vehicles","users",
    ]);
  });

  it("seeds five rental and five sale listings in their separate tables", async () => {
    expect(await listVehicleListings(db, { mode: "rent" })).toHaveLength(5);
    expect(await listVehicleListings(db, { mode: "sale" })).toHaveLength(5);
  });

  it("stores uploaded photos and brochure bytes directly on a vehicle", async () => {
    const listing = await createVehicleListing(db, "sale", { registrationNumber: "BIN-SALE-1", companyName: "Test Make",
      vehicleName: "Test Crane", category: "Cranes", specifications: { capacity: "40 tonnes" }, operationalHours: 10,
      description: "Binary storage test", rentPerHour: null, price: 100000, unitsAvailable: 1, status: "available",
      vehicleImages: [Buffer.from([0xff,0xd8,0xff])], brochurePdf: Buffer.from("%PDF-test"), brochureFilename: "test.pdf" });
    const result = await db.query<{vehicle_images:Buffer[];brochure_pdf:Buffer;brochure_filename:string}>("SELECT vehicle_images,brochure_pdf,brochure_filename FROM sale_vehicles WHERE id=$1",[listing.id]);
    expect(result.rows[0].vehicle_images[0]).toEqual(Buffer.from([0xff,0xd8,0xff]));
    expect(result.rows[0].brochure_pdf.toString()).toBe("%PDF-test");
    expect(result.rows[0].brochure_filename).toBe("test.pdf");
  });

  it("fills empty rental and sale photo arrays with the logo without replacing uploaded images", async () => {
    const uploadedPhoto = Buffer.from([0x11, 0x22, 0x33]);
    const existingPhotoVehicle = await createVehicleListing(db, "sale", {
      registrationNumber: "PRESERVE-PHOTO-1", companyName: "Test Make", vehicleName: "Photo Crane",
      category: "Cranes", specifications: {}, operationalHours: null, description: "Preserve uploaded photo",
      rentPerHour: null, price: 1, unitsAvailable: 1, status: "available", vehicleImages: [uploadedPhoto],
      brochurePdf: null, brochureFilename: null,
    });
    const logo = Buffer.from([0xff, 0xd8, 0xff, 0x01]);

    expect(await fillVehicleImageDefaults(db, logo)).toEqual({ rentals: 5, sales: 5 });
    const stored = await db.query<{vehicle_images:Buffer[]}>("SELECT vehicle_images FROM sale_vehicles WHERE id=$1", [existingPhotoVehicle.id]);
    expect(stored.rows[0].vehicle_images[0]).toEqual(uploadedPhoto);
    expect(await fillVehicleImageDefaults(db, logo)).toEqual({ rentals: 0, sales: 0 });
  });

  it("updates listing details without replacing stored files", async () => {
    const listing = (await listVehicleListings(db,{mode:"rent"}))[0];
    const updated = await updateVehicleListing(db,listing.id,"rent",{...listing,description:"Changed"});
    expect(updated?.description).toBe("Changed");
    expect(updated?.registrationNumber).toBe(listing.registrationNumber);
  });

  it("creates or reuses a customer by normalized phone for enquiries", async () => {
    const listing = (await listVehicleListings(db,{mode:"rent"}))[0];
    const first = await createCanonicalEnquiry(db,{name:"Asha Kumar",phone:"+91 90000-00000",type:"rental",vehicleId:listing.id,details:"Need a crane"});
    const second = await createCanonicalEnquiry(db,{name:"Asha Kumar",phone:"+91 90000-00000",type:"normal",details:"Follow-up"});
    expect(first.registrationNumber).toBe(listing.registrationNumber);
    expect(second.userId).toBe(first.userId);
    expect(await listCanonicalEnquiries(db)).toHaveLength(2);
  });

  it("copies old inventory when legacy tables exist and leaves their rows in place", async () => {
    await db.query(`CREATE TABLE machine_models(id TEXT PRIMARY KEY,brand TEXT,name TEXT,category TEXT,description TEXT,specifications_json JSONB,photos_json JSONB);
      CREATE TABLE machine_units(id TEXT PRIMARY KEY,model_id TEXT REFERENCES machine_models(id),registration_number TEXT,branch TEXT,year INTEGER,hours INTEGER,condition TEXT,status TEXT,rent_per_day DOUBLE PRECISION,sale_price DOUBLE PRECISION,for_rent BOOLEAN,for_sale BOOLEAN,created_at TIMESTAMPTZ,updated_at TIMESTAMPTZ);
      INSERT INTO machine_models VALUES('legacy','Old Make','Old Crane','Cranes','preserve me','{}','[]');
      INSERT INTO machine_units VALUES('10000000-0000-4000-8000-000000000001','legacy','OLD-RENT-1','Lucknow',2020,100,'used','available',8000,null,true,false,NOW(),NOW()),
      ('10000000-0000-4000-8000-000000000002','legacy','OLD-SALE-1','Lucknow',2020,100,'used','available',null,900000,false,true,NOW(),NOW());`);
    expect(await migrateLegacyInventory(db)).toEqual({rentals:1,sales:1});
    const countsAfterFirst = await db.query<{r:string;s:string}>("SELECT (SELECT COUNT(*)::text FROM rental_vehicles) r,(SELECT COUNT(*)::text FROM sale_vehicles) s");
    await migrateLegacyInventory(db);
    const countsAfterSecond = await db.query<{r:string;s:string}>("SELECT (SELECT COUNT(*)::text FROM rental_vehicles) r,(SELECT COUNT(*)::text FROM sale_vehicles) s");
    expect(countsAfterSecond.rows[0]).toEqual(countsAfterFirst.rows[0]);
    expect((await db.query<{count:string}>("SELECT COUNT(*)::text AS count FROM machine_units")).rows[0].count).toBe("2");
    expect((await db.query<{count:string}>("SELECT COUNT(*)::text AS count FROM rental_vehicles WHERE registration_number='OLD-RENT-1'")).rows[0].count).toBe("1");
  });
});
