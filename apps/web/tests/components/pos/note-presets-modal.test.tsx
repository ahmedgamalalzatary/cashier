import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, testAdmin } from "@cashier/web-core/test-support";
import { NotePresetsModal } from "../../../src/components/pos/note-presets-modal";

const api = vi.hoisted(() => ({
  listNotePresets: vi.fn(),
  createNotePreset: vi.fn(),
  updateNotePreset: vi.fn(),
}));
vi.mock("@/services/note-presets-service", () => api);
vi.mock("@cashier/web-core/services/auth-service", () => ({
  login: vi.fn(),
  logout: vi.fn(async () => undefined),
  currentUser: vi.fn(async () => {
    throw new Error("currentUser is not stubbed");
  }),
}));
vi.mock("@cashier/web-core/services/branches-service", () => ({
  listBranches: vi.fn(async () => []),
}));

describe("ready-made notes window", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listNotePresets.mockResolvedValue([
      { id: "n1", text: "بدون سكر", isActive: true, createdAt: "2026-12-14T10:00:00" },
    ]);
    api.createNotePreset.mockResolvedValue({ id: "n2" });
    api.updateNotePreset.mockResolvedValue(undefined);
  });

  it("adds a note and turns one off, telling the sales page each time", async () => {
    const onChanged = vi.fn();
    renderWithProviders(<NotePresetsModal onClose={vi.fn()} onChanged={onChanged} />, {
      user: testAdmin,
    });
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("ملاحظة جاهزة جديدة"), "بدون ثلج");
    await user.click(screen.getByRole("button", { name: "إضافة" }));
    await waitFor(() => expect(api.createNotePreset).toHaveBeenCalledWith("بدون ثلج"));

    await user.click(screen.getByRole("button", { name: "إيقاف بدون سكر" }));
    await waitFor(() =>
      expect(api.updateNotePreset).toHaveBeenCalledWith("n1", { isActive: false }),
    );
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it("shows why a note could not be saved", async () => {
    api.createNotePreset.mockRejectedValueOnce(new Error("هذه الملاحظة موجودة بالفعل"));
    renderWithProviders(<NotePresetsModal onClose={vi.fn()} onChanged={vi.fn()} />, {
      user: testAdmin,
    });
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("ملاحظة جاهزة جديدة"), "بدون سكر");
    await user.click(screen.getByRole("button", { name: "إضافة" }));

    expect(await screen.findByText("هذه الملاحظة موجودة بالفعل")).toBeInTheDocument();
  });
});
