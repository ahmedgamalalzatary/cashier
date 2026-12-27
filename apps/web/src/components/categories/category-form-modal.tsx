"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@cashier/web-core/components/ui/button";
import { Field } from "@cashier/web-core/components/ui/field";
import { InlineNameCreate } from "@cashier/web-core/components/ui/inline-name-create";
import { Modal } from "@cashier/web-core/components/ui/modal";
import { SelectField } from "@cashier/web-core/components/ui/select-field";
import { categoryParentOptions, categoryUpdateBody } from "@/models/category-model";
import {
  createCategory,
  createMainCategory,
  updateCategory,
} from "@/services/categories-service";

import type { Category } from "@cashier/shared";

// mounted only while open (keyed by target), so state initializes fresh each time
export function CategoryFormModal({
  editing,
  parent,
  categories,
  onCategoryCreated,
  onClose,
  onSaved,
}: {
  editing: Category | null;
  parent: Category | null; // when creating a sub, the main it belongs to
  categories: Category[];
  /** A main category was made from the parent field; the form stays open. */
  onCategoryCreated?: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [parentId, setParentId] = useState(
    String(editing?.parentId ?? parent?.id ?? ""),
  );
  const [created, setCreated] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // the page may already have reloaded its list with the ones made here
  const allCategories = [
    ...categories,
    ...created.filter((row) => !categories.some(({ id }) => id === row.id)),
  ];

  async function addParent(newName: string) {
    const row = await createMainCategory(newName);
    setCreated((current) => [...current, row]);
    setParentId(row.id);
    onCategoryCreated?.();
  }

  const title = editing
    ? "تعديل تصنيف"
    : parent
      ? `تصنيف فرعي جديد — ${parent.name}`
      : "تصنيف رئيسي جديد";

  async function save(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("اسم التصنيف مطلوب");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (editing) {
        await updateCategory(
          editing.id,
          categoryUpdateBody(trimmed, parentId, editing.parentId),
        );
      } else {
        await createCategory({ name: trimmed, parentId: parent?.id ?? null });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الحفظ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={title} open onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field
          label="اسم التصنيف"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        {editing && (
          <div>
            <SelectField
              label="التصنيف الرئيسي"
              value={parentId}
              onChange={(event) => setParentId(event.target.value)}
            >
              <option value="">بدون — تصنيف رئيسي</option>
              {categoryParentOptions(
                allCategories,
                editing.id,
                editing.parentId,
              ).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectField>
            <InlineNameCreate
              createLabel="تصنيف رئيسي جديد"
              inputLabel="اسم التصنيف الرئيسي الجديد"
              onCreate={addParent}
            />
          </div>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "جارِ الحفظ…" : "حفظ"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
