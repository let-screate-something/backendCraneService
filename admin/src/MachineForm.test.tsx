import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineForm, readUpload } from "./MachineForm";

afterEach(cleanup);

describe("machine editor", () => {
  it("collects machine details and selected image and brochure files", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<MachineForm machine={null} onSave={onSave} onCancel={vi.fn()} saving={false} error="" />);
    await user.type(screen.getByLabelText("Vehicle registration number"), "UP32AB1234");
    await user.type(screen.getByLabelText("Company name"), "Anika Select");
    await user.type(screen.getByLabelText("Model / machine name"), "50T Crane");
    await user.click(screen.getByRole("button", { name: "＋ Add specification" }));
    const newSpecification = screen.getByLabelText("Specification");
    await user.clear(newSpecification);
    await user.type(newSpecification, "Outreach");
    await user.type(screen.getByLabelText("Value"), "24 m");
    const photo = new File([new Uint8Array([1, 2, 3])], "crane.png", { type: "image/png" });
    const pdf = new File([new Uint8Array([37, 80, 68, 70, 45])], "brochure.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText("Vehicle photos"), photo);
    await user.upload(screen.getByLabelText("Vehicle brochure PDF"), pdf);
    await user.click(screen.getByRole("button", { name: "Add machine" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ brand: "Anika Select", name: "50T Crane", forRent: true, forSale: false, specifications: {Outreach:"24 m"} }), [
      expect.objectContaining({ kind: "image", name: "crane.png", mimeType: "image/png" }),
      expect.objectContaining({ kind: "brochure", name: "brochure.pdf", mimeType: "application/pdf" }),
    ]));
  });

  it("converts the selected binary file to a base64 payload", async () => {
    const payload = await readUpload(new File(["pdf-bytes"], "brochure.pdf", { type: "application/pdf" }), "brochure");
    expect(atob(payload.dataBase64)).toBe("pdf-bytes");
  });
});
