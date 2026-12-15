import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Enquiry, EnquiryInput, EnquiryStatus, MachineInput, VehicleInput, VehicleListing, VehicleMode } from "./types.js";

type Queryable = Pick<Pool, "query">;

const iso = (value: Date | string) => value instanceof Date ? value.toISOString() : new Date(value).toISOString();
const json = <T>(value: T | string): T => typeof value === "string" ? JSON.parse(value) as T : value;

async function transaction<T>(db: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try { await client.query("BEGIN"); const result = await action(client); await client.query("COMMIT"); return result; }
  catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function initializeDatabase(db: Pool): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS rental_vehicles (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), registration_number TEXT NOT NULL UNIQUE,
      company_name TEXT NOT NULL, vehicle_name TEXT, category TEXT,
      specifications JSONB NOT NULL DEFAULT '{}'::jsonb, vehicle_images BYTEA[] NOT NULL DEFAULT '{}',
      brochure_pdf BYTEA, brochure_filename TEXT, operational_hours INT,
      description TEXT NOT NULL DEFAULT '', rent_per_hour NUMERIC(14,2),
      status TEXT NOT NULL DEFAULT 'available', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS sale_vehicles (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), registration_number TEXT NOT NULL UNIQUE,
      company_name TEXT NOT NULL, vehicle_name TEXT, category TEXT,
      specifications JSONB NOT NULL DEFAULT '{}'::jsonb, vehicle_images BYTEA[] NOT NULL DEFAULT '{}',
      brochure_pdf BYTEA, brochure_filename TEXT, operational_hours BIGINT,
      description TEXT NOT NULL DEFAULT '', price NUMERIC(14,2),
      units_available INTEGER NOT NULL DEFAULT 1 CHECK (units_available >= 0),
      status TEXT NOT NULL DEFAULT 'available', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, phone_number TEXT NOT NULL UNIQUE, whatsapp_number TEXT,
      email TEXT, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rented_history (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id UUID NOT NULL REFERENCES rental_vehicles(id),
      registration_number TEXT NOT NULL, user_id UUID NOT NULL REFERENCES users(id), paid_amount NUMERIC(14,2),
      start_date DATE NOT NULL, end_date DATE NOT NULL CHECK (end_date >= start_date),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS sale_history (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id UUID NOT NULL REFERENCES sale_vehicles(id),
      registration_number TEXT NOT NULL, company_name TEXT NOT NULL, specifications JSONB NOT NULL DEFAULT '{}'::jsonb,
      vehicle_images BYTEA[] NOT NULL DEFAULT '{}', brochure_pdf BYTEA, description TEXT NOT NULL DEFAULT '',
      user_id UUID NOT NULL REFERENCES users(id), final_price NUMERIC(14,2) NOT NULL, sold_date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS enquiries (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id),
      rental_vehicle_id UUID REFERENCES rental_vehicles(id) ON DELETE SET NULL,
      sale_vehicle_id UUID REFERENCES sale_vehicles(id) ON DELETE SET NULL, registration_number TEXT,
      enquiry_type TEXT NOT NULL CHECK (enquiry_type IN ('normal','rental','buyer')), location TEXT, requested_date DATE,
      details TEXT, status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live','solved')),
      created_at TIMESTAMPTZ NOT NULL, solved_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL
      ,CHECK (rental_vehicle_id IS NULL OR sale_vehicle_id IS NULL)
    );
    CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_rental_vehicles_status ON rental_vehicles(status);
    CREATE INDEX IF NOT EXISTS idx_sale_vehicles_status ON sale_vehicles(status);
  `);
}

/** Fill empty photo arrays with the bundled logo while preserving any uploaded photos. */
export async function fillVehicleImageDefaults(db: Pool, defaultImage: Buffer): Promise<{ rentals: number; sales: number }> {
  const imageHex = defaultImage.toString("hex");
  return transaction(db, async (client) => {
    const rentals = await client.query(
      "UPDATE rental_vehicles SET vehicle_images=ARRAY[decode($1,'hex')] WHERE vehicle_images='{}'::bytea[]",
      [imageHex],
    );
    const sales = await client.query(
      "UPDATE sale_vehicles SET vehicle_images=ARRAY[decode($1,'hex')] WHERE vehicle_images='{}'::bytea[]",
      [imageHex],
    );
    return { rentals: rentals.rowCount ?? 0, sales: sales.rowCount ?? 0 };
  });
}

/** Copy legacy listings forward without deleting or modifying their source rows. */
export async function migrateLegacyInventory(db: Pool): Promise<{ rentals: number; sales: number }> {
  const legacy = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name='machine_units'");
  if (!legacy.rowCount) return { rentals: 0, sales: 0 };
  return transaction(db, async (client) => {
    const rentals = await client.query(`
      INSERT INTO rental_vehicles
        (id,registration_number,company_name,vehicle_name,category,specifications,operational_hours,description,
         rent_per_hour,status,created_at,updated_at)
      SELECT u.id::uuid, COALESCE(u.registration_number,'LEGACY-' || u.id),
        m.brand,m.name,m.category,m.specifications_json,u.hours,m.description,NULL,u.status,u.created_at,u.updated_at
      FROM machine_units u JOIN machine_models m ON m.id=u.model_id
      WHERE u.for_rent=true
      ON CONFLICT (id) DO NOTHING`);
    const sales = await client.query(`
      INSERT INTO sale_vehicles
        (id,registration_number,company_name,vehicle_name,category,specifications,operational_hours,description,
         price,units_available,status,created_at,updated_at)
      SELECT u.id::uuid, COALESCE(u.registration_number,'LEGACY-' || u.id),
        m.brand,m.name,m.category,m.specifications_json,u.hours,m.description,u.sale_price,1,u.status,u.created_at,u.updated_at
      FROM machine_units u JOIN machine_models m ON m.id=u.model_id
      WHERE u.for_sale=true
      ON CONFLICT (id) DO NOTHING`);
    return { rentals: rentals.rowCount ?? 0, sales: sales.rowCount ?? 0 };
  });
}

type VehicleDbRow = {
  id:string; registration_number:string; company_name:string; vehicle_name:string|null; category:string|null;
  specifications:Record<string,string>|string; vehicle_images:Buffer[]|null; brochure_pdf:Buffer|null;
  brochure_filename:string|null; operational_hours:number|null; description:string; rent_per_hour:number|null;
  price:number|null; units_available:number|null; status:VehicleListing["status"]; created_at:Date|string; updated_at:Date|string;
};
function fromVehicleRow(row: VehicleDbRow, mode: VehicleMode): VehicleListing {
  return { id:row.id,registrationNumber:row.registration_number,companyName:row.company_name,vehicleName:row.vehicle_name,
    category:row.category,specifications:json(row.specifications),vehicleImages:row.vehicle_images ?? [],brochurePdf:row.brochure_pdf,
    brochureFilename:row.brochure_filename,operationalHours:row.operational_hours,description:row.description,
    rentPerHour:row.rent_per_hour,price:row.price,unitsAvailable:row.units_available,status:row.status,
    createdAt:iso(row.created_at),updatedAt:iso(row.updated_at),mode };
}

export async function listVehicleListings(db: Queryable, options: { mode?:VehicleMode; category?:string; search?:string; includeUnavailable?:boolean } = {}): Promise<VehicleListing[]> {
  const modes:VehicleMode[] = options.mode ? [options.mode] : ["rent","sale"];
  const listings:VehicleListing[]=[];
  for (const mode of modes) {
    const table = mode === "rent" ? "rental_vehicles" : "sale_vehicles";
    const conditions:string[]=[]; const values:unknown[]=[];
    if (!options.includeUnavailable) conditions.push("status='available'");
    if (options.category) { values.push(options.category); conditions.push(`category=$${values.length}`); }
    if (options.search?.trim()) { values.push(`%${options.search.trim()}%`); conditions.push(`(registration_number ILIKE $${values.length} OR company_name ILIKE $${values.length} OR vehicle_name ILIKE $${values.length} OR category ILIKE $${values.length})`); }
    const where=conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
    const rows=await db.query<VehicleDbRow>(`SELECT *,${mode === "rent" ? "NULL::integer" : "units_available"} AS units_available FROM ${table}${where} ORDER BY created_at DESC, registration_number`,values);
    listings.push(...rows.rows.map((row)=>fromVehicleRow(row,mode)));
  }
  return listings;
}

export async function getVehicleListing(db:Queryable,id:string,mode?:VehicleMode):Promise<VehicleListing|undefined>{
  const modes:VehicleMode[]=mode?[mode]:["rent","sale"];
  for(const currentMode of modes){const table=currentMode==="rent"?"rental_vehicles":"sale_vehicles";const result=await db.query<VehicleDbRow>(`SELECT *,${currentMode==="rent"?"NULL::integer":"units_available"} AS units_available FROM ${table} WHERE id=$1`,[id]);if(result.rows[0])return fromVehicleRow(result.rows[0],currentMode);}
  return undefined;
}

export async function createVehicleListing(db:Pool,mode:VehicleMode,input:VehicleInput):Promise<VehicleListing>{
  const id=randomUUID();
  const images=input.vehicleImages??[];
  const imagesSql=images.length?`ARRAY[${images.map((_,i)=>`decode($${7+i},'hex')`).join(",")}]`:`'{}'::bytea[]`;
  const values:unknown[]=[id,input.registrationNumber,input.companyName,input.vehicleName,input.category,JSON.stringify(input.specifications),...images.map((image)=>image.toString("hex"))];
  const next=values.length+1;
  values.push(input.brochurePdf??null,input.brochureFilename??null,input.operationalHours,input.description);
  if(mode==="rent"){
    values.push(input.rentPerHour,input.status);
    await db.query(`INSERT INTO rental_vehicles(id,registration_number,company_name,vehicle_name,category,specifications,vehicle_images,brochure_pdf,brochure_filename,operational_hours,description,rent_per_hour,status)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,${imagesSql},$${next},$${next+1},$${next+2},$${next+3},$${next+4},$${next+5})`,values);
  } else {
    values.push(input.price,input.unitsAvailable,input.status);
    await db.query(`INSERT INTO sale_vehicles(id,registration_number,company_name,vehicle_name,category,specifications,vehicle_images,brochure_pdf,brochure_filename,operational_hours,description,price,units_available,status)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,${imagesSql},$${next},$${next+1},$${next+2},$${next+3},$${next+4},$${next+5},$${next+6})`,values);
  }
  return (await getVehicleListing(db,id,mode))!;
}

export async function updateVehicleListing(db:Pool,id:string,mode:VehicleMode,input:VehicleInput):Promise<VehicleListing|undefined>{
  const table=mode==="rent"?"rental_vehicles":"sale_vehicles";
  const values:unknown[]=[input.registrationNumber,input.companyName,input.vehicleName,input.category,JSON.stringify(input.specifications)];
  const sets=["registration_number=$1","company_name=$2","vehicle_name=$3","category=$4","specifications=$5::jsonb"];
  const images=input.vehicleImages??[];
  if(images.length){const slots=images.map((image)=>{values.push(image.toString("hex"));return `decode($${values.length},'hex')`;});sets.push(`vehicle_images=ARRAY[${slots.join(",")}]`);}
  if(input.brochurePdf){values.push(input.brochurePdf);sets.push(`brochure_pdf=$${values.length}`);}
  if(input.brochureFilename){values.push(input.brochureFilename);sets.push(`brochure_filename=$${values.length}`);}
  values.push(input.operationalHours);sets.push(`operational_hours=$${values.length}`);
  values.push(input.description);sets.push(`description=$${values.length}`);
  if(mode==="rent"){values.push(input.rentPerHour);sets.push(`rent_per_hour=$${values.length}`);}
  else {values.push(input.price);sets.push(`price=$${values.length}`);values.push(input.unitsAvailable);sets.push(`units_available=$${values.length}`);}
  values.push(input.status);sets.push(`status=$${values.length}`);values.push(id);
  const result=await db.query(`UPDATE ${table} SET ${sets.join(",")},updated_at=NOW() WHERE id=$${values.length} RETURNING id`,values);
  return result.rowCount ? getVehicleListing(db,id,mode) : undefined;
}

export async function deleteLinkedVehicleListings(db:Pool,id:string):Promise<"deleted"|"not_found"|"has_history">{
  return transaction(db,async(client)=>{
    const selected=await client.query<{registration_number:string}>(
      "SELECT registration_number FROM rental_vehicles WHERE id=$1 UNION ALL SELECT registration_number FROM sale_vehicles WHERE id=$1",[id]);
    const registration=selected.rows[0]?.registration_number;
    if(!registration)return "not_found";
    const rentals=await client.query<{id:string}>("SELECT id FROM rental_vehicles WHERE registration_number=$1",[registration]);
    const sales=await client.query<{id:string}>("SELECT id FROM sale_vehicles WHERE registration_number=$1",[registration]);
    for(const vehicle of rentals.rows){
      const history=await client.query<{count:string}>("SELECT COUNT(*)::text AS count FROM rented_history WHERE vehicle_id=$1",[vehicle.id]);
      if(Number(history.rows[0]?.count??0)>0)return "has_history";
    }
    for(const vehicle of sales.rows){
      const history=await client.query<{count:string}>("SELECT COUNT(*)::text AS count FROM sale_history WHERE vehicle_id=$1",[vehicle.id]);
      if(Number(history.rows[0]?.count??0)>0)return "has_history";
    }
    if(rentals.rows.length)await client.query("DELETE FROM rental_vehicles WHERE registration_number=$1",[registration]);
    if(sales.rows.length)await client.query("DELETE FROM sale_vehicles WHERE registration_number=$1",[registration]);
    return "deleted";
  });
}

type SeedMachine = MachineInput;
const photo = (name: string) => `/images/${name}.jpeg`;
const sampleInventory: SeedMachine[] = [
  { brand:"Sample fleet",name:"30T Telescopic Boom Crane",category:"Cranes",description:"Illustrative sample crane for general lifting and equipment placement.",specifications:{capacity:"30 tonnes",boom:"33 m"},photos:[photo("img1")],branch:"Lucknow, Uttar Pradesh",year:2022,hours:3200,condition:"used",status:"available",rentPerDay:24000,salePrice:null,forRent:true,forSale:false },
  { brand:"Sample fleet",name:"50T All-Terrain Mobile Crane",category:"Cranes",description:"Illustrative all-terrain rental listing for construction and industrial work.",specifications:{capacity:"50 tonnes",boom:"44 m"},photos:[photo("img2")],branch:"Lucknow, Uttar Pradesh",year:2022,hours:2800,condition:"used",status:"available",rentPerDay:32000,salePrice:null,forRent:true,forSale:false },
  { brand:"Sample fleet",name:"100T All-Terrain Mobile Crane",category:"Cranes",description:"Illustrative high-capacity mobile crane rental listing.",specifications:{capacity:"100 tonnes",boom:"60 m"},photos:[photo("img3")],branch:"Lucknow, Uttar Pradesh",year:2021,hours:4300,condition:"used",status:"available",rentPerDay:58000,salePrice:null,forRent:true,forSale:false },
  { brand:"Sample fleet",name:"250T Lattice Boom Crawler Crane",category:"Cranes",description:"Illustrative crawler crane rental listing for heavy infrastructure work.",specifications:{capacity:"250 tonnes",boom:"84 m"},photos:[photo("img4")],branch:"Kanpur, Uttar Pradesh",year:2020,hours:5100,condition:"used",status:"available",rentPerDay:110000,salePrice:null,forRent:true,forSale:false },
  { brand:"Sample fleet",name:"40T Low-Bed Transport Trailer",category:"Trailers",description:"Illustrative trailer listing for moving heavy machinery between sites.",specifications:{payload:"40 tonnes"},photos:[photo("img5")],branch:"Ayodhya, Uttar Pradesh",year:2022,hours:1200,condition:"used",status:"available",rentPerDay:18000,salePrice:null,forRent:true,forSale:false },
  { brand:"Sample dealership",name:"50T All-Terrain Mobile Crane",category:"Cranes",description:"Illustrative new dealership listing.",specifications:{capacity:"50 tonnes",boom:"44 m"},photos:[photo("img6")],branch:"Lucknow, Uttar Pradesh",year:2024,hours:0,condition:"new",status:"available",rentPerDay:null,salePrice:12000000,forRent:false,forSale:true },
  { brand:"Sample dealership",name:"100T All-Terrain Mobile Crane",category:"Cranes",description:"Illustrative used dealership listing. Verify service history and availability.",specifications:{capacity:"100 tonnes",boom:"60 m"},photos:[photo("img7")],branch:"Delhi NCR",year:2020,hours:4900,condition:"used",status:"available",rentPerDay:null,salePrice:24000000,forRent:false,forSale:true },
  { brand:"Sample dealership",name:"250T Lattice Boom Crawler Crane",category:"Cranes",description:"Illustrative used crawler crane listing; sale price available on request.",specifications:{capacity:"250 tonnes",boom:"84 m"},photos:[photo("img8")],branch:"Lucknow, Uttar Pradesh",year:2019,hours:6300,condition:"used",status:"available",rentPerDay:null,salePrice:null,forRent:false,forSale:true },
  { brand:"Sample dealership",name:"16T Heavy Duty Tipper Truck",category:"Trucks",description:"Illustrative used transport vehicle listing.",specifications:{payload:"16 tonnes"},photos:[photo("img9")],branch:"Kanpur, Uttar Pradesh",year:2022,hours:2200,condition:"used",status:"available",rentPerDay:null,salePrice:3800000,forRent:false,forSale:true },
  { brand:"Sample dealership",name:"40T Low-Bed Transport Trailer",category:"Trailers",description:"Illustrative new trailer listing for heavy equipment transport.",specifications:{payload:"40 tonnes"},photos:[photo("img10")],branch:"Lucknow, Uttar Pradesh",year:2023,hours:0,condition:"new",status:"available",rentPerDay:null,salePrice:5200000,forRent:false,forSale:true },
];

export async function seedDatabase(db: Pool): Promise<void> {
  const rentals = await db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM rental_vehicles");
  if (Number(rentals.rows[0].count) === 0) {
    let index = 0;
    for (const sample of sampleInventory.filter((item) => item.forRent)) {
      index++;
      await createVehicleListing(db, "rent", { registrationNumber: `DUMMY-RENT-${String(index).padStart(2,"0")}`,
        companyName: sample.brand, vehicleName: sample.name, category: sample.category, specifications: sample.specifications,
        operationalHours: sample.hours, description: sample.description, rentPerHour: sample.rentPerDay ? Math.round(sample.rentPerDay / 8) : null,
        price: null, unitsAvailable: null, status: sample.status, vehicleImages: [], brochurePdf: null, brochureFilename: null });
    }
  }
  const sales = await db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM sale_vehicles");
  if (Number(sales.rows[0].count) === 0) {
    let index = 0;
    for (const sample of sampleInventory.filter((item) => item.forSale)) {
      index++;
      await createVehicleListing(db, "sale", { registrationNumber: `DUMMY-SALE-${String(index).padStart(2,"0")}`,
        companyName: sample.brand, vehicleName: sample.name, category: sample.category, specifications: sample.specifications,
        operationalHours: sample.hours, description: sample.description, rentPerHour: null, price: sample.salePrice,
        unitsAvailable: 1, status: sample.status, vehicleImages: [], brochurePdf: null, brochureFilename: null });
    }
  }
}

type EnquiryRow = { id:string;user_id:string;name:string;phone_number:string;whatsapp_number:string|null;email:string|null;
  vehicle_id:string|null;registration_number:string|null;machine_name:string|null;type:Enquiry["type"];location:string|null;
  requested_date:Date|string|null;details:string|null;status:EnquiryStatus;created_at:Date|string;solved_at:Date|string|null;updated_at:Date|string };
function fromEnquiryRow(r: EnquiryRow): Enquiry { return { id:r.id,userId:r.user_id,name:r.name,phone:r.phone_number,
  whatsapp:r.whatsapp_number,email:r.email,vehicleId:r.vehicle_id,registrationNumber:r.registration_number,machineName:r.machine_name,
  type:r.type,location:r.location,requestedDate:r.requested_date instanceof Date ? r.requested_date.toISOString().slice(0,10) : r.requested_date,details:r.details,status:r.status,createdAt:iso(r.created_at),
  solvedAt:r.solved_at ? iso(r.solved_at) : null,updatedAt:iso(r.updated_at) }; }

/** Canonical customer enquiry flow backed only by the approved six-table design. */
const canonicalEnquirySelect = `SELECT e.id,e.user_id,u.name,u.phone_number,u.whatsapp_number,u.email,
  COALESCE(e.rental_vehicle_id,e.sale_vehicle_id)::text AS vehicle_id,e.registration_number,
  COALESCE(rv.vehicle_name,sv.vehicle_name) AS machine_name,e.enquiry_type AS type,e.location,
  e.requested_date AS requested_date,e.details,e.status,e.created_at,e.solved_at,e.updated_at
  FROM enquiries e JOIN users u ON u.id=e.user_id
  LEFT JOIN rental_vehicles rv ON rv.id=e.rental_vehicle_id LEFT JOIN sale_vehicles sv ON sv.id=e.sale_vehicle_id`;

export async function createCanonicalEnquiry(db: Pool, input: EnquiryInput): Promise<Enquiry> {
  const phone = input.phone.replace(/[\s()-]/g, ""), now = new Date(), enquiryId = randomUUID();
  await transaction(db, async (client) => {
    const user = await client.query<{id:string}>(`INSERT INTO users(id,name,phone_number,whatsapp_number,email,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$6) ON CONFLICT(phone_number) DO UPDATE SET name=EXCLUDED.name,
      whatsapp_number=COALESCE(EXCLUDED.whatsapp_number,users.whatsapp_number),email=COALESCE(EXCLUDED.email,users.email),updated_at=EXCLUDED.updated_at RETURNING id`,
      [randomUUID(),input.name,phone,input.whatsapp||null,input.email||null,now]);
    let rentalId:string|null=null, saleId:string|null=null, registration:string|null=null;
    if(input.vehicleId){
      const rental=await client.query<{registration_number:string}>("SELECT registration_number FROM rental_vehicles WHERE id=$1",[input.vehicleId]);
      if(rental.rowCount){rentalId=input.vehicleId;registration=rental.rows[0].registration_number;}
      else {const sale=await client.query<{registration_number:string}>("SELECT registration_number FROM sale_vehicles WHERE id=$1",[input.vehicleId]);
        if(!sale.rowCount) throw new Error("The selected machine could not be found."); saleId=input.vehicleId;registration=sale.rows[0].registration_number;}
    }
    await client.query(`INSERT INTO enquiries(id,user_id,rental_vehicle_id,sale_vehicle_id,registration_number,enquiry_type,location,requested_date,details,status,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'live',$10,$10)`,[enquiryId,user.rows[0].id,rentalId,saleId,registration,input.type,input.location||null,input.requestedDate||null,input.details||null,now]);
  });
  const result=await db.query<EnquiryRow>(`${canonicalEnquirySelect} WHERE e.id=$1`,[enquiryId]);
  return fromEnquiryRow(result.rows[0]);
}
export async function listCanonicalEnquiries(db:Queryable):Promise<Enquiry[]> {
  const result=await db.query<EnquiryRow>(`${canonicalEnquirySelect} ORDER BY e.created_at DESC`);
  return result.rows.map(fromEnquiryRow);
}
export async function updateCanonicalEnquiryStatus(db:Pool,id:string,status:EnquiryStatus):Promise<Enquiry|undefined>{
  const now=new Date();const result=await db.query("UPDATE enquiries SET status=$1,solved_at=$2,updated_at=$3 WHERE id=$4 RETURNING id",[status,status==="solved"?now:null,now,id]);
  if(!result.rowCount)return undefined;const row=await db.query<EnquiryRow>(`${canonicalEnquirySelect} WHERE e.id=$1`,[id]);return row.rows[0]?fromEnquiryRow(row.rows[0]):undefined;
}
