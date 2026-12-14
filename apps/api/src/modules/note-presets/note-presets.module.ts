import type { Db } from "@cashier/db";
import { NotePresetsRepository } from "./note-presets.repository.js";
import { notePresetsRouter } from "./note-presets.router.js";
import { NotePresetsService } from "./note-presets.service.js";

export function createNotePresetsModule(db: Db) {
  return notePresetsRouter(new NotePresetsService(new NotePresetsRepository(db)));
}
