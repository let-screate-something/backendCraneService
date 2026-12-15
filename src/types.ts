export type MachineCategory = "Cranes" | "Trailers" | "Trucks";
export type MachineCondition = "new" | "used";
export type MachineStatus = "available" | "maintenance" | "sold" | "archived";

export type VehicleMode = "rent" | "sale";
export type VehicleListing = {
  id: string;
  registrationNumber: string;
  companyName: string;
  vehicleName: string | null;
  category: string | null;
  specifications: Record<string, string>;
  vehicleImages: Buffer[];
  brochurePdf: Buffer | null;
  brochureFilename: string | null;
  operationalHours: number | null;
  description: string;
  rentPerHour: number | null;
  price: number | null;
  unitsAvailable: number | null;
  status: MachineStatus;
  createdAt: string;
  updatedAt: string;
  mode: VehicleMode;
};

export type VehicleInput = Omit<VehicleListing, "id" | "createdAt" | "updatedAt" | "mode">;

export type Machine = {
  id: string;
  registrationNumber: string | null;
  modelId: string;
  brand: string;
  name: string;
  category: MachineCategory;
  description: string;
  specifications: Record<string, string>;
  photos: string[];
  branch: string;
  year: number;
  hours: number | null;
  condition: MachineCondition;
  status: MachineStatus;
  rentPerDay: number | null;
  salePrice: number | null;
  forRent: boolean;
  forSale: boolean;
  createdAt: string;
  updatedAt: string;
};

export type MachineInput = Omit<Machine, "id" | "modelId" | "createdAt" | "updatedAt" | "registrationNumber"> & { registrationNumber?: string | null };

export type EnquiryStatus = "live" | "solved";
export type EnquiryType = "normal" | "rental" | "buyer";
export type Enquiry = {
  id: string;
  userId: string;
  name: string;
  phone: string;
  whatsapp: string | null;
  email: string | null;
  vehicleId: string | null;
  registrationNumber: string | null;
  machineName: string | null;
  type: EnquiryType;
  location: string | null;
  requestedDate: string | null;
  details: string | null;
  status: EnquiryStatus;
  solvedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EnquiryInput = {
  name: string;
  phone: string;
  whatsapp?: string;
  email?: string;
  vehicleId?: string;
  type: EnquiryType;
  location?: string;
  requestedDate?: string;
  details?: string;
};
