import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { blankMachine } from "./MachineForm";
import type { VehicleUpload } from "./types";

afterEach(() => vi.unstubAllGlobals());

const jsonResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

describe("canonical vehicle save requests", () => {
  it("checks whether the backend is available without an admin session", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.health()).resolves.toEqual({ status: "ok" });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/health");
  });

  it("shows a direct message when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(api.health()).rejects.toThrow("Could not reach the API server.");
  });

  it("updates a rental listing and sends its replacement image with the vehicle fields", async () => {
    const fetchMock=vi.fn().mockResolvedValue(jsonResponse({vehicle:{id:"rental-1"}}));
    vi.stubGlobal("fetch",fetchMock);
    const draft={...blankMachine,registrationNumber:"UP32RENT1",brand:"Anika",name:"Crane",forRent:true,forSale:false};
    const uploads:VehicleUpload[]=[
      {kind:"image",name:"new.png",mimeType:"image/png",dataBase64:"cG5n"},
      {kind:"brochure",name:"spec.pdf",mimeType:"application/pdf",dataBase64:"cGRm"},
    ];

    await api.updateMachine("rental-1",draft,uploads);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url,init]=fetchMock.mock.calls[0] as [string,RequestInit];
    expect(url).toBe("/api/admin/vehicles/rental-1?mode=rent");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toMatchObject({
      registrationNumber:"UP32RENT1",companyName:"Anika",vehicleName:"Crane",
      rentPerHour:null,vehicleImagesBase64:["cG5n"],brochureBase64:"cGRm",brochureFilename:"spec.pdf",
    });
  });

  it("sends sale quantity and all selected sale photos", async () => {
    const fetchMock=vi.fn().mockResolvedValue(jsonResponse({vehicle:{id:"sale-1"}}));
    vi.stubGlobal("fetch",fetchMock);
    const draft={...blankMachine,registrationNumber:"UP32SALE1",forRent:false,forSale:true,salePrice:2500000,unitsAvailable:3};
    const uploads:VehicleUpload[]=Array.from({length:2},(_,index)=>({kind:"image",name:`${index}.jpg`,mimeType:"image/jpeg",dataBase64:`photo-${index}`}));

    await api.createMachine(draft,uploads);

    const [url,init]=fetchMock.mock.calls[0] as [string,RequestInit];
    expect(url).toBe("/api/admin/vehicles?mode=sale");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toMatchObject({price:2500000,unitsAvailable:3,vehicleImagesBase64:["photo-0","photo-1"]});
  });
});
