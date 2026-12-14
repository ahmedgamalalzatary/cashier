import type { AuthUser } from "@cashier/shared";
import { HttpError } from "@cashier/server-core";
import type { NotePresetsRepository } from "./note-presets.repository.js";

const isDuplicate = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === "ER_DUP_ENTRY";

const DUPLICATE = "هذه الملاحظة موجودة بالفعل";

/**
 * Ready-made line notes the admin keeps for the branch. Cashiers see the
 * active ones as buttons on each cart line; turned-off notes stay for history.
 */
export class NotePresetsService {
  constructor(private repo: NotePresetsRepository) {}

  list(role: AuthUser["role"]) {
    return this.repo.list({ activeOnly: role !== "admin" });
  }

  async create(text: string) {
    try {
      return { id: await this.repo.create(text) };
    } catch (error) {
      if (isDuplicate(error)) throw new HttpError(409, DUPLICATE);
      throw error;
    }
  }

  async update(id: string, data: { text?: string; isActive?: boolean }) {
    if (!(await this.repo.find(id))) throw new HttpError(404, "الملاحظة غير موجودة");
    try {
      await this.repo.update(id, data);
    } catch (error) {
      if (isDuplicate(error)) throw new HttpError(409, DUPLICATE);
      throw error;
    }
  }
}
