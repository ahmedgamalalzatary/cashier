import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { branchCondition, branchValues, notePresets, type Db } from "@cashier/db";

export class NotePresetsRepository {
  constructor(private db: Db) {}

  list({ activeOnly }: { activeOnly: boolean }) {
    return this.db
      .select({
        id: notePresets.id,
        text: notePresets.text,
        isActive: notePresets.isActive,
        createdAt: notePresets.createdAt,
      })
      .from(notePresets)
      .where(
        branchCondition(
          notePresets,
          activeOnly ? eq(notePresets.isActive, true) : undefined,
        ),
      )
      .orderBy(asc(notePresets.createdAt), asc(notePresets.text));
  }

  async find(id: string) {
    const [row] = await this.db
      .select({ id: notePresets.id })
      .from(notePresets)
      .where(branchCondition(notePresets, eq(notePresets.id, id)));
    return row;
  }

  async create(text: string) {
    const id = randomUUID();
    await this.db.insert(notePresets).values(branchValues({ id, text }));
    return id;
  }

  async update(id: string, data: { text?: string; isActive?: boolean }) {
    await this.db
      .update(notePresets)
      .set(data)
      .where(and(branchCondition(notePresets, eq(notePresets.id, id))));
  }
}
