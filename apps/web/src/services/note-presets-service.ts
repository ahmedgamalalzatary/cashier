import { api } from "@cashier/web-core/lib/api";

/** A ready-made line note the admin keeps for the branch. */
export type NotePreset = {
  id: string;
  text: string;
  isActive: boolean;
  createdAt: string;
};

/** Cashiers get the active notes; admins get every note. */
export function listNotePresets() {
  return api<NotePreset[]>("/api/note-presets");
}

export function createNotePreset(text: string) {
  return api<{ id: string }>("/api/note-presets", {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export function updateNotePreset(
  id: string,
  data: { text?: string; isActive?: boolean },
) {
  return api<void>(`/api/note-presets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}
