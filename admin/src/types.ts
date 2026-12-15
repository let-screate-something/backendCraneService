export type Machine = {
  id: string; modelId: string; registrationNumber: string | null; brand: string; name: string; category: "Cranes" | "Trailers" | "Trucks";
  description: string; specifications: Record<string, string>; photos: string[]; brochureUrl: string | null; branch: string; year: number;
  hours: number | null; condition: "new" | "used"; status: "available" | "maintenance" | "sold" | "archived";
  rentPerHour: number | null; salePrice: number | null; forRent: boolean; forSale: boolean;
  unitsAvailable?: number;
  createdAt: string; updatedAt: string;
};
export type MachineDraft = Omit<Machine, "id" | "modelId" | "createdAt" | "updatedAt">;
export type VehicleUpload = { kind: "image" | "brochure"; name: string; mimeType: string; dataBase64: string };

export type Enquiry = {
  id: string; userId: string; name: string; phone: string; whatsapp: string | null; email: string | null;
  vehicleId: string | null; registrationNumber: string | null; machineName: string | null;
  type: "normal" | "rental" | "buyer"; location: string | null; requestedDate: string | null;
  details: string | null; status: "live" | "solved"; createdAt: string; solvedAt: string | null;
};
