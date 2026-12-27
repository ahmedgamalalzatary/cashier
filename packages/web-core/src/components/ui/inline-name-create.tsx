"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "./button";

/**
 * Create a record that only needs a name, right under the field that picks it.
 * It is not a <form>, so it can sit inside one. `onCreate` saves and selects
 * the record; when it throws, the message shows here and the name is kept.
 */
export function InlineNameCreate({
  createLabel,
  inputLabel,
  placeholder,
  onCreate,
  disabled,
}: {
  createLabel: string;
  inputLabel: string;
  placeholder?: string;
  onCreate: (name: string) => Promise<void>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setError("");
    try {
      await onCreate(trimmed);
      setName("");
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر الحفظ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-expanded={open}
        className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
      >
        <Plus className="size-3.5" />
        {createLabel}
      </button>
      {open && (
        <div className="mt-2 rounded-xl border border-line bg-paper/55 p-3">
          <div className="flex gap-2">
            <input
              aria-label={inputLabel}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                void add();
              }}
              placeholder={placeholder}
              maxLength={191}
              autoFocus
              className="input min-w-0 flex-1"
            />
            <Button
              size="sm"
              onClick={() => void add()}
              disabled={disabled || saving || !name.trim()}
            >
              {saving ? "جارٍ الإضافة…" : "إضافة"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-xs text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
