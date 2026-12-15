/// <reference types="vite/client" />
import type { Enquiry, Machine, MachineDraft, VehicleUpload } from "./types";

const apiBaseUrl = (import.meta.env.VITE_COLOCATED_ADMIN === "true"
  ? ""
  : import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "https://anikaenterprices.onrender.com" : "")).replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, { ...init, credentials: "include", headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch {
    throw new Error("Could not reach the API server. Start the combined backend server, then open Admin at http://localhost:4000/admin.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string; details?: { fieldErrors?: Record<string, string[]> } };
    const fieldError = Object.values(body.details?.fieldErrors ?? {}).flat().filter(Boolean).join(" ");
    throw new Error([body.error ?? `Request failed (${response.status}).`, fieldError].filter(Boolean).join(" "));
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function toVehiclePayload(machine: MachineDraft, files: VehicleUpload[], mode: "rent" | "sale") {
  const images = files.filter((file) => file.kind === "image");
  const brochure = files.find((file) => file.kind === "brochure");
  return {
    registrationNumber: machine.registrationNumber?.trim() ?? "",
    companyName: machine.brand.trim(),
    vehicleName: machine.name.trim(),
    category: machine.category,
    specifications: Object.fromEntries(Object.entries(machine.specifications)
      .map(([key, value]) => [key.trim(), value.trim()] as const)
      .filter(([key, value]) => key.length > 0 && value.length > 0)),
    operationalHours: machine.hours,
    description: machine.description,
    rentPerHour: mode === "rent" ? machine.rentPerHour : null,
    price: mode === "sale" ? machine.salePrice : null,
    unitsAvailable: mode === "sale" ? machine.unitsAvailable ?? 1 : null,
    status: machine.status,
    vehicleImagesBase64: images.slice(0, mode === "rent" ? 1 : 12).map((file) => file.dataBase64),
    brochureBase64: brochure?.dataBase64,
    brochureFilename: brochure?.name,
  };
}

async function saveVehicle(path: string, machine: MachineDraft, files: VehicleUpload[], mode: "rent" | "sale", method: "POST" | "PUT") {
  const result = await request<{ vehicle: Machine }>(`${path}?mode=${mode}`, {
    method,
    body: JSON.stringify(toVehiclePayload(machine, files, mode)),
  });
  return result.vehicle;
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  me: () => request<{ email: string }>("/api/admin/me"),
  login: (email: string, password: string) => request<{ email: string }>("/api/admin/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<void>("/api/admin/logout", { method: "POST" }),
  machines: () => request<{ machines: Machine[] }>("/api/admin/machines"),
  enquiries: () => request<{ enquiries: Enquiry[] }>("/api/admin/enquiries"),
  updateEnquiryStatus: (id: string, status: Enquiry["status"]) => request<{ enquiry: Enquiry }>(`/api/admin/enquiries/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  createMachine: async (machine: MachineDraft, files: VehicleUpload[]) => {
    const modes = ([machine.forRent && "rent", machine.forSale && "sale"].filter(Boolean)) as Array<"rent" | "sale">;
    if (!modes.length) throw new Error("Choose rent, sale, or both before saving.");
    let created: Machine | undefined;
    for (const mode of modes) created = await saveVehicle("/api/admin/vehicles", machine, files, mode, "POST");
    return { machine: created! };
  },
  updateMachine: async (id: string, machine: MachineDraft, files: VehicleUpload[]) => {
    const mode = machine.forRent ? "rent" : machine.forSale ? "sale" : null;
    if (!mode) throw new Error("Choose rent or sale before saving.");
    return { machine: await saveVehicle(`/api/admin/vehicles/${id}`, machine, files, mode, "PUT") };
  },
  deleteMachine: (id: string) => request<void>(`/api/admin/vehicles/${id}`, { method: "DELETE" }),
};
