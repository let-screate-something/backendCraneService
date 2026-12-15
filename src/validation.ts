import { z } from "zod";

export const machineInputSchema = z.object({
  registrationNumber: z.string().trim().min(1).max(40),
  brand: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(150),
  category: z.enum(["Cranes", "Trailers", "Trucks"]),
  description: z.string().trim().max(2000).default(""),
  specifications: z.record(z.string(), z.string().max(100)).default({}),
  hours: z.number().int().min(0).nullable().default(null),
  status: z.enum(["available", "maintenance", "sold", "archived"]),
  rentPerHour: z.number().min(0).nullable().default(null),
  salePrice: z.number().min(0).nullable().default(null),
  forRent: z.boolean().default(false),
  forSale: z.boolean().default(false),
  unitsAvailable: z.number().int().min(0).default(1),
}).refine((machine) => machine.forRent || machine.forSale, {
  message: "Select rent, sale, or both for this machine.",
  path: ["forRent"],
});

export type ParsedMachineInput = z.infer<typeof machineInputSchema>;

export const vehicleInputSchema = z.object({
  registrationNumber: z.string().trim().min(1).max(40),
  companyName: z.string().trim().min(1).max(150),
  vehicleName: z.string().trim().max(150).nullable().default(null),
  category: z.string().trim().max(100).nullable().default(null),
  specifications: z.record(z.string(), z.string().max(300)).default({}),
  operationalHours: z.number().int().min(0).nullable().default(null),
  description: z.string().trim().max(4000).default(""),
  rentPerHour: z.number().min(0).nullable().optional(),
  price: z.number().min(0).nullable().optional(),
  unitsAvailable: z.number().int().min(0).nullable().optional(),
  status: z.enum(["available", "maintenance", "sold", "archived"]).default("available"),
  vehicleImagesBase64: z.array(z.string()).max(12).optional(),
  brochureBase64: z.string().optional(),
  brochureFilename: z.string().max(180).optional(),
}).strict();
export type ParsedVehicleInput = z.infer<typeof vehicleInputSchema>;

export const enquiryInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(32),
  whatsapp: z.string().trim().max(32).optional().or(z.literal("")),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  vehicleId: z.string().uuid().optional().or(z.literal("")),
  type: z.enum(["normal", "rental", "buyer"]),
  location: z.string().trim().max(200).optional(),
  requestedDate: z.string().date().optional().or(z.literal("")),
  details: z.string().trim().max(2000).optional(),
});
