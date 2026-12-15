import { useState, type FormEvent } from "react";
import type { Machine, MachineDraft, VehicleUpload } from "./types";

const blankMachine: MachineDraft = {
  registrationNumber: "", brand: "", name: "", category: "Cranes", description: "", specifications: {}, photos: [], brochureUrl: null,
  branch: "Lucknow, Uttar Pradesh", year: new Date().getFullYear(), hours: null, condition: "used", status: "available",
  rentPerHour: null, salePrice: null, forRent: true, forSale: false, unitsAvailable: 1,
};

export function MachineForm({ machine, onSave, onCancel, saving, error }: {
  machine: Machine | null; onSave: (draft: MachineDraft, files: VehicleUpload[]) => Promise<void>; onCancel: () => void; saving: boolean; error: string;
}) {
  const [selectedPhotos, setSelectedPhotos] = useState<File[]>([]);
  const [brochure, setBrochure] = useState<File | null>(null);
  const [draft, setDraft] = useState<MachineDraft>(() => machine ? {
    registrationNumber: machine.registrationNumber ?? "", brand: machine.brand, name: machine.name, category: machine.category, description: machine.description,
    specifications: { ...machine.specifications }, photos: [...machine.photos], brochureUrl: machine.brochureUrl, branch: machine.branch, year: machine.year,
    hours: machine.hours, condition: machine.condition, status: machine.status, rentPerHour: machine.rentPerHour,
    salePrice: machine.salePrice, forRent: machine.forRent, forSale: machine.forSale, unitsAvailable: machine.unitsAvailable ?? 1,
  } : blankMachine);
  const set = <K extends keyof MachineDraft>(key: K, value: MachineDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  function renameSpecification(oldKey: string, newKey: string) {
    const next = { ...draft.specifications };
    const value = next[oldKey];
    delete next[oldKey];
    next[newKey.trim()] = value;
    set("specifications", next);
  }
  function updateSpecification(key: string, value: string) {
    set("specifications", { ...draft.specifications, [key]: value });
  }
  function addSpecification() {
    let index = Object.keys(draft.specifications).length + 1;
    let key = `Specification ${index}`;
    while (key in draft.specifications) key = `Specification ${++index}`;
    set("specifications", { ...draft.specifications, [key]: "" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const uploads = await Promise.all([...selectedPhotos.map((file) => readUpload(file, "image")), ...(brochure ? [readUpload(brochure, "brochure")] : [])]);
    await onSave(draft, uploads);
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <section className="machine-form-modal" role="dialog" aria-modal="true" aria-labelledby="machine-form-title">
      <div className="modal-head"><div><p className="kicker">Fleet records</p><h2 id="machine-form-title">{machine ? "Edit machine" : "Add a machine"}</h2></div><button type="button" className="icon-button" onClick={onCancel} aria-label="Close form">×</button></div>
      <form className="machine-form" onSubmit={submit}>
        <div className="form-grid">
          <label>Vehicle registration number<input required value={draft.registrationNumber ?? ""} onChange={(e) => set("registrationNumber", e.target.value)} placeholder="e.g. UP32AB1234" /></label>
          <label>Company name<input required value={draft.brand} onChange={(e) => set("brand", e.target.value)} /></label>
          <label>Model / machine name<input required value={draft.name} onChange={(e) => set("name", e.target.value)} /></label>
          <label>Category<select value={draft.category} onChange={(e) => set("category", e.target.value as MachineDraft["category"])}><option>Cranes</option><option>Trailers</option><option>Trucks</option></select></label>
          <label>Operational hours<input type="number" min="0" value={draft.hours ?? ""} onChange={(e) => set("hours", e.target.value ? Number(e.target.value) : null)} /></label>
          <label>Status<select value={draft.status} onChange={(e) => set("status", e.target.value as MachineDraft["status"])}><option value="available">Available</option><option value="maintenance">Under maintenance</option><option value="sold">Sold</option><option value="archived">Archived</option></select></label>
          <label>Rent per hour (₹)<input type="number" min="0" value={draft.rentPerHour ?? ""} onChange={(e) => set("rentPerHour", e.target.value ? Number(e.target.value) : null)} placeholder="Blank = on request" /></label>
          <label>Sale price (₹)<input type="number" min="0" value={draft.salePrice ?? ""} onChange={(e) => set("salePrice", e.target.value ? Number(e.target.value) : null)} placeholder="Blank = on request" /></label>
          <label>Units available for sale<input type="number" min="0" value={draft.unitsAvailable ?? 1} onChange={(e) => set("unitsAvailable", Number(e.target.value))} /></label>
        </div>
        <fieldset className="specification-editor"><legend>Specifications</legend>
          {Object.entries(draft.specifications).map(([key, value], index) => <div className="specification-row" key={index}>
            <label>Specification<input maxLength={100} value={key} onChange={(event) => renameSpecification(key, event.target.value)} placeholder="e.g. Lifting capacity" /></label>
            <label>Value<input maxLength={300} value={value} onChange={(event) => updateSpecification(key, event.target.value)} placeholder="e.g. 50 tonnes" /></label>
            <button type="button" className="edit-button delete-button" onClick={() => { const next = { ...draft.specifications }; delete next[key]; set("specifications", next); }}>Remove</button>
          </div>)}
          <button type="button" className="edit-button add-specification" onClick={addSpecification}>＋ Add specification</button>
        </fieldset>
        <fieldset className="listing-options" disabled={Boolean(machine)}><legend>List this machine for</legend><label><input type="checkbox" checked={draft.forRent} onChange={(e) => set("forRent", e.target.checked)} /> Rent</label><label><input type="checkbox" checked={draft.forSale} onChange={(e) => set("forSale", e.target.checked)} /> Sale</label>{machine && <small className="helper-text">This listing’s type is fixed. Add the other listing separately if needed.</small>}</fieldset>
        <label>Vehicle photos <span className="helper-text">{draft.forRent && !draft.forSale ? "Choose one" : "Choose up to 12"} JPEG, PNG, or WebP images, maximum 5 MB each.</span><input aria-label="Vehicle photos" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => setSelectedPhotos(Array.from(event.target.files ?? []).slice(0, draft.forRent && !draft.forSale ? 1 : 12))} /></label>
        {selectedPhotos.length > 0 && <p className="helper-text">Selected: {selectedPhotos.map((file) => file.name).join(", ")}</p>}
        <label>Vehicle brochure (PDF) <span className="helper-text">Optional, maximum 10 MB.</span><input aria-label="Vehicle brochure PDF" type="file" accept="application/pdf,.pdf" onChange={(event) => setBrochure(event.target.files?.[0] ?? null)} /></label>
        {brochure && <p className="helper-text">Selected: {brochure.name}</p>}
        <label>Description<textarea rows={3} value={draft.description} onChange={(e) => set("description", e.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="button button-muted" onClick={onCancel}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : machine ? "Save changes" : "Add machine"}</button></div>
      </form>
    </section>
  </div>;
}

export { blankMachine };

export function readUpload(file: File, kind: VehicleUpload["kind"]): Promise<VehicleUpload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve({ kind, name: file.name, mimeType: file.type, dataBase64: result.split(",")[1] ?? "" });
    };
    reader.readAsDataURL(file);
  });
}
